import { describe, expect, it } from 'vitest';
import { buildCsv, csvCell, normaliseResult, rowReference, CSV_COLUMNS, type CsvRow } from '../src/lib/kadchma.js';

const row = (over: Partial<CsvRow> = {}): CsvRow => ({
  ...(Object.fromEntries(CSV_COLUMNS.map((c) => [c, ''])) as CsvRow),
  reference: 'KAD-7QX2MP-0001',
  id_number: '00012345678',
  phone: '+2348030000001',
  first_name: 'Hauwa',
  ...over,
});

describe('KADCHMA file', () => {
  it('numbers each person in a batch', () => {
    expect(rowReference('KAD-7QX2MP', 0)).toBe('KAD-7QX2MP-0001');
    expect(rowReference('KAD-7QX2MP', 41)).toBe('KAD-7QX2MP-0042');
  });

  it('keeps ID numbers and phone numbers exactly as recorded', () => {
    const csv = buildCsv([row()]);
    expect(csv.startsWith('\uFEFFreference,id_type,id_number')).toBe(true);
    expect(csv).toContain(',00012345678,');
    expect(csv).toContain(',+2348030000001,');
  });

  it('stops free text from running as a spreadsheet formula', () => {
    expect(csvCell('=HYPERLINK("x")', true)).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('-Aisha', true)).toBe("'-Aisha");
    expect(csvCell('+2348030000001', false)).toBe('+2348030000001');
  });

  it('quotes commas and line breaks', () => {
    expect(csvCell('12, Ahmadu Bello Way', true)).toBe('"12, Ahmadu Bello Way"');
    expect(csvCell('line1\nline2', true)).toBe('"line1\nline2"');
  });

  it('reads KADCHMA results without guessing', () => {
    expect(normaliseResult(' Enrolled ')).toBe('enrolled');
    expect(normaliseResult('ACCEPTED')).toBe('enrolled');
    expect(normaliseResult('Rejected')).toBe('rejected');
    expect(normaliseResult('not enrolled')).toBe('rejected');
    expect(normaliseResult('maybe')).toBeNull();
    expect(normaliseResult('')).toBeNull();
  });
});