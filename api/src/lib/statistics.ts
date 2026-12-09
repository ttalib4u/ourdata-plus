/*
 * Approved statistics: a fixed menu of analyses the system runs itself. No person runs anything and no
 * records leave. Every result is checked automatically so no figure describes fewer than 5 people.
 */
import type { PoolClient } from 'pg';
import { pool } from '../db.js';
import type { GrantScope } from './access.js';
import { ANALYSES, type Analysis } from './analyses.js';
import { MIN_PEOPLE } from './requestReview.js';

export { ANALYSES, ANALYSIS_NEEDS, type Analysis } from './analyses.js';

type Db = PoolClient | typeof pool;

const GROUPS: Record<string, string> = { age_band: 'age_group', sex: 'sex', phc: 'phc', visit_month: 'visit_month' };

export interface Section {
  analysis: Analysis;
  title: string;
  note: string;
  columns: string[];
  rows: (string | number | null)[][];
}

export interface Rec {
  visit_id: string;
  person_code: string;
  tool_code: string;
  score: number;
  band_id: string | null;
  age_group: string;
  sex: string;
  phc: string;
  visit_month: string;
}

const round = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
function sd(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Two-sided 95% critical value of the t distribution. */
function t95(df: number): number {
  const table = [12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.1, 2.09, 2.09];
  if (df < 1) return Number.NaN;
  if (df <= 20) return table[Math.floor(df) - 1];
  if (df <= 30) return 2.06;
  if (df <= 60) return 2.01;
  return 1.98 - Math.min(0.02, 2 / df);
}

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    m.set(k, [...(m.get(k) ?? []), it]);
  }
  return m;
}

async function loadRecords(db: Db, purpose: string, scope: GrantScope): Promise<Rec[]> {
  const { rows } = await db.query<Rec>(
    `SELECT DISTINCT ON (v.id, s.tool_code)
            v.id AS visit_id, v.person_code, s.tool_code, s.score, s.band_id,
            CASE WHEN v.age_years < 25 THEN '18-24' WHEN v.age_years < 35 THEN '25-34'
                 WHEN v.age_years < 45 THEN '35-44' WHEN v.age_years < 55 THEN '45-54'
                 WHEN v.age_years < 65 THEN '55-64' ELSE '65+' END AS age_group,
            p.sex, l.name AS phc, to_char(v.completed_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM') AS visit_month
       FROM clinical.visits v
       JOIN clinical.screenings s ON s.visit_id = v.id AND s.complete AND s.score IS NOT NULL
       JOIN governance.current_consents cc
         ON cc.person_code = v.person_code AND cc.purpose = $5 AND cc.answer = 'yes'
       JOIN identity.persons p ON p.code = v.person_code
       JOIN core.locations l ON l.id = v.phc_id
      WHERE s.tool_code = ANY($1::text[])
        AND v.completed_at >= $2::date
        AND v.completed_at < $3::date + 1
        AND (cardinality($4::uuid[]) = 0 OR v.phc_id = ANY($4::uuid[]))`,
    [scope.tools, scope.periodFrom, scope.periodTo, scope.phcIds, purpose],
  );
  return rows.map((r) => ({ ...r, score: Number(r.score) }));
}

const people = (recs: Rec[]) => new Set(recs.map((r) => r.person_code)).size;
const hidden = `<${MIN_PEOPLE}`;

/* ---------- The analyses ---------- */

function averageScore(recs: Rec[], groups: string[]): Section {
  const cols = groups.map((g) => GROUPS[g]);
  const rows: Section['rows'] = [];
  const byKey = groupBy(recs, (r) => [r.tool_code, ...cols.map((c) => r[c as keyof Rec])].join('\u0001'));
  for (const [key, list] of [...byKey].sort(([a], [b]) => a.localeCompare(b))) {
    const n = people(list);
    const scores = list.map((r) => r.score);
    rows.push([...key.split('\u0001'), n < MIN_PEOPLE ? hidden : n, n < MIN_PEOPLE ? null : round(mean(scores)), n < MIN_PEOPLE ? null : round(sd(scores))]);
  }
  return {
    analysis: 'average_score',
    title: 'Average score',
    note: `Average and standard deviation of the questionnaire score${cols.length ? `, by ${cols.join(' and ')}` : ''}.`,
    columns: ['questionnaire', ...cols, 'people', 'average', 'sd'],
    rows,
  };
}

function severityRates(recs: Rec[], groups: string[]): Section {
  const cols = groups.map((g) => GROUPS[g]);
  const rows: Section['rows'] = [];
  const byKey = groupBy(recs, (r) => [r.tool_code, ...cols.map((c) => r[c as keyof Rec])].join('\u0001'));
  for (const [key, list] of [...byKey].sort(([a], [b]) => a.localeCompare(b))) {
    const total = list.length;
    const bands = [...groupBy(list, (r) => r.band_id ?? 'not_banded')]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([band, inBand]) => ({ band, inBand, n: people(inBand), hide: total < MIN_PEOPLE || people(inBand) < MIN_PEOPLE }));
    // If only one level is hidden, it could be worked out from the group total, so hide the next smallest too.
    if (bands.filter((b) => b.hide).length === 1 && bands.length > 1) {
      const next = bands.filter((b) => !b.hide).sort((a, b) => a.n - b.n)[0];
      if (next) next.hide = true;
    }
    for (const b of bands) {
      rows.push([...key.split('\u0001'), b.band, b.hide ? hidden : b.n, b.hide ? null : round((100 * b.inBand.length) / total, 1)]);
    }
  }
  return {
    analysis: 'severity_rates',
    title: 'How common each severity level is',
    note: `Share of completed questionnaires in each severity level${cols.length ? `, by ${cols.join(' and ')}` : ''}.`,
    columns: ['questionnaire', ...cols, 'severity', 'people', 'percent'],
    rows,
  };
}

function groupDifference(recs: Rec[], fields: string[]): Section {
  const rows: Section['rows'] = [];
  for (const g of ['sex', 'phc'].filter((f) => fields.includes(f))) {
    const col = GROUPS[g] as keyof Rec;
    for (const [tool, list] of groupBy(recs, (r) => r.tool_code)) {
      const levels = [...groupBy(list, (r) => String(r[col]))].sort(([a], [b]) => a.localeCompare(b));
      if (levels.length !== 2) {
        rows.push([tool, col, levels.map(([l]) => l).join(' vs '), null, null, null, null, 'Needs exactly two groups']);
        continue;
      }
      const [[aName, a], [bName, b]] = levels;
      if (people(a) < MIN_PEOPLE || people(b) < MIN_PEOPLE) {
        rows.push([tool, col, `${aName} vs ${bName}`, null, null, null, null, `A group has fewer than ${MIN_PEOPLE} people`]);
        continue;
      }
      const xa = a.map((r) => r.score);
      const xb = b.map((r) => r.score);
      const diff = mean(xa) - mean(xb);
      const va = sd(xa) ** 2 / xa.length;
      const vb = sd(xb) ** 2 / xb.length;
      const se = Math.sqrt(va + vb);
      const df = (va + vb) ** 2 / ((va ** 2) / (xa.length - 1) + (vb ** 2) / (xb.length - 1) || 1);
      const t = t95(df);
      rows.push([tool, col, `${aName} minus ${bName}`, round(diff), round(diff - t * se), round(diff + t * se), `${xa.length} / ${xb.length}`, '']);
    }
  }
  return {
    analysis: 'group_difference',
    title: 'Difference between groups',
    note: 'Difference in average score between two groups, with a 95% confidence interval (Welch). If the interval includes 0, the groups may not really differ.',
    columns: ['questionnaire', 'grouped_by', 'comparison', 'difference', 'ci_low', 'ci_high', 'questionnaires_per_group', 'note'],
    rows,
  };
}

function monthlyTrend(recs: Rec[]): Section {
  const rows: Section['rows'] = [];
  const byKey = groupBy(recs, (r) => `${r.tool_code}\u0001${r.visit_month}`);
  for (const [key, list] of [...byKey].sort(([a], [b]) => a.localeCompare(b))) {
    const n = people(list);
    rows.push([...key.split('\u0001'), n < MIN_PEOPLE ? hidden : n, n < MIN_PEOPLE ? null : round(mean(list.map((r) => r.score)))]);
  }
  return {
    analysis: 'monthly_trend',
    title: 'Trend by month',
    note: 'People screened and average score each month.',
    columns: ['questionnaire', 'visit_month', 'people', 'average'],
    rows,
  };
}

function correlation(recs: Rec[], tools: string[]): Section {
  const rows: Section['rows'] = [];
  const byVisit = groupBy(recs, (r) => r.visit_id);
  for (let i = 0; i < tools.length; i++) {
    for (let j = i + 1; j < tools.length; j++) {
      const pairs: [number, number][] = [];
      for (const list of byVisit.values()) {
        const a = list.find((r) => r.tool_code === tools[i]);
        const b = list.find((r) => r.tool_code === tools[j]);
        if (a && b) pairs.push([a.score, b.score]);
      }
      const n = pairs.length;
      if (n < 10) {
        rows.push([tools[i], tools[j], null, null, null, n < MIN_PEOPLE ? hidden : n, 'Needs at least 10 visits with both']);
        continue;
      }
      const mx = mean(pairs.map((p) => p[0]));
      const my = mean(pairs.map((p) => p[1]));
      const cov = pairs.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0);
      const vx = pairs.reduce((s, [x]) => s + (x - mx) ** 2, 0);
      const vy = pairs.reduce((s, [, y]) => s + (y - my) ** 2, 0);
      const r = vx && vy ? cov / Math.sqrt(vx * vy) : 0;
      const z = Math.atanh(Math.max(-0.999999, Math.min(0.999999, r)));
      const half = 1.96 / Math.sqrt(n - 3);
      rows.push([tools[i], tools[j], round(r, 3), round(Math.tanh(z - half), 3), round(Math.tanh(z + half), 3), n, '']);
    }
  }
  return {
    analysis: 'correlation',
    title: 'Correlation between questionnaires',
    note: 'Pearson correlation between two questionnaire scores from the same visit, with a 95% confidence interval.',
    columns: ['questionnaire_a', 'questionnaire_b', 'r', 'ci_low', 'ci_high', 'visits', 'note'],
    rows,
  };
}

/** Solves A x = b by Gauss-Jordan elimination. Returns the inverse of A too. */
function solve(A: number[][], b: number[]): { x: number[]; inv: number[][] } | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i], ...Array.from({ length: n }, (_, k) => (k === i ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-10) return null;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    for (let k = 0; k < M[c].length; k++) M[c][k] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      if (f) for (let k = 0; k < M[r].length; k++) M[r][k] -= f * M[c][k];
    }
  }
  return { x: M.map((row) => row[n]), inv: M.map((row) => row.slice(n + 1)) };
}

function regression(recs: Rec[], fields: string[]): Section {
  const rows: Section['rows'] = [];
  const predictors = ['age_band', 'sex', ...(fields.includes('phc') ? ['phc'] : [])].map((f) => GROUPS[f] as keyof Rec);

  for (const [tool, list] of groupBy(recs, (r) => r.tool_code)) {
    // Each level becomes a 0/1 column; the first level is the reference. Small levels are refused.
    const levels = predictors.map((p) => [...new Set(list.map((r) => String(r[p])))].sort());
    const small = predictors.flatMap((p, i) =>
      levels[i].filter((lv) => people(list.filter((r) => String(r[p]) === lv)) < MIN_PEOPLE).map((lv) => `${p} ${lv}`),
    );
    const terms = ['intercept', ...predictors.flatMap((p, i) => levels[i].slice(1).map((lv) => `${p}: ${lv}`))];
    if (small.length || list.length < Math.max(30, terms.length * 10)) {
      rows.push([tool, 'model not run', null, null, null, null, small.length ? `Fewer than ${MIN_PEOPLE} people in: ${small.join(', ')}` : `Needs at least ${Math.max(30, terms.length * 10)} questionnaires`]);
      continue;
    }
    const X = list.map((r) => [1, ...predictors.flatMap((p, i) => levels[i].slice(1).map((lv) => (String(r[p]) === lv ? 1 : 0)))]);
    const y = list.map((r) => r.score);
    const k = terms.length;
    const XtX = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_, b) => X.reduce((s, row) => s + row[a] * row[b], 0)));
    const Xty = Array.from({ length: k }, (_, a) => X.reduce((s, row, i) => s + row[a] * y[i], 0));
    const sol = solve(XtX, Xty);
    if (!sol) {
      rows.push([tool, 'model not run', null, null, null, null, 'The groups overlap too much to separate']);
      continue;
    }
    const fitted = X.map((row) => row.reduce((s, v, a) => s + v * sol.x[a], 0));
    const sse = y.reduce((s, v, i) => s + (v - fitted[i]) ** 2, 0);
    const my = mean(y);
    const sst = y.reduce((s, v) => s + (v - my) ** 2, 0);
    const df = list.length - k;
    const s2 = sse / df;
    const t = t95(df);
    terms.forEach((term, a) => {
      const se = Math.sqrt(s2 * sol.inv[a][a]);
      rows.push([tool, term, round(sol.x[a]), round(se), round(sol.x[a] - t * se), round(sol.x[a] + t * se), a === 0 ? `n=${list.length}, R²=${round(1 - sse / sst, 3)}` : '']);
    });
  }
  return {
    analysis: 'regression',
    title: 'Linear regression',
    note: `Score explained by ${predictors.join(', ')}. Each estimate is the difference from the first group of that kind (the reference), holding the others equal, with a 95% confidence interval.`,
    columns: ['questionnaire', 'term', 'estimate', 'se', 'ci_low', 'ci_high', 'note'],
    rows,
  };
}

/** Runs every approved analysis for a grant, from people's current consent. */
export async function runStatistics(db: Db, purpose: string, scope: GrantScope & { analyses?: string[] }): Promise<Section[]> {
  return computeSections(await loadRecords(db, purpose, scope), scope);
}

/** The analyses themselves, on records already loaded. Separate so they can be tested without a database. */
export function computeSections(recs: Rec[], scope: GrantScope & { analyses?: string[] }): Section[] {
  const groups = scope.fields.filter((f) => f in GROUPS && f !== 'visit_month');
  const analyses = (scope.analyses ?? []).filter((a): a is Analysis => (ANALYSES as readonly string[]).includes(a));
  return analyses.map((a) => {
    switch (a) {
      case 'average_score':
        return averageScore(recs, groups);
      case 'severity_rates':
        return severityRates(recs, groups);
      case 'group_difference':
        return groupDifference(recs, scope.fields);
      case 'monthly_trend':
        return monthlyTrend(recs);
      case 'correlation':
        return correlation(recs, scope.tools);
      case 'regression':
        return regression(recs, scope.fields);
    }
  });
}

function cell(v: string | number | null): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function statisticsToCsv(sections: Section[], header: string[]): string {
  const lines = header.map((h) => `# ${h}`);
  for (const s of sections) {
    lines.push('', `# ${s.title}`, `# ${s.note}`, s.columns.join(','));
    for (const r of s.rows) lines.push(r.map(cell).join(','));
  }
  return `${lines.join('\n')}\n`;
}