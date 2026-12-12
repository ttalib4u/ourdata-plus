/*
 * KADCHMA enrolment in the dashboard, for the host administrator only. The file holds ID numbers and phone
 * numbers, so every file made or downloaded again needs a reason and is written to the audit log.
 */
import { Router, type Request, type Response } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { decryptText } from '../../lib/encryption.js';
import { HttpError } from '../../lib/errors.js';
import {
  buildCsv,
  generateBatchReference,
  ID_TYPE_LABELS,
  normaliseResult,
  type CsvRow,
  type KadchmaResult,
} from '../../lib/kadchma.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const kadchmaRouter = Router();

kadchmaRouter.use(requireAuth(), requireRole('host_admin'));

const reasonSchema = z.object({
  reason: z.string().trim().min(5, 'Say why, in at least 5 characters').max(300),
});

// Agreed to enrolment at a visit, still agrees, and has an ID number to enrol with
const READY = `p.kadchma_status = 'pending' AND p.id_number_enc IS NOT NULL
  AND EXISTS (SELECT 1 FROM governance.current_consents c
               WHERE c.person_code = p.code AND c.purpose = 'kadchma' AND c.answer = 'yes')`;

/* ---------- Summary ---------- */
kadchmaRouter.get('/summary', async (_req: Request, res: Response) => {
  const { rows: counts } = await pool.query<{
    ready: number;
    missing_id: number;
    sent: number;
    enrolled: number;
    rejected: number;
  }>(
    `SELECT count(*) FILTER (WHERE ${READY})::int AS ready,
            count(*) FILTER (WHERE p.kadchma_status = 'pending' AND p.id_number_enc IS NULL)::int AS missing_id,
            count(*) FILTER (WHERE p.kadchma_status = 'sent')::int AS sent,
            count(*) FILTER (WHERE p.kadchma_status = 'enrolled')::int AS enrolled,
            count(*) FILTER (WHERE p.kadchma_status = 'rejected')::int AS rejected
       FROM identity.persons p`,
  );
  const { rows: batches } = await pool.query<{
    id: string;
    reference: string;
    reason: string;
    person_count: number;
    created_at: Date;
    created_by: string;
    enrolled: number;
    rejected: number;
  }>(
    `SELECT b.id, b.reference, b.reason, b.person_count, b.created_at, u.full_name AS created_by,
            count(*) FILTER (WHERE bp.result = 'enrolled')::int AS enrolled,
            count(*) FILTER (WHERE bp.result = 'rejected')::int AS rejected
       FROM governance.kadchma_batches b
       JOIN core.users u ON u.id = b.created_by
       JOIN governance.kadchma_batch_people bp ON bp.batch_id = b.id
      GROUP BY b.id, u.full_name
      ORDER BY b.created_at DESC
      LIMIT 50`,
  );
  const c = counts[0];
  res.json({
    counts: { ready: c.ready, missingId: c.missing_id, sent: c.sent, enrolled: c.enrolled, rejected: c.rejected },
    batches: batches.map((b) => ({
      id: b.id,
      reference: b.reference,
      reason: b.reason,
      people: b.person_count,
      createdAt: b.created_at.toISOString(),
      createdBy: b.created_by,
      enrolled: b.enrolled,
      rejected: b.rejected,
      waiting: b.person_count - b.enrolled - b.rejected,
    })),
  });
});

/* ---------- People, without names or ID numbers ---------- */
const VIEWS = {
  ready: READY,
  missing_id: `p.kadchma_status = 'pending' AND p.id_number_enc IS NULL`,
  sent: `p.kadchma_status = 'sent'`,
  enrolled: `p.kadchma_status = 'enrolled'`,
  rejected: `p.kadchma_status = 'rejected'`,
} as const;

kadchmaRouter.get('/people', async (req: Request, res: Response) => {
  const view = z.enum(['ready', 'missing_id', 'sent', 'enrolled', 'rejected']).catch('sent').parse(req.query.view);
  const { rows } = await pool.query<{
    card_code: string | null;
    phc: string;
    sex: string;
    age: number;
    agreed_at: Date | null;
    reference: string | null;
    batch: string | null;
    sent_at: Date | null;
    enrolee_id: string | null;
    note: string | null;
    result_at: Date | null;
  }>(
    `SELECT (SELECT rc.code FROM governance.receipt_codes rc WHERE rc.person_code = p.code ORDER BY rc.created_at DESC LIMIT 1) AS card_code,
            l.name AS phc, p.sex, date_part('year', age(p.date_of_birth))::int AS age,
            (SELECT c.answered_at FROM governance.current_consents c WHERE c.person_code = p.code AND c.purpose = 'kadchma') AS agreed_at,
            last.reference, last.batch, last.sent_at, coalesce(last.enrolee_id, p.kadchma_enrolee_id) AS enrolee_id,
            last.note, last.result_at
       FROM identity.persons p
       JOIN core.locations l ON l.id = p.phc_id
       LEFT JOIN LATERAL (
         SELECT bp.reference, b.reference AS batch, b.created_at AS sent_at, bp.enrolee_id, bp.note, bp.result_at
           FROM governance.kadchma_batch_people bp JOIN governance.kadchma_batches b ON b.id = bp.batch_id
          WHERE bp.person_code = p.code
          ORDER BY b.created_at DESC LIMIT 1
       ) last ON true
      WHERE ${VIEWS[view]}
      ORDER BY last.sent_at DESC NULLS LAST, l.name, card_code
      LIMIT 500`,
  );
  res.json({
    view,
    people: rows.map((r) => ({
      cardCode: r.card_code,
      phc: r.phc,
      sex: r.sex,
      age: r.age,
      agreedAt: r.agreed_at?.toISOString() ?? null,
      // A person waiting to be sent again after a rejection still shows their last batch
      reference: view === 'ready' || view === 'missing_id' ? null : r.reference,
      batch: view === 'ready' || view === 'missing_id' ? null : r.batch,
      sentAt: view === 'ready' || view === 'missing_id' ? null : (r.sent_at?.toISOString() ?? null),
      enroleeId: r.enrolee_id,
      note: r.note,
      resultAt: r.result_at?.toISOString() ?? null,
    })),
  });
});

/* ---------- The file ---------- */
async function batchRows(client: PoolClient | typeof pool, batchId: string): Promise<CsvRow[]> {
  const { rows } = await client.query<{
    reference: string;
    id_type: string;
    id_number_enc: string;
    first_name_enc: string;
    middle_name_enc: string | null;
    last_name_enc: string;
    sex: string;
    date_of_birth: string;
    dob_estimated: boolean;
    phone_enc: string | null;
    address_enc: string | null;
    community: string | null;
    ward: string;
    lga: string;
    state: string;
    phc: string;
    agreed_on: string | null;
  }>(
    `SELECT bp.reference, p.id_type, p.id_number_enc, p.first_name_enc, p.middle_name_enc, p.last_name_enc, p.sex,
            to_char(p.date_of_birth, 'YYYY-MM-DD') AS date_of_birth, p.dob_estimated, p.phone_enc, p.address_enc,
            p.community, w.name AS ward, lga.name AS lga, s.name AS state, ph.name AS phc,
            (SELECT to_char(c.answered_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM-DD') FROM governance.current_consents c
              WHERE c.person_code = p.code AND c.purpose = 'kadchma') AS agreed_on
       FROM governance.kadchma_batch_people bp
       JOIN identity.persons p ON p.code = bp.person_code
       JOIN core.locations ph ON ph.id = p.phc_id
       JOIN core.locations co ON co.id = ph.parent_id
       JOIN core.locations w ON w.id = co.parent_id
       JOIN core.locations lga ON lga.id = w.parent_id
       JOIN core.locations s ON s.id = lga.parent_id
      WHERE bp.batch_id = $1
      ORDER BY bp.reference`,
    [batchId],
  );
  const dec = (v: string | null) => (v ? decryptText(v) : '');
  return rows.map((r) => ({
    reference: r.reference,
    id_type: ID_TYPE_LABELS[r.id_type] ?? r.id_type,
    id_number: decryptText(r.id_number_enc),
    first_name: decryptText(r.first_name_enc),
    middle_name: dec(r.middle_name_enc),
    last_name: decryptText(r.last_name_enc),
    sex: r.sex === 'female' ? 'Female' : 'Male',
    date_of_birth: r.date_of_birth,
    date_of_birth_estimated: r.dob_estimated ? 'Yes' : 'No',
    phone: dec(r.phone_enc),
    address: dec(r.address_enc),
    community: r.community ?? '',
    ward: r.ward,
    lga: r.lga,
    state: r.state,
    primary_phc: r.phc,
    consent_date: r.agreed_on ?? '',
  }));
}

function fileName(reference: string) {
  return `kadchma-enrolment-${reference}.csv`;
}

kadchmaRouter.post('/batches', async (req: Request, res: Response) => {
  const { reason } = reasonSchema.parse(req.body);
  const out = await withTransaction(async (client) => {
    // Lock the people being sent, so two admins clicking at once cannot send anyone twice
    const { rows: people } = await client.query<{ code: string }>(
      `SELECT p.code FROM identity.persons p WHERE ${READY} ORDER BY p.created_at, p.code FOR UPDATE OF p SKIP LOCKED`,
    );
    if (people.length === 0) throw new HttpError(409, 'nothing_to_send', 'Nobody is waiting to be sent to KADCHMA');

    const reference = generateBatchReference();
    const { rows: made } = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO governance.kadchma_batches (reference, reason, person_count, created_by)
       VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
      [reference, reason, people.length, req.user!.id],
    );
    const batchId = made[0].id;
    await client.query(
      `INSERT INTO governance.kadchma_batch_people (reference, batch_id, person_code)
       SELECT $1 || '-' || lpad(n::text, 4, '0'), $2, code
         FROM unnest($3::text[]) WITH ORDINALITY AS t(code, n)`,
      [reference, batchId, people.map((p) => p.code)],
    );
    await client.query(
      `UPDATE identity.persons SET kadchma_status = 'sent', kadchma_updated_at = now() WHERE code = ANY($1::text[])`,
      [people.map((p) => p.code)],
    );
    const csv = buildCsv(await batchRows(client, batchId));
    await audit(
      req,
      { action: 'kadchma.batch_created', entityType: 'kadchma_batch', entityId: batchId, details: { reference, people: people.length, reason } },
      client,
    );
    return { batch: { id: batchId, reference, people: people.length }, fileName: fileName(reference), csv };
  });
  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json(out);
});

kadchmaRouter.post('/batches/:id/download', async (req: Request, res: Response) => {
  const id = z.string().uuid('Not a valid batch').parse(req.params.id);
  const { reason } = reasonSchema.parse(req.body);
  const { rows } = await pool.query<{ reference: string }>('SELECT reference FROM governance.kadchma_batches WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'not_found', 'Batch not found');
  const csv = buildCsv(await batchRows(pool, id));
  await audit(req, {
    action: 'kadchma.batch_downloaded',
    entityType: 'kadchma_batch',
    entityId: id,
    details: { reference: rows[0].reference, reason },
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ fileName: fileName(rows[0].reference), csv });
});

/* ---------- KADCHMA's answers ---------- */
const resultsSchema = z.object({
  via: z.enum(['upload', 'hand']),
  apply: z.boolean(),
  rows: z
    .array(
      z.object({
        reference: z.string().trim().max(40),
        result: z.string().trim().max(40),
        enroleeId: z.string().trim().max(60).optional().default(''),
        note: z.string().trim().max(300).optional().default(''),
      }),
    )
    .min(1, 'There are no rows to record')
    .max(2000, 'Send at most 2,000 rows at a time'),
});

interface RowOutcome {
  reference: string;
  ok: boolean;
  message: string;
  cardCode: string | null;
  result: KadchmaResult | null;
}

kadchmaRouter.post('/results', async (req: Request, res: Response) => {
  const input = resultsSchema.parse(req.body);

  const outcome = await withTransaction(async (client) => {
    const refs = input.rows.map((r) => r.reference.toUpperCase());
    const { rows: found } = await client.query<{
      reference: string;
      person_code: string;
      result: KadchmaResult | null;
      latest: boolean;
      card_code: string | null;
    }>(
      `SELECT bp.reference, bp.person_code, bp.result,
              bp.reference = (SELECT x.reference FROM governance.kadchma_batch_people x
                                JOIN governance.kadchma_batches xb ON xb.id = x.batch_id
                               WHERE x.person_code = bp.person_code ORDER BY xb.created_at DESC LIMIT 1) AS latest,
              (SELECT rc.code FROM governance.receipt_codes rc WHERE rc.person_code = bp.person_code ORDER BY rc.created_at DESC LIMIT 1) AS card_code
         FROM governance.kadchma_batch_people bp
        WHERE bp.reference = ANY($1::text[])
          FOR UPDATE OF bp`,
      [refs],
    );
    const byRef = new Map(found.map((f) => [f.reference, f]));
    const seen = new Set<string>();
    const outcomes: RowOutcome[] = [];
    let recorded = 0;

    for (const row of input.rows) {
      const reference = row.reference.toUpperCase();
      const f = byRef.get(reference);
      const result = normaliseResult(row.result);
      const fail = (message: string) =>
        outcomes.push({ reference: reference || '(blank)', ok: false, message, cardCode: f?.card_code ?? null, result });

      if (!reference) { fail('No reference'); continue; }
      if (seen.has(reference)) { fail('This reference appears more than once'); continue; }
      seen.add(reference);
      if (!f) { fail('No one was sent with this reference'); continue; }
      if (!f.latest) { fail('This person was sent again in a later batch. Use the newer reference'); continue; }
      if (!result) { fail(`"${row.result}" is not a result. Use Enrolled or Rejected`); continue; }
      if (result === 'enrolled' && !row.enroleeId) { fail('Enrolled needs the KADCHMA enrolee ID'); continue; }
      if (result === 'rejected' && !row.note) { fail('Rejected needs the reason KADCHMA gave'); continue; }

      const message =
        f.result && f.result !== result
          ? `Changes ${f.result} to ${result}`
          : f.result === result
            ? `Already ${result}; details updated`
            : result === 'enrolled'
              ? `Enrolled, ID ${row.enroleeId}`
              : `Rejected: ${row.note}`;
      outcomes.push({ reference, ok: true, message, cardCode: f.card_code, result });

      if (input.apply) {
        await client.query(
          `UPDATE governance.kadchma_batch_people
              SET result = $2, enrolee_id = $3, note = $4, result_via = $5, result_by = $6, result_at = now()
            WHERE reference = $1`,
          [reference, result, row.enroleeId || null, row.note || null, input.via, req.user!.id],
        );
        await client.query(
          `UPDATE identity.persons
              SET kadchma_status = $2, kadchma_enrolee_id = $3, kadchma_updated_at = now()
            WHERE code = $1`,
          [f.person_code, result, result === 'enrolled' ? row.enroleeId : null],
        );
        recorded++;
      }
    }

    if (input.apply && recorded > 0) {
      await audit(
        req,
        {
          action: 'kadchma.results_recorded',
          entityType: 'kadchma_batch',
          details: {
            via: input.via,
            recorded,
            enrolled: outcomes.filter((o) => o.ok && o.result === 'enrolled').length,
            rejected: outcomes.filter((o) => o.ok && o.result === 'rejected').length,
            skipped: outcomes.filter((o) => !o.ok).length,
          },
        },
        client,
      );
    }
    return { applied: input.apply, recorded, outcomes };
  });

  res.json(outcome);
});