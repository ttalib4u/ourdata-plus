import type { Condition, LocalText, Operator, ToolDefinition } from './definition.js';

export type Answers = Record<string, number>;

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

export function conditionMet(condition: Condition, answers: Answers, score: number): boolean {
  if (condition.source === 'score') return compare(score, condition.operator, condition.value);
  const value = answers[condition.questionId];
  return value !== undefined && compare(value, condition.operator, condition.value);
}

export function firstQuestionId(def: ToolDefinition): string | null {
  return def.questions[0]?.id ?? null;
}

export function nextQuestionId(def: ToolDefinition, answers: Answers, currentId: string): string | null {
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

export function evaluate(def: ToolDefinition, answers: Answers): Evaluation {
  const score = scoreOf(def, answers);
  const band = def.severityBands.find((b) => score >= b.min && score <= b.max) ?? null;

  // Risk rules always run on every answer given, whatever progression rules do.
  const risks: TriggeredRisk[] = def.riskRules
    .filter((rule) => conditionMet(rule.when, answers, score))
    .map((rule) => ({ id: rule.id, level: rule.level, message: rule.message }))
    .sort((a, b) => (a.level === b.level ? 0 : a.level === 'urgent' ? -1 : 1));

  const path: string[] = [];
  let current = firstQuestionId(def);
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