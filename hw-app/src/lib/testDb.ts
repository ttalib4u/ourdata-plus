import { openDB, type DBSchema } from 'idb';
import type { EncryptedPayload } from './crypto';

interface TestDb extends DBSchema {
  meta: { key: string; value: Uint8Array<ArrayBuffer> };
  records: { key: number; value: EncryptedPayload };
}

export const dbPromise = openDB<TestDb>('ourdata-phone-test', 1, {
  upgrade(db) {
    db.createObjectStore('meta');
    db.createObjectStore('records', { autoIncrement: true });
  },
});

export async function getSalt(): Promise<Uint8Array<ArrayBuffer>> {
  const db = await dbPromise;
  const existing = await db.get('meta', 'salt');
  if (existing) return existing;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  await db.put('meta', salt, 'salt');
  return salt;
}