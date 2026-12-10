import { describe, expect, it } from 'vitest';
import { normaliseCode } from '../src/lib/choices.js';

describe('card codes', () => {
  it('accepts the code however it is typed', () => {
    expect(normaliseCode('frdf-hzkr')).toBe('FRDF-HZKR');
    expect(normaliseCode('FRDF HZKR')).toBe('FRDF-HZKR');
    expect(normaliseCode(' frdfhzkr ')).toBe('FRDF-HZKR');
    expect(normaliseCode('FRDF—HZKR')).toBe('FRDF-HZKR');
  });
});