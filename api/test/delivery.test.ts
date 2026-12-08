import { describe, expect, it } from 'vitest';
import { extractCode, extractToCsv } from '../src/lib/delivery.js';

describe('anonymised extracts', () => {
  it('gives a person the same code within a grant and a different one in every other grant', () => {
    const a1 = extractCode('grant-a', 'P0000000001');
    expect(extractCode('grant-a', 'P0000000001')).toBe(a1);
    expect(extractCode('grant-b', 'P0000000001')).not.toBe(a1);
    expect(extractCode('grant-a', 'P0000000002')).not.toBe(a1);
    expect(a1).toMatch(/^X[2-9A-HJKMNP-Z]{10}$/);
    expect(a1).not.toContain('P0000000001');
  });

  it('writes a CSV with the header notes first', () => {
    const csv = extractToCsv({ columns: ['record_id', 'score'], rows: [['XABC', 7], ['XDEF', null]], people: 2 }, ['Note']);
    expect(csv).toBe('# Note\nrecord_id,score\nXABC,7\nXDEF,\n');
  });
});