import type { DefinitionIssue, Language, LocalText, VersionStatus } from './tools';

export const CONSENT_PURPOSES = ['care', 'kadchma', 'planning', 'research', 'ai'] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export const PURPOSE_INFO: Record<ConsentPurpose, { label: string; required: boolean; note: string }> = {
  care: {
    label: 'Screening and care record',
    required: true,
    note: 'Needed before screening. If the person says no, they still receive care, but are not screened in OurData+.',
  },
  kadchma: {
    label: 'KADCHMA health insurance',
    required: false,
    note: 'Saying no only means they are not enrolled in insurance.',
  },
  planning: { label: 'Community health planning', required: false, note: 'Anonymised counts only.' },
  research: { label: 'Approved research', required: false, note: 'Each request is decided by the community council.' },
  ai: { label: 'AI training', required: false, note: 'Each request is decided by the community council.' },
};

export interface ConsentSection {
  title: LocalText;
  body: LocalText;
}

export interface ConsentContent {
  languages: Language[];
  introduction: LocalText;
  sections: Record<ConsentPurpose, ConsentSection>;
  withdrawal: LocalText;
}

export interface ConsentVersion {
  id: string;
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

export interface ConsentDetail extends ConsentVersion {
  content: ConsentContent;
  issues: DefinitionIssue[];
}