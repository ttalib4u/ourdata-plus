// Same logic as api/src/lib/screening/engine.ts, so phone and server always score alike.
// Keep the two in step; they move into the shared/ folder later.
import type { Language, LocalText } from './content';

export type Operator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte';

export type Condition =
  | { source: 'answer'; questionId: string; operator: Operator; value: number }
  | { source: 'score'; operator: Operator; value: number };

export interface ToolDefinition {
  languages: Language[];
  instructions: LocalText;
  optionSets: { id: string; options: { value: number; label: LocalText }[] }[];
  questions: { id: string; text: LocalText; optionSetId: string; scored: boolean }[];
  severityBands: { id: string; min: number; max: number; label: LocalText; guidance?: LocalText }[];
  progressionRules: { id: string; afterQuestionId: string; when: Condition; goTo: string }[];
  riskRules: { id: string; when: Condition; level: 'urgent' | 'high'; message: LocalText }[];
}

export type Answers = Record<string, number>;

export interface TriggeredRisk {
  id: string;
  level: 'urgent' | 'high';
  message: LocalText;
}

export interface Evaluation {
  score: number;
  band: { id: string; label: LocalText; guidance?: LocalText } | null;
  risks: TriggeredRisk[];
  path: string[];
  nextQuestionId: string | null;
  complete: boolean;
}

function compare(a: number, operator: Operator, b: number): boolean {
  switch (operator) {
    case 'eq':
      return a === b;
    case 'neq':
      return a !== b;
    case 'gt':
      return a > b;
    case 'gte':
      return a >= b;
    case 'lt':
      return a < b;
    case 'lte':
      return a <= b;
  }
}

export function scoreOf(def: ToolDefinition, answers: Answers): number {
  return def.questions.reduce((sum, q) => {
    const value = answers[q.id];
    return q.scored && value !== undefined ? sum + value : sum;
  }, 0);
}

function conditionMet(condition: Condition, answers: Answers, score: number): boolean {
  if (condition.source === 'score') return compare(score, condition.operator, condition.value);
  const value = answers[condition.questionId];
  return value !== undefined && compare(value, condition.operator, condition.value);
}

function nextQuestionId(def: ToolDefinition, answers: Answers, currentId: string): string | null {
  const index = def.questions.findIndex((q) => q.id === currentId);
  if (index === -1) return null;
  const score = scoreOf(def, answers);
  for (const rule of def.progressionRules) {
    if (rule.afterQuestionId === currentId && conditionMet(rule.when, answers, score)) {
      return rule.goTo === 'end' ? null : rule.goTo;
    }
  }
  return def.questions[index + 1]?.id ?? null;
}

export function evaluate(def: ToolDefinition, answers: Answers): Evaluation {
  const score = scoreOf(def, answers);
  const band = def.severityBands.find((b) => score >= b.min && score <= b.max) ?? null;

  const risks: TriggeredRisk[] = def.riskRules
    .filter((rule) => conditionMet(rule.when, answers, score))
    .map((rule) => ({ id: rule.id, level: rule.level, message: rule.message }))
    .sort((a, b) => (a.level === b.level ? 0 : a.level === 'urgent' ? -1 : 1));

  const path: string[] = [];
  let current: string | null = def.questions[0]?.id ?? null;
  let next: string | null = null;
  let complete = false;

  while (current && path.length <= def.questions.length) {
    path.push(current);
    if (answers[current] === undefined) {
      next = current;
      break;
    }
    current = nextQuestionId(def, answers, current);
    if (current === null) complete = true;
  }

  return {
    score,
    band: band ? { id: band.id, label: band.label, guidance: band.guidance } : null,
    risks,
    path,
    nextQuestionId: next,
    complete,
  };
}

export function scoreRange(def: ToolDefinition): { min: number; max: number } {
  let min = 0;
  let max = 0;
  for (const q of def.questions) {
    if (!q.scored) continue;
    const values = def.optionSets.find((s) => s.id === q.optionSetId)?.options.map((o) => o.value) ?? [];
    if (values.length === 0) continue;
    min += Math.min(...values);
    max += Math.max(...values);
  }
  return { min, max };
}

export function optionsFor(def: ToolDefinition, questionId: string) {
  const question = def.questions.find((q) => q.id === questionId);
  return def.optionSets.find((s) => s.id === question?.optionSetId)?.options ?? [];
}