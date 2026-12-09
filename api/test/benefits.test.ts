import { describe, expect, it } from 'vitest';
import { excludedFromVote, fundTotals, generateProposalReference, PROPOSAL_PATTERN } from '../src/lib/benefits.js';
import { tallyVotes } from '../src/lib/council.js';

const head = (phcId: string) => ({ id: 'h', name: 'Head', seat: 'facility_head' as const, phcId, isFacilityHead: true });
const youth = { id: 'y', name: 'Youth', seat: 'youth' as const, phcId: null, isFacilityHead: false };

describe('benefit fund', () => {
  it('keeps approved spending aside until it is paid', () => {
    expect(fundTotals(500_000, 120_000, 80_000)).toEqual({ received: 500_000, committed: 120_000, paidOut: 80_000, available: 300_000 });
  });

  it('leaves a facility head out of votes about their own PHC only', () => {
    expect(excludedFromVote(head('phc-a'), 'phc-a')).toBe(true);
    expect(excludedFromVote(head('phc-a'), 'phc-b')).toBe(false);
    expect(excludedFromVote(head('phc-a'), null)).toBe(false);
    expect(excludedFromVote(youth, 'phc-a')).toBe(false);
  });

  it('works out the quorum from the members who can vote', () => {
    // 9 members, one facility head left out: 8 can vote, so 6 must vote
    const t = tallyVotes(8, [
      ...Array(4).fill({ seat: 'youth', vote: 'approve' }),
      { seat: 'host', vote: 'approve' },
      { seat: 'community', vote: 'decline' },
    ]);
    expect(t.quorum).toBe(6);
    expect(t.outcome).toBe('approved');
  });

  it('makes readable references', () => {
    expect(generateProposalReference()).toMatch(PROPOSAL_PATTERN);
  });
});