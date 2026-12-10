import { z } from 'zod';
import { LANGUAGE_NAMES, LANGUAGES, localText, type LocalText } from '../screening/definition.js';

export const CONSENT_PURPOSES = ['care', 'kadchma', 'planning', 'research', 'ai'] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

const section = z.object({ title: localText, body: localText });

export const consentContentSchema = z.object({
  languages: z
    .array(z.enum(LANGUAGES))
    .min(1)
    .refine((list) => list.includes('en'), 'English must be one of the languages'),
  introduction: localText,
  sections: z.object({
    care: section,
    kadchma: section,
    planning: section,
    research: section,
    ai: section,
  }),
  withdrawal: localText,
});

export type ConsentContent = z.infer<typeof consentContentSchema>;

export interface ConsentIssue {
  path: string;
  message: string;
}

export function checkConsentContent(content: ConsentContent): ConsentIssue[] {
  const issues: ConsentIssue[] = [];
  const texts: Array<[string, LocalText]> = [
    ['introduction', content.introduction],
    ['withdrawal', content.withdrawal],
    ...CONSENT_PURPOSES.flatMap(
      (purpose) =>
        [
          [`sections.${purpose}.title`, content.sections[purpose].title],
          [`sections.${purpose}.body`, content.sections[purpose].body],
        ] as Array<[string, LocalText]>,
    ),
  ];

  for (const language of content.languages) {
    if (language === 'en') continue;
    const missing = texts.filter(([, text]) => !text[language]?.trim()).length;
    if (missing > 0) {
      issues.push({
        path: 'languages',
        message: `${missing} ${missing === 1 ? 'text is' : 'texts are'} missing a ${LANGUAGE_NAMES[language]} translation`,
      });
    }
  }
  return issues;
}

/** Plain-language starting point. The PHC safety team revises, translates and approves the real wording. */
export const STARTER_CONSENT: ConsentContent = {
  languages: ['en'],
  introduction: {
    en: 'This health worker will ask you some questions about how you have been feeling. Before we start, we will explain how your answers are used and ask for your choices. Saying no to any sharing will never change the care you receive.',
  },
  sections: {
    care: {
      title: { en: 'Screening and your care record' },
      body: {
        en: 'We will ask you questions about your mood and worries, and keep your answers in a private record at this clinic so health workers can care for you and follow up. Only staff caring for you can see your name with your answers. Do you agree to the screening and the care record?',
      },
    },
    kadchma: {
      title: { en: 'Health insurance (KADCHMA)' },
      body: {
        en: 'To enrol you in one year of free health insurance, we need to send your name, identity number, contact details and this clinic’s name to the Kaduna State Contributory Health Management Authority. Your screening answers are never sent. Do you agree to us sending these details?',
      },
    },
    planning: {
      title: { en: 'Planning health services in your community' },
      body: {
        en: 'Your answers, without your name or anything that identifies you, may be counted together with others to help plan services such as counselling in your community. Do you agree?',
      },
    },
    research: {
      title: { en: 'Approved research' },
      body: {
        en: 'Researchers may ask to study answers without names. A community council, including young people and people with lived experience, decides every request, and the community receives something back. Do you agree to your answers being included if the council approves?',
      },
    },
    ai: {
      title: { en: 'Training computer systems (AI)' },
      body: {
        en: 'Companies or researchers may ask to use answers without names to build computer systems such as health chatbots. The community council decides each request. Do you agree to your answers being used this way if the council approves?',
      },
    },
  },
  withdrawal: {
    en: 'You can change or withdraw any of these choices at any time, using the code on your card and your date of birth: ask a health worker, call or text the PHC line on your card, or go to the OurData+ website. Answers already used in a finished study without names cannot be taken back.',
  },
};