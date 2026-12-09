/*
 * Follow-ups in the dashboard: what is due, overdue and coming up at each PHC, and closing, moving or calling
 * about one. Clinical supervisors see every PHC; facility heads see only their own.
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { loadContact } from '../../lib/contacts.js';
import { HttpError } from '../../lib/errors.js';
import { dueDateProblem, FOLLOW_UP_ROLES, lagosDate, TODAY_SQL, type FollowUpReason, type FollowUpStatus } from '../../lib/followUps.js';
import { loadToolLabels } from '../../lib/screening/labels.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const followUpsRouter = Router();

followUpsRouter.use(requireAuth(), requireRole(...FOLLOW_UP_ROLES));

const idSchema = z.string().uuid('Not a valid follow-up');

/** null means every PHC. */
async function phcScope(req: Request): Promise<string | null> {
  if (req.user!.roles.includes('clinical_supervisor')) return null;
  const { rows } = await pool.query<{ phc_id: string | null }>('SELECT phc_id FROM core.users WHERE id = $1', [req.user!.id]);
  const phcId = rows[0]?.phc_id;
  if (!phcId) throw new HttpError(403, 'no_phc', 'You are not linked to a PHC, so there are no follow-ups to show');
  return phcId;
}

/** Load one follow-up in your scope. Outside your PHC is reported as not found. */
async function loadInScope(req: Request, id: string, lock = false, db: { query: typeof pool.query } = pool) {
  const scope = await phcScope(req);
  const { rows } = await db.query<{ id: string; person_code: string; phc_id: string; status: FollowUpStatus; due_on: string }>(
    `SELECT id, person_code, phc_id, status, to_char(due_on, 'YYYY-MM-DD') AS due_on
       FROM clinical.follow_ups WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  const f = rows[0];
  if (!f || (scope && scope !== f.phc_id)) throw new HttpError(404, 'not_found', 'Follow-up not found');
  return f;
}

interface Row {
  id: string;
  person_code: string;
  receipt_code: string | null;
  phc_id: string;
  phc_name: string;
  due_on: string;
  days_late: number;
  reason: FollowUpReason;
  note: string | null;
  status: FollowUpStatus;
  close_note: string | null;
  closed_at: Date | null;
  closed_by_name: string | null;
  booked_by_name: string;
  from_visit_at: Date;
  done_visit_at: Date | null;
  age_years: number;
  sex: 'female' | 'male' | null;
  referral_level: 'urgent' | 'high' | null;
  screenings: Array<{ versionId: string; score: number; maxScore: number; bandId: string | null }>;
}

const VIEWS = {
  due: `f.status = 'scheduled' AND f.due_on <= ${TODAY_SQL}`,
  upcoming: `f.status = 'scheduled' AND f.due_on > ${TODAY_SQL}`,
  closed: `f.status <> 'scheduled' AND f.closed_at > now() - interval '90 days'`,
} as const;

const ORDER = {
  due: 'f.due_on, f.created_at',
  upcoming: 'f.due_on, f.created_at',
  closed: 'f.closed_at DESC',
} as const;

const listSchema = z.object({
  view: z.enum(['due', 'upcoming', 'closed']).catch('due'),
  phcId: z.string().uuid().optional().catch(undefined),
});

followUpsRouter.get('/', async (req: Request, res: Response) => {
  const { view, phcId } = listSchema.parse(req.query);
  const scope = await phcScope(req);
  const phcFilter = scope ?? phcId ?? null;

  const { rows } = await pool.query<Row>(
    `SELECT f.id, f.person_code, rc.code AS receipt_code, f.phc_id, loc.name AS phc_name,
            to_char(f.due_on, 'YYYY-MM-DD') AS due_on, (${TODAY_SQL} - f.due_on)::int AS days_late,
            f.reason, f.note, f.status, f.close_note, f.closed_at, cb.full_name AS closed_by_name,
            bb.full_name AS booked_by_name, fv.completed_at AS from_visit_at, dv.completed_at AS done_visit_at,
            fv.age_years, p.sex, r.level AS referral_level,
            COALESCE(
              (SELECT json_agg(json_build_object('versionId', s.tool_version_id, 'score', s.score,
                        'maxScore', s.max_score, 'bandId', s.band_id) ORDER BY s.completed_at)
                 FROM clinical.screenings s WHERE s.visit_id = f.from_visit_id),
              '[]'::json) AS screenings
       FROM clinical.follow_ups f
       JOIN core.locations loc ON loc.id = f.phc_id
       JOIN clinical.visits fv ON fv.id = f.from_visit_id
       JOIN core.users bb ON bb.id = f.created_by
       LEFT JOIN core.users cb ON cb.id = f.closed_by
       LEFT JOIN clinical.visits dv ON dv.id = f.done_visit_id
       LEFT JOIN identity.persons p ON p.code = f.person_code
       LEFT JOIN governance.receipt_codes rc ON rc.visit_id = f.from_visit_id
       LEFT JOIN clinical.referrals r ON r.visit_id = f.from_visit_id
      WHERE ${VIEWS[view]} AND ($1::uuid IS NULL OR f.phc_id = $1)
      ORDER BY ${ORDER[view]}
      LIMIT 300`,
    [phcFilter],
  );

  const labels = await loadToolLabels(rows.flatMap((r) => r.screenings.map((s) => s.versionId)));
  res.json({
    today: lagosDate(new Date()),
    followUps: rows.map((r) => ({
      id: r.id,
      personCode: r.person_code,
      receiptCode: r.receipt_code,
      phcId: r.phc_id,
      phcName: r.phc_name,
      dueOn: r.due_on,
      daysLate: r.status === 'scheduled' ? Math.max(0, r.days_late) : 0,
      reason: r.reason,
      note: r.note,
      status: r.status,
      closeNote: r.close_note,
      closedAt: r.closed_at,
      closedBy: r.closed_by_name,
      bookedBy: r.booked_by_name,
      fromVisitAt: r.from_visit_at,
      doneVisitAt: r.done_visit_at,
      ageYears: r.age_years,
      sex: r.sex,
      referralLevel: r.referral_level,
      results: r.screenings.map((s) => {
        const tool = labels.get(s.versionId);
        return { toolName: tool?.name ?? '', score: s.score, maxScore: s.maxScore, bandLabel: (s.bandId && tool?.bands.get(s.bandId)) || null };
      }),
    })),
  });
});

followUpsRouter.get('/counts', async (req: Request, res: Response) => {
  const scope = await phcScope(req);
  const { rows } = await pool.query<{ due_today: number; overdue: number; next_7: number }>(
    `SELECT count(*) FILTER (WHERE due_on = ${TODAY_SQL})::int AS due_today,
            count(*) FILTER (WHERE due_on < ${TODAY_SQL})::int AS overdue,
            count(*) FILTER (WHERE due_on > ${TODAY_SQL} AND due_on <= ${TODAY_SQL} + 7)::int AS next_7
       FROM clinical.follow_ups
      WHERE status = 'scheduled' AND ($1::uuid IS NULL OR phc_id = $1)`,
    [scope],
  );
  res.json({ dueToday: rows[0].due_today, overdue: rows[0].overdue, next7Days: rows[0].next_7 });
});

/* Move to another date */
const rescheduleSchema = z.object({
  dueOn: z.string(),
  note: z.string().trim().min(3, 'Say why the date is changing').max(500),
});

followUpsRouter.post('/:id/reschedule', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const input = rescheduleSchema.parse(req.body);
  if (input.dueOn < lagosDate(new Date())) throw new HttpError(400, 'bad_date', 'Choose today or a later date');
  const problem = dueDateProblem(input.dueOn, lagosDate(new Date(Date.now() - 86_400_000)));
  if (problem) throw new HttpError(400, 'bad_date', problem);

  await withTransaction(async (client) => {
    const f = await loadInScope(req, id, true, client);
    if (f.status !== 'scheduled') throw new HttpError(409, 'wrong_status', 'Only a scheduled follow-up can be moved');
    await client.query(`UPDATE clinical.follow_ups SET due_on = $2, updated_at = now() WHERE id = $1`, [id, input.dueOn]);
    await audit(
      req,
      { action: 'follow_up.rescheduled', entityType: 'follow_up', entityId: id, details: { from: f.due_on, to: input.dueOn, note: input.note } },
      client,
    );
  });
  res.json({ ok: true });
});

/* Close without a visit: they missed it, or it is no longer needed */
const closeSchema = z.object({
  status: z.enum(['missed', 'cancelled']),
  note: z.string().trim().min(3, 'Write a short note about what happened').max(500),
});

followUpsRouter.post('/:id/close', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const input = closeSchema.parse(req.body);

  await withTransaction(async (client) => {
    const f = await loadInScope(req, id, true, client);
    if (f.status !== 'scheduled') throw new HttpError(409, 'wrong_status', 'This follow-up is already closed');
    await client.query(
      `UPDATE clinical.follow_ups
          SET status = $2, close_note = $3, closed_at = now(), closed_by = $4, updated_at = now()
        WHERE id = $1`,
      [id, input.status, input.note, req.user!.id],
    );
    await audit(req, { action: `follow_up.${input.status}`, entityType: 'follow_up', entityId: id, details: { note: input.note } }, client);
  });
  res.json({ ok: true });
});

/* Contact details: only with a stated reason, and every view is logged */
const revealSchema = z
  .object({
    reason: z.enum(['follow_up_call', 'home_visit', 'emergency', 'other']),
    note: z.string().trim().max(300).optional(),
  })
  .refine((v) => v.reason !== 'other' || (v.note?.length ?? 0) >= 3, {
    message: 'Explain why you need the contact details',
    path: ['note'],
  });

followUpsRouter.post('/:id/reveal', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const input = revealSchema.parse(req.body);
  const f = await loadInScope(req, id);
  const contact = await loadContact(f.person_code);
  if (!contact) throw new HttpError(404, 'not_found', 'The person’s details were not found');

  await audit(req, {
    action: 'follow_up.contact_revealed',
    entityType: 'follow_up',
    entityId: id,
    details: { reason: input.reason, note: input.note ?? null, personCode: f.person_code },
  });
  res.json({ contact });
});