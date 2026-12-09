import { describe, expect, it } from 'vitest';
import { SEED_TOOLS } from '../src/lib/screening/seeds.js';
import type { ToolDefinition } from '../src/lib/screening/definition.js';
import { makeSynthetic, type Real } from '../src/lib/synthetic.js';

const def = SEED_TOOLS.find((t) => t.code === 'PHQ9')!.definition as ToolDefinition;
const scope = {
  tools: ['PHQ9'],
  fields: ['age_band', 'sex', 'scores', 'severity', 'item_answers'],
  phcIds: [],
  periodFrom: '2027-01-01',
  periodTo: '2027-12-31',
};

function realRecords(): Real[] {
  const out: Real[] = [];
  for (let i = 0; i < 60; i++) {
    const answers = Object.fromEntries(def.questions.map((q) => [q.id, i % 4 === 0 ? 2 : 0]));
    out.push({
      person_code: `P${i}`,
      tool_code: 'PHQ9',
      band_id: i % 4 === 0 ? 'moderately_severe' : 'minimal',
      answers,
      age_group: i === 0 ? '65+' : i % 2 ? '18-24' : '25-34', // only one person is 65+
      sex: i % 3 ? 'female' : 'male',
      phc: 'PHC A',
      visit_month: '2027-03',
    });
  }
  return out;
}

describe('synthetic data', () => {
  it('makes the same number of made-up records, none of them real', () => {
    const s = makeSynthetic(realRecords(), [{ code: 'PHQ9', definition: def }], 'grant-1', scope);
    expect(s.rows).toHaveLength(60);
    expect(s.rows.every((r) => String(r[0]).startsWith('S'))).toBe(true);
    expect(JSON.stringify(s.rows)).not.toContain('P1');
  });

  it('never shows a value that fewer than 5 people have', () => {
    const s = makeSynthetic(realRecords(), [{ code: 'PHQ9', definition: def }], 'grant-1', scope);
    const ageCol = s.columns.indexOf('age_group');
    expect(s.rows.some((r) => r[ageCol] === '65+')).toBe(false);
  });

  it('gives every record a score and severity level that agree', () => {
    const s = makeSynthetic(realRecords(), [{ code: 'PHQ9', definition: def }], 'grant-1', scope);
    const [scoreCol, bandCol] = [s.columns.indexOf('score'), s.columns.indexOf('severity')];
    for (const r of s.rows) {
      const band = def.severityBands.find((b) => Number(r[scoreCol]) >= b.min && Number(r[scoreCol]) <= b.max);
      expect(r[bandCol]).toBe(band?.id ?? null);
    }
  });

  it('gives the same file every time for a grant, and a different one for another grant', () => {
    const a = makeSynthetic(realRecords(), [{ code: 'PHQ9', definition: def }], 'grant-1', scope);
    const b = makeSynthetic(realRecords(), [{ code: 'PHQ9', definition: def }], 'grant-1', scope);
    const c = makeSynthetic(realRecords(), [{ code: 'PHQ9', definition: def }], 'grant-2', scope);
    expect(b.rows).toEqual(a.rows);
    expect(c.rows).not.toEqual(a.rows);
  });

  it('makes nothing from fewer than 10 people', () => {
    const s = makeSynthetic(realRecords().slice(0, 8), [{ code: 'PHQ9', definition: def }], 'grant-1', scope);
    expect(s.rows).toHaveLength(0);
  });
});