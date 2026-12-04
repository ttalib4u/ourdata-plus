import { api } from './api';
import { getMeta, setMeta } from './db';

export interface ReferencePhc {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  isActive: boolean;
  community: string;
  ward: string;
  lga: string;
  state: string;
}

export interface ReferenceTool {
  toolId: string;
  code: string;
  name: string;
  versionId: string;
  version: number;
  definition: unknown;
}

export interface ReferenceConsent {
  id: string;
  version: number;
  content: unknown;
}

export interface ReferenceData {
  generatedAt: string;
  downloadedAt: string;
  phc: ReferencePhc;
  tools: ReferenceTool[];
  consent: ReferenceConsent | null;
}

const KEY = 'reference';

export function getReference(): Promise<ReferenceData | undefined> {
  return getMeta<ReferenceData>(KEY);
}

export async function downloadReference(deviceId: string): Promise<ReferenceData> {
  const data = await api<Omit<ReferenceData, 'downloadedAt'>>('/sync/reference', {
    headers: { 'X-Device-Id': deviceId },
  });
  const reference: ReferenceData = { ...data, downloadedAt: new Date().toISOString() };
  await setMeta(KEY, reference);
  return reference;
}

/** What is still missing before visits can start, in plain words. Empty when ready. */
export function missingForVisits(reference: ReferenceData): string[] {
  const missing: string[] = [];
  if (reference.tools.length === 0) missing.push('a published screening tool');
  if (!reference.consent) missing.push('published consent wording');
  if (!reference.phc.isActive) missing.push('an active PHC (yours is deactivated)');
  return missing;
}