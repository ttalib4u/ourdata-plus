import { describe, expect, it } from 'vitest';
import { generateTemporaryPassword, hashPassword, verifyPassword } from '../src/lib/passwords.js';

describe('passwords', () => {
  it('hashes and verifies', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(await verifyPassword(hash, 'correct horse battery staple')).toBe(true);
    expect(await verifyPassword(hash, 'wrong password')).toBe(false);
  });

  it('generates different temporary passwords', () => {
    const first = generateTemporaryPassword();
    expect(first).toHaveLength(14);
    expect(generateTemporaryPassword()).not.toBe(first);
  });
});