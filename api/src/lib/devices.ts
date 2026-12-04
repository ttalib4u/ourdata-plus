import type { Request } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { HttpError } from './errors.js';

/**
 * Every request from the health worker app carries its device ID in the X-Device-Id header.
 * The phone must belong to the signed-in user and must not be revoked.
 */
export async function requireActiveDevice(req: Request): Promise<string> {
  const parsed = z.string().uuid().safeParse(req.header('x-device-id'));
  if (!parsed.success) {
    throw new HttpError(400, 'device_required', 'This request must come from a registered phone');
  }

  const { rows } = await pool.query<{ user_id: string; revoked_at: Date | null }>(
    'SELECT user_id, revoked_at FROM core.devices WHERE id = $1',
    [parsed.data],
  );
  const device = rows[0];
  if (!device || device.user_id !== req.user!.id) {
    throw new HttpError(403, 'unknown_device', 'This phone is not registered to your account');
  }
  if (device.revoked_at) throw new HttpError(410, 'device_revoked', 'This phone has been revoked');

  await pool.query('UPDATE core.devices SET last_seen_at = now() WHERE id = $1', [parsed.data]);
  return parsed.data;
}