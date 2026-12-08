import { api } from '../api/client';

export type GrantStatus = 'awaiting_agreement' | 'active' | 'expired' | 'revoked' | 'closed';

export const GRANT_STATUS_LABELS: Record<GrantStatus, string> = {
  awaiting_agreement: 'Waiting for agreement',
  active: 'Active',
  expired: 'Expired',
  revoked: 'Revoked',
  closed: 'Closed',
};

export const GRANT_STATUS_CLASS: Record<GrantStatus, string> = {
  awaiting_agreement: 'rq-status rq-status-submitted',
  active: 'rq-status rq-status-approved',
  expired: 'rq-status rq-status-needs_info',
  revoked: 'rq-status rq-status-declined',
  closed: 'rq-status rq-status-needs_info',
};

export const LOG_LABELS: Record<string, string> = {
  access_started: 'Agreement recorded, access opened',
  tables_previewed: 'Tables previewed by staff',
  tables_downloaded: 'Tables downloaded by the requester',
  access_revoked: 'Access revoked',
  output_uploaded: 'Output uploaded by the data steward',
  output_viewed: 'Output read by staff',
  output_released: 'Output checked and released',
  output_rejected: 'Output checked and rejected',
  output_downloaded: 'Output downloaded by the requester',
  extract_previewed: 'Extract previewed by staff',
  extract_downloaded: 'Extract downloaded by the requester',
  deletion_confirmed: 'Requester confirmed deletion',
};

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
  scope: { tools: string[]; fields: string[]; phcIds: string[]; periodFrom: string; periodTo: string };
  conditions: string | null;
  durationMonths: number;
  agreement: { signedOn: string; signedBy: string; reference: string } | null;
  startsAt: string | null;
  endsAt: string | null;
  endedReason: string | null;
  createdAt: string;
  uses: number;
}

export interface GrantDetail {
  grant: Grant;
  log: { id: string; action: string; by: string; ip: string | null; details: Record<string, unknown>; at: string }[];
  you: { canRecordAgreement: boolean; canRevoke: boolean; canPreview: boolean };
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

export function revokeGrant(id: string, reason: string) {
  return api<{ grant: Grant }>(`/access/${id}/revoke`, { method: 'POST', body: { reason } });
}


/* ---------- Delivery: checked outputs and extracts ---------- */

export interface Output {
  id: string;
  fileName: string;
  description: string;
  size: number;
  status: 'pending_check' | 'released' | 'rejected';
  uploadedByName: string;
  uploadedAt: string;
  checkedByName: string | null;
  checkedAt: string | null;
  checkNote: string | null;
  youUploaded: boolean;
}

export interface Delivery {
  accessType: string;
  outputs: Output[];
  you: { canUpload: boolean; canCheck: boolean; canPreviewExtract: boolean };
}

export interface ExtractPreview {
  columns: string[];
  rows: (string | number | null)[][];
  totalRows: number;
  people: number;
}

export const OUTPUT_STATUS_LABELS: Record<Output['status'], string> = {
  pending_check: 'Waiting for a check',
  released: 'Released',
  rejected: 'Rejected',
};

export function fetchDelivery(id: string): Promise<Delivery> {
  return api<Delivery>(`/access/${id}/delivery`);
}

export function uploadOutput(id: string, body: { fileName: string; description: string; content: string }) {
  return api<{ id: string }>(`/access/${id}/outputs`, { method: 'POST', body });
}

export function readOutput(id: string, outputId: string) {
  return api<{ fileName: string; content: string }>(`/access/${id}/outputs/${outputId}`);
}

export function checkOutput(id: string, outputId: string, body: { decision: 'release' | 'reject'; note: string }) {
  return api<{ ok: true }>(`/access/${id}/outputs/${outputId}/check`, { method: 'POST', body });
}

export function previewExtract(id: string): Promise<ExtractPreview> {
  return api<ExtractPreview>(`/access/${id}/extract/preview`);
}