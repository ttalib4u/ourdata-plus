import { describe, expect, it } from 'vitest';
import { addMonths, effectiveStatus, tablesToCsv, type CountTables } from '../src/lib/access.js';

describe('access grants', () => {
  it('an active grant past its end date is expired', () => {
    const now = new Date('2027-06-01T00:00:00Z');
    expect(effectiveStatus('active', new Date('2027-05-31T23:59:00Z'), now)).toBe('expired');
    expect(effectiveStatus('active', new Date('2027-06-02T00:00:00Z'), now)).toBe('active');
    expect(effectiveStatus('revoked', new Date('2027-01-01T00:00:00Z'), now)).toBe('revoked');
  });

  it('adds whole months', () => {
    expect(addMonths(new Date('2027-01-15T10:00:00Z'), 6).toISOString()).toBe('2027-07-15T10:00:00.000Z');
  });

  it('never writes a hidden count into the CSV', () => {
    const t: CountTables = {
      columns: ['sex'],
      includesScores: true,
      rows: [
        { tool: 'PHQ9', values: { sex: 'female' }, people: 40, meanScore: 6.2, suppressed: false },
        { tool: 'PHQ9', values: { sex: 'male' }, people: null, meanScore: null, suppressed: true },
      ],
      totals: [{ tool: 'PHQ9', people: 43 }],
      suppressedCells: 1,
      minPeople: 5,
    };
    const csv = tablesToCsv(t, ['Test']);
    expect(csv).toContain('PHQ9,female,40,6.2');
    expect(csv).toContain('PHQ9,male,<5,');
    expect(csv.startsWith('# Test\n')).toBe(true);
  });
});