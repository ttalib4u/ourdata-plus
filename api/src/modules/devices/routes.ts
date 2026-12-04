import { randomBytes } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { decryptText, encryptText } from '../../lib/encryption.js';
import { HttpError } from '../../lib/errors.js';
import { USER_ADMIN_ROLES } from '../../lib/roles.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const devicesRouter = Router();

interface DeviceRow {
  id: string;
  user_id: string;
  label: string;
  user_agent: string | null;
  recovery_secret_enc: string;
  registered_at: Date;
  last_seen_at: Date | null;
  revoked_at: Date | null;
  revoke_reason: string | null;
  revoked_by_name: string | null;
}

function toDevice(r: DeviceRow) {
  return {
    id: r.id,
    userId: r.user_id,
    label: r.label,
    userAgent: r.user_agent,
    registeredAt: r.registered_at,
    lastSeenAt: r.last_seen_at,
    revokedAt: r.revoked_at,
    revokeReason: r.revoke_reason,
    revokedBy: r.revoked_by_name,
  };
}

const DEVICE_SELECT = `
  SELECT d.*, rb.full_name AS revoked_by_name
    FROM core.devices d
    LEFT JOIN core.users rb ON rb.id = d.revoked_by`;

const idSchema = z.string().uuid();

async function loadOwnDevice(req: Request): Promise<DeviceRow> {
  const id = idSchema.parse(req.params.id);
  const { rows } = await pool.query<DeviceRow>(`${DEVICE_SELECT} WHERE d.id = $1`, [id]);
  const device = rows[0];
  // Someone else's device is reported as not found, so device IDs reveal nothing.
  if (!device || device.user_id !== req.user!.id) throw new HttpError(404, 'not_found', 'Device not found');
  return device;
}

const registerSchema = z.object({
  label: z.string().trim().min(2).max(80),
  userAgent: z.string().trim().max(300).optional(),
});

// A health worker registers the phone they will use
devicesRouter.post('/register', requireAuth(), requireRole('health_worker'), async (req: Request, res: Response) => {
  const input = registerSchema.parse(req.body);

  const { rows } = await pool.query<{ phc_id: string | null }>('SELECT phc_id FROM core.users WHERE id = $1', [
    req.user!.id,
  ]);
  if (!rows[0]?.phc_id) {
    throw new HttpError(409, 'no_phc', 'Ask an administrator to assign you to a PHC before setting up a phone');
  }

  const recoverySecret = randomBytes(32).toString('base64url');
  const { rows: created } = await pool.query<{ id: string }>(
    `INSERT INTO core.devices (user_id, label, user_agent, recovery_secret_enc, last_seen_at)
     VALUES ($1, $2, $3, $4, now()) RETURNING id`,
    [req.user!.id, input.label, input.userAgent ?? null, encryptText(recoverySecret)],
  );
  const deviceId = created[0].id;

  await audit(req, { action: 'device.registered', entityType: 'device', entityId: deviceId, details: { label: input.label } });
  res.status(201).json({ deviceId, recoverySecret });
});

// Public: lets a phone learn it was revoked even when its session has expired.
// Unknown devices count as revoked, so a deleted device also erases itself.
devicesRouter.get('/:id/revocation', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const { rows } = await pool.query<{ revoked_at: Date | null }>('SELECT revoked_at FROM core.devices WHERE id = $1', [
    id,
  ]);
  res.json({ revoked: !rows[0] || !!rows[0].revoked_at });
});

// The app checks this whenever it is online; a revoked phone erases its data
devicesRouter.get('/:id/status', requireAuth({ allowPasswordChange: true }), async (req: Request, res: Response) => {
  const device = await loadOwnDevice(req);
  if (!device.revoked_at) {
    await pool.query('UPDATE core.devices SET last_seen_at = now() WHERE id = $1', [device.id]);
  }
  res.json({ revoked: !!device.revoked_at });
});

// After 5 wrong PINs, or a forgotten PIN: the health worker signs in with their password, then asks for this
devicesRouter.post('/:id/recovery', requireAuth(), async (req: Request, res: Response) => {
  const device = await loadOwnDevice(req);
  if (device.revoked_at) throw new HttpError(410, 'device_revoked', 'This phone has been revoked');

  await audit(req, { action: 'device.recovery_used', entityType: 'device', entityId: device.id });
  res.json({ recoverySecret: decryptText(device.recovery_secret_enc) });
});

// Administrators: list a user's phones
devicesRouter.get('/', requireAuth(), requireRole(...USER_ADMIN_ROLES), async (req: Request, res: Response) => {
  const userId = idSchema.parse(req.query.userId);
  const { rows } = await pool.query<DeviceRow>(`${DEVICE_SELECT} WHERE d.user_id = $1 ORDER BY d.registered_at DESC`, [
    userId,
  ]);
  res.json({ devices: rows.map(toDevice) });
});

const revokeSchema = z.object({ reason: z.string().trim().max(300).optional() });

// Administrators: revoke a lost or replaced phone
devicesRouter.post('/:id/revoke', requireAuth(), requireRole(...USER_ADMIN_ROLES), async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const { reason } = revokeSchema.parse(req.body ?? {});

  const { rowCount } = await pool.query(
    `UPDATE core.devices
        SET revoked_at = now(), revoked_by = $2, revoke_reason = $3
      WHERE id = $1 AND revoked_at IS NULL`,
    [id, req.user!.id, reason ?? null],
  );
  if (!rowCount) throw new HttpError(404, 'not_found', 'Device not found or already revoked');

  await audit(req, { action: 'device.revoked', entityType: 'device', entityId: id, details: { reason: reason ?? null } });
  res.json({ revoked: true });
});