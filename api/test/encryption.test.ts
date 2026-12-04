import { describe, expect, it } from 'vitest';
import { decryptText, encryptText } from '../src/lib/encryption.js';

describe('server-side encryption', () => {
  it('round-trips text', () => {
    const stored = encryptText('NIN 12345678901');
    expect(stored.startsWith('v1:')).toBe(true);
    expect(stored).not.toContain('12345678901');
    expect(decryptText(stored)).toBe('NIN 12345678901');
  });

  it('produces different output each time', () => {
    expect(encryptText('same')).not.toBe(encryptText('same'));
  });

  it('rejects tampered data', () => {
    const parts = encryptText('secret').split(':');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => decryptText(parts.join(':'))).toThrow();
  });
});