import { describe, expect, it } from 'vitest';
import { requestSchema } from '../src/lib/requests.js';
import { computeSections, type Rec } from '../src/lib/statistics.js';

const scope = (fields: string[], analyses: string[], tools = ['PHQ9']) => ({
  tools,
  fields,
  analyses,
  phcIds: [],
  periodFrom: '2027-01-01',
  periodTo: '2027-12-31',
});

/** 120 made-up questionnaires where score = 4 + 3 (if male) + 2 (if 35-44), exactly. */
function records(): Rec[] {
  const out: Rec[] = [];
  for (let i = 0; i < 120; i++) {
    const sex = i % 2 ? 'male' : 'female';
    const age = i % 3 === 0 ? '35-44' : '18-24';
    out.push({
      visit_id: `v${i}`,
      person_code: `P${i}`,
      tool_code: 'PHQ9',
      score: 4 + (sex === 'male' ? 3 : 0) + (age === '35-44' ? 2 : 0),
      band_id: 'mild',
      age_group: age,
      sex,
      phc: i < 60 ? 'PHC A' : 'PHC B',
      visit_month: '2027-03',
    });
  }
  return out;
}

describe('approved statistics', () => {
  it('recovers the true effects in a regression', () => {
    const [reg] = computeSections(records(), scope(['scores', 'age_band', 'sex'], ['regression']));
    const est = Object.fromEntries(reg.rows.map((r) => [r[1], r[2]]));
    expect(est.intercept).toBeCloseTo(4, 6);
    expect(est['sex: male']).toBeCloseTo(3, 6);
    expect(est['age_group: 35-44']).toBeCloseTo(2, 6);
  });

  it('hides any average about fewer than 5 people', () => {
    const recs = records().slice(0, 7); // 4 female, 3 male
    const [avg] = computeSections(recs, scope(['scores', 'sex'], ['average_score']));
    const male = avg.rows.find((r) => r[1] === 'male')!;
    expect(male[2]).toBe('<5');
    expect(male[3]).toBeNull();
  });

  it('hides a second severity level when only one would be hidden', () => {
    const recs = records().slice(0, 30).map((r, i) => ({ ...r, band_id: i < 3 ? 'severe' : i < 10 ? 'moderate' : 'mild' }));
    const [rates] = computeSections(recs, scope(['severity'], ['severity_rates']));
    const shown = rates.rows.filter((r) => r[2] !== '<5').map((r) => r[1]);
    expect(shown).toEqual(['mild']);
  });

  it('refuses a regression when a group is too small', () => {
    const recs = records().filter((r, i) => r.sex === 'female' || i < 8);
    const [reg] = computeSections(recs, scope(['scores', 'age_band', 'sex'], ['regression']));
    expect(reg.rows[0][1]).toBe('model not run');
  });

  it('checks that the request asks for the data each analysis needs', () => {
    const base = {
      orgName: 'Example University', orgType: 'university', contactName: 'Test Researcher', contactEmail: 'test@example.edu',
      country: 'Nigeria', title: 'Depression in primary care', purpose: 'research',
      summary: 'We want to understand how common low mood is among adults visiting primary care.',
      description: 'A longer description of the study design, the questions asked and how results will be used.',
      commercial: false, accessType: 'statistics', durationMonths: 6,
      benefits: 'Findings shared at a town hall meeting, and a report for each PHC.',
      ethics: { status: 'approved', committee: 'Kaduna State HREC', reference: 'KS/1' }, crossBorder: { leavesNigeria: false },
      declarations: { dataSharingAgreement: true, noReidentification: true, deleteAtEnd: true, shareFindings: true, accurate: true },
    };
    const ok = { ...base, data: { ...scope(['scores', 'age_band', 'sex'], ['regression']) } };
    const missingSex = { ...base, data: { ...scope(['scores', 'age_band'], ['regression']) } };
    const noAnalyses = { ...base, data: { ...scope(['scores'], []) } };
    expect(requestSchema.safeParse(ok).success).toBe(true);
    expect(requestSchema.safeParse(missingSex).success).toBe(false);
    expect(requestSchema.safeParse(noAnalyses).success).toBe(false);
  });
});