import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import type { RequestStatus } from '../../lib/requests.js';
import {
  allowedActions,
  canRecordChecks,
  CHECK_KEYS,
  CHECK_RESULTS,
  computeFlags,
  consentMatch,
  MIN_PEOPLE,
  REVIEW_ROLES,
  STOP_GROUND_WORDS,
  STOP_GROUNDS,
  VIEWS,
  type ReviewableRequest,
  type ReviewAction,
} from '../../lib/requestReview.js';

export const dataRequestsRouter = Router();

/* Works whether requireAuth is used as requireAuth or requireAuth() */
type MiddlewareFactory = () => RequestHandler;
function asMiddleware(fn: RequestHandler | MiddlewareFactory): RequestHandler {
  return fn.length === 0 ? (fn as MiddlewareFactory)() : (fn as RequestHandler);
}

/* Sends any error to the error handler instead of leaving the request waiting */
function handle(fn: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

dataRequestsRouter.use(
  asMiddleware(requireAuth as unknown as RequestHandler | MiddlewareFactory),
  requireRole(...REVIEW_ROLES),
);

function currentUser(req: Request): { id: string; roles: readonly string[] } {
  const user = req.user;
  if (!user) throw new HttpError(401, 'unauthenticated', 'Sign in again');
  return { id: user.id, roles: user.roles };
}

const idSchema = z.string().uuid('Not a valid request');

interface RequestRecord {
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

function toReviewable(r: RequestRecord): ReviewableRequest {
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

async function loadRequest(client: PoolClient, id: string, lock = false): Promise<RequestRecord> {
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

async function latestChecks(client: PoolClient, requestId: string) {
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

/* Count for the sidebar badge */
dataRequestsRouter.get(
  '/counts',
  handle(async (_req, res) => {
    const { rows } = await pool.query<{ status: string; count: string }>(
      'SELECT status, count(*) FROM governance.data_requests GROUP BY status',
    );
    const byStatus: Record<string, number> = Object.fromEntries(rows.map((r) => [r.status, Number(r.count)]));
    res.json({ byStatus, waiting: (byStatus.submitted ?? 0) + (byStatus.under_review ?? 0) });
  }),
);

/* List */
dataRequestsRouter.get(
  '/',
  handle(async (req, res) => {
    const view = z.enum(['review', 'council', 'closed']).catch('review').parse(req.query.view);
    const { rows } = await pool.query(
      `SELECT id, reference, title, org_name, purpose, access_type, status, submitted_at, updated_at
         FROM governance.data_requests
        WHERE status = ANY($1::text[])
        ORDER BY ${view === 'closed' ? 'updated_at DESC' : 'submitted_at'}
        LIMIT 200`,
      [VIEWS[view]],
    );
    res.json({
      requests: rows.map((r) => ({
        id: r.id,
        reference: r.reference,
        title: r.title,
        orgName: r.org_name,
        purpose: r.purpose,
        accessType: r.access_type,
        status: r.status,
        submittedAt: r.submitted_at,
        updatedAt: r.updated_at,
      })),
    });
  }),
);

/* Detail, with flags and the live consent match */
dataRequestsRouter.get(
  '/:id',
  handle(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const user = currentUser(req);

    const result = await withTransaction(async (client) => {
      const r = await loadRequest(client, id);
      const reviewable = toReviewable(r);

      const { rows: events } = await client.query<{
        id: string;
        event: string;
        status_to: string | null;
        public_message: string | null;
        internal_note: string | null;
        created_at: Date;
        actor_name: string | null;
      }>(
        `SELECT e.id, e.event, e.status_to, e.public_message, e.internal_note, e.created_at, u.full_name AS actor_name
           FROM governance.request_events e
           LEFT JOIN core.users u ON u.id = e.actor_id
          WHERE e.request_id = $1
          ORDER BY e.created_at, e.id`,
        [id],
      );

      const { rows: phcs } = await client.query<{ name: string }>(
        `SELECT name FROM core.locations WHERE id = ANY($1::uuid[]) ORDER BY name`,
        [r.data_elements.phcIds],
      );

      const checks = await latestChecks(client, id);
      const match = await consentMatch(client, reviewable);
      return { r, events, phcs, checks, match, flags: computeFlags(reviewable, match) };
    });

    const { r } = result;
    res.json({
      request: {
        id: r.id,
        reference: r.reference,
        status: r.status,
        orgName: r.org_name,
        orgType: r.org_type,
        contactName: r.contact_name,
        contactEmail: r.contact_email,
        contactPhone: r.contact_phone,
        country: r.country,
        title: r.title,
        purpose: r.purpose,
        summary: r.summary,
        description: r.description,
        commercial: r.commercial,
        accessType: r.access_type,
        data: r.data_elements,
        phcNames: result.phcs.map((p) => p.name),
        durationMonths: r.duration_months,
        benefits: r.benefits,
        feeNaira: r.fee_naira === null ? null : Number(r.fee_naira),
        ethics: r.ethics,
        crossBorder: r.cross_border,
        submittedAt: r.submitted_at,
        updatedAt: r.updated_at,
      },
      events: result.events.map((e) => ({
        id: e.id,
        event: e.event,
        status: e.status_to,
        publicMessage: e.public_message,
        internalNote: e.internal_note,
        actorName: e.actor_name,
        at: e.created_at,
      })),
      checks: Object.fromEntries(
        result.checks.map((c) => [c.check_key, { result: c.result, note: c.note, reviewerName: c.reviewer_name, at: c.created_at }]),
      ),
      flags: result.flags,
      consentMatch: result.match,
      actions: allowedActions(user.roles, r.status),
      canRecordChecks: canRecordChecks(user.roles, r.status),
      minPeople: MIN_PEOPLE,
    });
  }),
);

/* Record one check */
const checkSchema = z
  .object({
    key: z.enum(CHECK_KEYS),
    result: z.enum(CHECK_RESULTS),
    note: z.string().trim().max(2000).optional().default(''),
  })
  .refine((v) => v.result === 'pass' || v.note.length >= 5, {
    path: ['note'],
    message: 'Explain a concern or a failed check in a few words',
  });

dataRequestsRouter.post(
  '/:id/checks',
  handle(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const user = currentUser(req);
    const input = checkSchema.parse(req.body);

    await withTransaction(async (client) => {
      const r = await loadRequest(client, id, true);
      if (!user.roles.includes('safety_committee')) {
        throw new HttpError(403, 'forbidden', 'Only the safety committee records checks');
      }
      if (!canRecordChecks(user.roles, r.status)) {
        throw new HttpError(409, 'wrong_status', 'Start the review before recording checks');
      }

      await client.query(
        `INSERT INTO governance.request_checks (request_id, check_key, result, note, reviewer_id) VALUES ($1, $2, $3, $4, $5)`,
        [id, input.key, input.result, input.note || null, user.id],
      );
      await audit(
        req,
        {
          action: 'data_request.check_recorded',
          entityType: 'data_request',
          entityId: id,
          actorUserId: user.id,
          details: { check: input.key, result: input.result },
        },
        client,
      );
    });
    res.status(201).json({ ok: true });
  }),
);

/* Status changes and notes */
const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start_review') }),
  z.object({
    action: z.literal('ask_info'),
    message: z.string().trim().min(10, 'Write what the requester needs to provide').max(2000),
  }),
  z.object({ action: z.literal('resume') }),
  z.object({ action: z.literal('send_to_council'), noteToCouncil: z.string().trim().max(2000).optional().default('') }),
  z.object({
    action: z.literal('stop'),
    ground: z.enum(STOP_GROUNDS, { message: 'Choose the ground for stopping' }),
    publicReason: z.string().trim().min(20, 'Explain the reason in at least 20 characters').max(2000),
    internalNote: z.string().trim().max(2000).optional().default(''),
  }),
  z.object({ action: z.literal('withdraw'), note: z.string().trim().min(5, 'Say why it was withdrawn').max(1000) }),
  z.object({ action: z.literal('note'), note: z.string().trim().min(2, 'Write a note').max(2000) }),
]);

const EVENT_NAMES: Record<ReviewAction, string> = {
  start_review: 'review_started',
  ask_info: 'info_requested',
  resume: 'review_resumed',
  send_to_council: 'sent_to_council',
  stop: 'stopped',
  withdraw: 'withdrawn',
  note: 'note',
};

dataRequestsRouter.post(
  '/:id/action',
  handle(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const user = currentUser(req);
    const input = actionSchema.parse(req.body);

    const status = await withTransaction(async (client) => {
      const r = await loadRequest(client, id, true);
      if (!allowedActions(user.roles, r.status).includes(input.action)) {
        throw new HttpError(409, 'not_allowed', 'This action is not available for this request now');
      }

      let to: RequestStatus | null = null;
      let publicMessage: string | null = null;
      let internalNote: string | null = null;

      switch (input.action) {
        case 'start_review':
          to = 'under_review';
          publicMessage = 'The PHC safety committee has started reviewing your request.';
          break;
        case 'ask_info':
          to = 'needs_info';
          publicMessage = input.message;
          break;
        case 'resume':
          to = 'under_review';
          publicMessage = 'The review has resumed.';
          break;
        case 'send_to_council': {
          const checks = await latestChecks(client, id);
          const missing = CHECK_KEYS.filter((k) => !checks.some((c) => c.check_key === k));
          if (missing.length > 0) {
            throw new HttpError(409, 'checks_incomplete', `Record every check first (${missing.length} still to do)`);
          }
          if (checks.some((c) => c.result === 'fail')) {
            throw new HttpError(409, 'check_failed', 'A failed check means the request should be stopped, not sent to the council');
          }
          const match = await consentMatch(client, toReviewable(r));
          if (match.eligible < MIN_PEOPLE) {
            throw new HttpError(409, 'too_few_people', `Only ${match.eligible} people agreed. At least ${MIN_PEOPLE} are needed.`);
          }
          to = 'with_council';
          publicMessage =
            'The safety committee found no legal or clinical reason to stop your request. It is now with the community council, who will decide.';
          internalNote = input.noteToCouncil || null;
          break;
        }
        case 'stop':
          to = 'declined';
          publicMessage = `The safety committee stopped this request on ${STOP_GROUND_WORDS[input.ground]} grounds. ${input.publicReason}`;
          internalNote = input.internalNote || null;
          break;
        case 'withdraw':
          to = 'withdrawn';
          publicMessage = 'This request has been withdrawn.';
          internalNote = input.note;
          break;
        case 'note':
          internalNote = input.note;
          break;
      }

      if (to) {
        await client.query('UPDATE governance.data_requests SET status = $2, updated_at = now() WHERE id = $1', [id, to]);
      }
      await client.query(
        `INSERT INTO governance.request_events (request_id, event, status_to, public_message, internal_note, actor_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, EVENT_NAMES[input.action], to, publicMessage, internalNote, user.id],
      );
      await audit(
        req,
        {
          action: `data_request.${EVENT_NAMES[input.action]}`,
          entityType: 'data_request',
          entityId: id,
          actorUserId: user.id,
          details: { from: r.status, to: to ?? r.status, ...(input.action === 'stop' ? { ground: input.ground } : {}) },
        },
        client,
      );
      return to ?? r.status;
    });

    res.json({ status });
  }),
);