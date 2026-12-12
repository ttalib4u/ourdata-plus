/*
 * Test mode, for the test deployment only (DEMO_MODE=true). Testers pick a demo account, participant or request
 * from a list instead of being sent passwords, card codes and tracking keys.
 *
 * Safeguards: it only ever acts on @demo.ourdata.test accounts, demo people and seeded demo requests, and it
 * switches itself off if anyone has been screened by a real (non-demo) health worker, so a real pilot database
 * can never be opened this way even if DEMO_MODE is set by mistake.
 */
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../../config.js';
import { pool } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { decryptText } from '../../lib/encryption.js';
import { HttpError } from '../../lib/errors.js';
import { toPublicUser, USER_SELECT, type UserRow } from '../../lib/users.js';
import { issueTokens } from '../auth/routes.js';

export const publicDemoRouter = Router();

export const DEMO_DOMAIN = 'demo.ourdata.test';
export const DEMO_PIN = '112233';

let cached: { at: number; on: boolean } | null = null;

/** On only when DEMO_MODE is set and nobody real has been screened. Checked at most once a minute. */
export async function demoEnabled(): Promise<boolean> {
  if (!config.DEMO_MODE) return false;
  if (cached && Date.now() - cached.at < 60_000) return cached.on;
  const { rows } = await pool.query<{ real: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM clinical.visits v JOIN core.users u ON u.id = v.worker_id
                     WHERE u.email NOT LIKE '%@' || $1) AS real`,
    [DEMO_DOMAIN],
  );
  cached = { at: Date.now(), on: !rows[0].real };
  return cached.on;
}

const limit = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  validate: { trustProxy: false },
  message: { error: 'too_many_requests', message: 'Too many tries. Wait a minute and try again.' },
});

/* ---------- What a tester can pick from ---------- */
publicDemoRouter.get('/demo', limit, async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await demoEnabled())) {
    res.json({ enabled: false });
    return;
  }

  const [users, people, requests] = await Promise.all([
    pool.query<UserRow>(
      `${USER_SELECT} WHERE u.email LIKE '%@' || $1 AND u.is_active GROUP BY u.id ORDER BY u.email`,
      [DEMO_DOMAIN],
    ),
    pool.query<{
      card_code: string;
      dob: string;
      first_name_enc: string;
      last_name_enc: string;
      phc: string;
      planning: string | null;
      research: string | null;
      ai: string | null;
    }>(
      `SELECT DISTINCT ON (p.code) rc.code AS card_code, to_char(p.date_of_birth, 'YYYY-MM-DD') AS dob,
              p.first_name_enc, p.last_name_enc, l.name AS phc,
              (SELECT answer FROM governance.current_consents c WHERE c.person_code = p.code AND c.purpose = 'planning') AS planning,
              (SELECT answer FROM governance.current_consents c WHERE c.person_code = p.code AND c.purpose = 'research') AS research,
              (SELECT answer FROM governance.current_consents c WHERE c.person_code = p.code AND c.purpose = 'ai') AS ai
         FROM identity.persons p
         JOIN governance.receipt_codes rc ON rc.person_code = p.code
         JOIN core.locations l ON l.id = p.phc_id
        WHERE EXISTS (SELECT 1 FROM clinical.visits v JOIN core.users u ON u.id = v.worker_id
                       WHERE v.person_code = p.code AND u.email LIKE '%@' || $1)
        ORDER BY p.code, rc.created_at DESC`,
      [DEMO_DOMAIN],
    ),
    pool.query<{ reference: string; tracking_key: string; label: string; title: string; status: string }>(
      `SELECT k.reference, k.tracking_key, k.label, r.title, r.status
         FROM governance.demo_tracking_keys k JOIN governance.data_requests r ON r.reference = k.reference
        ORDER BY r.submitted_at DESC
        LIMIT 30`,
    ),
  ]);

  const staff = users.rows.map((u) => ({ email: u.email, name: u.full_name, roles: u.roles, phc: u.phc_name }));
  const yn = (v: string | null) => (v === 'yes' ? 'yes' : 'no');

  res.json({
    enabled: true,
    pin: DEMO_PIN,
    dashboardUsers: staff.filter((u) => !u.roles.includes('health_worker')),
    healthWorkers: staff.filter((u) => u.roles.includes('health_worker') && u.phc),
    participants: people.rows
      .map((p) => ({
        code: p.card_code,
        dateOfBirth: p.dob,
        name: `${decryptText(p.first_name_enc)} ${decryptText(p.last_name_enc).slice(0, 1)}.`,
        phc: p.phc,
        choices: `planning ${yn(p.planning)}, research ${yn(p.research)}, AI ${yn(p.ai)}`,
      }))
      .sort((a, b) => a.phc.localeCompare(b.phc) || a.name.localeCompare(b.name))
      .slice(0, 60),
    requests: requests.rows.map((r) => ({
      reference: r.reference,
      trackingKey: r.tracking_key,
      title: r.title,
      label: r.label,
      status: r.status,
    })),
  });
});

/* ---------- Sign in as a demo account, without a password ---------- */
publicDemoRouter.post('/demo/login', limit, async (req: Request, res: Response) => {
  if (!(await demoEnabled())) throw new HttpError(404, 'not_found', 'Not found');
  const { email } = z.object({ email: z.string().trim().toLowerCase().email() }).parse(req.body);
  if (!email.endsWith(`@${DEMO_DOMAIN}`)) throw new HttpError(403, 'not_demo', 'Only demo accounts can be used this way');

  const { rows } = await pool.query<UserRow>(`${USER_SELECT} WHERE lower(u.email) = $1 GROUP BY u.id`, [email]);
  const user = rows[0];
  if (!user || !user.is_active) throw new HttpError(404, 'not_found', 'No such demo account');

  await pool.query(
    `UPDATE core.users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now(), must_change_password = false
      WHERE id = $1`,
    [user.id],
  );
  const accessToken = await issueTokens(res, user.id, user.roles);
  await audit(req, { action: 'auth.demo_login', entityType: 'user', entityId: user.id, actorUserId: user.id });
  res.json({ accessToken, user: toPublicUser({ ...user, must_change_password: false }) });
});