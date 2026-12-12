import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { config } from '../../config.js';
import { pool } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import { hashPassword, verifyPassword } from '../../lib/passwords.js';
import type { Role } from '../../lib/roles.js';
import { hashToken, newRefreshToken, REFRESH_TTL_MS, signAccessToken } from '../../lib/tokens.js';
import { toPublicUser, USER_SELECT, type UserRow } from '../../lib/users.js';
import { requireAuth } from '../../middleware/auth.js';

export const authRouter = Router();

const COOKIE_NAME = 'odp_refresh';
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

function setRefreshCookie(res: Response, token: string) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: REFRESH_TTL_MS,
  });
}

function clearRefreshCookie(res: Response) {
  res.clearCookie(COOKIE_NAME, { path: '/api/auth' });
}

export async function issueTokens(res: Response, userId: string, roles: Role[]): Promise<string> {
  const refresh = newRefreshToken();
  await pool.query(
    `INSERT INTO core.refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [userId, hashToken(refresh), REFRESH_TTL_MS / 1000],
  );
  setRefreshCookie(res, refresh);
  return signAccessToken({ sub: userId, roles });
}

async function findUserById(id: string): Promise<UserRow | undefined> {
  const { rows } = await pool.query<UserRow>(`${USER_SELECT} WHERE u.id = $1 GROUP BY u.id`, [id]);
  return rows[0];
}

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

authRouter.post('/login', async (req: Request, res: Response) => {
  const { email, password } = loginSchema.parse(req.body);

  const { rows } = await pool.query<UserRow>(
    `${USER_SELECT} WHERE lower(u.email) = lower($1) GROUP BY u.id`,
    [email],
  );
  const user = rows[0];

  const fail = async (reason: string): Promise<never> => {
    await audit(req, {
      action: 'auth.login_failed',
      entityType: 'user',
      entityId: user?.id,
      actorUserId: user?.id ?? null,
      details: { email, reason },
    });
    throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect');
  };

  if (!user || !user.is_active) return fail('unknown_or_inactive');

  if (user.locked_until && user.locked_until > new Date()) {
    throw new HttpError(423, 'account_locked', 'Too many failed attempts. Try again in 15 minutes.');
  }

  const valid = await verifyPassword(user.password_hash, password);
  if (!valid) {
    await pool.query(
      `UPDATE core.users
          SET failed_login_attempts = failed_login_attempts + 1,
              locked_until = CASE WHEN failed_login_attempts + 1 >= $2
                                  THEN now() + make_interval(mins => $3)
                                  ELSE NULL END
        WHERE id = $1`,
      [user.id, MAX_FAILED_ATTEMPTS, LOCK_MINUTES],
    );
    return fail('wrong_password');
  }

  await pool.query(
    `UPDATE core.users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now() WHERE id = $1`,
    [user.id],
  );

  const accessToken = await issueTokens(res, user.id, user.roles);
  await audit(req, { action: 'auth.login', entityType: 'user', entityId: user.id, actorUserId: user.id });
  res.json({ accessToken, user: toPublicUser(user) });
});

authRouter.post('/refresh', async (req: Request, res: Response) => {
  const token: string | undefined = req.cookies?.[COOKIE_NAME];
  if (!token) throw new HttpError(401, 'no_session', 'Please sign in');

  const { rows } = await pool.query<{ user_id: string }>(
    `UPDATE core.refresh_tokens
        SET revoked_at = now()
      WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
      RETURNING user_id`,
    [hashToken(token)],
  );
  const session = rows[0];
  if (!session) {
    clearRefreshCookie(res);
    throw new HttpError(401, 'invalid_session', 'Please sign in again');
  }

  const user = await findUserById(session.user_id);
  if (!user || !user.is_active) {
    clearRefreshCookie(res);
    throw new HttpError(401, 'account_inactive', 'This account is not active');
  }

  const accessToken = await issueTokens(res, user.id, user.roles);
  res.json({ accessToken, user: toPublicUser(user) });
});

authRouter.post('/logout', async (req: Request, res: Response) => {
  const token: string | undefined = req.cookies?.[COOKIE_NAME];
  if (token) {
    await pool.query(
      `UPDATE core.refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`,
      [hashToken(token)],
    );
  }
  clearRefreshCookie(res);
  res.status(204).end();
});

authRouter.get('/me', requireAuth({ allowPasswordChange: true }), async (req: Request, res: Response) => {
  const user = await findUserById(req.user!.id);
  if (!user) throw new HttpError(404, 'not_found', 'User not found');
  res.json({ user: toPublicUser(user) });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(12, 'Use at least 12 characters').max(200),
});

authRouter.post(
  '/change-password',
  requireAuth({ allowPasswordChange: true }),
  async (req: Request, res: Response) => {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    if (currentPassword === newPassword) {
      throw new HttpError(400, 'same_password', 'Choose a password different from the current one');
    }

    const userId = req.user!.id;
    const { rows } = await pool.query<{ password_hash: string }>(
      'SELECT password_hash FROM core.users WHERE id = $1',
      [userId],
    );
    const current = rows[0];
    if (!current || !(await verifyPassword(current.password_hash, currentPassword))) {
      throw new HttpError(400, 'wrong_password', 'Current password is incorrect');
    }

    await pool.query(
      `UPDATE core.users SET password_hash = $2, must_change_password = false, updated_at = now() WHERE id = $1`,
      [userId, await hashPassword(newPassword)],
    );
    await pool.query(
      `UPDATE core.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
    await audit(req, { action: 'auth.password_changed', entityType: 'user', entityId: userId });

    const user = await findUserById(userId);
    if (!user) throw new HttpError(404, 'not_found', 'User not found');
    const accessToken = await issueTokens(res, user.id, user.roles);
    res.json({ accessToken, user: toPublicUser(user) });
  },
);