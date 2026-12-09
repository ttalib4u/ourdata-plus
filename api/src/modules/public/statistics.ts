/*
 * Open community statistics: published for anyone, no request needed. Only people who said yes to their
 * answers being used for community planning are counted, and any figure about fewer than 5 people is hidden.
 */
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { pool } from '../../db.js';
import { MIN_PEOPLE } from '../../lib/requestReview.js';
import { runStatistics, type Section } from '../../lib/statistics.js';

export const publicStatisticsRouter = Router();

const limit = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  validate: { trustProxy: false },
  message: { error: 'too_many_requests', message: 'Too many requests. Wait a minute and try again.' },
});

const hide = (n: number) => (n < MIN_PEOPLE ? null : n);
const HIDDEN = `<${MIN_PEOPLE}`;

type Row = (string | number | null)[];

/**
 * When a total is published, a single hidden figure can be worked out by subtraction.
 * So if exactly one figure in a group is hidden, the next smallest is hidden too.
 */
function protectGroup(rows: Row[], countCol: number, percentCol?: number) {
  const hidden = rows.filter((r) => r[countCol] === HIDDEN);
  if (hidden.length !== 1 || rows.length < 2) return false;
  const next = rows.filter((r) => r[countCol] !== HIDDEN).sort((a, b) => Number(a[countCol]) - Number(b[countCol]))[0];
  if (!next) return false;
  next[countCol] = HIDDEN;
  if (percentCol !== undefined) next[percentCol] = null;
  for (let c = countCol + 1; c < next.length; c++) next[c] = null;
  return true;
}

/**
 * Severity by PHC is published next to the overall severity, so a figure hidden in one PHC could be worked out
 * from the overall figure. Hide a level in every PHC if it is hidden in any, and repeat until nothing changes.
 */
function protectAcrossPhcs(section: Section) {
  const [toolCol, phcCol, bandCol, countCol, pctCol] = [0, 1, 2, 3, 4];
  for (let changed = true; changed; ) {
    changed = false;
    const keys = new Set(section.rows.map((r) => `${r[toolCol]}\u0001${r[bandCol]}`));
    for (const key of keys) {
      const same = section.rows.filter((r) => `${r[toolCol]}\u0001${r[bandCol]}` === key);
      if (same.some((r) => r[countCol] === HIDDEN) && same.some((r) => r[countCol] !== HIDDEN)) {
        for (const r of same) {
          r[countCol] = HIDDEN;
          r[pctCol] = null;
        }
        changed = true;
      }
    }
    const groups = new Set(section.rows.map((r) => `${r[toolCol]}\u0001${r[phcCol]}`));
    for (const key of groups) {
      if (protectGroup(section.rows.filter((r) => `${r[toolCol]}\u0001${r[phcCol]}` === key), countCol, pctCol)) changed = true;
    }
  }
}

interface CommunityStatistics {
  generatedAt: string;
  periodFrom: string;
  periodTo: string;
  minPeople: number;
  peopleScreened: number | null;
  byPhc: { phc: string; people: number | null }[];
  severity: Section[];
  severityByPhc: Section[];
  monthly: Section[];
  referrals: { month: string; people: number | null }[];
  referralsTotal: number | null;
  governance: {
    requestsReceived: number;
    beingReviewed: number;
    approved: number;
    declined: number;
    stopped: number;
    accessOpen: number;
    dataReleases: number;
  };
}

let cache: { at: number; data: CommunityStatistics } | null = null;
const CACHE_MS = 10 * 60 * 1000;

async function build(): Promise<CommunityStatistics> {
  const today = new Date();
  const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1));
  const periodFrom = from.toISOString().slice(0, 10);
  const periodTo = today.toISOString().slice(0, 10);

  const { rows: tools } = await pool.query<{ code: string }>(
    `SELECT DISTINCT t.code FROM core.screening_tools t
       JOIN core.tool_versions v ON v.tool_id = t.id AND v.status = 'published' ORDER BY t.code`,
  );
  const scope = { tools: tools.map((t) => t.code), phcIds: [], periodFrom, periodTo };

  const consented = `
    FROM clinical.visits v
    JOIN governance.current_consents cc
      ON cc.person_code = v.person_code AND cc.purpose = 'planning' AND cc.answer = 'yes'
   WHERE v.completed_at >= $1::date AND v.completed_at < $2::date + 1`;

  const { rows: total } = await pool.query<{ n: string }>(`SELECT count(DISTINCT v.person_code) AS n ${consented}`, [periodFrom, periodTo]);
  const { rows: byPhc } = await pool.query<{ phc: string; n: string }>(
    `SELECT l.name AS phc, count(DISTINCT v.person_code) AS n ${consented.replace('FROM clinical.visits v', 'FROM clinical.visits v JOIN core.locations l ON l.id = v.phc_id')}
      GROUP BY l.name ORDER BY l.name`,
    [periodFrom, periodTo],
  );
  const { rows: referrals } = await pool.query<{ month: string; n: string }>(
    `SELECT to_char(r.raised_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM') AS month, count(DISTINCT r.person_code) AS n
       FROM clinical.referrals r
       JOIN governance.current_consents cc
         ON cc.person_code = r.person_code AND cc.purpose = 'planning' AND cc.answer = 'yes'
      WHERE r.raised_at >= $1::date AND r.raised_at < $2::date + 1
      GROUP BY 1 ORDER BY 1`,
    [periodFrom, periodTo],
  );

  const [severity, severityByPhc, monthly] = await Promise.all([
    runStatistics(pool, 'planning', { ...scope, fields: ['severity'], analyses: ['severity_rates'] }),
    runStatistics(pool, 'planning', { ...scope, fields: ['severity', 'phc'], analyses: ['severity_rates'] }),
    runStatistics(pool, 'planning', { ...scope, fields: ['scores', 'visit_month'], analyses: ['monthly_trend'] }),
  ]);

  const { rows: gov } = await pool.query<Record<string, string>>(
    `SELECT
       (SELECT count(*) FROM governance.data_requests) AS received,
       (SELECT count(*) FROM governance.data_requests WHERE status IN ('submitted', 'needs_info', 'under_review', 'with_council')) AS reviewing,
       (SELECT count(*) FROM governance.council_decisions WHERE outcome = 'approved') AS approved,
       (SELECT count(*) FROM governance.council_decisions WHERE outcome = 'declined') AS declined,
       (SELECT count(*) FROM governance.request_events WHERE event = 'stopped') AS stopped,
       (SELECT count(*) FROM governance.access_grants WHERE status = 'active' AND ends_at > now()) AS open,
       (SELECT count(*) FROM governance.access_log WHERE actor_label = 'requester') AS releases`,
  );
  const g = gov[0];

  // A PHC count hidden next to a published total could be worked out, so then hide them all.
  const phcCounts = byPhc.map((r) => ({ phc: r.phc, people: hide(Number(r.n)) }));
  if (phcCounts.some((r) => r.people === null)) for (const r of phcCounts) r.people = null;

  protectAcrossPhcs(severityByPhc[0]);
  for (const tool of new Set(monthly[0].rows.map((r) => r[0]))) {
    protectGroup(monthly[0].rows.filter((r) => r[0] === tool), 2);
  }

  const referralRows: Row[] = referrals.map((r) => [r.month, Number(r.n) < MIN_PEOPLE ? HIDDEN : Number(r.n)]);
  protectGroup(referralRows, 1);
  const referralsTotal = referrals.reduce((a, r) => a + Number(r.n), 0);

  return {
    generatedAt: new Date().toISOString(),
    periodFrom,
    periodTo,
    minPeople: MIN_PEOPLE,
    peopleScreened: hide(Number(total[0].n)),
    byPhc: phcCounts,
    severity,
    severityByPhc,
    monthly,
    referrals: referralRows.map((r) => ({ month: String(r[0]), people: r[1] === HIDDEN ? null : Number(r[1]) })),
    referralsTotal: hide(referralsTotal),
    governance: {
      requestsReceived: Number(g.received),
      beingReviewed: Number(g.reviewing),
      approved: Number(g.approved),
      declined: Number(g.declined),
      stopped: Number(g.stopped),
      accessOpen: Number(g.open),
      dataReleases: Number(g.releases),
    },
  };
}

publicStatisticsRouter.get('/statistics', limit, async (_req: Request, res: Response) => {
  if (!cache || Date.now() - cache.at > CACHE_MS) cache = { at: Date.now(), data: await build() };
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json(cache.data);
});