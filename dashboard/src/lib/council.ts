import { api } from '../api/client';

export type Seat = 'youth' | 'lived_experience' | 'community' | 'facility_head' | 'host';
export type Vote = 'approve' | 'approve_conditions' | 'decline' | 'recuse';

export const SEATS: Seat[] = ['youth', 'lived_experience', 'community', 'facility_head', 'host'];
export const COMMUNITY_SEATS: Seat[] = ['youth', 'lived_experience', 'community'];

export const SEAT_LABELS: Record<Seat, string> = {
  youth: 'Young people',
  lived_experience: 'Lived experience or caregiver',
  community: 'Community member',
  facility_head: 'Facility head',
  host: 'Host organisation',
};

export const VOTE_LABELS: Record<Vote, string> = {
  approve: 'Approve',
  approve_conditions: 'Approve with conditions',
  decline: 'Decline',
  recuse: 'Step back',
};

/* Plain words for council members, who may not have a research background */
export const PLAIN_PURPOSE: Record<string, string> = {
  planning: 'To plan health services',
  research: 'For a research study',
  ai: 'To build or test an AI or computer system',
};

export const PLAIN_ACCESS: Record<string, string> = {
  aggregate: 'Counts and percentages only. No one’s individual answers. Any number below 5 is hidden.',
  statistics:
    'Only the results of a fixed list of analyses that the system runs itself, such as averages or comparisons between groups. They never see anyone’s records, and any figure about fewer than 5 people is hidden.',
  synthetic:
    'Made-up records that copy the overall patterns of the real ones, for building and testing tools. Nobody in them is a real person.',
  extract: 'A copy of anonymised records (no names, phone numbers or ID) that they keep under a signed agreement.',
};

export const PLAIN_FIELDS: Record<string, string> = {
  scores: 'questionnaire scores',
  severity: 'how severe the result was (for example mild or moderate)',
  item_answers: 'the answer to each individual question',
  age_band: 'age group',
  sex: 'sex',
  phc: 'which health centre',
  visit_month: 'month of the visit',
};

export const PLAIN_ANALYSES: Record<string, string> = {
  average_score: 'average scores by group',
  severity_rates: 'how common each severity level is',
  group_difference: 'the difference between two groups, such as women and men',
  monthly_trend: 'how scores change month by month',
  correlation: 'how closely the two questionnaires’ scores are linked',
  regression: 'a statistical model of score by age group and sex',
};

export const CHECK_TITLES: Record<string, string> = {
  lawful_basis: 'Lawful basis and data protection',
  ethics: 'Ethics approval',
  cross_border: 'Data location',
  minimisation: 'Only what is needed',
  consent_match: 'Enough people agreed',
  clinical_safety: 'Safety of participants',
};

export interface Tally {
  members: number;
  quorum: number;
  voted: number;
  approve: number;
  approveWithConditions: number;
  decline: number;
  recused: number;
  notVoted: number;
  communityApprove: number;
  communityDecline: number;
  quorumMet: boolean;
  majority: boolean;
  communityMajority: boolean;
  outcome: 'approved' | 'declined';
}

export interface CouncilSummary {
  id: string;
  reference: string;
  title: string;
  orgName: string;
  purpose: string;
  accessType: string;
  status: string;
  sentAt: string;
  myVote: Vote | null;
  votes: number;
  outcome: 'approved' | 'declined' | null;
  decidedAt: string | null;
}

export interface CouncilMemberVote {
  id: string;
  name: string;
  seat: Seat | null;
  isYou: boolean;
  vote: {
    vote: Vote;
    comment: string | null;
    conditions: string | null;
    enteredByName: string | null;
    meetingNote: string | null;
    at: string;
  } | null;
}

export interface CouncilDetail {
  request: {
    id: string;
    reference: string;
    status: string;
    title: string;
    orgName: string;
    orgType: string;
    country: string;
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
    ethicsStatus: string;
    leavesNigeria: boolean;
    destination: string | null;
    sentAt: string;
  };
  peopleAgreed: number;
  peopleScreened: number;
  committee: { note: string | null; concerns: { check: string; note: string | null }[] };
  members: CouncilMemberVote[];
  tally: Tally;
  decision: {
    outcome: 'approved' | 'declined';
    tally: Tally;
    conditions: string | null;
    publicSummary: string;
    decidedAt: string;
    decidedByName: string;
    feeNaira: number | null;
  } | null;
  you: { isMember: boolean; seat: Seat | null; canVote: boolean; canEnterForOthers: boolean; canClose: boolean };
}

export interface Member {
  id: string;
  name: string;
  seat: Seat | null;
}

export interface VoteBody {
  vote: Vote;
  comment: string;
  conditions: string;
  memberId?: string;
  meetingNote?: string;
}

export async function fetchCouncilRequests(view: 'open' | 'decided'): Promise<CouncilSummary[]> {
  return (await api<{ requests: CouncilSummary[] }>(`/council/requests?view=${view}`)).requests;
}

export function fetchCouncilRequest(id: string): Promise<CouncilDetail> {
  return api<CouncilDetail>(`/council/requests/${id}`);
}

export function fetchCouncilCounts(): Promise<{ open: number; waitingForYou: number }> {
  return api(`/council/counts`);
}

export function castVote(id: string, body: VoteBody) {
  return api<{ tally: Tally }>(`/council/requests/${id}/votes`, { method: 'POST', body });
}

export function closeVoting(id: string, body: { conditions: string; publicSummary: string; feeNaira?: number }) {
  return api<{ outcome: 'approved' | 'declined'; tally: Tally }>(`/council/requests/${id}/close`, { method: 'POST', body });
}

export async function fetchMembers(): Promise<Member[]> {
  return (await api<{ members: Member[] }>('/council/members')).members;
}

export async function setSeat(userId: string, seat: Seat | null): Promise<Member[]> {
  return (await api<{ members: Member[] }>(`/council/members/${userId}`, { method: 'PUT', body: { seat } })).members;
}

/** Why the vote would pass or fail if it closed now, in plain words. */
export function outcomeReason(t: Tally): string {
  if (!t.quorumMet) return `Not enough votes yet: ${t.voted} of the ${t.quorum} needed.`;
  if (!t.majority) return 'More members declined than approved, so it would be declined.';
  if (!t.communityMajority) return 'The community seats did not support it, so it would be declined.';
  return 'Enough members voted, a majority approved, and the community seats support it.';
}