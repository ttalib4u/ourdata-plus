import type { ToolDefinition } from './definition.js';

const frequency = {
  id: 'frequency',
  options: [
    { value: 0, label: { en: 'Not at all' } },
    { value: 1, label: { en: 'Several days' } },
    { value: 2, label: { en: 'More than half the days' } },
    { value: 3, label: { en: 'Nearly every day' } },
  ],
};

const difficulty = {
  id: 'difficulty',
  options: [
    { value: 0, label: { en: 'Not difficult at all' } },
    { value: 1, label: { en: 'Somewhat difficult' } },
    { value: 2, label: { en: 'Very difficult' } },
    { value: 3, label: { en: 'Extremely difficult' } },
  ],
};

const difficultyQuestion = {
  en: 'If you have had any of these problems, how difficult have they made it for you to do your work, take care of things at home, or get along with other people?',
};

const TEST_NOTE =
  'Test definition. Wording, translations, guidance and risk actions must be checked and approved by the PHC safety team before real use.';

const phq9: ToolDefinition = {
  languages: ['en'],
  instructions: { en: 'Over the last 2 weeks, how often have you been bothered by any of the following problems?' },
  optionSets: [frequency, difficulty],
  questions: [
    { id: 'q1', text: { en: 'Little interest or pleasure in doing things' }, optionSetId: 'frequency', scored: true },
    { id: 'q2', text: { en: 'Feeling down, depressed, or hopeless' }, optionSetId: 'frequency', scored: true },
    {
      id: 'q3',
      text: { en: 'Trouble falling or staying asleep, or sleeping too much' },
      optionSetId: 'frequency',
      scored: true,
    },
    { id: 'q4', text: { en: 'Feeling tired or having little energy' }, optionSetId: 'frequency', scored: true },
    { id: 'q5', text: { en: 'Poor appetite or overeating' }, optionSetId: 'frequency', scored: true },
    {
      id: 'q6',
      text: { en: 'Feeling bad about yourself, or that you are a failure or have let yourself or your family down' },
      optionSetId: 'frequency',
      scored: true,
    },
    {
      id: 'q7',
      text: { en: 'Trouble concentrating on things, such as reading the newspaper or watching television' },
      optionSetId: 'frequency',
      scored: true,
    },
    {
      id: 'q8',
      text: {
        en: 'Moving or speaking so slowly that other people could have noticed, or the opposite: being so fidgety or restless that you have been moving around a lot more than usual',
      },
      optionSetId: 'frequency',
      scored: true,
    },
    {
      id: 'q9',
      text: { en: 'Thoughts that you would be better off dead, or of hurting yourself in some way' },
      optionSetId: 'frequency',
      scored: true,
    },
    { id: 'q10', text: difficultyQuestion, optionSetId: 'difficulty', scored: false },
  ],
  severityBands: [
    { id: 'minimal', min: 0, max: 4, label: { en: 'Minimal' } },
    { id: 'mild', min: 5, max: 9, label: { en: 'Mild' } },
    { id: 'moderate', min: 10, max: 14, label: { en: 'Moderate' } },
    { id: 'moderately_severe', min: 15, max: 19, label: { en: 'Moderately severe' } },
    { id: 'severe', min: 20, max: 27, label: { en: 'Severe' } },
  ],
  progressionRules: [
    {
      id: 'skip_difficulty',
      afterQuestionId: 'q9',
      when: { source: 'score', operator: 'eq', value: 0 },
      goTo: 'end',
    },
  ],
  riskRules: [
    {
      id: 'self_harm',
      when: { source: 'answer', questionId: 'q9', operator: 'gte', value: 1 },
      level: 'urgent',
      message: {
        en: 'Thoughts of death or self-harm reported. Follow the emergency protocol now and contact the supervising professional.',
      },
    },
    {
      id: 'severe_score',
      when: { source: 'score', operator: 'gte', value: 20 },
      level: 'high',
      message: { en: 'Severe depression score. Refer to the supervising professional.' },
    },
  ],
};

const gad7: ToolDefinition = {
  languages: ['en'],
  instructions: { en: 'Over the last 2 weeks, how often have you been bothered by the following problems?' },
  optionSets: [frequency, difficulty],
  questions: [
    { id: 'q1', text: { en: 'Feeling nervous, anxious, or on edge' }, optionSetId: 'frequency', scored: true },
    { id: 'q2', text: { en: 'Not being able to stop or control worrying' }, optionSetId: 'frequency', scored: true },
    { id: 'q3', text: { en: 'Worrying too much about different things' }, optionSetId: 'frequency', scored: true },
    { id: 'q4', text: { en: 'Trouble relaxing' }, optionSetId: 'frequency', scored: true },
    {
      id: 'q5',
      text: { en: 'Being so restless that it is hard to sit still' },
      optionSetId: 'frequency',
      scored: true,
    },
    { id: 'q6', text: { en: 'Becoming easily annoyed or irritable' }, optionSetId: 'frequency', scored: true },
    {
      id: 'q7',
      text: { en: 'Feeling afraid, as if something awful might happen' },
      optionSetId: 'frequency',
      scored: true,
    },
    { id: 'q8', text: difficultyQuestion, optionSetId: 'difficulty', scored: false },
  ],
  severityBands: [
    { id: 'minimal', min: 0, max: 4, label: { en: 'Minimal' } },
    { id: 'mild', min: 5, max: 9, label: { en: 'Mild' } },
    { id: 'moderate', min: 10, max: 14, label: { en: 'Moderate' } },
    { id: 'severe', min: 15, max: 21, label: { en: 'Severe' } },
  ],
  progressionRules: [
    {
      id: 'skip_difficulty',
      afterQuestionId: 'q7',
      when: { source: 'score', operator: 'eq', value: 0 },
      goTo: 'end',
    },
  ],
  riskRules: [
    {
      id: 'severe_score',
      when: { source: 'score', operator: 'gte', value: 15 },
      level: 'high',
      message: { en: 'Severe anxiety score. Refer to the supervising professional.' },
    },
  ],
};

export const SEED_TOOLS: Array<{ code: string; name: string; description: string; definition: ToolDefinition }> = [
  {
    code: 'PHQ9',
    name: 'PHQ-9 (depression)',
    description: `Patient Health Questionnaire, 9 items. ${TEST_NOTE}`,
    definition: phq9,
  },
  {
    code: 'GAD7',
    name: 'GAD-7 (anxiety)',
    description: `Generalized Anxiety Disorder scale, 7 items. ${TEST_NOTE}`,
    definition: gad7,
  },
];