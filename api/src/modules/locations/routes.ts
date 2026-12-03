import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import { childLevelOf, LEVEL_NOUNS, type LocationLevel } from '../../lib/locations.js';
import { USER_ADMIN_ROLES } from '../../lib/roles.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const locationsRouter = Router();

locationsRouter.use(requireAuth());
const canManage = requireRole(...USER_ADMIN_ROLES);

interface LocationRow {
  id: string;
  level: LocationLevel;
  parent_id: string | null;
  name: string;
  code: string | null;
  phone: string | null;
  address: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
  child_count?: number;
}

function toLocation(r: LocationRow) {
  return {
    id: r.id,
    level: r.level,
    parentId: r.parent_id,
    name: r.name,
    code: r.code,
    phone: r.phone,
    address: r.address,
    isActive: r.is_active,
    childCount: r.child_count ?? 0,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const CHILD_COUNT = `(SELECT count(*)::int FROM core.locations c WHERE c.parent_id = l.id) AS child_count`;

const PATH_SQL = `
  WITH RECURSIVE path AS (
    SELECT l.id, l.parent_id, 0 AS depth FROM core.locations l WHERE l.id = $1
    UNION ALL
    SELECT p.id, p.parent_id, path.depth + 1
      FROM core.locations p
      JOIN path ON p.id = path.parent_id
  )
  SELECT l.*, ${CHILD_COUNT}
    FROM path
    JOIN core.locations l ON l.id = path.id
   ORDER BY path.depth DESC`;

const CHILDREN_SQL = `
  SELECT l.*, ${CHILD_COUNT}
    FROM core.locations l
   WHERE l.parent_id IS NOT DISTINCT FROM $1
   ORDER BY l.name`;

const idSchema = z.string().uuid();

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const createSchema = z.object({
  parentId: z.string().uuid().nullable(),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  code: optionalText(50),
  phone: optionalText(20),
  address: optionalText(200),
});

const updateSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120).optional(),
  code: z.string().trim().max(50).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
  isActive: z.boolean().optional(),
});

function translateDbError(err: unknown, level: LocationLevel): unknown {
  const e = err as { code?: string; constraint?: string };
  if (e.code === '23505') {
    if (e.constraint === 'locations_code_unique') {
      return new HttpError(409, 'code_taken', 'Another location already uses this code');
    }
    return new HttpError(409, 'name_taken', `A ${LEVEL_NOUNS[level]} with this name already exists here`);
  }
  if (e.code === '23503') {
    return new HttpError(409, 'has_children', 'Remove the places inside it first, or deactivate it instead');
  }
  return err;
}

async function loadLocation(id: string): Promise<LocationRow> {
  const { rows } = await pool.query<LocationRow>(`SELECT l.*, ${CHILD_COUNT} FROM core.locations l WHERE l.id = $1`, [
    id,
  ]);
  const row = rows[0];
  if (!row) throw new HttpError(404, 'not_found', 'Location not found');
  return row;
}

function cleanText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value ? value : null;
}

locationsRouter.get('/', async (req: Request, res: Response) => {
  const parentId = req.query.parentId ? idSchema.parse(req.query.parentId) : null;

  let path: ReturnType<typeof toLocation>[] = [];
  if (parentId) {
    const { rows } = await pool.query<LocationRow>(PATH_SQL, [parentId]);
    if (rows.length === 0) throw new HttpError(404, 'not_found', 'Location not found');
    path = rows.map(toLocation);
  }

  const { rows: children } = await pool.query<LocationRow>(CHILDREN_SQL, [parentId]);
  res.json({ path, children: children.map(toLocation) });
});

// Active PHCs with their full place, for pickers such as health worker assignment
locationsRouter.get('/phcs', async (_req: Request, res: Response) => {
  const { rows } = await pool.query<{
    id: string;
    name: string;
    community: string;
    ward: string;
    lga: string;
    state: string;
  }>(
    `SELECT p.id, p.name, c.name AS community, w.name AS ward, l.name AS lga, s.name AS state
       FROM core.locations p
       JOIN core.locations c ON c.id = p.parent_id
       JOIN core.locations w ON w.id = c.parent_id
       JOIN core.locations l ON l.id = w.parent_id
       JOIN core.locations s ON s.id = l.parent_id
      WHERE p.level = 'phc' AND p.is_active
      ORDER BY s.name, l.name, p.name`,
  );
  res.json({ phcs: rows });
});

locationsRouter.post('/', canManage, async (req: Request, res: Response) => {
  const input = createSchema.parse(req.body);

  let level: LocationLevel = 'state';
  if (input.parentId) {
    const { rows } = await pool.query<{ level: LocationLevel; is_active: boolean }>(
      'SELECT level, is_active FROM core.locations WHERE id = $1',
      [input.parentId],
    );
    const parent = rows[0];
    if (!parent) throw new HttpError(404, 'not_found', 'The parent location was not found');
    const child = childLevelOf(parent.level);
    if (!child) throw new HttpError(400, 'no_children_allowed', 'Nothing can be added inside a PHC');
    if (!parent.is_active) throw new HttpError(409, 'parent_inactive', 'Activate the parent location first');
    level = child;
  }

  const isPhc = level === 'phc';

  const created = await withTransaction(async (client) => {
    let row: LocationRow;
    try {
      const { rows } = await client.query<LocationRow>(
        `INSERT INTO core.locations (level, parent_id, name, code, phone, address)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [level, input.parentId, input.name, input.code, isPhc ? input.phone : null, isPhc ? input.address : null],
      );
      row = rows[0];
    } catch (err) {
      throw translateDbError(err, level);
    }

    await audit(
      req,
      {
        action: 'location.created',
        entityType: 'location',
        entityId: row.id,
        details: { level, name: input.name, parentId: input.parentId },
      },
      client,
    );
    return row;
  });

  res.status(201).json({ location: toLocation(created) });
});

locationsRouter.patch('/:id', canManage, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const input = updateSchema.parse(req.body);
  const current = await loadLocation(id);

  if (input.isActive === true && current.parent_id) {
    const { rows } = await pool.query<{ is_active: boolean }>('SELECT is_active FROM core.locations WHERE id = $1', [
      current.parent_id,
    ]);
    if (rows[0] && !rows[0].is_active) {
      throw new HttpError(409, 'parent_inactive', 'Activate the place it sits inside first');
    }
  }

  const isPhc = current.level === 'phc';
  const code = cleanText(input.code);
  const phone = isPhc ? cleanText(input.phone) : undefined;
  const address = isPhc ? cleanText(input.address) : undefined;

  const deactivatedCount = await withTransaction(async (client) => {
    try {
      await client.query(
        `UPDATE core.locations
            SET name = COALESCE($2, name),
                code = CASE WHEN $3::boolean THEN $4 ELSE code END,
                phone = CASE WHEN $5::boolean THEN $6 ELSE phone END,
                address = CASE WHEN $7::boolean THEN $8 ELSE address END,
                updated_at = now()
          WHERE id = $1`,
        [
          id,
          input.name ?? null,
          code !== undefined,
          code ?? null,
          phone !== undefined,
          phone ?? null,
          address !== undefined,
          address ?? null,
        ],
      );
    } catch (err) {
      throw translateDbError(err, current.level);
    }

    let affected = 0;
    if (input.isActive === false) {
      const result = await client.query(
        `WITH RECURSIVE tree AS (
           SELECT id FROM core.locations WHERE id = $1
           UNION ALL
           SELECT c.id FROM core.locations c JOIN tree t ON c.parent_id = t.id
         )
         UPDATE core.locations SET is_active = false, updated_at = now()
          WHERE id IN (SELECT id FROM tree) AND is_active`,
        [id],
      );
      affected = result.rowCount ?? 0;
    } else if (input.isActive === true) {
      await client.query('UPDATE core.locations SET is_active = true, updated_at = now() WHERE id = $1', [id]);
    }

    await audit(
      req,
      {
        action: 'location.updated',
        entityType: 'location',
        entityId: id,
        details: { level: current.level, changes: input, deactivatedCount: affected },
      },
      client,
    );
    return affected;
  });

  res.json({ location: toLocation(await loadLocation(id)), deactivatedCount });
});

locationsRouter.delete('/:id', canManage, async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const current = await loadLocation(id);

  await withTransaction(async (client) => {
    try {
      await client.query('DELETE FROM core.locations WHERE id = $1', [id]);
    } catch (err) {
      throw translateDbError(err, current.level);
    }
    await audit(
      req,
      {
        action: 'location.deleted',
        entityType: 'location',
        entityId: id,
        details: { level: current.level, name: current.name, parentId: current.parent_id },
      },
      client,
    );
  });

  res.status(204).end();
});