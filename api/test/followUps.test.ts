import { describe, expect, it } from 'vitest';
import { daysBetween, dueDateProblem, lagosDate } from '../src/lib/followUps.js';

describe('follow-up dates', () => {
  it('uses the Nigerian calendar date', () => {
    // 23:30 UTC is 00:30 the next day in Lagos
    expect(lagosDate(new Date('2026-12-09T23:30:00Z'))).toBe('2026-12-10');
    expect(lagosDate(new Date('2026-12-09T22:30:00Z'))).toBe('2026-12-09');
  });

  it('counts whole days', () => {
    expect(daysBetween('2026-12-09', '2026-12-23')).toBe(14);
    expect(daysBetween('2026-12-28', '2027-01-04')).toBe(7);
  });

  it('needs a date after the visit and within a year', () => {
    expect(dueDateProblem('2026-12-23', '2026-12-09')).toBeNull();
    expect(dueDateProblem('2026-12-09', '2026-12-09')).toMatch(/after/);
    expect(dueDateProblem('2026-12-01', '2026-12-09')).toMatch(/after/);
    expect(dueDateProblem('2027-12-10', '2026-12-09')).toMatch(/year/);
    expect(dueDateProblem('2027-02-30', '2026-12-09')).not.toBeNull();
  });
});