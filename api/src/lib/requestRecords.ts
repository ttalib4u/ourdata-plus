/* Database helpers shared by the safety committee (data-requests) and the council modules. */
import type { PoolClient } from 'pg';
import { countCommittee, type CommitteeCount, type CommitteeDecision } from './council.js';
import { HttpError } from './errors.js';
import type { RequestStatus } from './requests.js';
import { CHECK_KEYS, consentMatch, MIN_PEOPLE, type ReviewableRequest } from './requestReview.js';

export interface RequestRecord {
  id: string;
  reference: string;
  status: RequestStatus;
  org_name: string;
  org_type: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  country: string;
  title: string;
  purpose: ReviewableRequest['purpose'];
  summary: string;
  description: string;
  commercial: boolean;
  access_type: ReviewableRequest['accessType'];
  data_elements: ReviewableRequest['data'];
  duration_months: number;
  benefits: string;
  fee_naira: string | null;
  ethics: ReviewableRequest['ethics'];
  cross_border: ReviewableRequest['crossBorder'];
  submitted_at: Date;
  updated_at: Date;
}

export function toReviewable(r: RequestRecord): ReviewableRequest {
  return {
    purpose: r.purpose,
    commercial: r.commercial,
    accessType: r.access_type,
    data: r.data_elements,
    durationMonths: r.duration_months,
    ethics: r.ethics,
    crossBorder: r.cross_border,
  };
}

export async function loadRequest(client: PoolClient, id: string, lock = false): Promise<RequestRecord> {
  const { rows } = await client.query<RequestRecord>(
    `SELECT id, reference, status, org_name, org_type, contact_name, contact_email, contact_phone, country, title,
            purpose, summary, description, commercial, access_type, data_elements, duration_months, benefits,
            fee_naira, ethics, cross_border, submitted_at, updated_at
       FROM governance.data_requests WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`,
    [id],
  );
  if (!rows[0]) throw new HttpError(404, 'not_found', 'Request not found');
  return rows[0];
}

export async function latestChecks(client: PoolClient, requestId: string) {
  const { rows } = await client.query<{
    check_key: string;
    result: string;
    note: string | null;
    created_at: Date;
    reviewer_name: string;
  }>(
    `SELECT DISTINCT ON (c.check_key) c.check_key, c.result, c.note, c.created_at, u.full_name AS reviewer_name
       FROM governance.request_checks c
       JOIN core.users u ON u.id = c.reviewer_id
      WHERE c.request_id = $1
      ORDER BY c.check_key, c.created_at DESC, c.id DESC`,
    [requestId],
  );
  return rows;
}

/** Whether a request may be cleared for the council: every check done, none failed, enough people agreed. */
export async function readiness(client: PoolClient, r: RequestRecord) {
  const checks = await latestChecks(client, r.id);
  const missing = CHECK_KEYS.filter((k) => !checks.some((c) => c.check_key === k));
  const failed = checks.some((c) => c.result === 'fail');
  const match = await consentMatch(client, toReviewable(r));
  const problem =
    missing.length > 0
      ? `Record every check first (${missing.length} still to do)`
      : failed
        ? 'A check has failed, so the request cannot be cleared for the council'
        : match.eligible < MIN_PEOPLE
          ? `Only ${match.eligible} people agreed. At least ${MIN_PEOPLE} are needed.`
          : null;
  return { problem, eligible: match.eligible };
}

export interface CommitteeMember {
  id: string;
  name: string;
  decision: CommitteeDecision | null;
  ground: string | null;
  reason: string | null;
  at: Date | null;
}

/**
 * Each committee member's latest decision in the current review round.
 * A round restarts whenever the request comes (back) into review, for example after the requester replies.
 */
export async function committeeState(
  client: PoolClient,
  requestId: string,
): Promise<{ members: CommitteeMember[]; count: CommitteeCount }> {
  const { rows } = await client.query<{
    id: string;
    name: string;
    decision: CommitteeDecision | null;
    ground: string | null;
    reason: string | null;
    at: Date | null;
  }>(
    `WITH round AS (
       SELECT coalesce(max(created_at), '-infinity'::timestamptz) AS since
         FROM governance.request_events
        WHERE request_id = $1 AND status_to = 'under_review'
     ),
     latest AS (
       SELECT DISTINCT ON (d.member_id) d.member_id, d.decision, d.ground, d.reason, d.created_at
         FROM governance.committee_decisions d, round
        WHERE d.request_id = $1 AND d.created_at >= round.since
        ORDER BY d.member_id, d.created_at DESC, d.id DESC
     )
     SELECT u.id, u.full_name AS name, l.decision, l.ground, l.reason, l.created_at AS at
       FROM core.users u
       JOIN core.user_roles r ON r.user_id = u.id AND r.role = 'safety_committee'
       LEFT JOIN latest l ON l.member_id = u.id
      WHERE u.is_active
      ORDER BY u.full_name`,
    [requestId],
  );
  const count = countCommittee(
    rows.length,
    rows.map((m) => m.decision).filter((d): d is CommitteeDecision => d !== null),
  );
  return { members: rows, count };
}