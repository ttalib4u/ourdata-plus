import { Router, type Request, type Response } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import {
  COUNCIL_VIEW_ROLES,
  FACILITATOR_ROLES,
  SEAT_ADMIN_ROLES,
  SEATS,
  tallySentence,
  tallyVotes,
  VOTES,
  type Seat,
  type Tally,
  type Vote,
} from '../../lib/council.js';
import { HttpError } from '../../lib/errors.js';
import { latestChecks, loadRequest, toReviewable } from '../../lib/requestRecords.js';
import { consentMatch } from '../../lib/requestReview.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const councilRouter = Router();

councilRouter.use(requireAuth(), requireRole(...COUNCIL_VIEW_ROLES));

const idSchema = z.string().uuid('Not a valid request');

function currentUser(req: Request) {
  const user = req.user;
  if (!user) throw new HttpError(401, 'unauthenticated', 'Sign in again');
  return { id: user.id, roles: user.roles as readonly string[] };
}

const isFacilitator = (roles: readonly string[]) => FACILITATOR_ROLES.some((r) => roles.includes(r));

interface Member {
  id: string;
  name: string;
  seat: Seat | null;
}

/** Active users with the council member role, and their seat. */
async function councilMembers(db: PoolClient | typeof pool): Promise<Member[]> {
  const { rows } = await db.query<Member>(
    `SELECT u.id, u.full_name AS name, s.seat
       FROM core.users u
       JOIN core.user_roles r ON r.user_id = u.id AND r.role = 'council_member'
       LEFT JOIN governance.council_seats s ON s.user_id = u.id
      WHERE u.is_active
      ORDER BY s.seat NULLS LAST, u.full_name`,
  );
  return rows;
}

interface VoteRow {
  member_id: string;
  vote: Vote;
  comment: string | null;
  conditions: string | null;
  meeting_note: string | null;
  entered_by: string;
  entered_by_name: string;
  created_at: Date;
}

async function latestVotes(db: PoolClient | typeof pool, requestId: string): Promise<VoteRow[]> {
  const { rows } = await db.query<VoteRow>(
    `SELECT DISTINCT ON (v.member_id) v.member_id, v.vote, v.comment, v.conditions, v.meeting_note,
            v.entered_by, e.full_name AS entered_by_name, v.created_at
       FROM governance.council_votes v
       JOIN core.users e ON e.id = v.entered_by
      WHERE v.request_id = $1
      ORDER BY v.member_id, v.created_at DESC, v.id DESC`,
    [requestId],
  );
  return rows;
}

function tallyFor(members: Member[], votes: VoteRow[]): Tally {
  const seatOf = new Map(members.map((m) => [m.id, m.seat]));
  // Only votes from people who are council members now are counted.
  const ballots = votes.filter((v) => seatOf.has(v.member_id)).map((v) => ({ seat: seatOf.get(v.member_id) ?? null, vote: v.vote }));
  return tallyVotes(members.length, ballots);
}

/* ---------- Requests for the council ---------- */

councilRouter.get('/requests', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const view = z.enum(['open', 'decided']).catch('open').parse(req.query.view);
  const { rows } = await pool.query<{
    id: string;
    reference: string;
    title: string;
    org_name: string;
    purpose: string;
    access_type: string;
    status: string;
    updated_at: Date;
    my_vote: Vote | null;
    votes: string;
    outcome: string | null;
    decided_at: Date | null;
  }>(
    `SELECT r.id, r.reference, r.title, r.org_name, r.purpose, r.access_type, r.status, r.updated_at,
            (SELECT v.vote FROM governance.council_votes v WHERE v.request_id = r.id AND v.member_id = $1
              ORDER BY v.created_at DESC, v.id DESC LIMIT 1) AS my_vote,
            (SELECT count(DISTINCT v.member_id) FROM governance.council_votes v WHERE v.request_id = r.id) AS votes,
            d.outcome, d.decided_at
       FROM governance.data_requests r
       LEFT JOIN governance.council_decisions d ON d.request_id = r.id
      WHERE ${view === 'open' ? `r.status = 'with_council'` : 'd.request_id IS NOT NULL'}
      ORDER BY ${view === 'open' ? 'r.updated_at' : 'd.decided_at DESC'}
      LIMIT 200`,
    [user.id],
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
      sentAt: r.updated_at,
      myVote: r.my_vote,
      votes: Number(r.votes),
      outcome: r.outcome,
      decidedAt: r.decided_at,
    })),
  });
});

councilRouter.get('/counts', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const { rows } = await pool.query<{ open: string; mine: string }>(
    `SELECT count(*) AS open,
            count(*) FILTER (WHERE NOT EXISTS (
              SELECT 1 FROM governance.council_votes v WHERE v.request_id = r.id AND v.member_id = $1)) AS mine
       FROM governance.data_requests r WHERE r.status = 'with_council'`,
    [user.id],
  );
  const isMember = user.roles.includes('council_member');
  res.json({ open: Number(rows[0].open), waitingForYou: isMember ? Number(rows[0].mine) : 0 });
});

councilRouter.get('/requests/:id', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);

  const data = await withTransaction(async (client) => {
    const r = await loadRequest(client, id);
    const { rows: sent } = await client.query<{ created_at: Date }>(
      `SELECT created_at FROM governance.request_events WHERE request_id = $1 AND event = 'sent_to_council' ORDER BY created_at DESC LIMIT 1`,
      [id],
    );
    if (!sent[0]) throw new HttpError(404, 'not_found', 'This request has not reached the council');

    const { rows: notes } = await client.query<{ internal_note: string | null }>(
      `SELECT internal_note FROM governance.request_events WHERE request_id = $1 AND event = 'sent_to_council' ORDER BY created_at DESC LIMIT 1`,
      [id],
    );
    const { rows: phcs } = await client.query<{ name: string }>(
      'SELECT name FROM core.locations WHERE id = ANY($1::uuid[]) ORDER BY name',
      [r.data_elements.phcIds],
    );
    const checks = await latestChecks(client, id);
    const match = await consentMatch(client, toReviewable(r));
    const members = await councilMembers(client);
    const votes = await latestVotes(client, id);
    const { rows: decisions } = await client.query<{
      outcome: string;
      tally: Tally;
      conditions: string | null;
      public_summary: string;
      decided_at: Date;
      decided_by_name: string;
      fee_naira: number | null;
    }>(
      `SELECT d.outcome, d.tally, d.conditions, d.public_summary, d.decided_at, u.full_name AS decided_by_name, d.fee_naira
         FROM governance.council_decisions d JOIN core.users u ON u.id = d.decided_by
        WHERE d.request_id = $1`,
      [id],
    );
    return { r, sentAt: sent[0].created_at, committeeNote: notes[0]?.internal_note ?? null, phcs, checks, match, members, votes, decision: decisions[0] ?? null };
  });

  const { r, members, votes } = data;
  const me = members.find((m) => m.id === user.id);
  const open = r.status === 'with_council';
  const voteByMember = new Map(votes.map((v) => [v.member_id, v]));

  res.json({
    request: {
      id: r.id,
      reference: r.reference,
      status: r.status,
      title: r.title,
      orgName: r.org_name,
      orgType: r.org_type,
      country: r.country,
      purpose: r.purpose,
      summary: r.summary,
      description: r.description,
      commercial: r.commercial,
      accessType: r.access_type,
      data: r.data_elements,
      phcNames: data.phcs.map((p) => p.name),
      durationMonths: r.duration_months,
      benefits: r.benefits,
      feeNaira: r.fee_naira === null ? null : Number(r.fee_naira),
      ethicsStatus: r.ethics.status,
      leavesNigeria: r.cross_border.leavesNigeria,
      destination: r.cross_border.destination ?? null,
      sentAt: data.sentAt,
    },
    peopleAgreed: data.match.eligible,
    peopleScreened: data.match.screened,
    committee: {
      note: data.committeeNote,
      concerns: data.checks.filter((c) => c.result === 'concern').map((c) => ({ check: c.check_key, note: c.note })),
    },
    members: members.map((m) => {
      const v = voteByMember.get(m.id);
      return {
        id: m.id,
        name: m.name,
        seat: m.seat,
        isYou: m.id === user.id,
        vote: v
          ? {
              vote: v.vote,
              comment: v.comment,
              conditions: v.conditions,
              enteredByName: v.entered_by === m.id ? null : v.entered_by_name,
              meetingNote: v.meeting_note,
              at: v.created_at,
            }
          : null,
      };
    }),
    tally: tallyFor(members, votes),
    decision: data.decision
      ? {
          outcome: data.decision.outcome,
          tally: data.decision.tally,
          conditions: data.decision.conditions,
          publicSummary: data.decision.public_summary,
          decidedAt: data.decision.decided_at,
          decidedByName: data.decision.decided_by_name,
          feeNaira: data.decision.fee_naira,
        }
      : null,
    you: {
      isMember: !!me,
      seat: me?.seat ?? null,
      canVote: open && !!me?.seat,
      canEnterForOthers: open && isFacilitator(user.roles),
      canClose: open && isFacilitator(user.roles),
    },
  });
});

/* ---------- Voting ---------- */

const voteSchema = z
  .object({
    vote: z.enum(VOTES, { message: 'Choose a vote' }),
    comment: z.string().trim().max(2000).optional().default(''),
    conditions: z.string().trim().max(3000).optional().default(''),
    memberId: z.string().uuid().optional(),
    meetingNote: z.string().trim().max(300).optional().default(''),
  })
  .superRefine((v, ctx) => {
    if (v.vote === 'approve_conditions' && v.conditions.length < 5) {
      ctx.addIssue({ code: 'custom', path: ['conditions'], message: 'Write the conditions you want' });
    }
    if (v.vote === 'recuse' && v.comment.length < 5) {
      ctx.addIssue({ code: 'custom', path: ['comment'], message: 'Say briefly why you are stepping back' });
    }
  });

councilRouter.post('/requests/:id/votes', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);
  const input = voteSchema.parse(req.body);
  const memberId = input.memberId ?? user.id;
  const onBehalf = memberId !== user.id;

  if (onBehalf && !isFacilitator(user.roles)) {
    throw new HttpError(403, 'forbidden', 'Only a facility head or the host admin can enter a vote for someone else');
  }
  if (onBehalf && input.meetingNote.length < 5) {
    throw new HttpError(400, 'meeting_note_required', 'Say when and where the member gave this vote, for example “Town hall, 12 March”');
  }

  const tally = await withTransaction(async (client) => {
    const r = await loadRequest(client, id, true);
    if (r.status !== 'with_council') throw new HttpError(409, 'wrong_status', 'Voting is not open for this request');

    const members = await councilMembers(client);
    const member = members.find((m) => m.id === memberId);
    if (!member) throw new HttpError(403, 'not_a_member', onBehalf ? 'That person is not a council member' : 'You are not a council member');
    if (!member.seat) throw new HttpError(409, 'no_seat', 'This member has no council seat yet. The host admin sets seats on the Council page.');

    await client.query(
      `INSERT INTO governance.council_votes (request_id, member_id, vote, comment, conditions, entered_by, meeting_note)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, memberId, input.vote, input.comment || null, input.conditions || null, user.id, onBehalf ? input.meetingNote : null],
    );
    await audit(
      req,
      {
        action: 'council.vote_recorded',
        entityType: 'data_request',
        entityId: id,
        actorUserId: user.id,
        details: { memberId, vote: input.vote, onBehalf },
      },
      client,
    );
    return tallyFor(members, await latestVotes(client, id));
  });

  res.status(201).json({ tally });
});

/* ---------- Closing the vote ---------- */

const closeSchema = z.object({
  conditions: z.string().trim().max(3000).optional().default(''),
  publicSummary: z.string().trim().min(20, 'Write a short public summary of the decision, at least 20 characters').max(2000),
  // What the requester pays before access opens. 0 waives it. Required when the request is approved.
  feeNaira: z.number().int('Give the fee in whole naira').min(0, 'The fee cannot be negative').max(100_000_000).optional(),
});

const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`;

councilRouter.post('/requests/:id/close', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);
  const input = closeSchema.parse(req.body);
  if (!isFacilitator(user.roles)) {
    throw new HttpError(403, 'forbidden', 'Only a facility head or the host admin can close voting');
  }

  const result = await withTransaction(async (client) => {
    const r = await loadRequest(client, id, true);
    if (r.status !== 'with_council') throw new HttpError(409, 'wrong_status', 'Voting is not open for this request');

    const members = await councilMembers(client);
    const tally = tallyFor(members, await latestVotes(client, id));
    if (!tally.quorumMet) {
      throw new HttpError(409, 'no_quorum', `Only ${tally.voted} of the ${tally.quorum} votes needed have been given`);
    }
    if (tally.outcome === 'approved' && tally.approveWithConditions > 0 && input.conditions.length < 5) {
      throw new HttpError(409, 'conditions_required', 'Some members approved with conditions. Write the agreed conditions.');
    }

    const approved = tally.outcome === 'approved';
    if (approved && input.feeNaira === undefined) {
      throw new HttpError(400, 'fee_required', 'Set the fee the requester pays, or 0 to waive it');
    }
    const fee = approved ? (input.feeNaira ?? 0) : null;
    const conditions = approved && input.conditions ? input.conditions : null;
    await client.query(
      `INSERT INTO governance.council_decisions (request_id, outcome, tally, conditions, public_summary, decided_by, fee_naira)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, tally.outcome, tally, conditions, input.publicSummary, user.id, fee],
    );
    await client.query('UPDATE governance.data_requests SET status = $2, updated_at = now() WHERE id = $1', [id, tally.outcome]);

    if (approved) {
      // The approval becomes an access grant. It opens once the data sharing agreement is signed.
      await client.query(
        `INSERT INTO governance.access_grants (request_id, access_type, purpose, scope, conditions, duration_months, fee_naira)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, r.access_type, r.purpose, r.data_elements, conditions, r.duration_months, fee],
      );
    }

    const why = approved
      ? ''
      : !tally.majority
        ? ' More members declined than approved.'
        : ' The community seats did not support it.';
    await client.query(
      `INSERT INTO governance.request_events (request_id, event, status_to, public_message, actor_id)
       VALUES ($1, 'council_decided', $2, $3, $4)`,
      [
        id,
        tally.outcome,
        `The community council ${approved ? 'approved' : 'declined'} this request (${tallySentence(tally)}).${why} ${input.publicSummary}${conditions ? ` Conditions: ${conditions}` : ''}${approved ? (fee ? ` Fee: ${naira(fee)}. Next, OurData+ will contact you to sign the data sharing agreement and pay the fee. Access starts once both are done.` : ' No fee. Next, OurData+ will contact you to sign the data sharing agreement. Access starts once it is signed.') : ''}`,
        user.id,
      ],
    );
    await audit(
      req,
      { action: `council.${tally.outcome}`, entityType: 'data_request', entityId: id, actorUserId: user.id, details: { tally } },
      client,
    );
    return { outcome: tally.outcome, tally };
  });

  res.json(result);
});

/* ---------- Seats ---------- */

councilRouter.get('/members', async (_req: Request, res: Response) => {
  res.json({ members: await councilMembers(pool) });
});

const seatSchema = z.object({ seat: z.enum(SEATS).nullable() });

councilRouter.put('/members/:userId', requireRole(...SEAT_ADMIN_ROLES), async (req: Request, res: Response) => {
  const userId = z.string().uuid().parse(req.params.userId);
  const user = currentUser(req);
  const { seat } = seatSchema.parse(req.body);

  const members = await councilMembers(pool);
  if (!members.some((m) => m.id === userId)) {
    throw new HttpError(404, 'not_a_member', 'Give this person the council member role first, on the Users page');
  }

  await withTransaction(async (client) => {
    if (seat) {
      await client.query(
        `INSERT INTO governance.council_seats (user_id, seat, updated_by) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET seat = EXCLUDED.seat, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [userId, seat, user.id],
      );
    } else {
      await client.query('DELETE FROM governance.council_seats WHERE user_id = $1', [userId]);
    }
    await audit(req, { action: 'council.seat_set', entityType: 'user', entityId: userId, actorUserId: user.id, details: { seat } }, client);
  });

  res.json({ members: await councilMembers(pool) });
});