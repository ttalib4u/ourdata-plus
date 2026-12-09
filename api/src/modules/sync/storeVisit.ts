import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { generatePersonCode, generateReceiptCode, RECEIPT_CODE_PATTERN } from '../../lib/codes.js';
import { ageOn } from '../../lib/dates.js';
import { encryptText } from '../../lib/encryption.js';
import { dueDateProblem, FOLLOW_UP_REASONS, lagosDate } from '../../lib/followUps.js';
import { idNumberHash } from '../../lib/identity.js';
import { LANGUAGES, type ToolDefinition } from '../../lib/screening/definition.js';
import { evaluate } from '../../lib/screening/engine.js';
import { scoreRange } from '../../lib/screening/validate.js';

const iso = z.string().datetime();

const consentAnswer = z.object({
  answer: z.enum(['yes', 'no']),
  at: iso,
  consentVersionId: z.string().uuid(),
  language: z.enum(LANGUAGES),
});

const ID_TYPES = ['nin', 'voters_card', 'drivers_licence', 'passport', 'other'] as const;

export const visitPayloadSchema = z.object({
  localId: z.string().uuid(),
  createdAt: iso,
  screenedAt: iso.optional(),
  completedAt: iso.optional(),
  status: z.literal('screened'),
  language: z.enum(LANGUAGES),
  consentMethod: z.enum(['read_aloud', 'self_read']).optional(),
  phcId: z.string().uuid(),
  workerId: z.string().uuid(),
  deviceId: z.string().uuid(),
  person: z.object({
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dobEstimated: z.boolean(),
    firstName: z.string().trim().min(1).max(60),
    middleName: z.string().trim().max(60),
    lastName: z.string().trim().min(1).max(60),
    sex: z.enum(['female', 'male']),
    phone: z.string().trim().max(20),
    address: z.string().trim().max(200),
    community: z.string().trim().max(120),
  }),
  consents: z.object({
    care: consentAnswer,
    kadchma: consentAnswer.optional(),
    planning: consentAnswer.optional(),
    research: consentAnswer.optional(),
    ai: consentAnswer.optional(),
  }),
  identity: z.object({ type: z.enum(ID_TYPES), number: z.string().trim().min(5).max(30) }).optional(),
  screening: z
    .object({
      results: z.array(
        z.object({
          versionId: z.string().uuid(),
          answers: z.record(z.string(), z.number().int().min(0).max(100)),
          complete: z.boolean(),
          completedAt: iso,
        }),
      ),
    })
    .optional(),
  referral: z.object({ level: z.enum(['urgent', 'high']), createdAt: iso }).optional(),
  receiptCode: z.string().regex(RECEIPT_CODE_PATTERN).optional(),
  receiptSms: z.enum(['queued', 'none']).optional(),
  // Set when the visit was started from a scheduled follow-up: it joins that person's record.
  returning: z.object({ followUpId: z.string().uuid() }).optional(),
  // The next follow-up the health worker booked, if any.
  followUp: z
    .object({
      localId: z.string().uuid(),
      dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.enum(FOLLOW_UP_REASONS),
      note: z.string().trim().max(500).optional(),
    })
    .optional(),
});

export type VisitPayload = z.infer<typeof visitPayloadSchema>;

/** A visit the server will not accept. The reason is shown on the phone. */
export class VisitRejected extends Error {}

const PURPOSES = ['care', 'kadchma', 'planning', 'research', 'ai'] as const;

interface Reason {
  toolCode: string;
  riskId: string;
  level: 'urgent' | 'high';
  message: unknown;
}

function yesNo(answer?: { answer: 'yes' | 'no' }): string {
  return answer?.answer === 'yes' ? 'YES' : 'NO';
}

export async function storeVisit(
  client: PoolClient,
  req: Request,
  ctx: { deviceId: string; phcId: string },
  v: VisitPayload,
): Promise<'accepted' | 'already_received'> {
  // Safe to repeat: a visit already stored is acknowledged, not stored twice.
  const existing = await client.query('SELECT 1 FROM clinical.visits WHERE local_id = $1', [v.localId]);
  if (existing.rowCount) return 'already_received';

  if (v.workerId !== req.user!.id || v.deviceId !== ctx.deviceId) {
    throw new VisitRejected('This visit was recorded by a different health worker or phone');
  }
  if (v.phcId !== ctx.phcId) throw new VisitRejected('This visit belongs to a different PHC');
  if (v.consents.care.answer !== 'yes') throw new VisitRejected('Consent to screening and the care record is missing');
  if (ageOn(v.person.dateOfBirth, new Date(v.createdAt)) < 18) throw new VisitRejected('The person is under 18');
  if (v.identity && v.consents.kadchma?.answer !== 'yes') {
    throw new VisitRejected('ID details were recorded without insurance consent');
  }

  const versionIds = [
    ...new Set(PURPOSES.map((p) => v.consents[p]?.consentVersionId).filter((id): id is string => !!id)),
  ];
  const { rows: versions } = await client.query<{ id: string }>(
    'SELECT id FROM governance.consent_versions WHERE id = ANY($1::uuid[])',
    [versionIds],
  );
  if (versions.length !== versionIds.length) throw new VisitRejected('Unknown consent wording version');

  const completedAt = v.completedAt ?? v.screenedAt ?? v.createdAt;
  const p = v.person;
  const enc = (value: string) => (value ? encryptText(value) : null);
  const kadchma = v.consents.kadchma?.answer;
  const kadchmaStatus = kadchma === 'yes' ? 'pending' : kadchma === 'no' ? 'declined' : 'not_requested';

  const visitDay = lagosDate(new Date(completedAt));
  if (v.followUp) {
    const problem = dueDateProblem(v.followUp.dueOn, visitDay);
    if (problem) throw new VisitRejected(`Follow-up: ${problem}`);
  }

  /* Identity store: a returning person keeps their record. Otherwise reuse it if the same ID was seen before. */
  const idHash = v.identity ? idNumberHash(v.identity.type, v.identity.number) : null;
  let personCode: string | null = null;
  if (v.returning) {
    const { rows } = await client.query<{ person_code: string; phc_id: string }>(
      'SELECT person_code, phc_id FROM clinical.follow_ups WHERE id = $1',
      [v.returning.followUpId],
    );
    if (!rows[0] || rows[0].phc_id !== ctx.phcId) {
      throw new VisitRejected('The follow-up this visit was started from was not found at this PHC');
    }
    personCode = rows[0].person_code;
  }
  if (idHash) {
    const found = await client.query<{ code: string }>('SELECT code FROM identity.persons WHERE id_number_hash = $1', [
      idHash,
    ]);
    const byId = found.rows[0]?.code ?? null;
    if (personCode && byId && byId !== personCode) {
      throw new VisitRejected('This ID number belongs to another person’s record. Check the ID number.');
    }
    personCode ??= byId;
  }

  if (personCode) {
    await client.query(
      `UPDATE identity.persons
          SET first_name_enc = $2, middle_name_enc = $3, last_name_enc = $4,
              phone_enc = COALESCE($5, phone_enc), address_enc = COALESCE($6, address_enc),
              community = $7,
              kadchma_status = CASE WHEN kadchma_status = 'enrolled' THEN kadchma_status ELSE $8 END,
              id_type = COALESCE($9, id_type), id_number_enc = COALESCE($10, id_number_enc),
              id_number_hash = COALESCE($11, id_number_hash),
              updated_at = now()
        WHERE code = $1`,
      [
        personCode,
        encryptText(p.firstName),
        enc(p.middleName),
        encryptText(p.lastName),
        enc(p.phone),
        enc(p.address),
        p.community || null,
        kadchmaStatus,
        v.identity?.type ?? null,
        v.identity ? encryptText(v.identity.number) : null,
        idHash,
      ],
    );
  } else {
    personCode = generatePersonCode();
    await client.query(
      `INSERT INTO identity.persons
         (code, first_name_enc, middle_name_enc, last_name_enc, phone_enc, address_enc, community,
          sex, date_of_birth, dob_estimated, id_type, id_number_enc, id_number_hash, kadchma_status, phc_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        personCode,
        encryptText(p.firstName),
        enc(p.middleName),
        encryptText(p.lastName),
        enc(p.phone),
        enc(p.address),
        p.community || null,
        p.sex,
        p.dateOfBirth,
        p.dobEstimated,
        v.identity?.type ?? null,
        v.identity ? encryptText(v.identity.number) : null,
        idHash,
        kadchmaStatus,
        ctx.phcId,
      ],
    );
  }

  /* Clinical store: the visit */
  const { rows: visitRows } = await client.query<{ id: string }>(
    `INSERT INTO clinical.visits
       (local_id, person_code, phc_id, worker_id, device_id, language, consent_method, age_years, started_at, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [
      v.localId,
      personCode,
      ctx.phcId,
      req.user!.id,
      ctx.deviceId,
      v.language,
      v.consentMethod ?? null,
      ageOn(p.dateOfBirth, new Date(v.createdAt)),
      v.createdAt,
      completedAt,
    ],
  );
  const visitId = visitRows[0].id;

  /* Screenings, re-scored on the server with the approved tool version */
  const reasons: Reason[] = [];
  for (const result of v.screening?.results ?? []) {
    const { rows } = await client.query<{ definition: ToolDefinition; code: string }>(
      `SELECT tv.definition, t.code
         FROM core.tool_versions tv
         JOIN core.screening_tools t ON t.id = tv.tool_id
        WHERE tv.id = $1 AND tv.status IN ('published', 'retired')`,
      [result.versionId],
    );
    const tool = rows[0];
    if (!tool) throw new VisitRejected('Unknown screening tool version');

    const ev = evaluate(tool.definition, result.answers);
    await client.query(
      `INSERT INTO clinical.screenings
         (visit_id, tool_version_id, tool_code, answers, score, max_score, band_id, risks, complete, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)`,
      [
        visitId,
        result.versionId,
        tool.code,
        result.answers,
        ev.score,
        scoreRange(tool.definition).max,
        ev.band?.id ?? null,
        JSON.stringify(ev.risks),
        result.complete,
        result.completedAt,
      ],
    );
    for (const risk of ev.risks) {
      reasons.push({ toolCode: tool.code, riskId: risk.id, level: risk.level, message: risk.message });
    }
  }

  // If the phone flagged a risk the server can't reproduce, keep it: a person checks, nothing is dropped silently.
  if (reasons.length === 0 && v.referral) {
    reasons.push({
      toolCode: '',
      riskId: 'phone_flag',
      level: v.referral.level,
      message: { en: 'Flagged as a risk on the phone during the visit' },
    });
  }

  let referralLevel: 'urgent' | 'high' | null = null;
  if (reasons.length > 0) {
    referralLevel = reasons.some((r) => r.level === 'urgent') ? 'urgent' : 'high';
    await client.query(
      `INSERT INTO clinical.referrals (visit_id, person_code, phc_id, level, reasons, raised_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [visitId, personCode, ctx.phcId, referralLevel, JSON.stringify(reasons), v.referral?.createdAt ?? completedAt],
    );
  }

  /* Follow-ups: this visit completes any follow-up booked at an earlier visit, then books the next one */
  const { rows: completedFollowUps } = await client.query<{ id: string }>(
    `UPDATE clinical.follow_ups f
        SET status = 'done', done_visit_id = $2, closed_at = now(), closed_by = $3, updated_at = now()
      WHERE f.person_code = $1
        AND (f.status = 'scheduled' OR (f.id = $4 AND f.status = 'missed'))
        AND EXISTS (SELECT 1 FROM clinical.visits fv WHERE fv.id = f.from_visit_id AND fv.completed_at < $5)
      RETURNING f.id`,
    [personCode, visitId, req.user!.id, v.returning?.followUpId ?? null, completedAt],
  );

  let followUpId: string | null = null;
  if (v.followUp) {
    // Only one follow-up is open per person: a newer booking replaces any other.
    await client.query(
      `UPDATE clinical.follow_ups
          SET status = 'cancelled', closed_at = now(), closed_by = $2, close_note = 'Replaced by a newer follow-up', updated_at = now()
        WHERE person_code = $1 AND status = 'scheduled'`,
      [personCode, req.user!.id],
    );
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO clinical.follow_ups (local_id, person_code, phc_id, from_visit_id, due_on, reason, note, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [v.followUp.localId, personCode, ctx.phcId, visitId, v.followUp.dueOn, v.followUp.reason, v.followUp.note || null, req.user!.id],
    );
    followUpId = rows[0].id;
  }

  /* Governance store: one row per consent answer */
  for (const purpose of PURPOSES) {
    const answer = v.consents[purpose];
    if (!answer) continue;
    await client.query(
      `INSERT INTO governance.consents
         (person_code, visit_id, purpose, answer, consent_version_id, language, method, answered_at, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        personCode,
        visitId,
        purpose,
        answer.answer,
        answer.consentVersionId,
        answer.language,
        purpose === 'care' ? (v.consentMethod ?? null) : null,
        answer.at,
        req.user!.id,
      ],
    );
  }

  /* Receipt code: keep the phone's code unless it is already taken */
  let receiptCode = v.receiptCode ?? generateReceiptCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const inserted = await client.query(
      'INSERT INTO governance.receipt_codes (code, person_code, visit_id) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING',
      [receiptCode, personCode, visitId],
    );
    if (inserted.rowCount) break;
    receiptCode = generateReceiptCode();
  }

  /* SMS receipt, queued until an SMS provider is connected */
  if (p.phone && v.receiptSms === 'queued') {
    const body =
      `OurData+ receipt ${receiptCode}. Your choices: screening and care YES, ` +
      `insurance ${yesNo(v.consents.kadchma)}, community planning ${yesNo(v.consents.planning)}, ` +
      `research ${yesNo(v.consents.research)}, AI ${yesNo(v.consents.ai)}. ` +
      'To change a choice, ask your health worker and show this code.';
    await client.query(
      `INSERT INTO core.sms_outbox (phone_enc, body_enc, purpose) VALUES ($1, $2, 'consent_receipt')`,
      [encryptText(p.phone), encryptText(body)],
    );
  }

  await audit(
    req,
    {
      action: 'visit.synced',
      entityType: 'visit',
      entityId: visitId,
      details: {
        localId: v.localId,
        personCode,
        referral: referralLevel,
        returning: v.returning?.followUpId ?? null,
        followUpsCompleted: completedFollowUps.map((f) => f.id),
        followUpBooked: followUpId,
      },
    },
    client,
  );

  return 'accepted';
}