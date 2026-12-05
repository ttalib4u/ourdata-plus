import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool } from '../../db.js';
import { HttpError } from '../../lib/errors.js';
import type { Role } from '../../lib/roles.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const reportsRouter = Router();

const ALL_PHC_ROLES: Role[] = ['system_admin', 'host_admin', 'clinical_supervisor'];

reportsRouter.use(requireAuth(), requireRole(...ALL_PHC_ROLES, 'facility_head'));

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-05');

const activitySchema = z
  .object({
    from: dateString,
    to: dateString,
    phcId: z.string().uuid().optional(),
    basis: z.enum(['visit', 'upload']).default('visit'),
  })
  .refine((v) => v.from <= v.to, { message: 'The start date must be on or before the end date', path: ['from'] })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 366, {
    message: 'Choose a range of one year or less',
    path: ['to'],
  });

interface ActivityRow {
  id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  phc_name: string | null;
  visits: number;
  screenings: number;
  urgent: number;
  high: number;
  last_upload_at: Date | null;
}

// Counts per health worker for a date range. Counts only, no personal data about participants.
reportsRouter.get('/worker-activity', async (req: Request, res: Response) => {
  const input = activitySchema.parse(req.query);

  let phcId = input.phcId ?? null;
  const seesAll = req.user!.roles.some((r) => ALL_PHC_ROLES.includes(r));
  if (!seesAll) {
    // Facility heads only see their own PHC
    const { rows } = await pool.query<{ phc_id: string | null }>('SELECT phc_id FROM core.users WHERE id = $1', [
      req.user!.id,
    ]);
    phcId = rows[0]?.phc_id ?? null;
    if (!phcId) throw new HttpError(403, 'no_phc', 'You are not linked to a PHC, so there is no activity to show');
  }

  const column = input.basis === 'upload' ? 'synced_at' : 'completed_at';

  const { rows } = await pool.query<ActivityRow>(
    `WITH period_visits AS (
       SELECT v.id, v.worker_id
         FROM clinical.visits v
        WHERE v.${column} >= ($1::date::timestamp AT TIME ZONE 'Africa/Lagos')
          AND v.${column} < (($2::date + 1)::timestamp AT TIME ZONE 'Africa/Lagos')
          AND ($3::uuid IS NULL OR v.phc_id = $3::uuid)
     ),
     workers AS (
       SELECT u.id, u.full_name, u.email, u.is_active, loc.name AS phc_name
         FROM core.users u
         JOIN core.user_roles ur ON ur.user_id = u.id AND ur.role = 'health_worker'
         LEFT JOIN core.locations loc ON loc.id = u.phc_id
        WHERE $3::uuid IS NULL OR u.phc_id = $3::uuid OR u.id IN (SELECT worker_id FROM period_visits)
     )
     SELECT w.id, w.full_name, w.email, w.is_active, w.phc_name,
            (SELECT count(*)::int FROM period_visits pv WHERE pv.worker_id = w.id) AS visits,
            (SELECT count(*)::int FROM clinical.screenings s
               JOIN period_visits pv ON pv.id = s.visit_id WHERE pv.worker_id = w.id) AS screenings,
            (SELECT count(*)::int FROM clinical.referrals r
               JOIN period_visits pv ON pv.id = r.visit_id WHERE pv.worker_id = w.id AND r.level = 'urgent') AS urgent,
            (SELECT count(*)::int FROM clinical.referrals r
               JOIN period_visits pv ON pv.id = r.visit_id WHERE pv.worker_id = w.id AND r.level = 'high') AS high,
            (SELECT max(v.synced_at) FROM clinical.visits v WHERE v.worker_id = w.id) AS last_upload_at
       FROM workers w
      ORDER BY visits DESC, w.full_name`,
    [input.from, input.to, phcId],
  );

  const workers = rows.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    email: r.email,
    isActive: r.is_active,
    phcName: r.phc_name,
    visits: r.visits,
    screenings: r.screenings,
    urgent: r.urgent,
    high: r.high,
    lastUploadAt: r.last_upload_at,
  }));

  const totals = workers.reduce(
    (sum, w) => ({
      visits: sum.visits + w.visits,
      screenings: sum.screenings + w.screenings,
      urgent: sum.urgent + w.urgent,
      high: sum.high + w.high,
      activeWorkers: sum.activeWorkers + (w.visits > 0 ? 1 : 0),
    }),
    { visits: 0, screenings: 0, urgent: 0, high: 0, activeWorkers: 0 },
  );

  res.json({ from: input.from, to: input.to, basis: input.basis, phcId, totals, workers });
});