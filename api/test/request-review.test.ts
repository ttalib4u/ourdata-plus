import { describe, expect, it } from 'vitest';
import { allowedActions, canRecordChecks, computeFlags, type ReviewableRequest } from '../src/lib/requestReview.js';

const base: ReviewableRequest = {
  purpose: 'research',
  commercial: false,
  accessType: 'aggregate',
  data: { tools: ['PHQ9'], fields: ['scores'], phcIds: [], periodFrom: '2027-01-01', periodTo: '2027-06-30' },
  durationMonths: 6,
  ethics: { status: 'approved', committee: 'Test HREC', reference: 'X1', expiresOn: '2030-01-01' },
  crossBorder: { leavesNigeria: false },
};
const plenty = { screened: 40, eligible: 30, byPhc: [] };
const today = new Date('2027-07-01T00:00:00Z');

describe('request review', () => {
  it('only the safety committee sends to the council or stops', () => {
    expect(allowedActions(['safety_committee'], 'under_review')).toContain('send_to_council');
    expect(allowedActions(['host_admin'], 'under_review')).not.toContain('send_to_council');
    expect(allowedActions(['host_admin'], 'under_review')).not.toContain('stop');
    expect(allowedActions(['host_admin', 'safety_committee'], 'under_review')).toContain('withdraw');
    expect(canRecordChecks(['safety_committee'], 'submitted')).toBe(false);
    expect(canRecordChecks(['safety_committee'], 'under_review')).toBe(true);
  });

  it('flags too few people as a problem', () => {
    const flags = computeFlags(base, { screened: 10, eligible: 3, byPhc: [] }, today);
    expect(flags.some((f) => f.check === 'consent_match' && f.level === 'problem')).toBe(true);
  });

  it('flags research without ethics approval', () => {
    const flags = computeFlags({ ...base, ethics: { status: 'not_required' } }, plenty, today);
    expect(flags.some((f) => f.check === 'ethics' && f.level === 'problem')).toBe(true);
  });

  it('flags approval expiring before access ends', () => {
    const flags = computeFlags({ ...base, ethics: { ...base.ethics, expiresOn: '2027-09-01' } }, plenty, today);
    expect(flags.some((f) => f.check === 'ethics' && f.level === 'attention')).toBe(true);
  });

  it('flags extracts and transfers abroad', () => {
    const flags = computeFlags(
      { ...base, accessType: 'extract', crossBorder: { leavesNigeria: true, destination: 'UK', safeguards: 'Contract clauses' } },
      plenty,
      today,
    );
    expect(flags.some((f) => f.check === 'lawful_basis' && f.level === 'attention')).toBe(true);
    expect(flags.some((f) => f.check === 'cross_border' && f.level === 'attention')).toBe(true);
  });
});