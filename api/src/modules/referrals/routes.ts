import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { decryptText } from '../../lib/encryption.js';
import { HttpError } from '../../lib/errors.js';
import { nextReferralStatus, OUTCOMES, type Outcome, type ReferralStatus } from '../../lib/referrals.js';
import type { LocalText } from '../../lib/screening/definition.js';
import { loadToolLabels, type ToolLabels } from '../../lib/screening/labels.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const referralsRouter = Router();

referralsRouter.use(requireAuth(), requireRole('clinical_supervisor', 'facility_head'));

/** Clinical supervisors see every PHC; facility heads only their own. Returns null for every PHC. */
async function phcScope(req: Request): Promise<string | null> {
  if (req.user!.roles.includes('clinical_supervisor')) return null;
  const { rows } = await pool.query<{ phc_id: string | null }>('SELECT phc_id FROM core.users WHERE id = $1', [
    req.user!.id,
  ]);
  const phcId = rows[0]?.phc_id;
  if (!phcId) throw new HttpError(403, 'no_phc', 'You are not linked to a PHC, so there are no referrals to show');
  return phcId;
}

function assertInScope(scope: string | null, phcId: string) {
  // Outside your PHC is reported as not found, so IDs reveal nothing.
  if (scope && scope !== phcId) throw new HttpError(404, 'not_found', 'Referral not found');
}

const OVERDUE_SQL = `(r.status <> 'closed' AND (
  (r.level = 'urgent' AND r.raised_at < now() - interval '24 hours') OR
  (r.level = 'high' AND r.raised_at < now() - interval '7 days')))`;

const BASE_SELECT = `
  SELECT r.id, r.person_code, r.level, r.reasons, r.status, r.outcome, r.outcome_note,
         r.raised_at, r.updated_at, r.closed_at, r.phc_id,
         loc.name AS phc_name, w.full_name AS worker_name, cb.full_name AS closed_by_name,
         v.age_years, v.completed_at AS visit_at, p.sex, rc.code AS receipt_code,
         ${OVERDUE_SQL} AS overdue,
         (SELECT count(*)::int FROM clinical.referral_notes n WHERE n.referral_id = r.id) AS note_count,
         COALESCE(
           (SELECT json_agg(json_build_object(
                     'versionId', s.tool_version_id, 'toolCode', s.tool_code, 'score', s.score,
                     'maxScore', s.max_score, 'bandId', s.band_id, 'complete', s.complete)
                   ORDER BY s.completed_at)
              FROM clinical.screenings s WHERE s.visit_id = r.visit_id),
           '[]'::json) AS screenings
    FROM clinical.referrals r
    JOIN clinical.visits v ON v.id = r.visit_id
    JOIN core.locations loc ON loc.id = r.phc_id
    JOIN core.users w ON w.id = v.worker_id
    LEFT JOIN core.users cb ON cb.id = r.closed_by
    LEFT JOIN identity.persons p ON p.code = r.person_code
    LEFT JOIN governance.receipt_codes rc ON rc.visit_id = r.visit_id`;

interface ReferralRow {
  id: string;
  person_code: string;
  level: 'urgent' | 'high';
  reasons: Array<{ toolCode: string; riskId: string; level: 'urgent' | 'high'; message: LocalText }>;
  status: ReferralStatus;
  outcome: Outcome | null;
  outcome_note: string | null;
  raised_at: Date;
  updated_at: Date;
  closed_at: Date | null;
  phc_id: string;
  phc_name: string;
  worker_name: string;
  closed_by_name: string | null;
  age_years: number;
  visit_at: Date;
  sex: 'female' | 'male' | null;
  receipt_code: string | null;
  overdue: boolean;
  note_count: number;
  screenings: Array<{
    versionId: string;
    toolCode: string;
    score: number;
    maxScore: number;
    bandId: string | null;
    complete: boolean;
  }>;
}

function toReferral(r: ReferralRow, labels: Map<string, ToolLabels>) {
  return {
    id: r.id,
    personCode: r.person_code,
    receiptCode: r.receipt_code,
    level: r.level,
    status: r.status,
    outcome: r.outcome,
    outcomeNote: r.outcome_note,
    reasons: r.reasons,
    raisedAt: r.raised_at,
    updatedAt: r.updated_at,
    closedAt: r.closed_at,
    closedBy: r.closed_by_name,
    phcId: r.phc_id,
    phcName: r.phc_name,
    workerName: r.worker_name,
    ageYears: r.age_years,
    visitAt: r.visit_at,
    sex: r.sex,
    overdue: r.overdue,
    noteCount: r.note_count,
    screenings: r.screenings.map((s) => {
      const tool = labels.get(s.versionId);
      return {
        toolCode: s.toolCode,
        toolName: tool?.name ?? s.toolCode,
        score: s.score,
        maxScore: s.maxScore,
        bandLabel: (s.bandId && tool?.bands.get(s.bandId)) || null,
        complete: s.complete,
      };
    }),
  };
}

async function shape(rows: ReferralRow[]) {
  const labels = await loadToolLabels(rows.flatMap((r) => r.screenings.map((s) => s.versionId)));
  return rows.map((r) => toReferral(r, labels));
}

const idSchema = z.string().uuid();

/* Counts, for the sidebar badge */
referralsRouter.get('/counts', async (req: Request, res: Response) => {
  const scope = await phcScope(req);
  const { rows } = await pool.query<{ urgent_active: number; high_active: number; not_started: number; overdue: number }>(
    `SELECT count(*) FILTER (WHERE r.status <> 'closed' AND r.level = 'urgent')::int AS urgent_active,
            count(*) FILTER (WHERE r.status <> 'closed' AND r.level = 'high')::int AS high_active,
            count(*) FILTER (WHERE r.status = 'open')::int AS not_started,
            count(*) FILTER (WHERE ${OVERDUE_SQL})::int AS overdue
       FROM clinical.referrals r
      WHERE ($1::uuid IS NULL OR r.phc_id = $1::uuid)`,
    [scope],
  );
  const c = rows[0];
  res.json({ urgentActive: c.urgent_active, highActive: c.high_active, notStarted: c.not_started, overdue: c.overdue });
});

/* List: active ones urgent first and oldest first; closed ones newest first */
const listSchema = z.object({
  view: z.enum(['active', 'closed']).default('active'),
  phcId: z.string().uuid().optional(),
});

referralsRouter.get('/', async (req: Request, res: Response) => {
  const { view, phcId } = listSchema.parse(req.query);
  const scope = await phcScope(req);
  const phc = scope ?? phcId ?? null;

  const where = view === 'active' ? `r.status <> 'closed'` : `r.status = 'closed'`;
  const order =
    view === 'active' ? `CASE r.level WHEN 'urgent' THEN 0 ELSE 1 END, r.raised_at ASC` : `r.closed_at DESC`;

  const { rows } = await pool.query<ReferralRow>(
    `${BASE_SELECT} WHERE ${where} AND ($1::uuid IS NULL OR r.phc_id = $1::uuid) ORDER BY ${order} LIMIT 200`,
    [phc],
  );
  res.json({ referrals: await shape(rows) });
});

/* One referral, with its follow-up notes and every time its contact details were viewed */
referralsRouter.get('/:id', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const scope = await phcScope(req);

  const { rows } = await pool.query<ReferralRow>(`${BASE_SELECT} WHERE r.id = $1`, [id]);
  const row = rows[0];
  if (!row) throw new HttpError(404, 'not_found', 'Referral not found');
  assertInScope(scope, row.phc_id);

  const { rows: notes } = await pool.query<{
    id: string;
    note: string;
    status_from: ReferralStatus;
    status_to: ReferralStatus;
    outcome: Outcome | null;
    created_at: Date;
    author: string;
  }>(
    `SELECT n.id, n.note, n.status_from, n.status_to, n.outcome, n.created_at, u.full_name AS author
       FROM clinical.referral_notes n
       JOIN core.users u ON u.id = n.author_id
      WHERE n.referral_id = $1
      ORDER BY n.created_at`,
    [id],
  );

  const { rows: reveals } = await pool.query<{ occurred_at: Date; reason: string | null; viewer: string | null }>(
    `SELECT a.occurred_at, a.details->>'reason' AS reason, u.full_name AS viewer
       FROM core.audit_log a
       LEFT JOIN core.users u ON u.id = a.actor_user_id
      WHERE a.action = 'referral.contact_revealed' AND a.entity_id = $1
      ORDER BY a.occurred_at`,
    [id],
  );

  res.json({
    referral: (await shape([row]))[0],
    notes: notes.map((n) => ({
      id: n.id,
      note: n.note,
      statusFrom: n.status_from,
      statusTo: n.status_to,
      outcome: n.outcome,
      createdAt: n.created_at,
      author: n.author,
    })),
    reveals: reveals.map((r) => ({ at: r.occurred_at, reason: r.reason, viewer: r.viewer ?? 'Unknown user' })),
  });
});

/* Contact details: only with a stated reason, and every view is logged */
const REVEAL_REASONS = ['follow_up_call', 'home_visit', 'emergency', 'other'] as const;

const revealSchema = z
  .object({
    reason: z.enum(REVEAL_REASONS),
    note: z.string().trim().max(300).optional(),
  })
  .refine((v) => v.reason !== 'other' || (v.note?.length ?? 0) >= 3, {
    message: 'Explain why you need the contact details',
    path: ['note'],
  });

function decryptOrNull(value: string | null): string | null {
  return value ? decryptText(value) : null;
}

referralsRouter.post('/:id/reveal', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const input = revealSchema.parse(req.body);
  const scope = await phcScope(req);

  const { rows } = await pool.query<{ person_code: string; phc_id: string }>(
    'SELECT person_code, phc_id FROM clinical.referrals WHERE id = $1',
    [id],
  );
  const referral = rows[0];
  if (!referral) throw new HttpError(404, 'not_found', 'Referral not found');
  assertInScope(scope, referral.phc_id);

  const { rows: people } = await pool.query<{
    first_name_enc: string;
    middle_name_enc: string | null;
    last_name_enc: string;
    phone_enc: string | null;
    address_enc: string | null;
    community: string | null;
    date_of_birth: string;
    dob_estimated: boolean;
    sex: 'female' | 'male';
  }>(
    `SELECT first_name_enc, middle_name_enc, last_name_enc, phone_enc, address_enc, community,
            to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth, dob_estimated, sex
       FROM identity.persons
      WHERE code = $1`,
    [referral.person_code],
  );
  const person = people[0];
  if (!person) throw new HttpError(404, 'not_found', 'The person’s details were not found');

  await audit(req, {
    action: 'referral.contact_revealed',
    entityType: 'referral',
    entityId: id,
    details: { reason: input.reason, note: input.note ?? null, personCode: referral.person_code },
  });

  res.json({
    contact: {
      fullName: [decryptText(person.first_name_enc), decryptOrNull(person.middle_name_enc), decryptText(person.last_name_enc)]
        .filter(Boolean)
        .join(' '),
      phone: decryptOrNull(person.phone_enc),
      address: decryptOrNull(person.address_enc),
      community: person.community,
      dateOfBirth: person.date_of_birth,
      dobEstimated: person.dob_estimated,
      sex: person.sex,
    },
  });
});

/* Follow-up notes, which can also move or close the referral */
const noteSchema = z
  .object({
    note: z.string().trim().min(2, 'Write a short note about what happened').max(2000),
    status: z.enum(['in_progress', 'closed']).optional(),
    outcome: z.enum(OUTCOMES).optional(),
  })
  .refine((v) => v.status !== 'closed' || !!v.outcome, {
    message: 'Choose an outcome to close the referral',
    path: ['outcome'],
  });

referralsRouter.post('/:id/notes', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const input = noteSchema.parse(req.body);
  const scope = await phcScope(req);
  const userId = req.user!.id;

  const result = await withTransaction(async (client) => {
    const { rows } = await client.query<{ status: ReferralStatus; phc_id: string }>(
      'SELECT status, phc_id FROM clinical.referrals WHERE id = $1 FOR UPDATE',
      [id],
    );
    const current = rows[0];
    if (!current) throw new HttpError(404, 'not_found', 'Referral not found');
    assertInScope(scope, current.phc_id);

    const next = nextReferralStatus(current.status, input.status);
    const closing = next === 'closed';
    const reopening = current.status === 'closed' && next !== 'closed';

    if (closing) {
      await client.query(
        `UPDATE clinical.referrals
            SET status = 'closed', outcome = $2, outcome_note = $3, closed_at = now(), closed_by = $4,
                first_action_at = COALESCE(first_action_at, now()), updated_at = now()
          WHERE id = $1`,
        [id, input.outcome, input.note, userId],
      );
    } else {
      await client.query(
        `UPDATE clinical.referrals
            SET status = $2,
                outcome = CASE WHEN $3::boolean THEN NULL ELSE outcome END,
                outcome_note = CASE WHEN $3::boolean THEN NULL ELSE outcome_note END,
                closed_at = CASE WHEN $3::boolean THEN NULL ELSE closed_at END,
                closed_by = CASE WHEN $3::boolean THEN NULL ELSE closed_by END,
                first_action_at = COALESCE(first_action_at, now()),
                updated_at = now()
          WHERE id = $1`,
        [id, next, reopening],
      );
    }

    await client.query(
      `INSERT INTO clinical.referral_notes (referral_id, author_id, note, status_from, status_to, outcome)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, userId, input.note, current.status, next, closing ? input.outcome : null],
    );

    await audit(
      req,
      {
        action: closing ? 'referral.closed' : reopening ? 'referral.reopened' : 'referral.note_added',
        entityType: 'referral',
        entityId: id,
        details: { from: current.status, to: next, outcome: closing ? input.outcome : null },
      },
      client,
    );
    return next;
  });

  res.status(201).json({ status: result });
});