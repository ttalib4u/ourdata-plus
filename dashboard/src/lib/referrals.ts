import type { LocalText } from './tools';

export type ReferralLevel = 'urgent' | 'high';
export type ReferralStatus = 'open' | 'in_progress' | 'closed';

export const OUTCOMES = ['seen_at_phc', 'referred_on', 'declined', 'not_reached', 'other'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const REVEAL_REASONS = ['follow_up_call', 'home_visit', 'emergency', 'other'] as const;
export type RevealReason = (typeof REVEAL_REASONS)[number];

export const LEVEL_LABELS: Record<ReferralLevel, string> = { urgent: 'Urgent', high: 'Referral' };

export const STATUS_LABELS: Record<ReferralStatus, { label: string; tone: string }> = {
  open: { label: 'Not started', tone: 'pending' },
  in_progress: { label: 'Following up', tone: 'info' },
  closed: { label: 'Closed', tone: 'off' },
};

export const OUTCOME_LABELS: Record<Outcome, string> = {
  seen_at_phc: 'Seen at the PHC',
  referred_on: 'Referred to a specialist service',
  declined: 'Declined follow-up',
  not_reached: 'Could not be reached',
  other: 'Other',
};

export const REVEAL_REASON_LABELS: Record<RevealReason, string> = {
  follow_up_call: 'To call them for follow-up',
  home_visit: 'To arrange a home visit',
  emergency: 'Emergency',
  other: 'Other reason',
};

export interface Referral {
  id: string;
  personCode: string;
  receiptCode: string | null;
  level: ReferralLevel;
  status: ReferralStatus;
  outcome: Outcome | null;
  outcomeNote: string | null;
  reasons: { toolCode: string; riskId: string; level: ReferralLevel; message: LocalText }[];
  raisedAt: string;
  updatedAt: string;
  closedAt: string | null;
  closedBy: string | null;
  phcId: string;
  phcName: string;
  workerName: string;
  ageYears: number;
  visitAt: string;
  sex: 'female' | 'male' | null;
  overdue: boolean;
  noteCount: number;
  screenings: {
    toolCode: string;
    toolName: string;
    score: number;
    maxScore: number;
    bandLabel: LocalText | null;
    complete: boolean;
  }[];
}

export interface ReferralNote {
  id: string;
  note: string;
  statusFrom: ReferralStatus;
  statusTo: ReferralStatus;
  outcome: Outcome | null;
  createdAt: string;
  author: string;
}

export interface ReferralReveal {
  at: string;
  reason: string | null;
  viewer: string;
}

export interface ReferralDetail {
  referral: Referral;
  notes: ReferralNote[];
  reveals: ReferralReveal[];
}

export interface Contact {
  fullName: string;
  phone: string | null;
  address: string | null;
  community: string | null;
  dateOfBirth: string;
  dobEstimated: boolean;
  sex: 'female' | 'male';
}

export interface ReferralCounts {
  urgentActive: number;
  highActive: number;
  notStarted: number;
  overdue: number;
}

export function personLine(r: Referral): string {
  const sex = r.sex === 'female' ? 'female' : r.sex === 'male' ? 'male' : '';
  return [`Age ${r.ageYears}`, sex].filter(Boolean).join(', ');
}