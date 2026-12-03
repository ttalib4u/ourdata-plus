import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import { generateTemporaryPassword, hashPassword } from '../../lib/passwords.js';
import { ROLES, USER_ADMIN_ROLES, type Role } from '../../lib/roles.js';
import { PHC_ROLES, toPublicUser, USER_SELECT, type UserRow } from '../../lib/users.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const usersRouter = Router();

usersRouter.use(requireAuth(), requireRole(...USER_ADMIN_ROLES));

const roleList = z.array(z.enum(ROLES)).min(1, 'Choose at least one role');

const createSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(20).nullish(),
  roles: roleList,
  phcId: z.string().uuid().nullish(),
});

const updateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(20).nullish(),
  roles: roleList.optional(),
  phcId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional(),
});

const idSchema = z.string().uuid();

function assertCanGrant(actorRoles: Role[], roles: Role[]) {
  if (roles.includes('system_admin') && !actorRoles.includes('system_admin')) {
    throw new HttpError(403, 'forbidden', 'Only a system administrator can grant that role');
  }
}

async function loadUser(id: string): Promise<UserRow> {
  const { rows } = await pool.query<UserRow>(`${USER_SELECT} WHERE u.id = $1 GROUP BY u.id`, [id]);
  const user = rows[0];
  if (!user) throw new HttpError(404, 'not_found', 'User not found');
  return user;
}

/**
 * Health workers must have exactly one active PHC. Facility heads may have one.
 * Anyone else is never linked to a PHC. Returns the PHC id to store.
 */
async function resolvePhc(roles: Role[], phcId: string | null | undefined, previousPhcId: string | null) {
  const needsPhc = roles.includes('health_worker');
  const mayHavePhc = roles.some((r) => PHC_ROLES.includes(r));

  if (!mayHavePhc) return null;

  const chosen = phcId === undefined ? previousPhcId : phcId;
  if (!chosen) {
    if (needsPhc) throw new HttpError(400, 'phc_required', 'Choose the PHC this health worker is assigned to');
    return null;
  }

  if (chosen !== previousPhcId) {
    const { rows } = await pool.query<{ is_active: boolean }>(
      `SELECT is_active FROM core.locations WHERE id = $1 AND level = 'phc'`,
      [chosen],
    );
    if (!rows[0]) throw new HttpError(400, 'invalid_phc', 'That PHC was not found');
    if (!rows[0].is_active) throw new HttpError(400, 'inactive_phc', 'That PHC is deactivated. Choose an active one.');
  }
  return chosen;
}

usersRouter.get('/', async (_req: Request, res: Response) => {
  const { rows } = await pool.query<UserRow>(`${USER_SELECT} GROUP BY u.id ORDER BY u.full_name`);
  res.json({ users: rows.map(toPublicUser) });
});

usersRouter.post('/', async (req: Request, res: Response) => {
  const input = createSchema.parse(req.body);
  assertCanGrant(req.user!.roles, input.roles);
  const phcId = await resolvePhc(input.roles, input.phcId, null);

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const id = await withTransaction(async (client) => {
    let userId: string;
    try {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO core.users (email, full_name, phone, password_hash, phc_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [input.email, input.fullName, input.phone ?? null, passwordHash, phcId],
      );
      userId = inserted.rows[0].id;
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new HttpError(409, 'email_taken', 'A user with this email already exists');
      }
      throw err;
    }

    for (const role of input.roles) {
      await client.query('INSERT INTO core.user_roles (user_id, role) VALUES ($1, $2)', [userId, role]);
    }

    await audit(
      req,
      {
        action: 'user.created',
        entityType: 'user',
        entityId: userId,
        details: { email: input.email, roles: input.roles, phcId },
      },
      client,
    );
    return userId;
  });

  res.status(201).json({ user: toPublicUser(await loadUser(id)), temporaryPassword });
});

usersRouter.patch('/:id', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const input = updateSchema.parse(req.body);
  const actor = req.user!;

  if (id === actor.id && input.isActive === false) {
    throw new HttpError(400, 'cannot_deactivate_self', 'You cannot deactivate your own account');
  }
  if (id === actor.id && input.roles && !input.roles.some((r) => USER_ADMIN_ROLES.includes(r))) {
    throw new HttpError(400, 'cannot_remove_own_admin', 'You cannot remove your own administrator role');
  }

  const before = await loadUser(id);
  if (before.roles.includes('system_admin') && !actor.roles.includes('system_admin')) {
    throw new HttpError(403, 'forbidden', 'Only a system administrator can change this user');
  }
  if (input.roles) assertCanGrant(actor.roles, input.roles);

  const finalRoles = input.roles ?? before.roles;
  const phcChanging = input.roles !== undefined || input.phcId !== undefined;
  const phcId = phcChanging ? await resolvePhc(finalRoles, input.phcId, before.phc_id) : before.phc_id;

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE core.users
          SET full_name = COALESCE($2, full_name),
              phone = CASE WHEN $3::boolean THEN $4 ELSE phone END,
              is_active = COALESCE($5, is_active),
              phc_id = $6,
              updated_at = now()
        WHERE id = $1`,
      [id, input.fullName ?? null, input.phone !== undefined, input.phone ?? null, input.isActive ?? null, phcId],
    );

    if (input.roles) {
      await client.query('DELETE FROM core.user_roles WHERE user_id = $1', [id]);
      for (const role of input.roles) {
        await client.query('INSERT INTO core.user_roles (user_id, role) VALUES ($1, $2)', [id, role]);
      }
    }

    if (input.isActive === false) {
      await client.query(
        'UPDATE core.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [id],
      );
    }

    await audit(
      req,
      {
        action: 'user.updated',
        entityType: 'user',
        entityId: id,
        details: { changes: input, previousRoles: before.roles, previousPhcId: before.phc_id, phcId },
      },
      client,
    );
  });

  res.json({ user: toPublicUser(await loadUser(id)) });
});

usersRouter.post('/:id/reset-password', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const target = await loadUser(id);
  if (target.roles.includes('system_admin') && !req.user!.roles.includes('system_admin')) {
    throw new HttpError(403, 'forbidden', 'Only a system administrator can reset this password');
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE core.users
          SET password_hash = $2, must_change_password = true,
              failed_login_attempts = 0, locked_until = NULL, updated_at = now()
        WHERE id = $1`,
      [id, passwordHash],
    );
    await client.query(
      'UPDATE core.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [id],
    );
    await audit(req, { action: 'user.password_reset', entityType: 'user', entityId: id }, client);
  });

  res.json({ temporaryPassword });
});