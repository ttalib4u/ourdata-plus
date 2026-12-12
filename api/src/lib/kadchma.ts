/*
 * KADCHMA enrolment export. People who agreed to insurance enrolment at a visit are sent to KADCHMA in a CSV
 * file; KADCHMA's answer for each one comes back by uploading their file or marking people by hand.
 */
import { randomCode } from './codes.js';

export type KadchmaStatus = 'not_requested' | 'pending' | 'sent' | 'enrolled' | 'rejected' | 'declined';
export type KadchmaResult = 'enrolled' | 'rejected';

export function generateBatchReference(): string {
  return `KAD-${randomCode(6)}`;
}

/** The reference for one person in one batch, e.g. KAD-7QX2MP-0004. */
export function rowReference(batchReference: string, index: number): string {
  return `${batchReference}-${String(index + 1).padStart(4, '0')}`;
}

export const ID_TYPE_LABELS: Record<string, string> = {
  nin: 'NIN',
  voters_card: "Voter's card",
  drivers_licence: "Driver's licence",
  passport: 'Passport',
  other: 'Other',
};

export const CSV_COLUMNS = [
  'reference',
  'id_type',
  'id_number',
  'first_name',
  'middle_name',
  'last_name',
  'sex',
  'date_of_birth',
  'date_of_birth_estimated',
  'phone',
  'address',
  'community',
  'ward',
  'lga',
  'state',
  'primary_phc',
  'consent_date',
] as const;

export type CsvRow = Record<(typeof CSV_COLUMNS)[number], string>;

/**
 * One CSV cell. Free text that starts like a spreadsheet formula gets a leading apostrophe, so a name or address
 * typed as "=..." cannot run in Excel. ID numbers and phone numbers are left exactly as recorded.
 */
export function csvCell(value: string, freeText: boolean): string {
  let v = value ?? '';
  if (freeText && /^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const FREE_TEXT = new Set(['first_name', 'middle_name', 'last_name', 'address', 'community']);

/** The file KADCHMA receives: UTF-8 with a byte order mark so Excel shows Hausa names correctly, CRLF lines. */
export function buildCsv(rows: CsvRow[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const r of rows) lines.push(CSV_COLUMNS.map((c) => csvCell(r[c], FREE_TEXT.has(c))).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** KADCHMA's file may say "Enrolled", "accepted", "REJECTED"… Anything unclear is refused, not guessed. */
export function normaliseResult(value: string): KadchmaResult | null {
  const v = value.trim().toLowerCase();
  if (['enrolled', 'enroled', 'enrolled successfully', 'accepted', 'approved', 'success', 'successful'].includes(v)) {
    return 'enrolled';
  }
  if (['rejected', 'declined', 'failed', 'not enrolled', 'refused', 'invalid'].includes(v)) return 'rejected';
  return null;
}