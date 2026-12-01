import type { NextFunction, Request, Response } from 'express';
import { pool } from '../db.js';
import { HttpError } from '../lib/errors.js';
import type { Role } from '../lib/roles.js';
import { verifyAccessToken, type AccessPayload } from '../lib/tokens.js';

export function requireAuth(options: { allowPasswordChange?: boolean } = {}) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'unauthenticated', 'Please sign in');

    let payload: AccessPayload;
    try {
      payload = verifyAccessToken(header.slice(7));
    } catch {
      throw new HttpError(401, 'invalid_token', 'Your session has expired');
    }

    const { rows } = await pool.query<{ is_active: boolean; must_change_password: boolean; roles: Role[] }>(
      `SELECT u.is_active, u.must_change_password,
              COALESCE(array_agg(r.role) FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
         FROM core.users u
         LEFT JOIN core.user_roles r ON r.user_id = u.id
        WHERE u.id = $1
        GROUP BY u.id`,
      [payload.sub],
    );
    const row = rows[0];
    if (!row || !row.is_active) throw new HttpError(401, 'account_inactive', 'This account is not active');
    if (row.must_change_password && !options.allowPasswordChange) {
      throw new HttpError(403, 'password_change_required', 'Please change your password first');
    }

    req.user = { id: payload.sub, roles: row.roles, mustChangePassword: row.must_change_password };
    next();
  };
}

export function requireRole(...allowed: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) throw new HttpError(401, 'unauthenticated', 'Please sign in');
    if (!req.user.roles.some((r) => allowed.includes(r))) {
      throw new HttpError(403, 'forbidden', 'Your role does not allow this');
    }
    next();
  };
}