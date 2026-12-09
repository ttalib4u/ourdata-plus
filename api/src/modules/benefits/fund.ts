import type { PoolClient } from 'pg';
import { pool } from '../../db.js';
import { fundTotals, type FundTotals } from '../../lib/benefits.js';

/** What the fund holds now. Pass a proposal ID to leave that proposal out of what is committed. */
export async function loadFund(db: PoolClient | typeof pool = pool, exceptProposalId: string | null = null): Promise<FundTotals> {
  const { rows } = await db.query<{ received: string; committed: string; paid: string }>(
    `SELECT (SELECT COALESCE(sum(amount_naira), 0) FROM governance.benefit_income) AS received,
            (SELECT COALESCE(sum(amount_naira), 0) FROM governance.benefit_proposals
              WHERE status = 'approved' AND ($1::uuid IS NULL OR id <> $1)) AS committed,
            (SELECT COALESCE(sum(paid_amount_naira), 0) FROM governance.benefit_proposals WHERE status = 'paid') AS paid`,
    [exceptProposalId],
  );
  return fundTotals(Number(rows[0].received), Number(rows[0].committed), Number(rows[0].paid));
}

export const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`;