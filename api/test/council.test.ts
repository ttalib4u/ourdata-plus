import { describe, expect, it } from 'vitest';
import { committeeNeeded, countCommittee, quorumFor, tallyVotes, type Ballot } from '../src/lib/council.js';

const ballots = (spec: [Ballot['seat'], Ballot['vote']][]): Ballot[] => spec.map(([seat, vote]) => ({ seat, vote }));

describe('safety committee', () => {
  it('needs 2 of 3, or everyone left after conflicts', () => {
    expect(committeeNeeded(3)).toBe(2);
    expect(committeeNeeded(2)).toBe(2);
    expect(committeeNeeded(1)).toBe(1);
    expect(committeeNeeded(0)).toBe(0);
  });

  it('one member alone cannot clear or stop', () => {
    expect(countCommittee(3, ['clear']).result).toBe('pending');
    expect(countCommittee(3, ['clear', 'clear']).result).toBe('clear');
    expect(countCommittee(3, ['stop', 'clear', 'stop']).result).toBe('stop');
  });

  it('after two step back, the last member decides alone', () => {
    expect(countCommittee(3, ['recuse', 'recuse', 'clear']).result).toBe('clear');
    expect(countCommittee(3, ['recuse', 'clear']).result).toBe('pending');
  });
});

describe('community council', () => {
  it('needs 6 of 9 to vote', () => {
    expect(quorumFor(9)).toBe(6);
    const t = tallyVotes(9, ballots([['youth', 'approve'], ['community', 'approve'], ['lived_experience', 'approve'], ['host', 'approve'], ['facility_head', 'approve']]));
    expect(t.quorumMet).toBe(false);
    expect(t.outcome).toBe('declined');
  });

  it('approves with a majority that includes the community seats', () => {
    const t = tallyVotes(9, ballots([
      ['youth', 'approve'], ['youth', 'approve_conditions'], ['community', 'approve'],
      ['lived_experience', 'decline'], ['facility_head', 'approve'], ['host', 'approve'],
    ]));
    expect(t.outcome).toBe('approved');
    expect(t.notVoted).toBe(3);
  });

  it('institutional seats cannot carry it against the community', () => {
    const t = tallyVotes(9, ballots([
      ['facility_head', 'approve'], ['facility_head', 'approve'], ['host', 'approve'], ['youth', 'approve'],
      ['youth', 'decline'], ['community', 'decline'], ['lived_experience', 'decline'],
    ]));
    expect(t.majority).toBe(true);
    expect(t.communityMajority).toBe(false);
    expect(t.outcome).toBe('declined');
  });

  it('a tie is a decline', () => {
    const t = tallyVotes(9, ballots([
      ['youth', 'approve'], ['community', 'approve'], ['host', 'approve'],
      ['youth', 'decline'], ['community', 'decline'], ['lived_experience', 'decline'],
    ]));
    expect(t.outcome).toBe('declined');
  });
});