import type { Language, LocalText } from './content';
import { decryptJson, encryptJson, type EncryptedPayload } from './crypto';
import { deleteRecord, getAllRecords, putRecord, type DeviceInfo } from './db';
import type { Answers, ToolDefinition, TriggeredRisk } from './screening';

export const ID_TYPES = {
  nin: 'National Identification Number (NIN)',
  voters_card: 'Voter’s card',
  drivers_licence: 'Driver’s licence',
  passport: 'International passport',
  other: 'Other ID',
} as const;
export type IdType = keyof typeof ID_TYPES;

export type VisitStep = 'details' | 'kadchma' | 'identity' | 'review' | 'screening' | 'followUp' | 'sharing' | 'done';

export const STEP_LABELS: Record<VisitStep, string> = {
  details: 'personal details',
  kadchma: 'insurance consent',
  identity: 'ID details',
  review: 'review',
  screening: 'screening',
  followUp: 'follow-up',
  sharing: 'sharing choices',
  done: 'finished',
};

export type ConsentMethod = 'read_aloud' | 'self_read';

export const SHARING_PURPOSES = ['planning', 'research', 'ai'] as const;
export type SharingPurpose = (typeof SHARING_PURPOSES)[number];

export interface ConsentAnswer {
  answer: 'yes' | 'no';
  at: string;
  consentVersionId: string;
  language: Language;
}

export interface Person {
  dateOfBirth: string;
  dobEstimated: boolean;
  firstName: string;
  middleName: string;
  lastName: string;
  sex: 'female' | 'male' | '';
  phone: string;
  address: string;
  community: string;
}

export interface ScreeningTool {
  versionId: string;
  toolId: string;
  code: string;
  name: string;
  version: number;
  definition: ToolDefinition;
}

export interface ToolResult {
  versionId: string;
  toolId: string;
  code: string;
  name: string;
  version: number;
  answers: Answers;
  score: number;
  maxScore: number;
  band: { id: string; label: LocalText } | null;
  risks: TriggeredRisk[];
  complete: boolean;
  completedAt: string;
}

export interface ScreeningState {
  tools: ScreeningTool[];
  results: ToolResult[];
  current: { index: number; answers: Answers; acknowledged: string[]; started?: boolean } | null;
}

export interface ReferralReason {
  toolCode: string;
  riskId: string;
  level: 'urgent' | 'high';
  message: LocalText;
}

export interface Referral {
  level: 'urgent' | 'high';
  reasons: ReferralReason[];
  createdAt: string;
  updatedAt: string;
  status: 'open';
}

export interface Consents {
  care: ConsentAnswer;
  kadchma?: ConsentAnswer;
  planning?: ConsentAnswer;
  research?: ConsentAnswer;
  ai?: ConsentAnswer;
}

/** The next visit booked at the end of this one. */
export interface PlannedFollowUp {
  localId: string;
  dueOn: string;
  reason: 'urgent_referral' | 'high_referral' | 'moderate' | 'mild' | 'worker_choice';
  note?: string;
}

/** Set when the visit was started from a follow-up: it joins the person's earlier record. */
export interface Returning {
  followUpId: string;
  personCode: string;
  name: string;
  hasPhone: boolean;
  lastVisitAt: string;
}

export interface Visit {
  localId: string;
  createdAt: string;
  updatedAt: string;
  registeredAt?: string;
  screenedAt?: string;
  completedAt?: string;
  status: 'in_progress' | 'registered' | 'screened';
  step: VisitStep;
  language: Language;
  consentMethod: ConsentMethod;
  phcId: string;
  workerId: string;
  deviceId: string;
  person: Person;
  consents: Consents;
  identity?: { type: IdType; number: string };
  screening?: ScreeningState;
  referral?: Referral;
  receiptCode?: string;
  receiptSms?: 'queued' | 'none';
  returning?: Returning;
  /** null means the health worker decided no follow-up was needed. */
  followUp?: PlannedFollowUp | null;
}

export function ageOn(dateOfBirth: string, today = new Date()): number {
  const [year, month, day] = dateOfBirth.split('-').map(Number);
  let age = today.getFullYear() - year;
  const beforeBirthday = today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day);
  if (beforeBirthday) age--;
  return age;
}

export function normalisePhone(phone: string): string {
  return phone.replace(/[\s-]/g, '');
}

export function phoneProblem(phone: string): string | null {
  const p = normalisePhone(phone);
  if (!p) return null;
  return /^(\+234|0)[789][01]\d{8}$/.test(p) ? null : 'Enter a Nigerian mobile number, such as 0803 123 4567.';
}

export function idNumberProblem(type: IdType, value: string): string | null {
  const v = value.replace(/\s/g, '');
  if (type === 'nin') return /^\d{11}$/.test(v) ? null : 'A NIN has exactly 11 digits.';
  return /^[A-Za-z0-9-]{5,25}$/.test(v) ? null : 'Enter the number as printed: 5 to 25 letters or digits.';
}

export function maskId(value: string): string {
  return value.length <= 4 ? value : `${'•'.repeat(value.length - 4)}${value.slice(-4)}`;
}

export function displayName(visit: Visit): string {
  const name = [visit.person.firstName, visit.person.lastName].filter(Boolean).join(' ');
  return name || 'Name not entered yet';
}

// No 0/O, 1/I/L, so a code can be read aloud or copied without mistakes.
const RECEIPT_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function generateReceiptCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let code = '';
  for (const b of bytes) code += RECEIPT_ALPHABET[b % RECEIPT_ALPHABET.length];
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function newVisit(args: {
  device: DeviceInfo;
  language: Language;
  consentMethod: ConsentMethod;
  dateOfBirth: string;
  dobEstimated: boolean;
  careConsent: ConsentAnswer;
  returning?: Returning;
}): Visit {
  const now = new Date().toISOString();
  return {
    localId: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    status: 'in_progress',
    step: 'details',
    language: args.language,
    consentMethod: args.consentMethod,
    phcId: args.device.phcId,
    workerId: args.device.userId,
    deviceId: args.device.deviceId,
    person: {
      dateOfBirth: args.dateOfBirth,
      dobEstimated: args.dobEstimated,
      firstName: '',
      middleName: '',
      lastName: '',
      sex: '',
      phone: '',
      address: '',
      community: '',
    },
    consents: { care: args.careConsent },
    ...(args.returning ? { returning: args.returning } : {}),
  };
}

/** Adds reasons to the visit's referral, creating it if needed. A referral only ever grows. */
export function addReferralReasons(visit: Visit, reasons: ReferralReason[]): Visit {
  const existing = visit.referral?.reasons ?? [];
  const fresh = reasons.filter((r) => !existing.some((e) => e.toolCode === r.toolCode && e.riskId === r.riskId));
  if (fresh.length === 0) return visit;

  const now = new Date().toISOString();
  const all = [...existing, ...fresh];
  return {
    ...visit,
    referral: {
      level: all.some((r) => r.level === 'urgent') ? 'urgent' : 'high',
      reasons: all,
      createdAt: visit.referral?.createdAt ?? now,
      updatedAt: now,
      status: 'open',
    },
  };
}

export async function saveVisit(dataKey: CryptoKey, visit: Visit): Promise<void> {
  await putRecord(visit.localId, await encryptJson(dataKey, { ...visit, updatedAt: new Date().toISOString() }));
}

export async function loadVisits(dataKey: CryptoKey): Promise<Visit[]> {
  const visits: Visit[] = [];
  for (const record of await getAllRecords()) {
    try {
      visits.push(await decryptJson<Visit>(dataKey, record as EncryptedPayload));
    } catch {
      // A record that cannot be read with this key is skipped.
    }
  }
  return visits.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function deleteVisit(localId: string): Promise<void> {
  return deleteRecord(localId);
}