import { z } from 'zod';

export const LANGUAGES = ['en', 'ha', 'pcm'] as const;
export type Language = (typeof LANGUAGES)[number];

export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  ha: 'Hausa',
  pcm: 'Nigerian Pidgin',
};

export const localText = z.object({
  en: z.string().trim().min(1, 'English text is required'),
  ha: z.string().trim().optional(),
  pcm: z.string().trim().optional(),
});
export type LocalText = z.infer<typeof localText>;

const itemId = z
  .string()
  .trim()
  .regex(/^[a-z0-9_]{1,32}$/, 'Use 1 to 32 lowercase letters, numbers or underscores');

export const OPERATORS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte'] as const;
export type Operator = (typeof OPERATORS)[number];

export const conditionSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('answer'),
    questionId: itemId,
    operator: z.enum(OPERATORS),
    value: z.number().int(),
  }),
  z.object({
    source: z.literal('score'),
    operator: z.enum(OPERATORS),
    value: z.number().int(),
  }),
]);
export type Condition = z.infer<typeof conditionSchema>;

export const definitionSchema = z.object({
  languages: z
    .array(z.enum(LANGUAGES))
    .min(1)
    .refine((list) => list.includes('en'), 'English must be one of the languages'),
  instructions: localText,
  optionSets: z
    .array(
      z.object({
        id: itemId,
        options: z
          .array(z.object({ value: z.number().int().min(0).max(100), label: localText }))
          .min(2, 'An option set needs at least 2 options'),
      }),
    )
    .min(1, 'Add at least one option set'),
  questions: z
    .array(z.object({ id: itemId, text: localText, optionSetId: itemId, scored: z.boolean() }))
    .min(1, 'Add at least one question'),
  severityBands: z.array(
    z.object({
      id: itemId,
      min: z.number().int(),
      max: z.number().int(),
      label: localText,
      guidance: localText.optional(),
    }),
  ),
  progressionRules: z.array(
    z.object({ id: itemId, afterQuestionId: itemId, when: conditionSchema, goTo: itemId }),
  ),
  riskRules: z.array(
    z.object({
      id: itemId,
      when: conditionSchema,
      level: z.enum(['urgent', 'high']),
      message: localText,
    }),
  ),
});
export type ToolDefinition = z.infer<typeof definitionSchema>;

export const EMPTY_DEFINITION: ToolDefinition = {
  languages: ['en'],
  instructions: { en: 'Over the last 2 weeks, how often have you been bothered by the following problems?' },
  optionSets: [
    {
      id: 'frequency',
      options: [
        { value: 0, label: { en: 'Not at all' } },
        { value: 1, label: { en: 'Several days' } },
      ],
    },
  ],
  questions: [{ id: 'q1', text: { en: 'First question' }, optionSetId: 'frequency', scored: true }],
  severityBands: [],
  progressionRules: [],
  riskRules: [],
};