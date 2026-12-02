import { LANGUAGE_NAMES, type Condition, type LocalText, type ToolDefinition } from './definition.js';

export interface DefinitionIssue {
  path: string;
  message: string;
}

function duplicates(values: string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated];
}

export function scoreRange(def: ToolDefinition): { min: number; max: number } {
  let min = 0;
  let max = 0;
  for (const question of def.questions) {
    if (!question.scored) continue;
    const set = def.optionSets.find((s) => s.id === question.optionSetId);
    if (!set || set.options.length === 0) continue;
    const values = set.options.map((o) => o.value);
    min += Math.min(...values);
    max += Math.max(...values);
  }
  return { min, max };
}

function allTexts(def: ToolDefinition): Array<LocalText | undefined> {
  return [
    def.instructions,
    ...def.optionSets.flatMap((set) => set.options.map((o) => o.label)),
    ...def.questions.map((q) => q.text),
    ...def.severityBands.flatMap((b) => [b.label, b.guidance]),
    ...def.riskRules.map((r) => r.message),
  ];
}

export function checkDefinition(def: ToolDefinition): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });

  const questionIds = def.questions.map((q) => q.id);
  const optionSetIds = def.optionSets.map((s) => s.id);

  for (const id of duplicates(questionIds)) add('questions', `Question ID "${id}" is used more than once`);
  for (const id of duplicates(optionSetIds)) add('optionSets', `Option set ID "${id}" is used more than once`);
  for (const id of duplicates(def.severityBands.map((b) => b.id))) {
    add('severityBands', `Band ID "${id}" is used more than once`);
  }
  for (const id of duplicates([...def.progressionRules.map((r) => r.id), ...def.riskRules.map((r) => r.id)])) {
    add('rules', `Rule ID "${id}" is used more than once`);
  }
  if (questionIds.includes('end')) add('questions', '"end" is reserved and cannot be a question ID');

  def.optionSets.forEach((set, i) => {
    for (const value of duplicates(set.options.map((o) => String(o.value)))) {
      add(`optionSets.${i}`, `Option set "${set.id}" uses the value ${value} more than once`);
    }
  });

  def.questions.forEach((q, i) => {
    if (!optionSetIds.includes(q.optionSetId)) {
      add(`questions.${i}`, `Question "${q.id}" uses an option set that does not exist ("${q.optionSetId}")`);
    }
  });

  if (!def.questions.some((q) => q.scored)) add('questions', 'At least one question must count towards the score');

  const range = scoreRange(def);
  const bands = [...def.severityBands].sort((a, b) => a.min - b.min);
  if (bands.length === 0) {
    add('severityBands', `Add severity bands covering scores ${range.min} to ${range.max}`);
  } else {
    for (const band of bands) {
      if (band.min > band.max) add('severityBands', `Band "${band.id}" starts after it ends`);
    }
    if (bands[0].min !== range.min) {
      add('severityBands', `The first band must start at ${range.min}, the lowest possible score`);
    }
    if (bands[bands.length - 1].max !== range.max) {
      add('severityBands', `The last band must end at ${range.max}, the highest possible score`);
    }
    for (let i = 1; i < bands.length; i++) {
      const prev = bands[i - 1];
      const curr = bands[i];
      if (curr.min !== prev.max + 1) {
        add(
          'severityBands',
          curr.min <= prev.max
            ? `Bands "${prev.id}" and "${curr.id}" overlap`
            : `Scores ${prev.max + 1} to ${curr.min - 1} are not covered by any band`,
        );
      }
    }
  }

  const position = (id: string) => questionIds.indexOf(id);
  const checkCondition = (condition: Condition, path: string, askedUpTo?: number) => {
    if (condition.source !== 'answer') return;
    const p = position(condition.questionId);
    if (p === -1) add(path, `Checks a question that does not exist ("${condition.questionId}")`);
    else if (askedUpTo !== undefined && p > askedUpTo) {
      add(path, `Checks question "${condition.questionId}", which has not been asked yet at that point`);
    }
  };

  def.progressionRules.forEach((rule, i) => {
    const path = `progressionRules.${i}`;
    const after = position(rule.afterQuestionId);
    if (after === -1) {
      add(path, `Rule "${rule.id}" runs after a question that does not exist ("${rule.afterQuestionId}")`);
      return;
    }
    checkCondition(rule.when, path, after);
    if (rule.goTo !== 'end') {
      const target = position(rule.goTo);
      if (target === -1) add(path, `Rule "${rule.id}" jumps to a question that does not exist ("${rule.goTo}")`);
      else if (target <= after) {
        add(path, `Rule "${rule.id}" must jump forward, to a question after "${rule.afterQuestionId}"`);
      }
    }
  });

  if (def.riskRules.length === 0) {
    add('riskRules', 'Add at least one risk rule, for example for thoughts of self-harm');
  }
  def.riskRules.forEach((rule, i) => checkCondition(rule.when, `riskRules.${i}`));

  for (const language of def.languages) {
    if (language === 'en') continue;
    const missing = allTexts(def).filter((text) => text !== undefined && !text[language]?.trim()).length;
    if (missing > 0) {
      add(
        'languages',
        `${missing} ${missing === 1 ? 'text is' : 'texts are'} missing a ${LANGUAGE_NAMES[language]} translation`,
      );
    }
  }

  return issues;
}