import { api } from '../api/client';

export type GrantStatus = 'awaiting_agreement' | 'awaiting_payment' | 'active' | 'expired' | 'revoked' | 'closed';

export const GRANT_STATUS_LABELS: Record<GrantStatus, string> = {
  awaiting_agreement: 'Waiting for agreement',
  awaiting_payment: 'Waiting for payment',
  active: 'Active',
  expired: 'Expired',
  revoked: 'Revoked',
  closed: 'Closed',
};

export const GRANT_STATUS_CLASS: Record<GrantStatus, string> = {
  awaiting_agreement: 'rq-status rq-status-submitted',
  awaiting_payment: 'rq-status rq-status-submitted',
  active: 'rq-status rq-status-approved',
  expired: 'rq-status rq-status-needs_info',
  revoked: 'rq-status rq-status-declined',
  closed: 'rq-status rq-status-needs_info',
};

export const LOG_LABELS: Record<string, string> = {
  agreement_recorded: 'Agreement recorded',
  payment_recorded: 'Payment recorded',
  access_started: 'Access opened',
  tables_previewed: 'Tables previewed by staff',
  tables_downloaded: 'Tables downloaded by the requester',
  access_revoked: 'Access revoked',
  statistics_previewed: 'Statistics previewed by staff',
  statistics_downloaded: 'Statistics downloaded by the requester',
  synthetic_previewed: 'Synthetic data previewed by staff',
  synthetic_downloaded: 'Synthetic data downloaded by the requester',
  extract_previewed: 'Extract previewed by staff',
  extract_downloaded: 'Extract downloaded by the requester',
  deletion_confirmed: 'Requester confirmed deletion',
};

export type PaymentMethod = 'bank_transfer' | 'card' | 'cash' | 'other';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: 'Bank transfer',
  card: 'Card',
  cash: 'Cash',
  other: 'Other',
};

export interface Payment {
  amountNaira: number;
  paidOn: string;
  method: PaymentMethod;
  reference: string;
}

export const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`;

export interface Grant {
  id: string;
  requestId: string;
  reference: string;
  title: string;
  orgName: string;
  contactName: string;
  contactEmail: string;
  status: GrantStatus;
  accessType: string;
  purpose: string;
  scope: { tools: string[]; fields: string[]; phcIds: string[]; periodFrom: string; periodTo: string; analyses?: string[] };
  conditions: string | null;
  durationMonths: number;
  agreement: { signedOn: string; signedBy: string; reference: string } | null;
  feeNaira: number;
  payment: Payment | null;
  startsAt: string | null;
  endsAt: string | null;
  endedReason: string | null;
  createdAt: string;
  uses: number;
}

export interface GrantDetail {
  grant: Grant;
  log: { id: string; action: string; by: string; ip: string | null; details: Record<string, unknown>; at: string }[];
  you: { canRecordAgreement: boolean; canRecordPayment: boolean; canRevoke: boolean; canPreview: boolean };
}

export interface CountTables {
  columns: string[];
  includesScores: boolean;
  rows: { tool: string; values: Record<string, string>; people: number | null; meanScore: number | null; suppressed: boolean }[];
  totals: { tool: string; people: number | null }[];
  suppressedCells: number;
  minPeople: number;
}

export async function fetchGrants(): Promise<Grant[]> {
  return (await api<{ grants: Grant[] }>('/access')).grants;
}

export function fetchGrant(id: string): Promise<GrantDetail> {
  return api<GrantDetail>(`/access/${id}`);
}

export async function previewTables(id: string): Promise<CountTables> {
  return (await api<{ tables: CountTables }>(`/access/${id}/tables`)).tables;
}

export function recordAgreement(id: string, body: { signedOn: string; signedBy: string; reference: string }) {
  return api<{ grant: Grant }>(`/access/${id}/agreement`, { method: 'POST', body });
}

export function recordPayment(id: string, body: Payment) {
  return api<{ grant: Grant }>(`/access/${id}/payment`, { method: 'POST', body });
}

export function revokeGrant(id: string, reason: string) {
  return api<{ grant: Grant }>(`/access/${id}/revoke`, { method: 'POST', body: { reason } });
}


/* ---------- Delivery previews: approved statistics and extracts ---------- */

export interface StatisticsSection {
  analysis: string;
  title: string;
  note: string;
  columns: string[];
  rows: (string | number | null)[][];
}

export interface ExtractPreview {
  columns: string[];
  rows: (string | number | null)[][];
  totalRows: number;
  people: number;
}

export async function previewStatistics(id: string): Promise<StatisticsSection[]> {
  return (await api<{ sections: StatisticsSection[] }>(`/access/${id}/statistics/preview`)).sections;
}

export function previewSynthetic(id: string): Promise<{ columns: string[]; rows: (string | number | null)[][]; totalRows: number }> {
  return api(`/access/${id}/synthetic/preview`);
}

export function previewExtract(id: string): Promise<ExtractPreview> {
  return api<ExtractPreview>(`/access/${id}/extract/preview`);
}