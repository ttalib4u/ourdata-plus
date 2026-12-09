import { api } from '../api/client';
import type { Seat, Tally } from './council';

export type ProposalStatus = 'with_council' | 'approved' | 'declined' | 'withdrawn' | 'paid';
export type BenefitVote = 'approve' | 'decline' | 'recuse';
export type IncomeKind = 'access_fee' | 'grant' | 'donation' | 'correction';

export const STATUS_LABELS: Record<ProposalStatus, string> = {
  with_council: 'Voting open',
  approved: 'Approved, to pay out',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  paid: 'Paid out',
};

export const STATUS_CLASS: Record<ProposalStatus, string> = {
  with_council: 'rq-status rq-status-submitted',
  approved: 'rq-status rq-status-approved',
  declined: 'rq-status rq-status-declined',
  withdrawn: 'rq-status rq-status-needs_info',
  paid: 'rq-status rq-status-approved',
};

export const VOTE_LABELS: Record<BenefitVote, string> = {
  approve: 'Approve',
  decline: 'Decline',
  recuse: 'Stepped back',
};

export const INCOME_LABELS: Record<IncomeKind, string> = {
  access_fee: 'Data access fee',
  grant: 'Grant',
  donation: 'Donation',
  correction: 'Correction',
};

export interface Fund {
  received: number;
  committed: number;
  paidOut: number;
  available: number;
}

export interface Income {
  id: string;
  kind: IncomeKind;
  amountNaira: number;
  receivedOn: string;
  source: string;
  sourcePublic: boolean;
  reference: string | null;
  note: string | null;
  recordedBy: string | null;
  recordedAt: string;
}

export interface Proposal {
  id: string;
  reference: string;
  title: string;
  purpose: string;
  amountNaira: number;
  phcId: string | null;
  phcName: string | null;
  beneficiary: string | null;
  status: ProposalStatus;
  proposedBy: string;
  tally: Tally | null;
  publicSummary: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  payout: { amountNaira: number; paidOn: string; reference: string; note: string | null; paidBy: string | null } | null;
  createdAt: string;
  myVote?: BenefitVote | null;
  votes?: number;
}

export interface ProposalDetail {
  proposal: Proposal;
  fund: Fund;
  members: {
    id: string;
    name: string;
    seat: Seat | null;
    isYou: boolean;
    excluded: boolean;
    vote: { vote: BenefitVote; comment: string | null; enteredByName: string | null; meetingNote: string | null; at: string } | null;
  }[];
  tally: Tally;
  you: {
    isMember: boolean;
    excluded: boolean;
    canVote: boolean;
    canEnterForOthers: boolean;
    canClose: boolean;
    canWithdraw: boolean;
    canPayOut: boolean;
  };
}

export interface BenefitCounts {
  open: number;
  waitingForYou: number;
  toPayOut: number;
}

export const naira = (n: number) => `${n < 0 ? '−' : ''}₦${Math.abs(n).toLocaleString('en-NG')}`;

/** Who the spending is for, in one line. */
export function benefitsWho(p: Pick<Proposal, 'phcName' | 'beneficiary'>): string {
  return [p.phcName, p.beneficiary].filter(Boolean).join(', ') || 'both PHCs and their communities';
}

export async function fetchFund(): Promise<Fund> {
  return (await api<{ fund: Fund }>('/benefits/summary')).fund;
}

export async function fetchIncome(): Promise<Income[]> {
  return (await api<{ income: Income[] }>('/benefits/income')).income;
}

export async function fetchProposals(view: 'open' | 'decided'): Promise<Proposal[]> {
  return (await api<{ proposals: Proposal[] }>(`/benefits/proposals?view=${view}`)).proposals;
}

export function fetchProposal(id: string): Promise<ProposalDetail> {
  return api<ProposalDetail>(`/benefits/proposals/${id}`);
}

export function fetchBenefitCounts(): Promise<BenefitCounts> {
  return api<BenefitCounts>('/benefits/counts');
}

export function recordIncome(body: {
  kind: 'grant' | 'donation' | 'correction';
  amountNaira: number;
  receivedOn: string;
  source: string;
  sourcePublic: boolean;
  reference: string;
  note: string;
}) {
  return api<{ fund: Fund }>('/benefits/income', { method: 'POST', body });
}

export function propose(body: { title: string; purpose: string; amountNaira: number; phcId: string | null; beneficiary: string }) {
  return api<{ id: string }>('/benefits/proposals', { method: 'POST', body });
}

export function castBenefitVote(id: string, body: { vote: BenefitVote; comment: string; memberId?: string; meetingNote?: string }) {
  return api<{ tally: Tally }>(`/benefits/proposals/${id}/votes`, { method: 'POST', body });
}

export function closeProposal(id: string, publicSummary: string) {
  return api<{ outcome: 'approved' | 'declined' }>(`/benefits/proposals/${id}/close`, { method: 'POST', body: { publicSummary } });
}

export function withdrawProposal(id: string, reason: string) {
  return api<{ ok: true }>(`/benefits/proposals/${id}/withdraw`, { method: 'POST', body: { reason } });
}

export function payOut(id: string, body: { amountNaira: number; paidOn: string; reference: string; note: string }) {
  return api<{ ok: true }>(`/benefits/proposals/${id}/payout`, { method: 'POST', body });
}

/** Turns "50,000" or "₦50000" into a whole number, or NaN. */
export function parseNaira(value: string): number {
  const cleaned = value.replace(/[,\s₦]/g, '');
  return /^-?\d+$/.test(cleaned) ? Number(cleaned) : NaN;
}