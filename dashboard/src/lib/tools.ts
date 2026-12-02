export const LANGUAGES = ['en', 'ha', 'pcm'] as const;
export type Language = (typeof LANGUAGES)[number];

export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  ha: 'Hausa',
  pcm: 'Pidgin',
};

export interface LocalText {
  en: string;
  ha?: string;
  pcm?: string;
}

export const OPERATORS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte'] as const;
export type Operator = (typeof OPERATORS)[number];

export const OPERATOR_LABELS: Record<Operator, string> = {
  eq: 'is',
  neq: 'is not',
  gt: 'is more than',
  gte: 'is at least',
  lt: 'is less than',
  lte: 'is at most',
};

export type Condition =
  | { source: 'answer'; questionId: string; operator: Operator; value: number }
  | { source: 'score'; operator: Operator; value: number };

export interface OptionSet {
  id: string;
  options: { value: number; label: LocalText }[];
}

export interface Question {
  id: string;
  text: LocalText;
  optionSetId: string;
  scored: boolean;
}

export interface SeverityBand {
  id: string;
  min: number;
  max: number;
  label: LocalText;
  guidance?: LocalText;
}

export interface ProgressionRule {
  id: string;
  afterQuestionId: string;
  when: Condition;
  goTo: string;
}

export interface RiskRule {
  id: string;
  when: Condition;
  level: 'urgent' | 'high';
  message: LocalText;
}

export interface ToolDefinition {
  languages: Language[];
  instructions: LocalText;
  optionSets: OptionSet[];
  questions: Question[];
  severityBands: SeverityBand[];
  progressionRules: ProgressionRule[];
  riskRules: RiskRule[];
}

export type VersionStatus = 'draft' | 'submitted' | 'approved' | 'published' | 'retired';

export const STATUS_LABELS: Record<VersionStatus, { label: string; tone: 'on' | 'pending' | 'off' | 'info' }> = {
  draft: { label: 'Draft', tone: 'off' },
  submitted: { label: 'Waiting for review', tone: 'pending' },
  approved: { label: 'Approved, not yet published', tone: 'info' },
  published: { label: 'Published', tone: 'on' },
  retired: { label: 'Retired', tone: 'off' },
};

export interface VersionSummary {
  id: string;
  version: number;
  status: VersionStatus;
}

export interface ToolInfo {
  id: string;
  code: string;
  name: string;
  description: string | null;
  createdAt: string;
}

export interface ToolSummary extends ToolInfo {
  published: VersionSummary | null;
  inProgress: VersionSummary | null;
}

export interface VersionInfo {
  id: string;
  toolId: string;
  version: number;
  status: VersionStatus;
  createdAt: string;
  updatedAt: string;
  submittedBy: string | null;
  submittedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  publishedBy: string | null;
  publishedAt: string | null;
  retiredAt: string | null;
}

export interface DefinitionIssue {
  path: string;
  message: string;
}

export interface VersionDetail extends VersionInfo {
  definition: ToolDefinition;
  issues: DefinitionIssue[];
  scoreRange: { min: number; max: number };
}

export interface Evaluation {
  score: number;
  band: { id: string; label: LocalText; guidance?: LocalText } | null;
  risks: { id: string; level: 'urgent' | 'high'; message: LocalText }[];
  path: string[];
  nextQuestionId: string | null;
  complete: boolean;
}

export function nextId(prefix: string, existing: string[]): string {
  let n = existing.length + 1;
  while (existing.includes(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export function scoreRange(def: ToolDefinition): { min: number; max: number } {
  let min = 0;
  let max = 0;
  for (const q of def.questions) {
    if (!q.scored) continue;
    const set = def.optionSets.find((s) => s.id === q.optionSetId);
    if (!set || set.options.length === 0) continue;
    const values = set.options.map((o) => o.value);
    min += Math.min(...values);
    max += Math.max(...values);
  }
  return { min, max };
}

export function optionsForQuestion(def: ToolDefinition, questionId: string): OptionSet['options'] {
  const question = def.questions.find((q) => q.id === questionId);
  return def.optionSets.find((s) => s.id === question?.optionSetId)?.options ?? [];
}

function shorten(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

export function questionLabel(def: ToolDefinition, questionId: string): string {
  const index = def.questions.findIndex((q) => q.id === questionId);
  if (index === -1) return questionId;
  return `Q${index + 1}: ${shorten(def.questions[index].text.en || 'Untitled', 60)}`;
}

export function describeOptionSet(set: OptionSet): string {
  return `${set.id}: ${shorten(set.options.map((o) => o.label.en || o.value).join(' / '), 70)}`;
}

export function hasText(text: LocalText | undefined): boolean {
  return !!text && Object.values(text).some((v) => typeof v === 'string' && v.trim() !== '');
}