export const ORG_TYPES = {
  university: 'University or research institute',
  government: 'Government or public agency',
  ngo: 'Non-profit or NGO',
  health_facility: 'Health facility or programme',
  company: 'Company',
  other: 'Other',
} as const;
export type OrgType = keyof typeof ORG_TYPES;

export const PURPOSES = {
  planning: {
    title: 'Planning health services',
    detail: 'Counts to plan services such as counselling. Only people who agreed to community planning are included.',
  },
  research: {
    title: 'Research',
    detail: 'A study with ethics approval. Only people who agreed to approved research are included.',
  },
  ai: {
    title: 'Building AI or other computer systems',
    detail: 'Training or testing a system. Only people who agreed to AI use are included.',
  },
} as const;
export type Purpose = keyof typeof PURPOSES;

export const ACCESS_TYPES = {
  aggregate: {
    title: 'Counts only',
    detail: 'Totals and percentages. Any count below 5 is hidden so nobody can be identified. The easiest to approve.',
  },
  statistics: {
    title: 'Approved statistics',
    detail:
      'Choose analyses from a fixed menu, such as averages, comparisons between groups or a regression. The system runs them itself and you receive only the results. No records leave, and any figure about fewer than 5 people is hidden.',
  },
  synthetic: {
    title: 'Synthetic data',
    detail:
      'Made-up records with the same overall patterns as the real ones, for building and testing tools. Nobody in them is a real person. Not for real conclusions.',
  },
  extract: {
    title: 'Anonymised extract',
    detail:
      'A copy of anonymised records under a signed data sharing agreement, with new codes for every request. The hardest to approve, and only with strong reasons.',
  },
} as const;
export type AccessType = keyof typeof ACCESS_TYPES;
export const ANALYSES = {
  average_score: { title: 'Average score', detail: 'Average and spread of scores, by the groups you chose (age group, sex, PHC).', needs: 'questionnaire scores' },
  severity_rates: { title: 'How common each severity level is', detail: 'Percentage at each level, such as mild or moderate, by group.', needs: 'severity level' },
  group_difference: { title: 'Difference between two groups', detail: 'For example women compared with men, with a 95% confidence interval.', needs: 'scores, and sex or PHC' },
  monthly_trend: { title: 'Trend by month', detail: 'People screened and average score each month.', needs: 'scores and month of visit' },
  correlation: { title: 'Link between questionnaires', detail: 'How closely PHQ-9 and GAD-7 scores move together in the same visit.', needs: 'scores and at least two questionnaires' },
  regression: { title: 'Linear regression', detail: 'Score explained by age group and sex (and PHC, if chosen), each holding the others equal.', needs: 'scores, age group and sex' },
} as const;
export type Analysis = keyof typeof ANALYSES;

/** Which kinds of data each analysis needs. The server checks the same rules. */
export const ANALYSIS_NEEDS: Record<Analysis, { fields: DataField[]; anyOf?: DataField[]; minTools?: number }> = {
  average_score: { fields: ['scores'] },
  severity_rates: { fields: ['severity'] },
  group_difference: { fields: ['scores'], anyOf: ['sex', 'phc'] },
  monthly_trend: { fields: ['scores', 'visit_month'] },
  correlation: { fields: ['scores'], minTools: 2 },
  regression: { fields: ['scores', 'age_band', 'sex'] },
};
export const DATA_FIELDS = {
  scores: 'Questionnaire scores',
  severity: 'Severity level (for example mild, moderate)',
  item_answers: 'Answers to individual questions',
  age_band: 'Age group (for example 18–24)',
  sex: 'Sex',
  phc: 'Which PHC',
  visit_month: 'Month of the visit',
} as const;
export type DataField = keyof typeof DATA_FIELDS;

export const ETHICS_STATUSES = {
  approved: 'Approved by an ethics committee',
  pending: 'Applied for, waiting for a decision',
  not_required: 'Not required (for example service planning)',
} as const;
export type EthicsStatus = keyof typeof ETHICS_STATUSES;

export const DECLARATIONS = {
  dataSharingAgreement: 'We will sign a data sharing agreement before any access.',
  noReidentification: 'We will never try to identify any person, or link the data with other data to do so.',
  deleteAtEnd: 'We will delete the data when access ends, and confirm we have done so.',
  shareFindings: 'We will share findings with the community in plain language.',
  accurate: 'The information in this request is accurate and complete.',
} as const;
export type DeclarationKey = keyof typeof DECLARATIONS;

export const STATUS_LABELS: Record<string, string> = {
  submitted: 'Received',
  needs_info: 'More information needed',
  under_review: 'Safety committee review',
  with_council: 'With the community council',
  approved: 'Approved',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  closed: 'Closed',
};

export interface Options {
  tools: { code: string; name: string }[];
  phcs: { id: string; name: string; lga: string; state: string }[];
}

export interface RequestForm {
  orgName: string;
  orgType: OrgType | '';
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  country: string;
  title: string;
  purpose: Purpose | '';
  summary: string;
  description: string;
  commercial: boolean | null;
  accessType: AccessType | '';
  tools: string[];
  fields: DataField[];
  analyses: Analysis[];
  allPhcs: boolean;
  phcIds: string[];
  periodFrom: string;
  periodTo: string;
  durationMonths: string;
  ethicsStatus: EthicsStatus | '';
  ethicsCommittee: string;
  ethicsReference: string;
  ethicsExpires: string;
  leavesNigeria: boolean | null;
  destination: string;
  safeguards: string;
  benefits: string;
  fee: string;
  declarations: Record<DeclarationKey, boolean>;
  website: string;
}

export const EMPTY_FORM: RequestForm = {
  orgName: '',
  orgType: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  country: 'Nigeria',
  title: '',
  purpose: '',
  summary: '',
  description: '',
  commercial: null,
  accessType: '',
  tools: [],
  fields: [],
  analyses: [],
  allPhcs: true,
  phcIds: [],
  periodFrom: '',
  periodTo: '',
  durationMonths: '6',
  ethicsStatus: '',
  ethicsCommittee: '',
  ethicsReference: '',
  ethicsExpires: '',
  leavesNigeria: null,
  destination: '',
  safeguards: '',
  benefits: '',
  fee: '',
  declarations: {
    dataSharingAgreement: false,
    noReidentification: false,
    deleteAtEnd: false,
    shareFindings: false,
    accurate: false,
  },
  website: '',
};

export function toPayload(f: RequestForm) {
  const fee = f.fee.replace(/[,\s]/g, '');
  return {
    orgName: f.orgName,
    orgType: f.orgType,
    contactName: f.contactName,
    contactEmail: f.contactEmail,
    contactPhone: f.contactPhone,
    country: f.country,
    title: f.title,
    purpose: f.purpose,
    summary: f.summary,
    description: f.description,
    commercial: f.commercial,
    accessType: f.accessType,
    data: {
      tools: f.tools,
      fields: f.fields,
      phcIds: f.allPhcs ? [] : f.phcIds,
      periodFrom: f.periodFrom,
      periodTo: f.periodTo,
      analyses: f.accessType === 'statistics' ? f.analyses : [],
    },
    durationMonths: Number(f.durationMonths),
    benefits: f.benefits,
    feeNaira: fee ? Number(fee) : null,
    ethics: {
      status: f.ethicsStatus,
      committee: f.ethicsCommittee,
      reference: f.ethicsReference,
      expiresOn: f.ethicsExpires,
    },
    crossBorder: {
      leavesNigeria: f.leavesNigeria,
      destination: f.leavesNigeria ? f.destination : '',
      safeguards: f.leavesNigeria ? f.safeguards : '',
    },
    declarations: f.declarations,
    website: f.website,
  };
}