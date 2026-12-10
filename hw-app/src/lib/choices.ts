import { api } from './api';
import type { Language, LocalText } from './content';

export type ChangeablePurpose = 'planning' | 'research' | 'ai';
export type ChangeSource = 'health_worker' | 'phone_line';

export interface PersonChoices {
  person: { name: string; phc: string | null };
  choices: { purpose: ChangeablePurpose; answer: 'yes' | 'no' | null; since: string | null }[];
  wording: {
    languages: Language[];
    sections: Record<ChangeablePurpose, { title: LocalText; body: LocalText }>;
    withdrawal: LocalText;
  };
}

export function lookUpChoices(deviceId: string, code: string, dateOfBirth: string) {
  return api<PersonChoices>('/sync/choices/lookup', {
    method: 'POST',
    headers: { 'X-Device-Id': deviceId },
    body: { code, dateOfBirth },
  });
}

export function changeChoice(
  deviceId: string,
  args: { code: string; dateOfBirth: string; source: ChangeSource; language: Language; purpose: ChangeablePurpose; answer: 'yes' | 'no' },
) {
  return api<PersonChoices & { changed: ChangeablePurpose[] }>('/sync/choices', {
    method: 'POST',
    headers: { 'X-Device-Id': deviceId },
    body: {
      code: args.code,
      dateOfBirth: args.dateOfBirth,
      source: args.source,
      language: args.language,
      changes: { [args.purpose]: args.answer },
    },
  });
}