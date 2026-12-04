import type { Language } from './content';
import { decryptJson, encryptJson, type EncryptedPayload } from './crypto';
import { deleteRecord, getAllRecords, putRecord, type DeviceInfo } from './db';

export const ID_TYPES = {
  nin: 'National Identification Number (NIN)',
  voters_card: 'Voter’s card',
  drivers_licence: 'Driver’s licence',
  passport: 'International passport',
  other: 'Other ID',
} as const;
export type IdType = keyof typeof ID_TYPES;

export type VisitStep = 'details' | 'kadchma' | 'identity' | 'review' | 'done';

export const STEP_LABELS: Record<VisitStep, string> = {
  details: 'personal details',
  kadchma: 'insurance consent',
  identity: 'ID details',
  review: 'review',
  done: 'finished',
};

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

export interface Visit {
  localId: string;
  createdAt: string;
  updatedAt: string;
  registeredAt?: string;
  status: 'in_progress' | 'registered';
  step: VisitStep;
  language: Language;
  phcId: string;
  workerId: string;
  deviceId: string;
  person: Person;
  consents: { care: ConsentAnswer; kadchma?: ConsentAnswer };
  identity?: { type: IdType; number: string };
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

export function newVisit(args: {
  device: DeviceInfo;
  language: Language;
  dateOfBirth: string;
  dobEstimated: boolean;
  careConsent: ConsentAnswer;
}): Visit {
  const now = new Date().toISOString();
  return {
    localId: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    status: 'in_progress',
    step: 'details',
    language: args.language,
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