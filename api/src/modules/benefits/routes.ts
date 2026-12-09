/*
 * The benefit fund in the dashboard: income, spending proposals, council votes on them, and paying out.
 * Spending follows the same voting rules as data requests, and a facility head does not vote on their own PHC.
 */
import { Router, type Request, type Response } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { audit } from '../../lib/audit.js';
import {
  BENEFIT_ADMIN_ROLES,
  BENEFIT_VIEW_ROLES,
  BENEFIT_VOTES,
  excludedFromVote,
  generateProposalReference,
  INCOME_KINDS,
  type BenefitVote,
  type CouncilMember,
  type ProposalStatus,
} from '../../lib/benefits.js';
import { FACILITATOR_ROLES, tallySentence, tallyVotes, type Tally } from '../../lib/council.js';
import { HttpError } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { loadFund, naira } from './fund.js';

export const benefitsRouter = Router();

benefitsRouter.use(requireAuth(), requireRole(...BENEFIT_VIEW_ROLES));

const idSchema = z.string().uuid('Not a valid proposal');
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Give the date');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());

function currentUser(req: Request) {
  const user = req.user;
  if (!user) throw new HttpError(401, 'unauthenticated', 'Sign in again');
  return { id: user.id, roles: user.roles as readonly string[] };
}

const isAdmin = (roles: readonly string[]) => BENEFIT_ADMIN_ROLES.some((r) => roles.includes(r));
const isFacilitator = (roles: readonly string[]) => FACILITATOR_ROLES.some((r) => roles.includes(r));

/* ---------- The fund ---------- */

benefitsRouter.get('/summary', async (_req: Request, res: Response) => {
  res.json({ fund: await loadFund() });
});

benefitsRouter.get('/income', async (_req: Request, res: Response) => {
  const { rows } = await pool.query<{
    id: string;
    kind: string;
    amount_naira: number;
    received_on: string;
    source: string;
    source_public: boolean;
    reference: string | null;
    note: string | null;
    recorded_by_name: string | null;
    created_at: Date;
  }>(
    `SELECT i.id, i.kind, i.amount_naira, to_char(i.received_on, 'YYYY-MM-DD') AS received_on, i.source, i.source_public,
            i.reference, i.note, u.full_name AS recorded_by_name, i.created_at
       FROM governance.benefit_income i LEFT JOIN core.users u ON u.id = i.recorded_by
      ORDER BY i.received_on DESC, i.id DESC LIMIT 500`,
  );
  res.json({
    income: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      amountNaira: r.amount_naira,
      receivedOn: r.received_on,
      source: r.source,
      sourcePublic: r.source_public,
      reference: r.reference,
      note: r.note,
      recordedBy: r.recorded_by_name,
      recordedAt: r.created_at,
    })),
  });
});

const incomeSchema = z
  .object({
    kind: z.enum(INCOME_KINDS),
    amountNaira: z.number().int('Give the amount in whole naira'),
    receivedOn: dateSchema,
    source: z.string().trim().min(2, 'Who did the money come from?').max(200),
    sourcePublic: z.boolean().default(true),
    reference: z.string().trim().max(200).optional().default(''),
    note: z.string().trim().max(1000).optional().default(''),
  })
  .superRefine((v, ctx) => {
    if (v.kind !== 'correction' && v.amountNaira <= 0) {
      ctx.addIssue({ code: 'custom', path: ['amountNaira'], message: 'Give the amount received' });
    }
    if (v.kind === 'correction' && v.amountNaira === 0) {
      ctx.addIssue({ code: 'custom', path: ['amountNaira'], message: 'A correction cannot be zero' });
    }
    if (v.kind === 'correction' && v.note.length < 10) {
      ctx.addIssue({ code: 'custom', path: ['note'], message: 'Explain the correction in at least 10 characters' });
    }
    if (v.kind !== 'correction' && v.reference.length < 3) {
      ctx.addIssue({ code: 'custom', path: ['reference'], message: 'Give the bank or receipt reference' });
    }
  });

benefitsRouter.post('/income', requireRole(...BENEFIT_ADMIN_ROLES), async (req: Request, res: Response) => {
  const user = currentUser(req);
  const input = incomeSchema.parse(req.body);
  if (input.receivedOn > today()) throw new HttpError(400, 'future_date', 'The date cannot be in the future');

  await withTransaction(async (client) => {
    if (input.amountNaira < 0) {
      const fund = await loadFund(client);
      if (fund.available + input.amountNaira < 0) {
        throw new HttpError(409, 'not_enough_funds', `Only ${naira(fund.available)} is not yet committed, so the correction cannot be larger than that`);
      }
    }
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO governance.benefit_income (kind, amount_naira, received_on, source, source_public, reference, note, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [input.kind, input.amountNaira, input.receivedOn, input.source, input.sourcePublic, input.reference || null, input.note || null, user.id],
    );
    await audit(
      req,
      { action: 'benefit.income_recorded', entityType: 'benefit_income', entityId: rows[0].id, actorUserId: user.id, details: { kind: input.kind, amountNaira: input.amountNaira } },
      client,
    );
  });
  res.status(201).json({ fund: await loadFund() });
});

/* ---------- Council members and votes ---------- */

async function councilMembers(db: PoolClient | typeof pool): Promise<CouncilMember[]> {
  const { rows } = await db.query<{ id: string; name: string; seat: CouncilMember['seat']; phc_id: string | null; is_head: boolean }>(
    `SELECT u.id, u.full_name AS name, s.seat, u.phc_id,
            EXISTS (SELECT 1 FROM core.user_roles h WHERE h.user_id = u.id AND h.role = 'facility_head') AS is_head
       FROM core.users u
       JOIN core.user_roles r ON r.user_id = u.id AND r.role = 'council_member'
       LEFT JOIN governance.council_seats s ON s.user_id = u.id
      WHERE u.is_active
      ORDER BY s.seat NULLS LAST, u.full_name`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, seat: r.seat, phcId: r.phc_id, isFacilityHead: r.is_head }));
}

interface VoteRow {
  member_id: string;
  vote: BenefitVote;
  comment: string | null;
  meeting_note: string | null;
  entered_by: string;
  entered_by_name: string;
  created_at: Date;
}

async function latestVotes(db: PoolClient | typeof pool, proposalId: string): Promise<VoteRow[]> {
  const { rows } = await db.query<VoteRow>(
    `SELECT DISTINCT ON (v.member_id) v.member_id, v.vote, v.comment, v.meeting_note, v.entered_by,
            e.full_name AS entered_by_name, v.created_at
       FROM governance.benefit_votes v JOIN core.users e ON e.id = v.entered_by
      WHERE v.proposal_id = $1
      ORDER BY v.member_id, v.created_at DESC, v.id DESC`,
    [proposalId],
  );
  return rows;
}

/** The tally among the members who can vote on this proposal. */
function tallyFor(members: CouncilMember[], votes: VoteRow[], phcId: string | null): Tally {
  const voters = members.filter((m) => !excludedFromVote(m, phcId));
  const seatOf = new Map(voters.map((m) => [m.id, m.seat]));
  const ballots = votes.filter((v) => seatOf.has(v.member_id)).map((v) => ({ seat: seatOf.get(v.member_id) ?? null, vote: v.vote }));
  return tallyVotes(voters.length, ballots);
}

/* ---------- Proposals ---------- */

interface ProposalRow {
  id: string;
  reference: string;
  title: string;
  purpose: string;
  amount_naira: number;
  phc_id: string | null;
  phc_name: string | null;
  beneficiary: string | null;
  status: ProposalStatus;
  proposed_by: string;
  proposed_by_name: string;
  tally: Tally | null;
  public_summary: string | null;
  decided_by_name: string | null;
  decided_at: Date | null;
  paid_amount_naira: number | null;
  paid_on: string | null;
  paid_reference: string | null;
  paid_note: string | null;
  paid_by_name: string | null;
  created_at: Date;
}

const PROPOSAL_COLUMNS = `
  p.id, p.reference, p.title, p.purpose, p.amount_naira, p.phc_id, l.name AS phc_name, p.beneficiary, p.status,
         p.proposed_by, pb.full_name AS proposed_by_name, p.tally, p.public_summary, db.full_name AS decided_by_name,
         p.decided_at, p.paid_amount_naira, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on, p.paid_reference, p.paid_note,
         paidby.full_name AS paid_by_name, p.created_at`;

const PROPOSAL_FROM = `
    FROM governance.benefit_proposals p
    JOIN core.users pb ON pb.id = p.proposed_by
    LEFT JOIN core.locations l ON l.id = p.phc_id
    LEFT JOIN core.users db ON db.id = p.decided_by
    LEFT JOIN core.users paidby ON paidby.id = p.paid_by`;

const PROPOSAL_SELECT = `SELECT ${PROPOSAL_COLUMNS} ${PROPOSAL_FROM}`;

function toProposal(p: ProposalRow) {
  return {
    id: p.id,
    reference: p.reference,
    title: p.title,
    purpose: p.purpose,
    amountNaira: p.amount_naira,
    phcId: p.phc_id,
    phcName: p.phc_name,
    beneficiary: p.beneficiary,
    status: p.status,
    proposedBy: p.proposed_by_name,
    tally: p.tally,
    publicSummary: p.public_summary,
    decidedBy: p.decided_by_name,
    decidedAt: p.decided_at,
    payout: p.paid_amount_naira
      ? { amountNaira: p.paid_amount_naira, paidOn: p.paid_on, reference: p.paid_reference, note: p.paid_note, paidBy: p.paid_by_name }
      : null,
    createdAt: p.created_at,
  };
}

async function loadProposal(db: PoolClient | typeof pool, id: string, lock = false): Promise<ProposalRow> {
  const { rows } = await db.query<ProposalRow>(`${PROPOSAL_SELECT} WHERE p.id = $1${lock ? ' FOR UPDATE OF p' : ''}`, [id]);
  if (!rows[0]) throw new HttpError(404, 'not_found', 'Spending proposal not found');
  return rows[0];
}

benefitsRouter.get('/proposals', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const view = z.enum(['open', 'decided']).catch('open').parse(req.query.view);
  const { rows } = await pool.query<ProposalRow & { my_vote: BenefitVote | null; votes: string }>(
    `SELECT ${PROPOSAL_COLUMNS},
            (SELECT v.vote FROM governance.benefit_votes v WHERE v.proposal_id = p.id AND v.member_id = $1
              ORDER BY v.created_at DESC, v.id DESC LIMIT 1) AS my_vote,
            (SELECT count(DISTINCT v.member_id) FROM governance.benefit_votes v WHERE v.proposal_id = p.id) AS votes
       ${PROPOSAL_FROM}
      WHERE ${view === 'open' ? `p.status = 'with_council'` : `p.status <> 'with_council'`}
      ORDER BY ${view === 'open' ? 'p.created_at' : 'COALESCE(p.decided_at, p.updated_at) DESC'}
      LIMIT 300`,
    [user.id],
  );
  res.json({ proposals: rows.map((r) => ({ ...toProposal(r), myVote: r.my_vote, votes: Number(r.votes) })) });
});

benefitsRouter.get('/counts', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const { rows } = await pool.query<{ open: string; mine: string; to_pay: string }>(
    `SELECT count(*) FILTER (WHERE p.status = 'with_council') AS open,
            count(*) FILTER (WHERE p.status = 'with_council' AND NOT EXISTS (
              SELECT 1 FROM governance.benefit_votes v WHERE v.proposal_id = p.id AND v.member_id = $1)) AS mine,
            count(*) FILTER (WHERE p.status = 'approved') AS to_pay
       FROM governance.benefit_proposals p`,
    [user.id],
  );
  const isMember = user.roles.includes('council_member');
  res.json({
    open: Number(rows[0].open),
    waitingForYou: isMember ? Number(rows[0].mine) : 0,
    toPayOut: isAdmin(user.roles) ? Number(rows[0].to_pay) : 0,
  });
});

const proposalSchema = z.object({
  title: z.string().trim().min(5, 'Give a short title, at least 5 characters').max(120),
  purpose: z.string().trim().min(20, 'Explain what the money is for and who benefits, at least 20 characters').max(2000),
  amountNaira: z.number().int('Give the amount in whole naira').positive('Give the amount'),
  phcId: z.string().uuid().nullable().optional(),
  beneficiary: z.string().trim().max(200).optional().default(''),
});

benefitsRouter.post('/proposals', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const input = proposalSchema.parse(req.body);

  const id = await withTransaction(async (client) => {
    if (input.phcId) {
      const { rowCount } = await client.query(`SELECT 1 FROM core.locations WHERE id = $1 AND level = 'phc'`, [input.phcId]);
      if (!rowCount) throw new HttpError(400, 'unknown_phc', 'That PHC does not exist');
    }
    const fund = await loadFund(client);
    if (input.amountNaira > fund.available) {
      throw new HttpError(409, 'not_enough_funds', `The fund has ${naira(fund.available)} free to spend. Ask for that or less.`);
    }
    let created: string | undefined;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO governance.benefit_proposals (reference, title, purpose, amount_naira, phc_id, beneficiary, proposed_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (reference) DO NOTHING RETURNING id`,
        [generateProposalReference(), input.title, input.purpose, input.amountNaira, input.phcId ?? null, input.beneficiary || null, user.id],
      );
      created = rows[0]?.id;
    }
    if (!created) throw new Error('Could not create a unique reference');
    await audit(
      req,
      { action: 'benefit.proposed', entityType: 'benefit_proposal', entityId: created, actorUserId: user.id, details: { amountNaira: input.amountNaira } },
      client,
    );
    return created;
  });
  res.status(201).json({ id });
});

benefitsRouter.get('/proposals/:id', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);
  const p = await loadProposal(pool, id);
  const members = await councilMembers(pool);
  const votes = await latestVotes(pool, id);
  const voteByMember = new Map(votes.map((v) => [v.member_id, v]));
  const me = members.find((m) => m.id === user.id);
  const open = p.status === 'with_council';
  const meExcluded = !!me && excludedFromVote(me, p.phc_id);

  res.json({
    proposal: toProposal(p),
    fund: await loadFund(pool, open ? null : id),
    members: members.map((m) => {
      const v = voteByMember.get(m.id);
      return {
        id: m.id,
        name: m.name,
        seat: m.seat,
        isYou: m.id === user.id,
        excluded: excludedFromVote(m, p.phc_id),
        vote: v
          ? {
              vote: v.vote,
              comment: v.comment,
              enteredByName: v.entered_by === m.id ? null : v.entered_by_name,
              meetingNote: v.meeting_note,
              at: v.created_at,
            }
          : null,
      };
    }),
    tally: p.tally ?? tallyFor(members, votes, p.phc_id),
    you: {
      isMember: !!me,
      excluded: meExcluded,
      canVote: open && !!me?.seat && !meExcluded,
      canEnterForOthers: open && isFacilitator(user.roles),
      canClose: open && isFacilitator(user.roles),
      canWithdraw: open && (p.proposed_by === user.id || isAdmin(user.roles)),
      canPayOut: p.status === 'approved' && isAdmin(user.roles),
    },
  });
});

const voteSchema = z
  .object({
    vote: z.enum(BENEFIT_VOTES, { message: 'Choose a vote' }),
    comment: z.string().trim().max(2000).optional().default(''),
    memberId: z.string().uuid().optional(),
    meetingNote: z.string().trim().max(300).optional().default(''),
  })
  .refine((v) => v.vote !== 'recuse' || v.comment.length >= 5, {
    path: ['comment'],
    message: 'Say briefly why you are stepping back',
  });

benefitsRouter.post('/proposals/:id/votes', async (req: Request, res: Response) => {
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
    const p = await loadProposal(client, id, true);
    if (p.status !== 'with_council') throw new HttpError(409, 'wrong_status', 'Voting is not open for this proposal');
    const members = await councilMembers(client);
    const member = members.find((m) => m.id === memberId);
    if (!member) throw new HttpError(403, 'not_a_member', onBehalf ? 'That person is not a council member' : 'You are not a council member');
    if (!member.seat) throw new HttpError(409, 'no_seat', 'This member has no council seat yet. The host admin sets seats on the Council page.');
    if (excludedFromVote(member, p.phc_id)) {
      throw new HttpError(409, 'own_phc', 'A facility head does not vote on spending for their own PHC');
    }

    await client.query(
      `INSERT INTO governance.benefit_votes (proposal_id, member_id, vote, comment, entered_by, meeting_note)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, memberId, input.vote, input.comment || null, user.id, onBehalf ? input.meetingNote : null],
    );
    await audit(
      req,
      { action: 'benefit.vote_recorded', entityType: 'benefit_proposal', entityId: id, actorUserId: user.id, details: { memberId, vote: input.vote, onBehalf } },
      client,
    );
    return tallyFor(members, await latestVotes(client, id), p.phc_id);
  });
  res.status(201).json({ tally });
});

const closeSchema = z.object({
  publicSummary: z.string().trim().min(20, 'Write a short public summary of the decision, at least 20 characters').max(2000),
});

benefitsRouter.post('/proposals/:id/close', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);
  const input = closeSchema.parse(req.body);
  if (!isFacilitator(user.roles)) throw new HttpError(403, 'forbidden', 'Only a facility head or the host admin can close voting');

  const result = await withTransaction(async (client) => {
    const p = await loadProposal(client, id, true);
    if (p.status !== 'with_council') throw new HttpError(409, 'wrong_status', 'Voting is not open for this proposal');
    const tally = tallyFor(await councilMembers(client), await latestVotes(client, id), p.phc_id);
    if (!tally.quorumMet) throw new HttpError(409, 'no_quorum', `Only ${tally.voted} of the ${tally.quorum} votes needed have been given`);

    if (tally.outcome === 'approved') {
      const fund = await loadFund(client, id);
      if (p.amount_naira > fund.available) {
        throw new HttpError(
          409,
          'not_enough_funds',
          `The council approved it, but the fund now has only ${naira(fund.available)} free. Withdraw this proposal and propose a smaller amount.`,
        );
      }
    }
    await client.query(
      `UPDATE governance.benefit_proposals
          SET status = $2, tally = $3, public_summary = $4, decided_by = $5, decided_at = now(), updated_at = now()
        WHERE id = $1`,
      [id, tally.outcome, tally, input.publicSummary, user.id],
    );
    await audit(
      req,
      { action: `benefit.${tally.outcome}`, entityType: 'benefit_proposal', entityId: id, actorUserId: user.id, details: { tally: tallySentence(tally) } },
      client,
    );
    return { outcome: tally.outcome, tally };
  });
  res.json(result);
});

const withdrawSchema = z.object({ reason: z.string().trim().min(10, 'Say why, in at least 10 characters').max(1000) });

benefitsRouter.post('/proposals/:id/withdraw', async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);
  const { reason } = withdrawSchema.parse(req.body);

  await withTransaction(async (client) => {
    const p = await loadProposal(client, id, true);
    if (p.status !== 'with_council') throw new HttpError(409, 'wrong_status', 'Only a proposal still being voted on can be withdrawn');
    if (p.proposed_by !== user.id && !isAdmin(user.roles)) {
      throw new HttpError(403, 'forbidden', 'Only the person who proposed it or the host admin can withdraw it');
    }
    await client.query(
      `UPDATE governance.benefit_proposals SET status = 'withdrawn', public_summary = $2, updated_at = now() WHERE id = $1`,
      [id, `Withdrawn: ${reason}`],
    );
    await audit(req, { action: 'benefit.withdrawn', entityType: 'benefit_proposal', entityId: id, actorUserId: user.id, details: { reason } }, client);
  });
  res.json({ ok: true });
});

const payoutSchema = z.object({
  amountNaira: z.number().int('Give the amount in whole naira').positive('Give the amount paid'),
  paidOn: dateSchema,
  reference: z.string().trim().min(3, 'Give the transfer or receipt reference').max(200),
  note: z.string().trim().max(1000).optional().default(''),
});

benefitsRouter.post('/proposals/:id/payout', requireRole(...BENEFIT_ADMIN_ROLES), async (req: Request, res: Response) => {
  const id = idSchema.parse(req.params.id);
  const user = currentUser(req);
  const input = payoutSchema.parse(req.body);
  if (input.paidOn > today()) throw new HttpError(400, 'future_date', 'The date cannot be in the future');

  await withTransaction(async (client) => {
    const p = await loadProposal(client, id, true);
    if (p.status !== 'approved') throw new HttpError(409, 'wrong_status', 'Only approved spending can be paid out');
    if (input.amountNaira > p.amount_naira) {
      throw new HttpError(400, 'too_much', `The council approved ${naira(p.amount_naira)}. You cannot pay out more than that.`);
    }
    await client.query(
      `UPDATE governance.benefit_proposals
          SET status = 'paid', paid_amount_naira = $2, paid_on = $3, paid_reference = $4, paid_note = $5, paid_by = $6, updated_at = now()
        WHERE id = $1`,
      [id, input.amountNaira, input.paidOn, input.reference, input.note || null, user.id],
    );
    await audit(
      req,
      { action: 'benefit.paid_out', entityType: 'benefit_proposal', entityId: id, actorUserId: user.id, details: { amountNaira: input.amountNaira, reference: input.reference } },
      client,
    );
  });
  res.json({ ok: true });
});