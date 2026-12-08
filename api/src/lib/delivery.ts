/* Delivery for "Analysis run for you" (checked outputs) and "Anonymised extract" (records with new codes). */
import { createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';
import { config } from '../config.js';
import { pool } from '../db.js';
import type { GrantScope } from './access.js';

type Db = PoolClient | typeof pool;

/** Largest output the data steward can upload, and the largest the requester can download. */
export const MAX_OUTPUT_CHARS = 1_000_000;

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * A code for one person that is the same within one grant and different in every other grant,
 * so two extracts can never be joined to follow the same person. It cannot be turned back into
 * the person's own code without the server's secret key.
 */
export function extractCode(grantId: string, personCode: string): string {
  const digest = createHmac('sha256', Buffer.from(config.DATA_ENCRYPTION_KEY, 'base64'))
    .update(`extract:${grantId}:${personCode}`)
    .digest();
  let out = '';
  for (let i = 0; i < 10; i++) out += ALPHABET[digest[i] % ALPHABET.length];
  return `X${out}`;
}

const AGE_GROUP = `CASE WHEN v.age_years < 25 THEN '18-24' WHEN v.age_years < 35 THEN '25-34'
                        WHEN v.age_years < 45 THEN '35-44' WHEN v.age_years < 55 THEN '45-54'
                        WHEN v.age_years < 65 THEN '55-64' ELSE '65+' END`;

export interface Extract {
  columns: string[];
  rows: (string | number | null)[][];
  people: number;
}

/**
 * Builds an anonymised extract: one row per completed questionnaire, only for people whose current
 * choice allows the purpose, with only the approved kinds of data. No names, phone numbers, ID,
 * exact ages or dates: age is a group and the date is the month.
 */
export async function buildExtract(db: Db, grantId: string, purpose: string, scope: GrantScope): Promise<Extract> {
  const { rows } = await db.query<{
    person_code: string;
    tool_code: string;
    score: number | null;
    band_id: string | null;
    answers: Record<string, number>;
    age_group: string;
    sex: string;
    phc: string;
    visit_month: string;
  }>(
    `SELECT v.person_code, s.tool_code, s.score, s.band_id, s.answers, ${AGE_GROUP} AS age_group, p.sex,
            l.name AS phc, to_char(v.completed_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM') AS visit_month
       FROM clinical.visits v
       JOIN clinical.screenings s ON s.visit_id = v.id AND s.complete
       JOIN governance.current_consents cc
         ON cc.person_code = v.person_code AND cc.purpose = $5 AND cc.answer = 'yes'
       JOIN identity.persons p ON p.code = v.person_code
       JOIN core.locations l ON l.id = v.phc_id
      WHERE s.tool_code = ANY($1::text[])
        AND v.completed_at >= $2::date
        AND v.completed_at < $3::date + 1
        AND (cardinality($4::uuid[]) = 0 OR v.phc_id = ANY($4::uuid[]))
      ORDER BY v.completed_at, s.tool_code`,
    [scope.tools, scope.periodFrom, scope.periodTo, scope.phcIds, purpose],
  );

  const has = (f: string) => scope.fields.includes(f);
  // One column per question, for each questionnaire, in a stable order.
  const itemColumns = has('item_answers')
    ? [...new Set(rows.flatMap((r) => Object.keys(r.answers ?? {}).map((q) => `${r.tool_code}_${q}`)))].sort((a, b) =>
        a.localeCompare(b, 'en', { numeric: true }),
      )
    : [];

  const columns = [
    'record_id',
    'questionnaire',
    ...(has('visit_month') ? ['visit_month'] : []),
    ...(has('phc') ? ['phc'] : []),
    ...(has('age_band') ? ['age_group'] : []),
    ...(has('sex') ? ['sex'] : []),
    ...(has('scores') ? ['score'] : []),
    ...(has('severity') ? ['severity'] : []),
    ...itemColumns,
  ];

  const out = rows.map((r) => [
    extractCode(grantId, r.person_code),
    r.tool_code,
    ...(has('visit_month') ? [r.visit_month] : []),
    ...(has('phc') ? [r.phc] : []),
    ...(has('age_band') ? [r.age_group] : []),
    ...(has('sex') ? [r.sex] : []),
    ...(has('scores') ? [r.score] : []),
    ...(has('severity') ? [r.band_id] : []),
    ...itemColumns.map((c) => {
      const [tool, ...rest] = c.split('_');
      return tool === r.tool_code ? (r.answers?.[rest.join('_')] ?? null) : null;
    }),
  ]);

  return { columns, rows: out, people: new Set(rows.map((r) => r.person_code)).size };
}

function csvCell(value: string | number | null): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function extractToCsv(e: Extract, header: string[]): string {
  const lines = header.map((h) => `# ${h}`);
  lines.push(e.columns.join(','));
  for (const r of e.rows) lines.push(r.map(csvCell).join(','));
  return `${lines.join('\n')}\n`;
}