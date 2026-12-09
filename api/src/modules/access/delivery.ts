/* Staff previews of what an approved requester receives: approved statistics, synthetic data and extracts. */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool } from '../../db.js';
import { ACCESS_VIEW_ROLES, logAccess, type GrantScope } from '../../lib/access.js';
import { buildExtract } from '../../lib/delivery.js';
import { HttpError } from '../../lib/errors.js';
import { runStatistics } from '../../lib/statistics.js';
import { buildSynthetic } from '../../lib/synthetic.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const accessDeliveryRouter = Router();

accessDeliveryRouter.use(requireAuth(), requireRole(...ACCESS_VIEW_ROLES));

const uuid = z.string().uuid('Not a valid id');

function currentUser(req: Request) {
  const user = req.user;
  if (!user) throw new HttpError(401, 'unauthenticated', 'Sign in again');
  return { id: user.id, roles: user.roles as readonly string[] };
}

async function grantBasics(id: string) {
  const { rows } = await pool.query<{ id: string; access_type: string; purpose: string; scope: GrantScope & { analyses?: string[] } }>(
    'SELECT id, access_type, purpose, scope FROM governance.access_grants WHERE id = $1',
    [id],
  );
  if (!rows[0]) throw new HttpError(404, 'not_found', 'Access grant not found');
  return rows[0];
}

/* The approved statistics, exactly as the requester receives them. Logged. */
accessDeliveryRouter.get('/:id/statistics/preview', async (req: Request, res: Response) => {
  const id = uuid.parse(req.params.id);
  const user = currentUser(req);
  const g = await grantBasics(id);
  if (g.access_type !== 'statistics') throw new HttpError(409, 'wrong_type', 'This access is not approved statistics');
  const sections = await runStatistics(pool, g.purpose, g.scope);
  await logAccess(pool, req, {
    grantId: id,
    action: 'statistics_previewed',
    actorId: user.id,
    actorLabel: 'staff',
    details: { analyses: sections.map((s) => s.analysis) },
  });
  res.json({ sections });
});

/* The synthetic file the requester receives: columns, size and the first rows. Logged. */
accessDeliveryRouter.get('/:id/synthetic/preview', async (req: Request, res: Response) => {
  const id = uuid.parse(req.params.id);
  const user = currentUser(req);
  const g = await grantBasics(id);
  if (g.access_type !== 'synthetic') throw new HttpError(409, 'wrong_type', 'This access is not synthetic data');
  const synthetic = await buildSynthetic(pool, id, g.purpose, g.scope);
  await logAccess(pool, req, {
    grantId: id,
    action: 'synthetic_previewed',
    actorId: user.id,
    actorLabel: 'staff',
    details: { rows: synthetic.rows.length },
  });
  res.json({ columns: synthetic.columns, rows: synthetic.rows.slice(0, 10), totalRows: synthetic.rows.length });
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