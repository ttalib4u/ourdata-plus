/*
 * The public benefit ledger: every naira that came in, and every spending decision with its vote and payout.
 * No staff names. A donor who asked not to be named is shown as an anonymous donor.
 */
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { pool } from '../../db.js';
import type { ProposalStatus } from '../../lib/benefits.js';
import type { Tally } from '../../lib/council.js';
import { loadFund } from '../benefits/fund.js';

export const publicBenefitsRouter = Router();

const limit = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  validate: { trustProxy: false },
  message: { error: 'too_many_requests', message: 'Too many requests. Wait a minute and try again.' },
});

publicBenefitsRouter.get('/benefits', limit, async (_req: Request, res: Response) => {
  const fund = await loadFund();

  const { rows: income } = await pool.query<{
    kind: string;
    amount_naira: number;
    received_on: string;
    source: string;
    source_public: boolean;
    reference: string | null;
    note: string | null;
  }>(
    `SELECT kind, amount_naira, to_char(received_on, 'YYYY-MM-DD') AS received_on, source, source_public, reference, note
       FROM governance.benefit_income
      ORDER BY received_on DESC, id DESC LIMIT 500`,
  );

  const { rows: spending } = await pool.query<{
    reference: string;
    title: string;
    purpose: string;
    amount_naira: number;
    phc_name: string | null;
    beneficiary: string | null;
    status: ProposalStatus;
    tally: Tally | null;
    public_summary: string | null;
    decided_at: Date | null;
    paid_amount_naira: number | null;
    paid_on: string | null;
    paid_reference: string | null;
    created_at: Date;
  }>(
    `SELECT p.reference, p.title, p.purpose, p.amount_naira, l.name AS phc_name, p.beneficiary, p.status, p.tally,
            p.public_summary, p.decided_at, p.paid_amount_naira, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on,
            p.paid_reference, p.created_at
       FROM governance.benefit_proposals p LEFT JOIN core.locations l ON l.id = p.phc_id
      ORDER BY (p.status = 'with_council') DESC, COALESCE(p.decided_at, p.updated_at) DESC LIMIT 300`,
  );

  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json({
    fund,
    income: income.map((i) => ({
      kind: i.kind,
      amountNaira: i.amount_naira,
      receivedOn: i.received_on,
      // Fees and grants name the organisation; a donor who asked not to be named stays anonymous
      source: i.source_public ? i.source : 'Anonymous donor',
      // For fees this is the data request's reference, which links to its public decision
      reference: i.kind === 'access_fee' ? i.reference : null,
      note: i.kind === 'correction' ? i.note : null,
    })),
    spending: spending.map((p) => ({
      reference: p.reference,
      title: p.title,
      purpose: p.purpose,
      amountNaira: p.amount_naira,
      benefits: [p.phc_name, p.beneficiary].filter(Boolean).join(', ') || 'both PHCs and their communities',
      status: p.status,
      votes: p.tally
        ? { approved: p.tally.approve, declined: p.tally.decline, steppedBack: p.tally.recused, didNotVote: p.tally.notVoted }
        : null,
      summary: p.public_summary,
      decidedAt: p.decided_at,
      proposedAt: p.created_at,
      payout: p.paid_amount_naira ? { amountNaira: p.paid_amount_naira, paidOn: p.paid_on, reference: p.paid_reference } : null,
    })),
  });
});