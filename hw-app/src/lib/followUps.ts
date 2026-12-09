import { api } from './api';
import type { LocalText } from './content';
import { decryptJson, encryptJson, type EncryptedPayload } from './crypto';
import { getMeta, setMeta } from './db';
import type { Visit } from './visits';

export type FollowUpReason = 'urgent_referral' | 'high_referral' | 'moderate' | 'mild' | 'worker_choice';

export const REASON_LABELS: Record<FollowUpReason, string> = {
  urgent_referral: 'After an urgent referral',
  high_referral: 'After a referral',
  moderate: 'Moderate or worse result',
  mild: 'Mild result',
  worker_choice: 'Booked by the health worker',
};

/** Someone due back at this PHC, as downloaded from the server. */
export interface DueFollowUp {
  id: string;
  status: 'scheduled' | 'missed';
  dueOn: string;
  reason: FollowUpReason;
  note: string | null;
  personCode: string;
  receiptCode: string | null;
  person: {
    firstName: string;
    middleName: string;
    lastName: string;
    sex: 'female' | 'male';
    dateOfBirth: string;
    dobEstimated: boolean;
    community: string;
  };
  hasPhone: boolean;
  lastVisitAt: string;
  referralLevel: 'urgent' | 'high' | null;
  lastResults: { toolName: string; score: number; maxScore: number; bandLabel: LocalText | null }[];
}

export interface FollowUpList {
  generatedAt: string;
  windowDays: number;
  followUps: DueFollowUp[];
}

const CACHE_KEY = 'followUps';

/** Downloads the list and keeps an encrypted copy, so it can be used offline. */
export async function downloadFollowUps(deviceId: string, dataKey: CryptoKey): Promise<FollowUpList> {
  const list = await api<FollowUpList>('/sync/follow-ups', { headers: { 'X-Device-Id': deviceId } });
  await setMeta(CACHE_KEY, await encryptJson(dataKey, list));
  return list;
}

export async function cachedFollowUps(dataKey: CryptoKey): Promise<FollowUpList | null> {
  const stored = await getMeta<EncryptedPayload>(CACHE_KEY);
  if (!stored) return null;
  try {
    return await decryptJson<FollowUpList>(dataKey, stored);
  } catch {
    return null;
  }
}

/** Only when the worker taps to call. The server records every request. */
export async function revealPhone(deviceId: string, id: string): Promise<string> {
  const { phone } = await api<{ phone: string }>(`/sync/follow-ups/${id}/phone`, {
    method: 'POST',
    headers: { 'X-Device-Id': deviceId },
  });
  return phone;
}

/* ---------- Dates ---------- */

/** Today on this phone, as YYYY-MM-DD. */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysFromToday(day: string): number {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 86_400_000);
}

export function formatDay(day: string): string {
  return new Intl.DateTimeFormat('en-NG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );
}

/** "Due today", "3 days late", "Due in 4 days". */
export function dueLabel(f: Pick<DueFollowUp, 'dueOn' | 'status'>): string {
  if (f.status === 'missed') return 'Missed';
  const days = daysFromToday(f.dueOn);
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days > 1) return `Due in ${days} days`;
  return days === -1 ? '1 day late' : `${-days} days late`;
}

/* ---------- The suggestion at the end of screening ---------- */

const MODERATE_OR_WORSE = ['moderate', 'moderately_severe', 'severe'];

export interface Suggestion {
  days: number;
  reason: FollowUpReason;
  why: string;
}

/**
 * When to see them again, from this visit's result. Agreed for the pilot: urgent referral 7 days;
 * referral or a moderate or worse result 14 days; mild 28 days; minimal, no follow-up suggested.
 */
export function suggestFollowUp(visit: Visit): Suggestion | null {
  if (visit.referral?.level === 'urgent') return { days: 7, reason: 'urgent_referral', why: 'they were referred urgently' };
  if (visit.referral) return { days: 14, reason: 'high_referral', why: 'they were referred' };
  const bands = (visit.screening?.results ?? []).map((r) => r.band?.id ?? '');
  if (bands.some((b) => MODERATE_OR_WORSE.includes(b))) {
    return { days: 14, reason: 'moderate', why: 'their result was moderate or worse' };
  }
  if (bands.includes('mild')) return { days: 28, reason: 'mild', why: 'their result was mild' };
  return null;
}