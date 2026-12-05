import { HttpError } from './errors.js';

export const REFERRAL_STATUSES = ['open', 'in_progress', 'closed'] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

export const OUTCOMES = ['seen_at_phc', 'referred_on', 'declined', 'not_reached', 'other'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/**
 * The status after a follow-up note.
 * Any note on a new referral means follow-up has started. A closed referral can be reopened.
 */
export function nextReferralStatus(current: ReferralStatus, requested?: 'in_progress' | 'closed'): ReferralStatus {
  if (requested === 'closed') {
    if (current === 'closed') throw new HttpError(409, 'already_closed', 'This referral is already closed');
    return 'closed';
  }
  if (requested === 'in_progress') return 'in_progress';
  return current === 'open' ? 'in_progress' : current;
}