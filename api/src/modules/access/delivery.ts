/* Staff side of delivery: checked outputs for "Analysis run for you", and extract previews. */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { ACCESS_ADMIN_ROLES, ACCESS_VIEW_ROLES, effectiveStatus, logAccess, type GrantScope, type StoredGrantStatus } from '../../lib/access.js';
import { audit } from '../../lib/audit.js';
import { buildExtract, MAX_OUTPUT_CHARS } from '../../lib/delivery.js';
import { HttpError } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const accessDeliveryRouter = Router();

accessDeliveryRouter.use(requireAuth(), requireRole(...ACCESS_VIEW_ROLES));

const uuid = z.string().uuid('Not a valid id');

function currentUser(req: Request) {
  const user = req.user;
  if (!user) throw new HttpError(401, 'unauthenticated', 'Sign in again');
  return { id: user.id, roles: user.roles as readonly string[] };
}

interface GrantBasics {
  id: string;
  request_id: string;
  status: StoredGrantStatus;
  access_type: string;
  purpose: string;
  scope: GrantScope;
  ends_at: Date | null;
}

async function grantBasics(id: string): Promise<GrantBasics & { effective: ReturnType<typeof effectiveStatus> }> {
  const { rows } = await pool.query<GrantBasics>(
    'SELECT id, request_id, status, access_type, purpose, scope, ends_at FROM governance.access_grants WHERE id = $1',
    [id],
  );
  if (!rows[0]) throw new HttpError(404, 'not_found', 'Access grant not found');
  return { ...rows[0], effective: effectiveStatus(rows[0].status, rows[0].ends_at) };
}

/* Outputs and what this person may do with them */
accessDeliveryRouter.get('/:id/delivery', async (req: Request, res: Response) => {
  const id = uuid.parse(req.params.id);
  const user = currentUser(req);
  const g = await grantBasics(id);
  const { rows } = await pool.query<{
    id: string;
    file_name: string;
    description: string;
    size: number;
    status: string;
    uploaded_by: string;
    uploaded_by_name: string;
    uploaded_at: Date;
    checked_by_name: string | null;
    checked_at: Date | null;
    check_note: string | null;
  }>(
    `SELECT o.id, o.file_name, o.description, length(o.content) AS size, o.status, o.uploaded_by,
            u.full_name AS uploaded_by_name, o.uploaded_at, c.full_name AS checked_by_name, o.checked_at, o.check_note
       FROM governance.access_outputs o
       JOIN core.users u ON u.id = o.uploaded_by
       LEFT JOIN core.users c ON c.id = o.checked_by
      WHERE o.grant_id = $1
      ORDER BY o.uploaded_at DESC`,
    [id],
  );
  const active = g.effective === 'active';
  res.json({
    accessType: g.access_type,
    outputs: rows.map((o) => ({
      id: o.id,
      fileName: o.file_name,
      description: o.description,
      size: Number(o.size),
      status: o.status,
      uploadedByName: o.uploaded_by_name,
      uploadedAt: o.uploaded_at,
      checkedByName: o.checked_by_name,
      checkedAt: o.checked_at,
      checkNote: o.check_note,
      youUploaded: o.uploaded_by === user.id,
    })),
    you: {
      canUpload: active && g.access_type === 'secure_environment' && ACCESS_ADMIN_ROLES.some((r) => user.roles.includes(r)),
      canCheck: active && user.roles.includes('safety_committee'),
      canPreviewExtract: g.access_type === 'extract',
    },
  });
});

/* The data steward uploads a result of the requester's analysis */
const outputSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(3)
    .max(120)
    .regex(/^[\w\- .()]+\.(csv|txt|md)$/i, 'Use a .csv, .txt or .md file name'),
  description: z.string().trim().min(10, 'Describe what the output shows, in at least 10 characters').max(1000),
  content: z.string().min(1, 'The file is empty').max(MAX_OUTPUT_CHARS, 'The file is larger than 1 MB'),
});

accessDeliveryRouter.post('/:id/outputs', requireRole(...ACCESS_ADMIN_ROLES), async (req: Request, res: Response) => {
  const id = uuid.parse(req.params.id);
  const user = currentUser(req);
  const input = outputSchema.parse(req.body);
  const g = await grantBasics(id);
  if (g.access_type !== 'secure_environment') throw new HttpError(409, 'wrong_type', 'Outputs are only for “Analysis run for you” access');
  if (g.effective !== 'active') throw new HttpError(409, 'not_active', 'Access is not open');

  const outputId = await withTransaction(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO governance.access_outputs (grant_id, file_name, description, content, uploaded_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [id, input.fileName, input.description, input.content, user.id],
    );
    await logAccess(client, req, {
      grantId: id,
      action: 'output_uploaded',
      actorId: user.id,
      actorLabel: 'staff',
      details: { outputId: rows[0].id, fileName: input.fileName },
    });
    return rows[0].id;
  });
  res.status(201).json({ id: outputId });
});

/* Staff read an output in full before checking it. Logged. */
accessDeliveryRouter.get('/:id/outputs/:outputId', async (req: Request, res: Response) => {
  const id = uuid.parse(req.params.id);
  const outputId = uuid.parse(req.params.outputId);
  const user = currentUser(req);
  const { rows } = await pool.query<{ file_name: string; content: string }>(
    'SELECT file_name, content FROM governance.access_outputs WHERE id = $1 AND grant_id = $2',
    [outputId, id],
  );
  if (!rows[0]) throw new HttpError(404, 'not_found', 'Output not found');
  await logAccess(pool, req, { grantId: id, action: 'output_viewed', actorId: user.id, actorLabel: 'staff', details: { outputId } });
  res.json({ fileName: rows[0].file_name, content: rows[0].content });
});

/* A safety committee member who did not upload it releases or rejects the output */
const checkSchema = z
  .object({
    decision: z.enum(['release', 'reject']),
    note: z.string().trim().max(2000).optional().default(''),
  })
  .refine((v) => v.decision === 'release' || v.note.length >= 10, {
    path: ['note'],
    message: 'Say why it is rejected, so the data steward can fix it',
  });

accessDeliveryRouter.post('/:id/outputs/:outputId/check', requireRole('safety_committee'), async (req: Request, res: Response) => {
  const id = uuid.parse(req.params.id);
  const outputId = uuid.parse(req.params.outputId);
  const user = currentUser(req);
  const input = checkSchema.parse(req.body);
  const g = await grantBasics(id);
  if (g.effective !== 'active') throw new HttpError(409, 'not_active', 'Access is not open');

  await withTransaction(async (client) => {
    const { rows } = await client.query<{ status: string; uploaded_by: string; file_name: string }>(
      'SELECT status, uploaded_by, file_name FROM governance.access_outputs WHERE id = $1 AND grant_id = $2 FOR UPDATE',
      [outputId, id],
    );
    const o = rows[0];
    if (!o) throw new HttpError(404, 'not_found', 'Output not found');
    if (o.status !== 'pending_check') throw new HttpError(409, 'already_checked', 'This output has already been checked');
    if (o.uploaded_by === user.id) throw new HttpError(403, 'own_output', 'Someone other than the uploader must check it');

    const status = input.decision === 'release' ? 'released' : 'rejected';
    await client.query(
      `UPDATE governance.access_outputs SET status = $2, checked_by = $3, checked_at = now(), check_note = $4 WHERE id = $1`,
      [outputId, status, user.id, input.note || null],
    );
    await logAccess(client, req, {
      grantId: id,
      action: input.decision === 'release' ? 'output_released' : 'output_rejected',
      actorId: user.id,
      actorLabel: 'staff',
      details: { outputId, fileName: o.file_name },
    });
    if (status === 'released') {
      await client.query(
        `INSERT INTO governance.request_events (request_id, event, status_to, public_message, actor_id)
         VALUES ($1, 'output_released', NULL, $2, $3)`,
        [g.request_id, `A checked result is ready to download: ${o.file_name}.`, user.id],
      );
    }
    await audit(req, { action: `access.output_${status}`, entityType: 'access_grant', entityId: id, actorUserId: user.id, details: { outputId } }, client);
  });
  res.json({ ok: true });
});

/* What an extract would contain: columns, size and the first rows. Logged. */
accessDeliveryRouter.get('/:id/extract/preview', async (req: Request, res: Response) => {
  const id = uuid.parse(req.params.id);
  const user = currentUser(req);
  const g = await grantBasics(id);
  if (g.access_type !== 'extract') throw new HttpError(409, 'wrong_type', 'This access is not an extract');
  const extract = await buildExtract(pool, id, g.purpose, g.scope);
  await logAccess(pool, req, {
    grantId: id,
    action: 'extract_previewed',
    actorId: user.id,
    actorLabel: 'staff',
    details: { rows: extract.rows.length, people: extract.people },
  });
  res.json({ columns: extract.columns, rows: extract.rows.slice(0, 10), totalRows: extract.rows.length, people: extract.people });
});