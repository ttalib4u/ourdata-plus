import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import {
  checkConsentContent,
  consentContentSchema,
  STARTER_CONSENT,
  type ConsentContent,
} from '../../lib/consent/content.js';
import { HttpError } from '../../lib/errors.js';
import { USER_ADMIN_ROLES } from '../../lib/roles.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const consentRouter = Router();

consentRouter.use(requireAuth());
const canEdit = requireRole(...USER_ADMIN_ROLES);
const canReview = requireRole('safety_committee');

type Status = 'draft' | 'submitted' | 'approved' | 'published' | 'retired';

interface ConsentRow {
  id: string;
  version: number;
  status: Status;
  content: ConsentContent;
  created_at: Date;
  updated_at: Date;
  submitted_by: string | null;
  submitted_at: Date | null;
  reviewed_at: Date | null;
  review_note: string | null;
  published_at: Date | null;
  retired_at: Date | null;
  submitted_by_name: string | null;
  reviewed_by_name: string | null;
  published_by_name: string | null;
}

const SELECT = `
  SELECT v.*,
         su.full_name AS submitted_by_name,
         ru.full_name AS reviewed_by_name,
         pu.full_name AS published_by_name
    FROM governance.consent_versions v
    LEFT JOIN core.users su ON su.id = v.submitted_by
    LEFT JOIN core.users ru ON ru.id = v.reviewed_by
    LEFT JOIN core.users pu ON pu.id = v.published_by`;

function toSummary(r: ConsentRow) {
  return {
    id: r.id,
    version: r.version,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    submittedBy: r.submitted_by_name,
    submittedAt: r.submitted_at,
    reviewedBy: r.reviewed_by_name,
    reviewedAt: r.reviewed_at,
    reviewNote: r.review_note,
    publishedBy: r.published_by_name,
    publishedAt: r.published_at,
    retiredAt: r.retired_at,
  };
}

function toDetail(r: ConsentRow) {
  return { ...toSummary(r), content: r.content, issues: checkConsentContent(r.content) };
}

const idSchema = z.string().uuid();

async function load(id: string): Promise<ConsentRow> {
  const { rows } = await pool.query<ConsentRow>(`${SELECT} WHERE v.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'not_found', 'Consent version not found');
  return rows[0];
}

function requireStatus(row: ConsentRow, expected: Status, action: string) {
  if (row.status !== expected) {
    throw new HttpError(409, 'wrong_status', `Only a version that is ${expected} can be ${action}`);
  }
}

consentRouter.get('/', async (_req: Request, res: Response) => {
  const { rows } = await pool.query<ConsentRow>(`${SELECT} ORDER BY v.version DESC`);
  res.json({ versions: rows.map(toSummary) });
});

consentRouter.get('/published', async (_req: Request, res: Response) => {
  const { rows } = await pool.query<ConsentRow>(`${SELECT} WHERE v.status = 'published'`);
  const row = rows[0];
  res.json({ version: row ? { id: row.id, version: row.version, content: row.content } : null });
});

consentRouter.post('/', canEdit, async (req: Request, res: Response) => {
  const { rows } = await pool.query<{ version: number; content: ConsentContent }>(
    'SELECT version, content FROM governance.consent_versions ORDER BY version DESC LIMIT 1',
  );
  const latest = rows[0];

  const id = await withTransaction(async (client) => {
    try {
      const { rows: created } = await client.query<{ id: string }>(
        `INSERT INTO governance.consent_versions (version, status, content, created_by)
         VALUES ($1, 'draft', $2, $3) RETURNING id`,
        [(latest?.version ?? 0) + 1, latest?.content ?? STARTER_CONSENT, req.user!.id],
      );
      await audit(
        req,
        {
          action: 'consent_version.created',
          entityType: 'consent_version',
          entityId: created[0].id,
          details: { copiedFrom: latest?.version ?? 'starter wording' },
        },
        client,
      );
      return created[0].id;
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new HttpError(409, 'in_progress', 'A draft or a version under review already exists. Finish or delete it first.');
      }
      throw err;
    }
  });

  res.status(201).json({ id });
});

consentRouter.get('/:id', async (req: Request, res: Response) => {
  res.json({ version: toDetail(await load(idSchema.parse(req.params.id))) });
});

consentRouter.put('/:id/content', canEdit, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const content = consentContentSchema.parse((req.body as { content?: unknown })?.content);
  requireStatus(await load(id), 'draft', 'edited');

  await pool.query(
    `UPDATE governance.consent_versions SET content = $2, updated_at = now() WHERE id = $1 AND status = 'draft'`,
    [id, content],
  );
  await audit(req, { action: 'consent_version.edited', entityType: 'consent_version', entityId: id });
  res.json({ version: toDetail(await load(id)) });
});

consentRouter.delete('/:id', canEdit, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const row = await load(id);
  requireStatus(row, 'draft', 'deleted');

  await withTransaction(async (client) => {
    await client.query('DELETE FROM governance.consent_versions WHERE id = $1', [id]);
    await audit(
      req,
      { action: 'consent_version.deleted', entityType: 'consent_version', entityId: id, details: { version: row.version } },
      client,
    );
  });
  res.status(204).end();
});

consentRouter.post('/:id/submit', canEdit, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const row = await load(id);
  requireStatus(row, 'draft', 'submitted');

  const issues = checkConsentContent(row.content);
  if (issues.length > 0) {
    res.status(422).json({ error: 'not_ready', message: 'Fix the problems listed before submitting', issues });
    return;
  }

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE governance.consent_versions
          SET status = 'submitted', submitted_by = $2, submitted_at = now(),
              reviewed_by = NULL, reviewed_at = NULL, review_note = NULL, updated_at = now()
        WHERE id = $1`,
      [id, req.user!.id],
    );
    await audit(req, { action: 'consent_version.submitted', entityType: 'consent_version', entityId: id }, client);
  });
  res.json({ version: toDetail(await load(id)) });
});

const reviewSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    note: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.decision === 'approve' || !!v.note, {
    message: 'Explain what needs to change when sending it back',
    path: ['note'],
  });

consentRouter.post('/:id/review', canReview, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const input = reviewSchema.parse(req.body);
  const row = await load(id);
  requireStatus(row, 'submitted', 'reviewed');

  if (row.submitted_by === req.user!.id) {
    throw new HttpError(409, 'same_person', 'Someone other than the person who submitted it must review it');
  }

  const newStatus: Status = input.decision === 'approve' ? 'approved' : 'draft';
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE governance.consent_versions
          SET status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4, updated_at = now()
        WHERE id = $1`,
      [id, newStatus, req.user!.id, input.note ?? null],
    );
    await audit(
      req,
      {
        action: input.decision === 'approve' ? 'consent_version.approved' : 'consent_version.sent_back',
        entityType: 'consent_version',
        entityId: id,
        details: { note: input.note ?? null },
      },
      client,
    );
  });
  res.json({ version: toDetail(await load(id)) });
});

consentRouter.post('/:id/publish', canEdit, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const row = await load(id);
  requireStatus(row, 'approved', 'published');

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE governance.consent_versions
          SET status = 'retired', retired_at = now(), updated_at = now()
        WHERE status = 'published'`,
    );
    await client.query(
      `UPDATE governance.consent_versions
          SET status = 'published', published_by = $2, published_at = now(), updated_at = now()
        WHERE id = $1 AND status = 'approved'`,
      [id, req.user!.id],
    );
    await audit(
      req,
      { action: 'consent_version.published', entityType: 'consent_version', entityId: id, details: { version: row.version } },
      client,
    );
  });
  res.json({ version: toDetail(await load(id)) });
});