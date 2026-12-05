import { describe, expect, it } from 'vitest';
import { nextReferralStatus } from '../src/lib/referrals.js';

describe('referral status', () => {
  it('starts follow-up when a note is added to a new referral', () => {
    expect(nextReferralStatus('open')).toBe('in_progress');
  });

  it('keeps the status for notes on referrals already being followed up or closed', () => {
    expect(nextReferralStatus('in_progress')).toBe('in_progress');
    expect(nextReferralStatus('closed')).toBe('closed');
  });

  it('closes, and reopens a closed referral', () => {
    expect(nextReferralStatus('open', 'closed')).toBe('closed');
    expect(nextReferralStatus('closed', 'in_progress')).toBe('in_progress');
  });

  it('refuses to close twice', () => {
    expect(() => nextReferralStatus('closed', 'closed')).toThrow('already closed');
  });
});