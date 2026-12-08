/* Decision rules for the safety committee and the community council. Pure functions, so they are easy to test. */

export const SEATS = ['youth', 'lived_experience', 'community', 'facility_head', 'host'] as const;
export type Seat = (typeof SEATS)[number];

/** The community majority: these seats must also favour a request for it to pass. */
export const COMMUNITY_SEATS: readonly Seat[] = ['youth', 'lived_experience', 'community'];

export const VOTES = ['approve', 'approve_conditions', 'decline', 'recuse'] as const;
export type Vote = (typeof VOTES)[number];

export const COUNCIL_VIEW_ROLES = ['council_member', 'facility_head', 'host_admin', 'system_admin'] as const;
/** Facilitators can enter votes given at a meeting and close voting. */
export const FACILITATOR_ROLES = ['facility_head', 'host_admin'] as const;
export const SEAT_ADMIN_ROLES = ['host_admin', 'system_admin'] as const;

/* ---------- Safety committee ---------- */

export type CommitteeDecision = 'clear' | 'stop' | 'recuse';

/**
 * How many members must agree. 2 of 3; if members step back for a conflict,
 * every remaining member must agree (2 of 2, 1 of 1). Larger committees need two thirds.
 */
export function committeeNeeded(eligible: number): number {
  if (eligible <= 0) return 0;
  return Math.min(eligible, Math.max(2, Math.ceil((eligible * 2) / 3)));
}

export interface CommitteeCount {
  members: number;
  recused: number;
  eligible: number;
  needed: number;
  clears: number;
  stops: number;
  result: 'clear' | 'stop' | 'pending' | 'no_members';
}

export function countCommittee(members: number, decisions: CommitteeDecision[]): CommitteeCount {
  const recused = decisions.filter((d) => d === 'recuse').length;
  const eligible = members - recused;
  const needed = committeeNeeded(eligible);
  const clears = decisions.filter((d) => d === 'clear').length;
  const stops = decisions.filter((d) => d === 'stop').length;
  const result = eligible <= 0 ? 'no_members' : clears >= needed ? 'clear' : stops >= needed ? 'stop' : 'pending';
  return { members, recused, eligible, needed, clears, stops, result };
}

/* ---------- Community council ---------- */

/** Two thirds of all council members must vote: 6 of 9. */
export function quorumFor(members: number): number {
  return Math.ceil((members * 2) / 3);
}

export interface Ballot {
  seat: Seat | null;
  vote: Vote;
}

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

/**
 * Approved only if: at least the quorum voted, more approved than declined,
 * and the community seats also approved more than they declined. A tie is a decline.
 */
export function tallyVotes(members: number, ballots: Ballot[]): Tally {
  const approve = ballots.filter((b) => b.vote === 'approve').length;
  const approveWithConditions = ballots.filter((b) => b.vote === 'approve_conditions').length;
  const decline = ballots.filter((b) => b.vote === 'decline').length;
  const recused = ballots.filter((b) => b.vote === 'recuse').length;
  const voted = approve + approveWithConditions + decline;

  const community = ballots.filter((b) => b.seat && COMMUNITY_SEATS.includes(b.seat));
  const communityApprove = community.filter((b) => b.vote === 'approve' || b.vote === 'approve_conditions').length;
  const communityDecline = community.filter((b) => b.vote === 'decline').length;

  const quorum = quorumFor(members);
  const quorumMet = voted >= quorum;
  const majority = approve + approveWithConditions > decline;
  const communityMajority = communityApprove > communityDecline;

  return {
    members,
    quorum,
    voted,
    approve,
    approveWithConditions,
    decline,
    recused,
    notVoted: Math.max(0, members - voted - recused),
    communityApprove,
    communityDecline,
    quorumMet,
    majority,
    communityMajority,
    outcome: quorumMet && majority && communityMajority ? 'approved' : 'declined',
  };
}

export function tallySentence(t: Tally): string {
  const parts = [`${t.approve + t.approveWithConditions} approved`, `${t.decline} declined`];
  if (t.recused) parts.push(`${t.recused} stepped back`);
  if (t.notVoted) parts.push(`${t.notVoted} did not vote`);
  return parts.join(', ');
}