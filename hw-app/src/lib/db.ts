import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';

const DB_NAME = 'ourdata-hw';

export interface DeviceInfo {
  deviceId: string;
  userId: string;
  fullName: string;
  email: string;
  phcId: string;
  phcName: string;
  label: string;
  registeredAt: string;
}

export interface KeyInfo {
  salt: Uint8Array<ArrayBuffer>;
  iterations: number;
  wrappedByPin: ArrayBuffer;
  wrappedByRecovery: ArrayBuffer;
}

export interface LockInfo {
  failedAttempts: number;
  lockedOut: boolean;
}

interface HwDb extends DBSchema {
  meta: { key: string; value: unknown };
  records: { key: string; value: unknown };
}

let dbPromise: Promise<IDBPDatabase<HwDb>> | null = null;

function db(): Promise<IDBPDatabase<HwDb>> {
  dbPromise ??= openDB<HwDb>(DB_NAME, 1, {
    upgrade(database) {
      database.createObjectStore('meta');
      database.createObjectStore('records');
    },
  });
  return dbPromise;
}

export async function getDevice(): Promise<DeviceInfo | undefined> {
  return (await (await db()).get('meta', 'device')) as DeviceInfo | undefined;
}

export async function getKeys(): Promise<KeyInfo | undefined> {
  return (await (await db()).get('meta', 'keys')) as KeyInfo | undefined;
}

export async function getLock(): Promise<LockInfo> {
  const lock = (await (await db()).get('meta', 'lock')) as LockInfo | undefined;
  return lock ?? { failedAttempts: 0, lockedOut: false };
}

export async function saveLock(lock: LockInfo): Promise<void> {
  await (await db()).put('meta', lock, 'lock');
}

export async function saveKeys(keys: KeyInfo): Promise<void> {
  await (await db()).put('meta', keys, 'keys');
}

export async function saveSetup(device: DeviceInfo, keys: KeyInfo): Promise<void> {
  const tx = (await db()).transaction('meta', 'readwrite');
  await Promise.all([
    tx.store.put(device, 'device'),
    tx.store.put(keys, 'keys'),
    tx.store.put({ failedAttempts: 0, lockedOut: false }, 'lock'),
    tx.done,
  ]);
}

/** Erases everything OurData+ stored on this phone. */
export async function eraseAll(): Promise<void> {
  if (dbPromise) {
    (await dbPromise).close();
    dbPromise = null;
  }
  await deleteDB(DB_NAME);
}

/** Plain values that are not personal data, such as downloaded reference data. */
export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('meta', key)) as T | undefined;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await (await db()).put('meta', value, key);
}

/** Encrypted records, one per visit, keyed by the visit's local ID. */
export async function putRecord(id: string, value: unknown): Promise<void> {
  await (await db()).put('records', value, id);
}

export async function getAllRecords(): Promise<unknown[]> {
  return (await db()).getAll('records');
}

export async function deleteRecord(id: string): Promise<void> {
  await (await db()).delete('records', id);
}