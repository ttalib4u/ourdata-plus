import { Router, type Request, type Response } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import {
  ACCESS_ADMIN_ROLES,
  ACCESS_VIEW_ROLES,
  addMonths,
  buildCountTables,
  effectiveStatus,
  logAccess,
  type GrantScope,
  type StoredGrantStatus,
} from '../../lib/access.js';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const accessRouter = Router();

accessRouter.use(requireAuth(), requireRole(...ACCESS_VIEW_ROLES));

const idSchema = z.string().uuid('Not a valid access grant');

function currentUser(req: Request) {
  const user = req.user;
  if (!user) throw new HttpError(401, 'unauthenticated', 'Sign in again');
  return { id: user.id, roles: user.roles as readonly string[] };
}

const isAdmin = (roles: readonly string[]) => ACCESS_ADMIN_ROLES.some((r) => roles.includes(r));

interface GrantRow {
  id: string;
  request_id: string;
  reference: string;
  title: string;
  org_name: string;
  contact_name: string;
  contact_email: string;
  status: StoredGrantStatus;
  access_type: string;
  purpose: string;
  scope: GrantScope;
  conditions: string | null;
  duration_months: number;
  agreement: { signedOn: string; signedBy: string; reference: string; recordedBy: string } | null;
  starts_at: Date | null;
  ends_at: Date | null;
  ended_reason: string | null;
  created_at: Date;
  uses: string;
}

const GRANT_SELECT = `
  SELECT g.id, g.request_id, r.reference, r.title, r.org_name, r.contact_name, r.contact_email,
         g.status, g.access_type, g.purpose, g.scope, g.conditions, g.duration_months, g.agreement,
         g.starts_at, g.ends_at, g.ended_reason, g.created_at,
         (SELECT count(*) FROM governance.access_log a WHERE a.grant_id = g.id AND a.actor_label = 'requester') AS uses
    FROM governance.access_grants g
    JOIN governance.data_requests r ON r.id = g.request_id`;

function toGrant(g: GrantRow) {
  return {
    id: g.id,
    requestId: g.request_id,
    reference: g.reference,
    title: g.title,
    orgName: g.org_name,
    contactName: g.contact_name,
    contactEmail: g.contact_email,
    status: effectiveStatus(g.status, g.ends_at),
    accessType: g.access_type,
    purpose: g.purpose,
    scope: g.scope,
    conditions: g.conditions,
    durationMonths: g.duration_months,
    agreement: g.agreement,
    startsAt: g.starts_at,
    endsAt: g.ends_at,
    endedReason: g.ended_reason,
    createdAt: g.created_at,
    uses: Number(g.uses),
  };
}

async function loadGrant(id: string, lock = false, client: typeof pool | PoolClient = pool) {
  const { rows } = await client.query<GrantRow>(`${GRANT_SELECT} WHERE g.id = $1${lock ? ' FOR UPDATE OF g' : ''}`, [id]);
  if (!rows[0]) throw new HttpError(404, 'not_found', 'Access grant not found');
  return rows[0];
}

/* List */
accessRouter.get('/', async (_req: Request, res: Response) => {
  const { rows } = await pool.query<GrantRow>(`${GRANT_SELECT} ORDER BY g.created_at DESC LIMIT 200`);
  res.json({ grants: rows.map(toGrant) });
});

/* Detail with the full access log */
accessRouter.get('/:id', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);
  const grant = await loadGrant(id);
  const { rows: log } = await pool.query<{
    id: string;
    action: string;
    actor_label: string;
    actor_name: string | null;
    ip_address: string | null;
    details: Record<string, unknown>;
    created_at: Date;
  }>(
    `SELECT a.id, a.action, a.actor_label, u.full_name AS actor_name, a.ip_address, a.details, a.created_at
       FROM governance.access_log a LEFT JOIN core.users u ON u.id = a.actor_id
      WHERE a.grant_id = $1 ORDER BY a.created_at DESC, a.id DESC`,
    [id],
  );
  const status = effectiveStatus(grant.status, grant.ends_at);
  res.json({
    grant: toGrant(grant),
    log: log.map((l) => ({
      id: l.id,
      action: l.action,
      by: l.actor_name ?? l.actor_label,
      ip: l.ip_address,
      details: l.details,
      at: l.created_at,
    })),
    you: {
      canRecordAgreement: isAdmin(user.roles) && status === 'awaiting_agreement',
      canRevoke: isAdmin(user.roles) && (status === 'awaiting_agreement' || status === 'active'),
      canPreview: grant.access_type === 'aggregate',
    },
  });
});

/* Staff preview of exactly what the requester receives. Logged like any other use. */
accessRouter.get('/:id/tables', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);
  const grant = await loadGrant(id);
  if (grant.access_type !== 'aggregate') throw new HttpError(409, 'wrong_type', 'Only counts-only access has tables');
  const tables = await buildCountTables(pool, grant.purpose, grant.scope);
  await logAccess(pool, req, {
    grantId: id,
    action: 'tables_previewed',
    actorId: user.id,
    actorLabel: 'staff',
    details: { rows: tables.rows.length, suppressedCells: tables.suppressedCells },
  });
  res.json({ tables });
});

/* Record the signed data sharing agreement. Access starts now and ends after the approved number of months. */
const agreementSchema = z.object({
  signedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Give the date it was signed'),
  signedBy: z.string().trim().min(3, 'Who signed for the requester?').max(200),
  reference: z.string().trim().min(2, 'Give the agreement’s reference or file name').max(200),
});

accessRouter.post('/:id/agreement', requireRole(...ACCESS_ADMIN_ROLES), async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);
  const input = agreementSchema.parse(req.body);
  if (input.signedOn > new Date().toISOString().slice(0, 10)) {
    throw new HttpError(400, 'future_date', 'The signing date cannot be in the future');
  }

  const grant = await withTransaction(async (client) => {
    const g = await loadGrant(id, true, client);
    if (g.status !== 'awaiting_agreement') throw new HttpError(409, 'wrong_status', 'This grant is not waiting for an agreement');

    const startsAt = new Date();
    const endsAt = addMonths(startsAt, g.duration_months);
    await client.query(
      `UPDATE governance.access_grants
          SET status = 'active', agreement = $2, starts_at = $3, ends_at = $4, updated_at = now()
        WHERE id = $1`,
      [id, { ...input, recordedBy: user.id }, startsAt, endsAt],
    );
    await logAccess(client, req, {
      grantId: id,
      action: 'access_started',
      actorId: user.id,
      actorLabel: 'staff',
      details: { agreement: input.reference, endsAt },
    });
    await client.query(
      `INSERT INTO governance.request_events (request_id, event, status_to, public_message, actor_id)
       VALUES ($1, 'access_started', NULL, $2, $3)`,
      [
        g.request_id,
        `Your data sharing agreement is recorded. Access is open until ${endsAt.toISOString().slice(0, 10)}. Every use is logged.`,
        user.id,
      ],
    );
    await audit(req, { action: 'access.started', entityType: 'access_grant', entityId: id, actorUserId: user.id }, client);
    return loadGrant(id, false, client);
  });

  res.json({ grant: toGrant(grant) });
});

/* Revoke: for example if a condition is broken */
const revokeSchema = z.object({
  reason: z.string().trim().min(10, 'Explain why, in at least 10 characters. The requester sees this.').max(2000),
});

accessRouter.post('/:id/revoke', requireRole(...ACCESS_ADMIN_ROLES), async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);
  const { reason } = revokeSchema.parse(req.body);

  const grant = await withTransaction(async (client) => {
    const g = await loadGrant(id, true, client);
    const status = effectiveStatus(g.status, g.ends_at);
    if (status !== 'active' && status !== 'awaiting_agreement') {
      throw new HttpError(409, 'wrong_status', 'Only open access can be revoked');
    }
    await client.query(
      `UPDATE governance.access_grants SET status = 'revoked', ended_reason = $2, updated_at = now() WHERE id = $1`,
      [id, reason],
    );
    await logAccess(client, req, { grantId: id, action: 'access_revoked', actorId: user.id, actorLabel: 'staff', details: { reason } });
    await client.query(
      `INSERT INTO governance.request_events (request_id, event, status_to, public_message, actor_id)
       VALUES ($1, 'access_revoked', NULL, $2, $3)`,
      [g.request_id, `Access has been revoked. ${reason}`, user.id],
    );
    await audit(req, { action: 'access.revoked', entityType: 'access_grant', entityId: id, actorUserId: user.id, details: { reason } }, client);
    return loadGrant(id, false, client);
  });

  res.json({ grant: toGrant(grant) });
});