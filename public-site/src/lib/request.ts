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
  secure_environment: {
    title: 'Analysis run for you',
    detail:
      'You send your analysis plan or code. The OurData+ team runs it on anonymised records, and the safety committee checks the results before you receive them. Records never leave OurData+.',
  },
  extract: {
    title: 'Anonymised extract',
    detail:
      'A copy of anonymised records under a signed data sharing agreement, with new codes for every request. The hardest to approve, and only with strong reasons.',
  },
} as const;
export type AccessType = keyof typeof ACCESS_TYPES;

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