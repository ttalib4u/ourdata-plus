/*
 * Follow-ups for the health worker app: the people due back at the worker's PHC, with the details needed to
 * pre-fill their follow-up visit. Phone numbers are not included; each one is shown only when the worker asks,
 * and that is logged.
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { requireActiveDevice } from '../../lib/devices.js';
import { decryptText } from '../../lib/encryption.js';
import { HttpError } from '../../lib/errors.js';
import { MISSED_KEPT_DAYS, PHONE_WINDOW_DAYS, TODAY_SQL, type FollowUpReason } from '../../lib/followUps.js';
import { loadToolLabels } from '../../lib/screening/labels.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const syncFollowUpsRouter = Router();

syncFollowUpsRouter.use(requireAuth(), requireRole('health_worker'));

async function workerPhc(userId: string): Promise<string> {
  const { rows } = await pool.query<{ phc_id: string | null }>('SELECT phc_id FROM core.users WHERE id = $1', [userId]);
  const phcId = rows[0]?.phc_id;
  if (!phcId) throw new HttpError(409, 'no_phc', 'You are not assigned to a PHC. Ask an administrator.');
  return phcId;
}

const dec = (value: string | null) => (value ? decryptText(value) : '');

interface Row {
  id: string;
  status: 'scheduled' | 'missed';
  due_on: string;
  reason: FollowUpReason;
  note: string | null;
  person_code: string;
  first_name_enc: string;
  middle_name_enc: string | null;
  last_name_enc: string;
  sex: 'female' | 'male';
  date_of_birth: string;
  dob_estimated: boolean;
  community: string | null;
  has_phone: boolean;
  receipt_code: string | null;
  last_visit_at: Date;
  referral_level: 'urgent' | 'high' | null;
  screenings: Array<{ versionId: string; score: number; maxScore: number; bandId: string | null }>;
}

syncFollowUpsRouter.get('/follow-ups', async (req: Request, res: Response) => {
  await requireActiveDevice(req);
  const phcId = await workerPhc(req.user!.id);

  const { rows } = await pool.query<Row>(
    `SELECT f.id, f.status, to_char(f.due_on, 'YYYY-MM-DD') AS due_on, f.reason, f.note, f.person_code,
            p.first_name_enc, p.middle_name_enc, p.last_name_enc, p.sex,
            to_char(p.date_of_birth, 'YYYY-MM-DD') AS date_of_birth, p.dob_estimated, p.community,
            p.phone_enc IS NOT NULL AS has_phone,
            rc.code AS receipt_code, v.completed_at AS last_visit_at, r.level AS referral_level,
            COALESCE(
              (SELECT json_agg(json_build_object('versionId', s.tool_version_id, 'score', s.score,
                        'maxScore', s.max_score, 'bandId', s.band_id) ORDER BY s.completed_at)
                 FROM clinical.screenings s WHERE s.visit_id = f.from_visit_id),
              '[]'::json) AS screenings
       FROM clinical.follow_ups f
       JOIN identity.persons p ON p.code = f.person_code
       JOIN clinical.visits v ON v.id = f.from_visit_id
       LEFT JOIN governance.receipt_codes rc ON rc.visit_id = f.from_visit_id
       LEFT JOIN clinical.referrals r ON r.visit_id = f.from_visit_id
      WHERE f.phc_id = $1
        AND ((f.status = 'scheduled' AND f.due_on <= ${TODAY_SQL} + $2::int)
          OR (f.status = 'missed' AND f.closed_at > now() - make_interval(days => $3::int)))
      ORDER BY f.status DESC, f.due_on, f.created_at
      LIMIT 200`,
    [phcId, PHONE_WINDOW_DAYS, MISSED_KEPT_DAYS],
  );

  const labels = await loadToolLabels(rows.flatMap((r) => r.screenings.map((s) => s.versionId)));
  const followUps = rows.map((r) => ({
    id: r.id,
    status: r.status,
    dueOn: r.due_on,
    reason: r.reason,
    note: r.note,
    personCode: r.person_code,
    receiptCode: r.receipt_code,
    person: {
      firstName: dec(r.first_name_enc),
      middleName: dec(r.middle_name_enc),
      lastName: dec(r.last_name_enc),
      sex: r.sex,
      dateOfBirth: r.date_of_birth,
      dobEstimated: r.dob_estimated,
      community: r.community ?? '',
    },
    hasPhone: r.has_phone,
    lastVisitAt: r.last_visit_at,
    referralLevel: r.referral_level,
    lastResults: r.screenings.map((s) => {
      const tool = labels.get(s.versionId);
      return {
        toolName: tool?.name ?? '',
        score: s.score,
        maxScore: s.maxScore,
        bandLabel: (s.bandId && tool?.bands.get(s.bandId)) || null,
      };
    }),
  }));

  await audit(req, {
    action: 'follow_ups.downloaded',
    entityType: 'location',
    entityId: phcId,
    details: { count: followUps.length },
  });

  res.json({ generatedAt: new Date().toISOString(), windowDays: PHONE_WINDOW_DAYS, followUps });
});

/* The phone number, only when the worker taps to call. Every view is logged. */
syncFollowUpsRouter.post('/follow-ups/:id/phone', async (req: Request, res: Response) => {
  await requireActiveDevice(req);
  const id = z.string().uuid('Not a valid follow-up').parse(req.params.id);
  const phcId = await workerPhc(req.user!.id);

  const { rows } = await pool.query<{ person_code: string; phc_id: string; phone_enc: string | null }>(
    `SELECT f.person_code, f.phc_id, p.phone_enc
       FROM clinical.follow_ups f JOIN identity.persons p ON p.code = f.person_code
      WHERE f.id = $1 AND f.status IN ('scheduled', 'missed')`,
    [id],
  );
  const found = rows[0];
  if (!found || found.phc_id !== phcId) throw new HttpError(404, 'not_found', 'This follow-up is no longer open at your PHC');
  if (!found.phone_enc) throw new HttpError(404, 'no_phone', 'No phone number was recorded for this person');

  await audit(req, {
    action: 'follow_up.phone_revealed',
    entityType: 'follow_up',
    entityId: id,
    details: { personCode: found.person_code },
  });

  res.json({ phone: decryptText(found.phone_enc) });
});