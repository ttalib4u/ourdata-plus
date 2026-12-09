/*
 * Synthetic data: made-up records with the same overall patterns as the real ones. Nobody in them is a real
 * person. Built only from summaries of groups of at least 10, so no single person shapes the result.
 *
 * How each made-up record is made, for each questionnaire:
 *   1. Age group, sex, PHC and month are drawn separately from how common each is (rare values are dropped).
 *   2. The severity level is drawn from how common it is for that age group and sex (or a wider group if small).
 *   3. Each answer is drawn from how people at that severity level answered that question.
 *   4. The score is the sum of the answers, and the severity level is worked out again from the score.
 */
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../db.js';
import type { GrantScope } from './access.js';
import { scoreOf } from './screening/engine.js';
import type { ToolDefinition } from './screening/definition.js';

type Db = PoolClient | typeof pool;

/** Smallest group whose summary may shape the synthetic data. */
export const MIN_GROUP = 10;
/** Values seen in fewer people than this are left out entirely. */
const MIN_VALUE = 5;

export interface Synthetic {
  columns: string[];
  rows: (string | number | null)[][];
}

export interface Real {
  person_code: string;
  tool_code: string;
  band_id: string | null;
  answers: Record<string, number>;
  age_group: string;
  sex: string;
  phc: string;
  visit_month: string;
}

/** A small random number generator that gives the same numbers for the same seed. */
export function seededRandom(seedText: string): () => number {
  let a = createHash('sha256').update(seedText).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function draw<T>(rand: () => number, counts: Map<T, number>): T {
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (const [value, n] of counts) {
    r -= n;
    if (r < 0) return value;
  }
  return [...counts.keys()][counts.size - 1];
}

function tally<T>(items: T[]): Map<T, number> {
  const m = new Map<T, number>();
  for (const it of items) m.set(it, (m.get(it) ?? 0) + 1);
  return m;
}

/** How often each value appears, keeping only values seen in at least MIN_VALUE different people. */
function commonValues(rows: Real[], key: keyof Real): Map<string, number> {
  const people = new Map<string, Set<string>>();
  for (const r of rows) {
    const v = String(r[key]);
    people.set(v, (people.get(v) ?? new Set()).add(r.person_code));
  }
  const out = new Map<string, number>();
  for (const [v, set] of people) if (set.size >= MIN_VALUE) out.set(v, rows.filter((r) => String(r[key]) === v).length);
  return out;
}

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export async function buildSynthetic(db: Db, grantId: string, purpose: string, scope: GrantScope): Promise<Synthetic> {
  const { rows: real } = await db.query<Real>(
    `SELECT v.person_code, s.tool_code, s.band_id, s.answers,
            CASE WHEN v.age_years < 25 THEN '18-24' WHEN v.age_years < 35 THEN '25-34'
                 WHEN v.age_years < 45 THEN '35-44' WHEN v.age_years < 55 THEN '45-54'
                 WHEN v.age_years < 65 THEN '55-64' ELSE '65+' END AS age_group,
            p.sex, l.name AS phc, to_char(v.completed_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM') AS visit_month
       FROM clinical.visits v
       JOIN clinical.screenings s ON s.visit_id = v.id AND s.complete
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

  const { rows: defs } = await db.query<{ code: string; definition: ToolDefinition }>(
    `SELECT DISTINCT ON (t.code) t.code, v.definition
       FROM core.tool_versions v JOIN core.screening_tools t ON t.id = v.tool_id
      WHERE v.status = 'published' AND t.code = ANY($1::text[])
      ORDER BY t.code, v.version DESC`,
    [scope.tools],
  );

  return makeSynthetic(real, defs, grantId, scope);
}

/** The generator itself, on records already loaded. Separate so it can be tested without a database. */
export function makeSynthetic(
  real: Real[],
  defs: { code: string; definition: ToolDefinition }[],
  grantId: string,
  scope: GrantScope,
): Synthetic {
  const has = (f: string) => scope.fields.includes(f);
  // The same grant always gives the same file, so downloading many times reveals nothing more.
  const rand = seededRandom(`synthetic:${grantId}`);
  const made: { base: (string | number | null)[]; code: string; answers: Record<string, number> }[] = [];
  const itemColumns: string[] = [];

  for (const { code, definition: def } of defs) {
    const rows = real.filter((r) => r.tool_code === code);
    if (new Set(rows.map((r) => r.person_code)).size < MIN_GROUP) continue;

    const ages = commonValues(rows, 'age_group');
    const sexes = commonValues(rows, 'sex');
    const phcs = commonValues(rows, 'phc');
    const months = commonValues(rows, 'visit_month');
    if (has('item_answers')) itemColumns.push(...def.questions.map((q) => `${code}_${q.id}`));

    // Severity by age group and sex, falling back to age group, then to everyone.
    const bandsFor = (age: string, sex: string) => {
      for (const group of [
        rows.filter((r) => r.age_group === age && r.sex === sex),
        rows.filter((r) => r.age_group === age),
        rows,
      ]) {
        if (group.length >= MIN_GROUP) return tally(group.map((r) => r.band_id ?? 'none'));
      }
      return tally(rows.map((r) => r.band_id ?? 'none'));
    };

    // How people at each severity level answered each question.
    const answersFor = (band: string, questionId: string) => {
      const inBand = rows.filter((r) => (r.band_id ?? 'none') === band);
      const group = inBand.length >= MIN_GROUP ? inBand : rows;
      const values = group.map((r) => r.answers?.[questionId]).filter((v): v is number => typeof v === 'number');
      return values.length ? tally(values) : null;
    };

    for (let i = 0; i < rows.length; i++) {
      const age = draw(rand, ages.size ? ages : tally(['unknown']));
      const sex = draw(rand, sexes.size ? sexes : tally(['unknown']));
      const phc = draw(rand, phcs.size ? phcs : tally(['unknown']));
      const month = draw(rand, months.size ? months : tally(['unknown']));
      const startBand = draw(rand, bandsFor(age, sex));

      const answers: Record<string, number> = {};
      for (const q of def.questions) {
        const dist = answersFor(startBand, q.id);
        if (dist) answers[q.id] = draw(rand, dist);
      }
      const score = scoreOf(def, answers);
      const band = def.severityBands.find((b) => score >= b.min && score <= b.max)?.id ?? null;

      let id = 'S';
      for (let k = 0; k < 10; k++) id += ALPHABET[Math.floor(rand() * ALPHABET.length)];

      made.push({
        base: [
          id,
          code,
          ...(has('visit_month') ? [month] : []),
          ...(has('phc') ? [phc] : []),
          ...(has('age_band') ? [age] : []),
          ...(has('sex') ? [sex] : []),
          ...(has('scores') ? [score] : []),
          ...(has('severity') ? [band] : []),
        ],
        code,
        answers,
      });
    }
  }

  // Answer columns go last, one per question of every questionnaire.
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
  const rows = made.map((m) => [
    ...m.base,
    ...itemColumns.map((c) => (c.startsWith(`${m.code}_`) ? (m.answers[c.slice(m.code.length + 1)] ?? null) : null)),
  ]);
  return { columns, rows };
}