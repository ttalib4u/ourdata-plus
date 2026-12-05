import { api } from './api';
import type { LocalText } from './content';

export type HistoryPeriod = 'today' | '7d' | '30d' | 'all';

export const PERIOD_LABELS: Record<HistoryPeriod, string> = {
  today: 'Today',
  '7d': '7 days',
  '30d': '30 days',
  all: 'All',
};

export interface HistoryScreening {
  toolCode: string;
  toolName: string;
  score: number;
  maxScore: number;
  bandLabel: LocalText | null;
  complete: boolean;
}

export interface HistoryVisit {
  id: string;
  completedAt: string;
  syncedAt: string;
  phcName: string;
  personName: string;
  personCode: string;
  ageYears: number;
  sex: 'female' | 'male' | null;
  receiptCode: string | null;
  referral: { level: 'urgent' | 'high'; status: string } | null;
  screenings: HistoryScreening[];
}

export interface HistorySummary {
  today: number;
  last7: number;
  last30: number;
  total: number;
}

export interface HistoryPage {
  summary: HistorySummary;
  visits: HistoryVisit[];
  hasMore: boolean;
}

/** Fetched from the server each time. Nothing here is saved on the phone. */
export function fetchHistory(deviceId: string, period: HistoryPeriod, before?: string): Promise<HistoryPage> {
  const params = new URLSearchParams({ period });
  if (before) params.set('before', before);
  return api<HistoryPage>(`/sync/history?${params.toString()}`, { headers: { 'X-Device-Id': deviceId } });
}