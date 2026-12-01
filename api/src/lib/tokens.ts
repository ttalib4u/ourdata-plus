import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config.js';
import type { Role } from './roles.js';

export interface AccessPayload {
  sub: string;
  roles: Role[];
}

const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_MS = 12 * 60 * 60 * 1000;

export function signAccessToken(payload: AccessPayload): string {
  return jwt.sign(payload, config.JWT_SECRET, { algorithm: 'HS256', expiresIn: ACCESS_TTL_SECONDS });
}

export function verifyAccessToken(token: string): AccessPayload {
  const decoded = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] });
  if (typeof decoded === 'string' || typeof decoded.sub !== 'string') {
    throw new Error('Invalid token payload');
  }
  return { sub: decoded.sub, roles: (decoded.roles ?? []) as Role[] };
}

export function newRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}