import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import { USER_ADMIN_ROLES } from '../../lib/roles.js';
import { definitionSchema, EMPTY_DEFINITION, type ToolDefinition } from '../../lib/screening/definition.js';
import { evaluate } from '../../lib/screening/engine.js';
import { checkDefinition, scoreRange } from '../../lib/screening/validate.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const toolsRouter = Router();

toolsRouter.use(requireAuth());
const canEdit = requireRole(...USER_ADMIN_ROLES);
const canReview = requireRole('safety_committee');

type VersionStatus = 'draft' | 'submitted' | 'approved' | 'published' | 'retired';

interface VersionSummary {
  id: string;
  version: number;
  status: VersionStatus;
}

interface ToolRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  created_at: Date;
}

interface ToolListRow extends ToolRow {
  published: VersionSummary | null;
  in_progress: VersionSummary | null;
}

interface VersionRow {
  id: string;
  tool_id: string;
  version: number;
  status: VersionStatus;
  definition: ToolDefinition;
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

const VERSION_SELECT = `
  SELECT v.*,
         su.full_name AS submitted_by_name,
         ru.full_name AS reviewed_by_name,
         pu.full_name AS published_by_name
    FROM core.tool_versions v
    LEFT JOIN core.users su ON su.id = v.submitted_by
    LEFT JOIN core.users ru ON ru.id = v.reviewed_by
    LEFT JOIN core.users pu ON pu.id = v.published_by`;

function toTool(r: ToolRow) {
  return { id: r.id, code: r.code, name: r.name, description: r.description, createdAt: r.created_at };
}

function toVersion(r: VersionRow) {
  return {
    id: r.id,
    toolId: r.tool_id,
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

function versionDetail(r: VersionRow) {
  return {
    ...toVersion(r),
    definition: r.definition,
    issues: checkDefinition(r.definition),
    scoreRange: scoreRange(r.definition),
  };
}

const idSchema = z.string().uuid();

async function loadTool(id: string): Promise<ToolRow> {
  const { rows } = await pool.query<ToolRow>('SELECT * FROM core.screening_tools WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'not_found', 'Screening tool not found');
  return rows[0];
}

async function loadVersion(id: string): Promise<VersionRow> {
  const { rows } = await pool.query<VersionRow>(`${VERSION_SELECT} WHERE v.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'not_found', 'Tool version not found');
  return rows[0];
}

function requireStatus(version: VersionRow, expected: VersionStatus, action: string) {
  if (version.status !== expected) {
    throw new HttpError(409, 'wrong_status', `Only a version that is ${expected} can be ${action}`);
  }
}

// List of tools with their published and in-progress versions
toolsRouter.get('/', async (_req: Request, res: Response) => {
  const { rows } = await pool.query<ToolListRow>(`
    SELECT t.*,
      (SELECT row_to_json(x) FROM (
         SELECT v.id, v.version, v.status FROM core.tool_versions v
          WHERE v.tool_id = t.id AND v.status = 'published') x) AS published,
      (SELECT row_to_json(x) FROM (
         SELECT v.id, v.version, v.status FROM core.tool_versions v
          WHERE v.tool_id = t.id AND v.status IN ('draft', 'submitted', 'approved')) x) AS in_progress
      FROM core.screening_tools t
     ORDER BY t.name`);
  res.json({
    tools: rows.map((r) => ({ ...toTool(r), published: r.published, inProgress: r.in_progress })),
  });
});

// Published definitions, for the health worker app
toolsRouter.get('/published', async (_req: Request, res: Response) => {
  const { rows } = await pool.query<VersionRow & { code: string; name: string }>(
    `SELECT v.*, t.code, t.name, NULL AS submitted_by_name, NULL AS reviewed_by_name, NULL AS published_by_name
       FROM core.tool_versions v
       JOIN core.screening_tools t ON t.id = v.tool_id
      WHERE v.status = 'published'
      ORDER BY t.name`,
  );
  res.json({
    tools: rows.map((r) => ({
      toolId: r.tool_id,
      code: r.code,
      name: r.name,
      versionId: r.id,
      version: r.version,
      definition: r.definition,
    })),
  });
});

const draftPreviewSchema = z.object({
  definition: definitionSchema,
  answers: z.record(z.string(), z.number().int()),
});

// Preview any definition without saving it, used by the builder's Preview tab
toolsRouter.post('/preview', async (req: Request, res: Response) => {
  const { definition, answers } = draftPreviewSchema.parse(req.body);
  res.json({ result: evaluate(definition, answers) });
});

const createToolSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,20}$/, 'Use 2 to 20 capital letters, numbers, hyphens or underscores'),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullish(),
});

toolsRouter.post('/', canEdit, async (req: Request, res: Response) => {
  const input = createToolSchema.parse(req.body);

  const result = await withTransaction(async (client) => {
    let toolId: string;
    try {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO core.screening_tools (code, name, description, created_by)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [input.code, input.name, input.description ?? null, req.user!.id],
      );
      toolId = rows[0].id;
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new HttpError(409, 'code_taken', 'Another tool already uses this code');
      }
      throw err;
    }
    const { rows: versions } = await client.query<{ id: string }>(
      `INSERT INTO core.tool_versions (tool_id, version, status, definition, created_by)
       VALUES ($1, 1, 'draft', $2, $3) RETURNING id`,
      [toolId, EMPTY_DEFINITION, req.user!.id],
    );
    await audit(
      req,
      { action: 'tool.created', entityType: 'screening_tool', entityId: toolId, details: { code: input.code } },
      client,
    );
    return { toolId, versionId: versions[0].id };
  });

  res.status(201).json(result);
});

toolsRouter.get('/versions/:versionId', async (req: Request, res: Response) => {
  const version = await loadVersion(idSchema.parse(req.params.versionId));
  const tool = await loadTool(version.tool_id);
  res.json({ tool: toTool(tool), version: versionDetail(version) });
});

toolsRouter.put('/versions/:versionId/definition', canEdit, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.versionId);
  const definition = definitionSchema.parse((req.body as { definition?: unknown })?.definition);
  const version = await loadVersion(id);
  requireStatus(version, 'draft', 'edited');

  await pool.query(
    `UPDATE core.tool_versions SET definition = $2, updated_at = now() WHERE id = $1 AND status = 'draft'`,
    [id, definition],
  );
  await audit(req, { action: 'tool_version.edited', entityType: 'tool_version', entityId: id });

  res.json({ version: versionDetail(await loadVersion(id)) });
});

toolsRouter.delete('/versions/:versionId', canEdit, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.versionId);
  const version = await loadVersion(id);
  requireStatus(version, 'draft', 'deleted');

  const { rows } = await pool.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM core.tool_versions WHERE tool_id = $1',
    [version.tool_id],
  );
  if ((rows[0]?.count ?? 0) <= 1) {
    throw new HttpError(409, 'only_version', 'This is the tool’s only version, so it cannot be deleted');
  }

  await withTransaction(async (client) => {
    await client.query('DELETE FROM core.tool_versions WHERE id = $1', [id]);
    await audit(
      req,
      { action: 'tool_version.deleted', entityType: 'tool_version', entityId: id, details: { version: version.version } },
      client,
    );
  });
  res.status(204).end();
});

toolsRouter.post('/versions/:versionId/submit', canEdit, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.versionId);
  const version = await loadVersion(id);
  requireStatus(version, 'draft', 'submitted');

  const issues = checkDefinition(version.definition);
  if (issues.length > 0) {
    res.status(422).json({ error: 'not_ready', message: 'Fix the problems listed before submitting', issues });
    return;
  }

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE core.tool_versions
          SET status = 'submitted', submitted_by = $2, submitted_at = now(),
              reviewed_by = NULL, reviewed_at = NULL, review_note = NULL, updated_at = now()
        WHERE id = $1`,
      [id, req.user!.id],
    );
    await audit(req, { action: 'tool_version.submitted', entityType: 'tool_version', entityId: id }, client);
  });
  res.json({ version: versionDetail(await loadVersion(id)) });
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

toolsRouter.post('/versions/:versionId/review', canReview, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.versionId);
  const input = reviewSchema.parse(req.body);
  const version = await loadVersion(id);
  requireStatus(version, 'submitted', 'reviewed');

  if (version.submitted_by === req.user!.id) {
    throw new HttpError(409, 'same_person', 'Someone other than the person who submitted it must review it');
  }

  const newStatus: VersionStatus = input.decision === 'approve' ? 'approved' : 'draft';
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE core.tool_versions
          SET status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4, updated_at = now()
        WHERE id = $1`,
      [id, newStatus, req.user!.id, input.note ?? null],
    );
    await audit(
      req,
      {
        action: input.decision === 'approve' ? 'tool_version.approved' : 'tool_version.sent_back',
        entityType: 'tool_version',
        entityId: id,
        details: { note: input.note ?? null },
      },
      client,
    );
  });
  res.json({ version: versionDetail(await loadVersion(id)) });
});

toolsRouter.post('/versions/:versionId/publish', canEdit, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.versionId);
  const version = await loadVersion(id);
  requireStatus(version, 'approved', 'published');

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE core.tool_versions
          SET status = 'retired', retired_at = now(), updated_at = now()
        WHERE tool_id = $1 AND status = 'published'`,
      [version.tool_id],
    );
    await client.query(
      `UPDATE core.tool_versions
          SET status = 'published', published_by = $2, published_at = now(), updated_at = now()
        WHERE id = $1 AND status = 'approved'`,
      [id, req.user!.id],
    );
    await audit(
      req,
      { action: 'tool_version.published', entityType: 'tool_version', entityId: id, details: { version: version.version } },
      client,
    );
  });
  res.json({ version: versionDetail(await loadVersion(id)) });
});

const previewSchema = z.object({ answers: z.record(z.string(), z.number().int()) });

toolsRouter.post('/versions/:versionId/preview', async (req: Request, res: Response) => {
  const version = await loadVersion(idSchema.parse(req.params.versionId));
  const { answers } = previewSchema.parse(req.body);
  res.json({ result: evaluate(version.definition, answers) });
});

toolsRouter.get('/:toolId', async (req: Request, res: Response) => {
  const tool = await loadTool(idSchema.parse(req.params.toolId));
  const { rows } = await pool.query<VersionRow>(`${VERSION_SELECT} WHERE v.tool_id = $1 ORDER BY v.version DESC`, [
    tool.id,
  ]);
  res.json({ tool: toTool(tool), versions: rows.map(toVersion) });
});

toolsRouter.post('/:toolId/versions', canEdit, async (req: Request, res: Response) => {
  const tool = await loadTool(idSchema.parse(req.params.toolId));
  const { rows } = await pool.query<{ version: number; definition: ToolDefinition }>(
    'SELECT version, definition FROM core.tool_versions WHERE tool_id = $1 ORDER BY version DESC LIMIT 1',
    [tool.id],
  );
  const latest = rows[0];

  const versionId = await withTransaction(async (client) => {
    try {
      const { rows: created } = await client.query<{ id: string }>(
        `INSERT INTO core.tool_versions (tool_id, version, status, definition, created_by)
         VALUES ($1, $2, 'draft', $3, $4) RETURNING id`,
        [tool.id, (latest?.version ?? 0) + 1, latest?.definition ?? EMPTY_DEFINITION, req.user!.id],
      );
      await audit(
        req,
        {
          action: 'tool_version.created',
          entityType: 'tool_version',
          entityId: created[0].id,
          details: { tool: tool.code, copiedFrom: latest?.version ?? null },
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

  res.status(201).json({ versionId });
});