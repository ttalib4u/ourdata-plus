import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { randomCode } from './codes.js';
import { ANALYSES, ANALYSIS_NEEDS } from './analyses.js';

export const REQUEST_STATUSES = [
  'submitted',
  'needs_info',
  'under_review',
  'with_council',
  'approved',
  'declined',
  'withdrawn',
  'closed',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const ORG_TYPES = ['university', 'government', 'ngo', 'health_facility', 'company', 'other'] as const;
export const PURPOSES = ['planning', 'research', 'ai'] as const;
export const ACCESS_TYPES = ['aggregate', 'statistics', 'synthetic', 'extract'] as const;
export const DATA_FIELDS = ['scores', 'severity', 'item_answers', 'age_band', 'sex', 'phc', 'visit_month'] as const;
export const ETHICS_STATUSES = ['approved', 'pending', 'not_required'] as const;

export const REFERENCE_PATTERN = /^DR-[2-9A-HJKMNP-Z]{6}$/;

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a full date');
const text = (min: number, max: number, message: string) => z.string().trim().min(min, message).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional().default('');

const mustAgree = (message: string) => z.literal(true, { message });

export const requestSchema = z
  .object({
    orgName: text(2, 160, 'Enter your organisation’s name'),
    orgType: z.enum(ORG_TYPES, { message: 'Choose the type of organisation' }),
    contactName: text(2, 120, 'Enter your name'),
    contactEmail: z.string().trim().toLowerCase().email('Enter a valid email address').max(200),
    contactPhone: optionalText(30),
    country: text(2, 80, 'Enter your country'),
    title: text(5, 160, 'Give the project a title'),
    purpose: z.enum(PURPOSES, { message: 'Choose what the data is for' }),
    summary: text(30, 600, 'Write a short plain-language summary of at least 30 characters'),
    description: text(50, 6000, 'Describe the project in at least 50 characters'),
    commercial: z.boolean({ message: 'Say whether the project is commercial' }),
    accessType: z.enum(ACCESS_TYPES, { message: 'Choose how you need to access the data' }),
    data: z.object({
      tools: z.array(z.string().trim().min(2).max(20)).min(1, 'Choose at least one questionnaire'),
      fields: z.array(z.enum(DATA_FIELDS)).min(1, 'Choose at least one kind of data'),
      phcIds: z.array(z.string().uuid()),
      periodFrom: dateString,
      periodTo: dateString,
      analyses: z.array(z.enum(ANALYSES)).optional().default([]),
    }),
    durationMonths: z.number().int().min(1, 'At least 1 month').max(36, 'At most 36 months'),
    benefits: text(20, 3000, 'Describe what the community would receive, in at least 20 characters'),
    feeNaira: z.number().min(0).max(1_000_000_000_000).nullable().optional(),
    ethics: z.object({
      status: z.enum(ETHICS_STATUSES, { message: 'Choose the ethics approval status' }),
      committee: optionalText(200),
      reference: optionalText(100),
      expiresOn: optionalText(10),
    }),
    crossBorder: z.object({
      leavesNigeria: z.boolean({ message: 'Say whether data would leave Nigeria' }),
      destination: optionalText(120),
      safeguards: optionalText(2000),
    }),
    declarations: z.object({
      dataSharingAgreement: mustAgree('You must agree to sign a data sharing agreement'),
      noReidentification: mustAgree('You must agree never to try to identify anyone'),
      deleteAtEnd: mustAgree('You must agree to delete the data at the end'),
      shareFindings: mustAgree('You must agree to share findings with the community'),
      accurate: mustAgree('You must confirm the information is accurate'),
    }),
  })
  .superRefine((v, ctx) => {
    if (v.data.periodFrom > v.data.periodTo) {
      ctx.addIssue({ code: 'custom', path: ['data', 'periodFrom'], message: 'The period must start before it ends' });
    }
    if ((v.accessType === 'aggregate' || v.accessType === 'statistics') && v.data.fields.includes('item_answers')) {
      ctx.addIssue({
        code: 'custom',
        path: ['data', 'fields'],
        message: 'Answers to individual questions are only available in synthetic data or an anonymised extract',
      });
    }
    if (v.accessType === 'statistics') {
      if (v.data.analyses.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['data', 'analyses'], message: 'Choose at least one analysis' });
      }
      for (const a of v.data.analyses) {
        const need = ANALYSIS_NEEDS[a];
        const missing = need.fields.filter((f) => !v.data.fields.includes(f as (typeof DATA_FIELDS)[number]));
        if (missing.length) {
          ctx.addIssue({ code: 'custom', path: ['data', 'analyses'], message: `“${a}” needs: ${missing.join(', ')}` });
        }
        if (need.anyOf && !need.anyOf.some((f) => v.data.fields.includes(f as (typeof DATA_FIELDS)[number]))) {
          ctx.addIssue({ code: 'custom', path: ['data', 'analyses'], message: `“${a}” needs one of: ${need.anyOf.join(', ')}` });
        }
        if (need.minTools && v.data.tools.length < need.minTools) {
          ctx.addIssue({ code: 'custom', path: ['data', 'analyses'], message: `“${a}” needs at least ${need.minTools} questionnaires` });
        }
      }
    } else if (v.data.analyses.length > 0) {
      ctx.addIssue({ code: 'custom', path: ['data', 'analyses'], message: 'Analyses are only for approved statistics' });
    }
    if (v.ethics.status !== 'not_required' && !v.ethics.committee) {
      ctx.addIssue({ code: 'custom', path: ['ethics', 'committee'], message: 'Name the ethics committee' });
    }
    if (v.ethics.status === 'approved' && !v.ethics.reference) {
      ctx.addIssue({ code: 'custom', path: ['ethics', 'reference'], message: 'Give the ethics approval reference' });
    }
    if (v.ethics.expiresOn && !/^\d{4}-\d{2}-\d{2}$/.test(v.ethics.expiresOn)) {
      ctx.addIssue({ code: 'custom', path: ['ethics', 'expiresOn'], message: 'Use a full date for the expiry' });
    }
    if (v.crossBorder.leavesNigeria && (!v.crossBorder.destination || v.crossBorder.safeguards.length < 20)) {
      ctx.addIssue({
        code: 'custom',
        path: ['crossBorder', 'safeguards'],
        message: 'If data would leave Nigeria, give the destination and describe the safeguards',
      });
    }
  });

export type RequestInput = z.infer<typeof requestSchema>;

export function generateReference(): string {
  return `DR-${randomCode(6)}`;
}

/** A private key for tracking a request, shown to the requester once. */
export function generateTrackingKey(): string {
  const raw = randomCode(20);
  return raw.match(/.{5}/g)!.join('-');
}

function normaliseKey(key: string): string {
  return key.replace(/[\s-]/g, '').toUpperCase();
}

export function hashTrackingKey(key: string): string {
  return createHash('sha256').update(normaliseKey(key)).digest('hex');
}

export function trackingKeyMatches(key: string, storedHash: string): boolean {
  const a = Buffer.from(hashTrackingKey(key), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}