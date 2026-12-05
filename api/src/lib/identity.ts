import { createHash, createHmac } from 'node:crypto';
import { config } from '../config.js';

// A separate key derived from the main data key, used only for matching ID numbers.
const hashKey = createHash('sha256')
  .update('ourdata-id-number-hash')
  .update(Buffer.from(config.DATA_ENCRYPTION_KEY, 'base64'))
  .digest();

/** Same ID gives the same hash, so returning people can be matched without storing the number readably. */
export function idNumberHash(type: string, number: string): string {
  return createHmac('sha256', hashKey).update(`${type}:${number.replace(/\s/g, '').toUpperCase()}`).digest('hex');
}