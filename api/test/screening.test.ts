import { describe, expect, it } from 'vitest';
import { definitionSchema, type ToolDefinition } from '../src/lib/screening/definition.js';
import { evaluate } from '../src/lib/screening/engine.js';
import { SEED_TOOLS } from '../src/lib/screening/seeds.js';
import { checkDefinition } from '../src/lib/screening/validate.js';

function seed(code: string): ToolDefinition {
  const found = SEED_TOOLS.find((t) => t.code === code);
  if (!found) throw new Error(`Missing seed ${code}`);
  return definitionSchema.parse(found.definition);
}

function answersFor(count: number, value: number): Record<string, number> {
  return Object.fromEntries(Array.from({ length: count }, (_, i) => [`q${i + 1}`, value]));
}

const phq9 = seed('PHQ9');
const gad7 = seed('GAD7');

describe('screening engine', () => {
  it('accepts both test definitions', () => {
    expect(checkDefinition(phq9)).toEqual([]);
    expect(checkDefinition(gad7)).toEqual([]);
  });

  it('PHQ-9 all zero: minimal, no risk, ends without the difficulty question', () => {
    const result = evaluate(phq9, answersFor(9, 0));
    expect(result.score).toBe(0);
    expect(result.band?.id).toBe('minimal');
    expect(result.risks).toEqual([]);
    expect(result.complete).toBe(true);
    expect(result.path).not.toContain('q10');
  });

  it('PHQ-9 asks the difficulty question when any problem is reported', () => {
    const result = evaluate(phq9, { ...answersFor(9, 0), q1: 1 });
    expect(result.complete).toBe(false);
    expect(result.nextQuestionId).toBe('q10');
  });

  it('PHQ-9 question 9 raises an urgent risk even with a low score', () => {
    const result = evaluate(phq9, { q9: 1 });
    expect(result.risks[0]?.id).toBe('self_harm');
    expect(result.risks[0]?.level).toBe('urgent');
  });

  it('PHQ-9 maximum is severe, with urgent risk listed first', () => {
    const result = evaluate(phq9, { ...answersFor(9, 3), q10: 3 });
    expect(result.score).toBe(27);
    expect(result.band?.id).toBe('severe');
    expect(result.risks.map((r) => r.id)).toEqual(['self_harm', 'severe_score']);
    expect(result.complete).toBe(true);
  });

  it('reports a gap in severity bands', () => {
    const broken = { ...gad7, severityBands: gad7.severityBands.filter((b) => b.id !== 'mild') };
    expect(checkDefinition(broken).some((issue) => issue.message.includes('not covered'))).toBe(true);
  });

  it('refuses a tool with no risk rule', () => {
    const noRisk = { ...gad7, riskRules: [] };
    expect(checkDefinition(noRisk).some((issue) => issue.path === 'riskRules')).toBe(true);
  });
});