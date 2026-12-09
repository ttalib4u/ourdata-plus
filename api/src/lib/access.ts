/* Access grants: what an approved requester may receive, for how long, and the counts they get. */
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { pool } from '../db.js';
import { MIN_PEOPLE } from './requestReview.js';

export const ACCESS_VIEW_ROLES = ['system_admin', 'host_admin', 'safety_committee'] as const;
export const ACCESS_ADMIN_ROLES = ['system_admin', 'host_admin'] as const;

export type StoredGrantStatus = 'awaiting_agreement' | 'awaiting_payment' | 'active' | 'revoked' | 'closed';
export type GrantStatus = StoredGrantStatus | 'expired';

export interface GrantScope {
  tools: string[];
  fields: string[];
  phcIds: string[];
  periodFrom: string;
  periodTo: string;
}

/** An active grant past its end date is expired. Nobody has to remember to switch it off. */
export function effectiveStatus(status: StoredGrantStatus, endsAt: Date | null, now = new Date()): GrantStatus {
  if (status === 'active' && endsAt && endsAt.getTime() <= now.getTime()) return 'expired';
  return status;
}

export function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

type Db = PoolClient | typeof pool;

export async function logAccess(
  db: Db,
  req: Request | null,
  entry: { grantId: string; action: string; actorId: string | null; actorLabel: string; details?: Record<string, unknown> },
) {
  await db.query(
    `INSERT INTO governance.access_log (grant_id, action, actor_id, actor_label, ip_address, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [entry.grantId, entry.action, entry.actorId, entry.actorLabel, req?.ip ?? null, entry.details ?? {}],
  );
}

/* ---------- Counts only: tables with small numbers hidden ---------- */

/** Which requested kinds of data become table columns. Scores become an average, not a column. */
const DIMENSIONS: Record<string, { column: string; sql: string }> = {
  severity: { column: 'severity', sql: `coalesce(sc.band_id, 'not_banded')` },
  age_band: {
    column: 'age_group',
    sql: `CASE WHEN sc.age_years < 25 THEN '18-24' WHEN sc.age_years < 35 THEN '25-34'
               WHEN sc.age_years < 45 THEN '35-44' WHEN sc.age_years < 55 THEN '45-54'
               WHEN sc.age_years < 65 THEN '55-64' ELSE '65+' END`,
  },
  sex: { column: 'sex', sql: 'p.sex' },
  phc: { column: 'phc', sql: 'l.name' },
  visit_month: { column: 'visit_month', sql: 'sc.visit_month' },
};

export interface CountRow {
  tool: string;
  values: Record<string, string>;
  people: number | null;
  meanScore: number | null;
  suppressed: boolean;
}

export interface CountTables {
  columns: string[];
  includesScores: boolean;
  rows: CountRow[];
  totals: { tool: string; people: number | null }[];
  suppressedCells: number;
  minPeople: number;
}

/**
 * Builds the tables a counts-only grant allows: only people whose current choice allows the purpose,
 * only the approved questionnaires, PHCs, period and kinds of data. Any cell under 5 people is hidden.
 */
export async function buildCountTables(db: Db, purpose: string, scope: GrantScope): Promise<CountTables> {
  const dims = scope.fields.filter((f) => f in DIMENSIONS);
  const includesScores = scope.fields.includes('scores');
  const select = dims.map((f) => `${DIMENSIONS[f].sql} AS ${DIMENSIONS[f].column}`);
  const group = dims.map((f) => DIMENSIONS[f].column);

  const { rows } = await db.query<Record<string, string | null> & { tool_code: string; people: string; mean_score: string | null }>(
    `WITH sc AS (
       SELECT DISTINCT ON (v.id, s.tool_code)
              v.person_code, s.tool_code, s.score, s.band_id, v.phc_id, v.age_years,
              to_char(v.completed_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM') AS visit_month
         FROM clinical.visits v
         JOIN clinical.screenings s ON s.visit_id = v.id AND s.complete
         JOIN governance.current_consents cc
           ON cc.person_code = v.person_code AND cc.purpose = $5 AND cc.answer = 'yes'
        WHERE s.tool_code = ANY($1::text[])
          AND v.completed_at >= $2::date
          AND v.completed_at < $3::date + 1
          AND (cardinality($4::uuid[]) = 0 OR v.phc_id = ANY($4::uuid[]))
     )
     SELECT sc.tool_code${select.length ? `, ${select.join(', ')}` : ''},
            count(DISTINCT sc.person_code) AS people,
            round(avg(sc.score)::numeric, 1) AS mean_score
       FROM sc
       JOIN identity.persons p ON p.code = sc.person_code
       JOIN core.locations l ON l.id = sc.phc_id
      GROUP BY ${group.length ? `GROUPING SETS ((sc.tool_code, ${group.join(', ')}), (sc.tool_code))` : 'sc.tool_code'}
      ORDER BY sc.tool_code${group.length ? `, ${group.join(', ')}` : ''}`,
    [scope.tools, scope.periodFrom, scope.periodTo, scope.phcIds, purpose],
  );

  const columns = dims.map((f) => DIMENSIONS[f].column);
  const out: CountRow[] = [];
  const totals: CountTables['totals'] = [];
  let suppressedCells = 0;

  for (const row of rows) {
    const people = Number(row.people);
    const hide = people < MIN_PEOPLE;
    // The grouping-set row with every column empty is the total for that questionnaire.
    const isTotal = columns.length > 0 && columns.every((c) => row[c] === null);
    if (isTotal || columns.length === 0) {
      totals.push({ tool: row.tool_code, people: hide ? null : people });
      if (columns.length > 0) continue;
    }
    if (hide) suppressedCells++;
    out.push({
      tool: row.tool_code,
      values: Object.fromEntries(columns.map((c) => [c, String(row[c] ?? '')])),
      people: hide ? null : people,
      meanScore: hide || !includesScores || row.mean_score === null ? null : Number(row.mean_score),
      suppressed: hide,
    });
  }

  return { columns, includesScores, rows: out, totals, suppressedCells, minPeople: MIN_PEOPLE };
}

function csvCell(value: string | number | null): string {
  const text = value === null ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function tablesToCsv(t: CountTables, header: string[]): string {
  const lines = header.map((h) => `# ${h}`);
  const cols = ['questionnaire', ...t.columns, 'people', ...(t.includesScores ? ['mean_score'] : [])];
  lines.push(cols.join(','));
  for (const r of t.rows) {
    lines.push(
      [
        r.tool,
        ...t.columns.map((c) => r.values[c]),
        r.suppressed ? `<${t.minPeople}` : r.people,
        ...(t.includesScores ? [r.suppressed ? '' : r.meanScore] : []),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}