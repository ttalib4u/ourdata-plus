import { describe, expect, it } from 'vitest';
import {
  generateReference,
  generateTrackingKey,
  hashTrackingKey,
  REFERENCE_PATTERN,
  requestSchema,
  trackingKeyMatches,
} from '../src/lib/requests.js';

const valid = {
  orgName: 'Example University',
  orgType: 'university',
  contactName: 'Test Researcher',
  contactEmail: 'test@example.edu',
  country: 'Nigeria',
  title: 'Depression in primary care',
  purpose: 'research',
  summary: 'We want to understand how common low mood is among adults visiting primary care.',
  description: 'A longer description of the study design, the questions asked and how results will be used.',
  commercial: false,
  accessType: 'aggregate',
  data: { tools: ['PHQ9'], fields: ['scores', 'age_band'], phcIds: [], periodFrom: '2027-01-01', periodTo: '2027-06-30' },
  durationMonths: 6,
  benefits: 'Findings shared at a town hall meeting, and a report for each PHC.',
  ethics: { status: 'approved', committee: 'Kaduna State HREC', reference: 'KS/HREC/2027/01' },
  crossBorder: { leavesNigeria: false },
  declarations: {
    dataSharingAgreement: true,
    noReidentification: true,
    deleteAtEnd: true,
    shareFindings: true,
    accurate: true,
  },
};

describe('data requests', () => {
  it('accepts a complete request', () => {
    expect(requestSchema.safeParse(valid).success).toBe(true);
  });

  it('refuses item-level answers as counts only', () => {
    const bad = { ...valid, data: { ...valid.data, fields: ['item_answers'] } };
    expect(requestSchema.safeParse(bad).success).toBe(false);
  });

  it('needs safeguards when data leaves Nigeria', () => {
    const bad = { ...valid, crossBorder: { leavesNigeria: true, destination: 'United Kingdom' } };
    expect(requestSchema.safeParse(bad).success).toBe(false);
  });

  it('needs every declaration', () => {
    const bad = { ...valid, declarations: { ...valid.declarations, noReidentification: false } };
    expect(requestSchema.safeParse(bad).success).toBe(false);
  });

  it('matches tracking keys however they are typed', () => {
    const key = generateTrackingKey();
    const hash = hashTrackingKey(key);
    expect(trackingKeyMatches(key.toLowerCase().replace(/-/g, ' '), hash)).toBe(true);
    expect(trackingKeyMatches(generateTrackingKey(), hash)).toBe(false);
    expect(REFERENCE_PATTERN.test(generateReference())).toBe(true);
  });
});