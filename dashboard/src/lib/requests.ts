import { api } from '../api/client';

export type RequestStatus =
  | 'submitted'
  | 'needs_info'
  | 'under_review'
  | 'with_council'
  | 'approved'
  | 'declined'
  | 'withdrawn'
  | 'closed';
export type RequestView = 'review' | 'council' | 'closed';
export type CheckKey = 'lawful_basis' | 'ethics' | 'cross_border' | 'minimisation' | 'consent_match' | 'clinical_safety';
export type CheckResult = 'pass' | 'concern' | 'fail';
export type ReviewAction = 'start_review' | 'ask_info' | 'resume' | 'withdraw' | 'note';
export type CommitteeDecision = 'clear' | 'stop' | 'recuse';
export type StopGround = 'legal' | 'ethics' | 'data_protection' | 'clinical_safety';

export const CHECK_KEYS: CheckKey[] = ['lawful_basis', 'ethics', 'cross_border', 'minimisation', 'consent_match', 'clinical_safety'];
export const CHECK_RESULTS: CheckResult[] = ['pass', 'concern', 'fail'];

export const STATUS_LABELS: Record<RequestStatus, string> = {
  submitted: 'New',
  needs_info: 'Waiting for requester',
  under_review: 'Safety review',
  with_council: 'With council',
  approved: 'Approved',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  closed: 'Closed',
};

export const PURPOSE_LABELS: Record<string, string> = {
  planning: 'Planning health services',
  research: 'Research',
  ai: 'AI or computer systems',
};

export const ACCESS_LABELS: Record<string, string> = {
  aggregate: 'Counts only',
  statistics: 'Approved statistics',
  synthetic: 'Synthetic data',
  extract: 'Anonymised extract',
};

export const ANALYSIS_LABELS: Record<string, string> = {
  average_score: 'Average score',
  severity_rates: 'How common each severity level is',
  group_difference: 'Difference between two groups',
  monthly_trend: 'Trend by month',
  correlation: 'Link between questionnaires',
  regression: 'Linear regression',
};

export const ORG_TYPE_LABELS: Record<string, string> = {
  university: 'University or research institute',
  government: 'Government or public agency',
  ngo: 'Non-profit or NGO',
  health_facility: 'Health facility or programme',
  company: 'Company',
  other: 'Other',
};

export const FIELD_LABELS: Record<string, string> = {
  scores: 'Questionnaire scores',
  severity: 'Severity level',
  item_answers: 'Answers to individual questions',
  age_band: 'Age group',
  sex: 'Sex',
  phc: 'Which PHC',
  visit_month: 'Month of visit',
};

export const ETHICS_LABELS: Record<string, string> = {
  approved: 'Approved',
  pending: 'Pending',
  not_required: 'Not required (requester’s view)',
};

export const CHECKS: Record<CheckKey, { title: string; question: string }> = {
  lawful_basis: {
    title: 'Lawful basis and data protection',
    question: 'Is this use covered by people’s consent and the Nigeria Data Protection Act, and is the access level right?',
  },
  ethics: { title: 'Ethics approval', question: 'Is there valid ethics approval for this project, if it needs one?' },
  cross_border: { title: 'Data location', question: 'Does the data stay in Nigeria, or is the transfer lawful and safe?' },
  minimisation: {
    title: 'Only what is needed',
    question: 'Is every kind of data, PHC and month asked for needed for the stated purpose?',
  },
  consent_match: {
    title: 'Enough people agreed',
    question: 'Did enough people agree to this use for results to be shared without identifying anyone?',
  },
  clinical_safety: {
    title: 'Safety of participants',
    question: 'Could the project or its findings harm participants or stigmatise the communities?',
  },
};

export const CHECK_RESULT_LABELS: Record<CheckResult, string> = {
  pass: 'No concerns',
  concern: 'Concern for the council',
  fail: 'Fails',
};

export const STOP_GROUND_LABELS: Record<StopGround, string> = {
  legal: 'Legal',
  ethics: 'Ethics',
  data_protection: 'Data protection',
  clinical_safety: 'Clinical safety',
};

export const EVENT_LABELS: Record<string, string> = {
  submitted: 'Submitted',
  review_started: 'Review started',
  info_requested: 'More information asked for',
  requester_replied: 'Requester replied',
  review_resumed: 'Review resumed',
  sent_to_council: 'Sent to the council',
  stopped: 'Stopped by the safety committee',
  council_decided: 'Council decision',
  withdrawn: 'Withdrawn',
  note: 'Internal note',
};

export interface RequestSummary {
  id: string;
  reference: string;
  title: string;
  orgName: string;
  purpose: string;
  accessType: string;
  status: RequestStatus;
  submittedAt: string;
  updatedAt: string;
}

export interface Flag {
  check: CheckKey;
  level: 'info' | 'attention' | 'problem';
  message: string;
}

export interface CheckRecord {
  result: CheckResult;
  note: string | null;
  reviewerName: string;
  at: string;
}

export interface RequestDetail {
  request: {
    id: string;
    reference: string;
    status: RequestStatus;
    orgName: string;
    orgType: string;
    contactName: string;
    contactEmail: string;
    contactPhone: string | null;
    country: string;
    title: string;
    purpose: string;
    summary: string;
    description: string;
    commercial: boolean;
    accessType: string;
    data: { tools: string[]; fields: string[]; phcIds: string[]; periodFrom: string; periodTo: string; analyses?: string[] };
    phcNames: string[];
    durationMonths: number;
    benefits: string;
    feeNaira: number | null;
    ethics: { status: string; committee?: string; reference?: string; expiresOn?: string };
    crossBorder: { leavesNigeria: boolean; destination?: string; safeguards?: string };
    submittedAt: string;
    updatedAt: string;
  };
  events: {
    id: string;
    event: string;
    status: RequestStatus | null;
    publicMessage: string | null;
    internalNote: string | null;
    actorName: string | null;
    at: string;
  }[];
  checks: Partial<Record<CheckKey, CheckRecord>>;
  flags: Flag[];
  consentMatch: {
    screened: number;
    eligible: number;
    byPhc: { phcId: string; name: string; screened: number; eligible: number }[];
  };
  committee: {
    eligible: number;
    needed: number;
    clears: number;
    stops: number;
    recused: number;
    result: 'clear' | 'stop' | 'pending' | 'no_members';
    members: {
      id: string;
      name: string;
      decision: CommitteeDecision | null;
      ground: StopGround | null;
      reason: string | null;
      at: string | null;
      isYou: boolean;
    }[];
  };
  canDecide: boolean;
  actions: ReviewAction[];
  canRecordChecks: boolean;
  minPeople: number;
}

export type ActionBody =
  | { action: 'start_review' }
  | { action: 'ask_info'; message: string }
  | { action: 'resume' }
  | { action: 'withdraw'; note: string }
  | { action: 'note'; note: string };

export async function fetchRequests(view: RequestView): Promise<RequestSummary[]> {
  const res = await api<{ requests: RequestSummary[] }>(`/requests?view=${view}`);
  return res.requests;
}

export function fetchRequest(id: string): Promise<RequestDetail> {
  return api<RequestDetail>(`/requests/${id}`);
}

export function fetchRequestCounts(): Promise<{ byStatus: Record<string, number>; waiting: number }> {
  return api(`/requests/counts`);
}

export function recordCheck(id: string, body: { key: CheckKey; result: CheckResult; note: string }) {
  return api<{ ok: true }>(`/requests/${id}/checks`, { method: 'POST', body });
}

export function runAction(id: string, body: ActionBody) {
  return api<{ status: RequestStatus }>(`/requests/${id}/action`, { method: 'POST', body });
}

export type DecisionBody =
  | { decision: 'clear'; reason: string }
  | { decision: 'stop'; ground: StopGround; reason: string }
  | { decision: 'recuse'; reason: string };

export function recordDecision(id: string, body: DecisionBody) {
  return api<{ status: RequestStatus }>(`/requests/${id}/committee`, { method: 'POST', body });
}

export const DECISION_LABELS: Record<CommitteeDecision, string> = {
  clear: 'Clear for the council',
  stop: 'Stop',
  recuse: 'Stepped back',
};

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Try again.';
}