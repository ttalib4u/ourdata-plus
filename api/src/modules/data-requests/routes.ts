import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import type { RequestStatus } from '../../lib/requests.js';
import { committeeState, latestChecks, loadRequest, readiness, toReviewable } from '../../lib/requestRecords.js';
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
  type ReviewAction,
  type StopGround,
} from '../../lib/requestReview.js';

export const dataRequestsRouter = Router();

dataRequestsRouter.use(requireAuth(), requireRole(...REVIEW_ROLES));

function currentUser(req: Request): { id: string; roles: readonly string[] } {
  const user = req.user;
  if (!user) throw new HttpError(401, 'unauthenticated', 'Sign in again');
  return { id: user.id, roles: user.roles };
}

const idSchema = z.string().uuid('Not a valid request');

/* Count for the sidebar badge */
dataRequestsRouter.get('/counts', async (_req: Request, res: Response) => {
  const { rows } = await pool.query<{ status: string; count: string }>(
    'SELECT status, count(*) FROM governance.data_requests GROUP BY status',
  );
  const byStatus: Record<string, number> = Object.fromEntries(rows.map((r) => [r.status, Number(r.count)]));
  res.json({ byStatus, waiting: (byStatus.submitted ?? 0) + (byStatus.under_review ?? 0) });
});

/* List */
dataRequestsRouter.get('/', async (req: Request, res: Response) => {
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
});

/* Detail, with flags, the live consent match and each committee member's decision */
dataRequestsRouter.get('/:id', async (req: Request, res: Response) => {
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
    const committee = await committeeState(client, id);
    return { r, events, phcs, checks, match, committee, flags: computeFlags(reviewable, match) };
  });

  const { r, committee } = result;
  const isMember = user.roles.includes('safety_committee');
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
    committee: {
      ...committee.count,
      members: committee.members.map((m) => ({ ...m, isYou: m.id === user.id })),
    },
    actions: allowedActions(user.roles, r.status),
    canRecordChecks: canRecordChecks(user.roles, r.status),
    canDecide: isMember && r.status === 'under_review',
    minPeople: MIN_PEOPLE,
  });
});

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

dataRequestsRouter.post('/:id/checks', async (req: Request, res: Response) => {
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
});

/* A committee member's own decision. When enough members agree, the request moves on by itself. */
const decisionSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('clear'), reason: z.string().trim().max(2000).optional().default('') }),
  z.object({
    decision: z.literal('stop'),
    ground: z.enum(STOP_GROUNDS, { message: 'Choose the ground for stopping' }),
    reason: z.string().trim().min(20, 'Explain the reason in at least 20 characters').max(2000),
  }),
  z.object({
    decision: z.literal('recuse'),
    reason: z.string().trim().min(5, 'Say briefly why you are stepping back').max(1000),
  }),
]);

dataRequestsRouter.post('/:id/committee', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);
  const input = decisionSchema.parse(req.body);
  if (!user.roles.includes('safety_committee')) {
    throw new HttpError(403, 'forbidden', 'Only safety committee members decide');
  }

  const outcome = await withTransaction(async (client) => {
    const r = await loadRequest(client, id, true);
    if (r.status !== 'under_review') throw new HttpError(409, 'wrong_status', 'Start the review before deciding');

    if (input.decision === 'clear') {
      const ready = await readiness(client, r);
      if (ready.problem) throw new HttpError(409, 'not_ready', ready.problem);
    }

    await client.query(
      `INSERT INTO governance.committee_decisions (request_id, member_id, decision, ground, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, user.id, input.decision, input.decision === 'stop' ? input.ground : null, input.reason || null],
    );
    await audit(
      req,
      {
        action: `data_request.committee_${input.decision}`,
        entityType: 'data_request',
        entityId: id,
        actorUserId: user.id,
        details: input.decision === 'stop' ? { ground: input.ground } : {},
      },
      client,
    );

    const { members, count } = await committeeState(client, id);
    const recusals = members.filter((m) => m.decision === 'recuse');
    const recusalNote = recusals.length
      ? ` ${recusals.length} member(s) stepped back for a conflict of interest: ${recusals.map((m) => `${m.name} (${m.reason})`).join('; ')}.`
      : '';

    let to: RequestStatus | null = null;
    let event = '';
    let publicMessage = '';
    let internalNote = '';

    if (count.result === 'clear') {
      const ready = await readiness(client, r);
      if (ready.problem) throw new HttpError(409, 'not_ready', ready.problem);
      to = 'with_council';
      event = 'sent_to_council';
      publicMessage =
        'The safety committee found no legal or clinical reason to stop your request. It is now with the community council, who will decide.';
      const notes = members.filter((m) => m.decision === 'clear' && m.reason).map((m) => `${m.name}: ${m.reason}`);
      internalNote = `Cleared by ${count.clears} of ${count.eligible} committee members.${recusalNote}${notes.length ? ` Notes for the council: ${notes.join(' | ')}` : ''}`;
    } else if (count.result === 'stop') {
      const stoppers = members.filter((m) => m.decision === 'stop');
      const grounds = [...new Set(stoppers.map((m) => STOP_GROUND_WORDS[m.ground as StopGround]))];
      to = 'declined';
      event = 'stopped';
      publicMessage = `The safety committee stopped this request on ${grounds.join(' and ')} grounds. ${stoppers.map((m) => m.reason).join(' ')}`;
      internalNote = `Stopped by ${count.stops} of ${count.eligible} committee members.${recusalNote}`;
    }

    if (to) {
      await client.query('UPDATE governance.data_requests SET status = $2, updated_at = now() WHERE id = $1', [id, to]);
      await client.query(
        `INSERT INTO governance.request_events (request_id, event, status_to, public_message, internal_note, actor_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, event, to, publicMessage, internalNote, user.id],
      );
    }
    return { status: to ?? r.status, committee: count };
  });

  res.json(outcome);
});

/* Status changes and notes */
const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start_review') }),
  z.object({
    action: z.literal('ask_info'),
    message: z.string().trim().min(10, 'Write what the requester needs to provide').max(2000),
  }),
  z.object({ action: z.literal('resume') }),
  z.object({ action: z.literal('withdraw'), note: z.string().trim().min(5, 'Say why it was withdrawn').max(1000) }),
  z.object({ action: z.literal('note'), note: z.string().trim().min(2, 'Write a note').max(2000) }),
]);

const EVENT_NAMES: Record<ReviewAction, string> = {
  start_review: 'review_started',
  ask_info: 'info_requested',
  resume: 'review_resumed',
  withdraw: 'withdrawn',
  note: 'note',
};

dataRequestsRouter.post('/:id/action', async (req: Request, res: Response) => {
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
        details: { from: r.status, to: to ?? r.status },
      },
      client,
    );
    return to ?? r.status;
  });

  res.json({ status });
});