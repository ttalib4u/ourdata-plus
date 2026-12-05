import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { requireActiveDevice } from '../../lib/devices.js';
import { decryptText } from '../../lib/encryption.js';
import { HttpError } from '../../lib/errors.js';
import type { LocalText } from '../../lib/screening/definition.js';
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

/* Uploaded-visit history for the signed-in health worker, from every phone they have used */

const LAGOS_DAY = `date_trunc('day', now() AT TIME ZONE 'Africa/Lagos')`;
const PERIOD_START = {
  today: `(${LAGOS_DAY}) AT TIME ZONE 'Africa/Lagos'`,
  '7d': `(${LAGOS_DAY} - interval '6 days') AT TIME ZONE 'Africa/Lagos'`,
  '30d': `(${LAGOS_DAY} - interval '29 days') AT TIME ZONE 'Africa/Lagos'`,
  all: `'-infinity'::timestamptz`,
} as const;

const PAGE_SIZE = 30;

const historySchema = z.object({
  period: z.enum(['today', '7d', '30d', 'all']).default('7d'),
  before: z.string().datetime().optional(),
});

interface HistoryRow {
  id: string;
  completed_at: Date;
  synced_at: Date;
  age_years: number;
  person_code: string;
  phc_name: string;
  first_name_enc: string | null;
  last_name_enc: string | null;
  sex: 'female' | 'male' | null;
  receipt_code: string | null;
  referral_level: 'urgent' | 'high' | null;
  referral_status: string | null;
  screenings: Array<{
    versionId: string;
    toolCode: string;
    score: number;
    maxScore: number;
    bandId: string | null;
    complete: boolean;
  }>;
}

interface ToolInfoRow {
  id: string;
  name: string;
  bands: Array<{ id: string; label: LocalText }> | null;
}

/** First name and last initial only: enough to recognise someone, no more. */
function shortName(firstEnc: string | null, lastEnc: string | null): string {
  try {
    const first = firstEnc ? decryptText(firstEnc) : '';
    const last = lastEnc ? decryptText(lastEnc) : '';
    return [first, last ? `${last.charAt(0)}.` : ''].filter(Boolean).join(' ') || 'Name unavailable';
  } catch {
    return 'Name unavailable';
  }
}

syncRouter.get('/history', async (req: Request, res: Response) => {
  await requireActiveDevice(req);
  const { period, before } = historySchema.parse(req.query);
  const userId = req.user!.id;

  const { rows: summaryRows } = await pool.query<{ today: number; last7: number; last30: number; total: number }>(
    `SELECT count(*) FILTER (WHERE completed_at >= ${PERIOD_START.today})::int AS today,
            count(*) FILTER (WHERE completed_at >= ${PERIOD_START['7d']})::int AS last7,
            count(*) FILTER (WHERE completed_at >= ${PERIOD_START['30d']})::int AS last30,
            count(*)::int AS total
       FROM clinical.visits
      WHERE worker_id = $1`,
    [userId],
  );

  const { rows } = await pool.query<HistoryRow>(
    `SELECT v.id, v.completed_at, v.synced_at, v.age_years, v.person_code,
            loc.name AS phc_name,
            p.first_name_enc, p.last_name_enc, p.sex,
            rc.code AS receipt_code,
            r.level AS referral_level, r.status AS referral_status,
            COALESCE(
              (SELECT json_agg(json_build_object(
                        'versionId', s.tool_version_id, 'toolCode', s.tool_code, 'score', s.score,
                        'maxScore', s.max_score, 'bandId', s.band_id, 'complete', s.complete)
                      ORDER BY s.completed_at)
                 FROM clinical.screenings s WHERE s.visit_id = v.id),
              '[]'::json) AS screenings
       FROM clinical.visits v
       JOIN core.locations loc ON loc.id = v.phc_id
       LEFT JOIN identity.persons p ON p.code = v.person_code
       LEFT JOIN governance.receipt_codes rc ON rc.visit_id = v.id
       LEFT JOIN clinical.referrals r ON r.visit_id = v.id
      WHERE v.worker_id = $1
        AND v.completed_at >= ${PERIOD_START[period]}
        AND ($2::timestamptz IS NULL OR v.completed_at < $2::timestamptz)
      ORDER BY v.completed_at DESC
      LIMIT ${PAGE_SIZE + 1}`,
    [userId, before ?? null],
  );
  const page = rows.slice(0, PAGE_SIZE);

  // Tool names and severity labels, from the exact tool versions used
  const versionIds = [...new Set(page.flatMap((r) => r.screenings.map((s) => s.versionId)))];
  const toolRows =
    versionIds.length > 0
      ? (
          await pool.query<ToolInfoRow>(
            `SELECT tv.id, t.name, tv.definition->'severityBands' AS bands
               FROM core.tool_versions tv
               JOIN core.screening_tools t ON t.id = tv.tool_id
              WHERE tv.id = ANY($1::uuid[])`,
            [versionIds],
          )
        ).rows
      : [];
  const toolById = new Map(toolRows.map((t) => [t.id, t]));

  const visits = page.map((r) => ({
    id: r.id,
    completedAt: r.completed_at,
    syncedAt: r.synced_at,
    phcName: r.phc_name,
    personName: shortName(r.first_name_enc, r.last_name_enc),
    personCode: r.person_code,
    ageYears: r.age_years,
    sex: r.sex,
    receiptCode: r.receipt_code,
    referral: r.referral_level ? { level: r.referral_level, status: r.referral_status ?? 'open' } : null,
    screenings: r.screenings.map((s) => {
      const tool = toolById.get(s.versionId);
      const band = tool?.bands?.find((b) => b.id === s.bandId);
      return {
        toolCode: s.toolCode,
        toolName: tool?.name ?? s.toolCode,
        score: s.score,
        maxScore: s.maxScore,
        bandLabel: band?.label ?? null,
        complete: s.complete,
      };
    }),
  }));

  await audit(req, {
    action: 'visit_history.viewed',
    entityType: 'user',
    entityId: userId,
    details: { period, shown: visits.length },
  });

  res.json({ summary: summaryRows[0], visits, hasMore: rows.length > PAGE_SIZE });
});