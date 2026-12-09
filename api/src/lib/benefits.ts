/* The benefit fund: who can do what, which council members vote on a proposal, and how much is free to spend. */
import { randomCode } from './codes.js';
import type { Seat } from './council.js';

/** Who can see the fund and propose spending: the council and the people who run it. */
export const BENEFIT_VIEW_ROLES = ['council_member', 'facility_head', 'host_admin', 'system_admin'] as const;
/** Who records income and pays out approved spending. */
export const BENEFIT_ADMIN_ROLES = ['host_admin', 'system_admin'] as const;

export const INCOME_KINDS = ['grant', 'donation', 'correction'] as const;
export type IncomeKind = (typeof INCOME_KINDS)[number] | 'access_fee';

export const BENEFIT_VOTES = ['approve', 'decline', 'recuse'] as const;
export type BenefitVote = (typeof BENEFIT_VOTES)[number];

export type ProposalStatus = 'with_council' | 'approved' | 'declined' | 'withdrawn' | 'paid';

export const PROPOSAL_PATTERN = /^BP-[2-9A-HJKMNP-Z]{6}$/;

export function generateProposalReference(): string {
  return `BP-${randomCode(6)}`;
}

export interface FundTotals {
  /** Everything received, after corrections. */
  received: number;
  /** Approved but not yet paid out. */
  committed: number;
  paidOut: number;
  /** Free to spend on new proposals. */
  available: number;
}

export function fundTotals(received: number, committed: number, paidOut: number): FundTotals {
  return { received, committed, paidOut, available: received - committed - paidOut };
}

export interface CouncilMember {
  id: string;
  name: string;
  seat: Seat | null;
  phcId: string | null;
  isFacilityHead: boolean;
}

/**
 * A facility head does not vote on spending for their own PHC. They are left out of the vote entirely,
 * so the quorum is worked out from the members who can vote.
 */
export function excludedFromVote(member: CouncilMember, proposalPhcId: string | null): boolean {
  if (!proposalPhcId) return false;
  const facilityHead = member.isFacilityHead || member.seat === 'facility_head';
  return facilityHead && member.phcId === proposalPhcId;
}