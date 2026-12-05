import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { requireActiveDevice } from '../../lib/devices.js';
import { HttpError } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { storeVisit, visitPayloadSchema, VisitRejected } from './storeVisit.js';

export const syncRouter = Router();

syncRouter.use(requireAuth(), requireRole('health_worker'));

interface PhcRow {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  is_active: boolean;
  community: string;
  ward: string;
  lga: string;
  state: string;
}

interface ToolRow {
  tool_id: string;
  code: string;
  name: string;
  version_id: string;
  version: number;
  definition: unknown;
}

interface ConsentRow {
  id: string;
  version: number;
  content: unknown;
}

// Everything a phone needs before a visit: its PHC, published tools and published consent wording
syncRouter.get('/reference', async (req: Request, res: Response) => {
  await requireActiveDevice(req);

  const { rows: phcRows } = await pool.query<PhcRow>(
    `SELECT p.id, p.name, p.phone, p.address, p.is_active,
            c.name AS community, w.name AS ward, l.name AS lga, s.name AS state
       FROM core.users u
       JOIN core.locations p ON p.id = u.phc_id
       JOIN core.locations c ON c.id = p.parent_id
       JOIN core.locations w ON w.id = c.parent_id
       JOIN core.locations l ON l.id = w.parent_id
       JOIN core.locations s ON s.id = l.parent_id
      WHERE u.id = $1`,
    [req.user!.id],
  );
  const phc = phcRows[0];
  if (!phc) throw new HttpError(409, 'no_phc', 'You are not assigned to a PHC. Ask an administrator.');

  const { rows: tools } = await pool.query<ToolRow>(
    `SELECT t.id AS tool_id, t.code, t.name, v.id AS version_id, v.version, v.definition
       FROM core.tool_versions v
       JOIN core.screening_tools t ON t.id = v.tool_id
      WHERE v.status = 'published'
      ORDER BY t.name`,
  );

  const { rows: consentRows } = await pool.query<ConsentRow>(
    `SELECT id, version, content FROM governance.consent_versions WHERE status = 'published'`,
  );
  const consent = consentRows[0];

  res.json({
    generatedAt: new Date().toISOString(),
    phc: {
      id: phc.id,
      name: phc.name,
      phone: phc.phone,
      address: phc.address,
      isActive: phc.is_active,
      community: phc.community,
      ward: phc.ward,
      lga: phc.lga,
      state: phc.state,
    },
    tools: tools.map((t) => ({
      toolId: t.tool_id,
      code: t.code,
      name: t.name,
      versionId: t.version_id,
      version: t.version,
      definition: t.definition,
    })),
    consent: consent ? { id: consent.id, version: consent.version, content: consent.content } : null,
  });
});

const uploadSchema = z.object({ visits: z.array(z.unknown()).min(1).max(20) });

// Completed visits from a phone. Each visit is stored in its own transaction.
syncRouter.post('/visits', async (req: Request, res: Response) => {
  const deviceId = await requireActiveDevice(req);
  const { rows } = await pool.query<{ phc_id: string | null }>('SELECT phc_id FROM core.users WHERE id = $1', [
    req.user!.id,
  ]);
  const phcId = rows[0]?.phc_id;
  if (!phcId) throw new HttpError(409, 'no_phc', 'You are not assigned to a PHC. Ask an administrator.');

  const { visits } = uploadSchema.parse(req.body);
  const results: Array<{ localId: string; status: string; message?: string }> = [];

  for (const raw of visits) {
    const localId =
      typeof raw === 'object' && raw !== null && 'localId' in raw ? String((raw as { localId: unknown }).localId) : 'unknown';
    const parsed = visitPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      results.push({ localId, status: 'rejected', message: issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid visit' });
      continue;
    }
    try {
      const status = await withTransaction((client) => storeVisit(client, req, { deviceId, phcId }, parsed.data));
      results.push({ localId, status });
    } catch (err) {
      if (err instanceof VisitRejected) {
        results.push({ localId, status: 'rejected', message: err.message });
      } else {
        console.error(err);
        results.push({ localId, status: 'error', message: 'Server problem. It will be retried.' });
      }
    }
  }

  res.json({ results });
});