import { api } from '../api/client';
import type { LocalText } from './tools';

export type FollowUpStatus = 'scheduled' | 'done' | 'missed' | 'cancelled';
export type FollowUpReason = 'urgent_referral' | 'high_referral' | 'moderate' | 'mild' | 'worker_choice';
export type FollowUpView = 'due' | 'upcoming' | 'closed';

export const REASON_LABELS: Record<FollowUpReason, string> = {
  urgent_referral: 'After an urgent referral',
  high_referral: 'After a referral',
  moderate: 'Moderate or worse result',
  mild: 'Mild result',
  worker_choice: 'Health worker’s choice',
};

export const STATUS_LABELS: Record<FollowUpStatus, { label: string; tone: string }> = {
  scheduled: { label: 'Scheduled', tone: 'info' },
  done: { label: 'Seen', tone: 'on' },
  missed: { label: 'Missed', tone: 'urgent' },
  cancelled: { label: 'Cancelled', tone: 'off' },
};

export interface FollowUp {
  id: string;
  personCode: string;
  receiptCode: string | null;
  phcId: string;
  phcName: string;
  dueOn: string;
  daysLate: number;
  reason: FollowUpReason;
  note: string | null;
  status: FollowUpStatus;
  closeNote: string | null;
  closedAt: string | null;
  closedBy: string | null;
  bookedBy: string;
  fromVisitAt: string;
  doneVisitAt: string | null;
  ageYears: number;
  sex: 'female' | 'male' | null;
  referralLevel: 'urgent' | 'high' | null;
  results: { toolName: string; score: number; maxScore: number; bandLabel: LocalText | null }[];
}

export interface FollowUpCounts {
  dueToday: number;
  overdue: number;
  next7Days: number;
}

export interface FollowUpContact {
  fullName: string;
  phone: string | null;
  address: string | null;
  community: string | null;
  dateOfBirth: string;
  dobEstimated: boolean;
  sex: 'female' | 'male';
}

export function fetchFollowUps(view: FollowUpView, phcId: string) {
  const params = new URLSearchParams({ view });
  if (phcId) params.set('phcId', phcId);
  return api<{ today: string; followUps: FollowUp[] }>(`/follow-ups?${params.toString()}`);
}

export function fetchFollowUpCounts() {
  return api<FollowUpCounts>('/follow-ups/counts');
}

export function rescheduleFollowUp(id: string, body: { dueOn: string; note: string }) {
  return api<{ ok: true }>(`/follow-ups/${id}/reschedule`, { method: 'POST', body });
}

export function closeFollowUp(id: string, body: { status: 'missed' | 'cancelled'; note: string }) {
  return api<{ ok: true }>(`/follow-ups/${id}/close`, { method: 'POST', body });
}

export function revealFollowUpContact(id: string, body: { reason: string; note?: string }) {
  return api<{ contact: FollowUpContact }>(`/follow-ups/${id}/reveal`, { method: 'POST', body });
}

export function formatDay(day: string): string {
  return new Intl.DateTimeFormat('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );
}