import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, messageFrom } from '../lib/api';

type Status = 'with_council' | 'approved' | 'declined' | 'withdrawn' | 'paid';

interface Ledger {
  fund: { received: number; committed: number; paidOut: number; available: number };
  income: {
    kind: 'access_fee' | 'grant' | 'donation' | 'correction';
    amountNaira: number;
    receivedOn: string;
    source: string;
    reference: string | null;
    note: string | null;
  }[];
  spending: {
    reference: string;
    title: string;
    purpose: string;
    amountNaira: number;
    benefits: string;
    status: Status;
    votes: { approved: number; declined: number; steppedBack: number; didNotVote: number } | null;
    summary: string | null;
    decidedAt: string | null;
    proposedAt: string;
    payout: { amountNaira: number; paidOn: string; reference: string } | null;
  }[];
}

const KIND_LABELS = {
  access_fee: 'Data access fee',
  grant: 'Grant',
  donation: 'Donation',
  correction: 'Correction',
};

const STATUS_LABELS: Record<Status, string> = {
  with_council: 'Council voting',
  approved: 'Approved, not yet paid',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  paid: 'Paid out',
};

const STATUS_CLASS: Record<Status, string> = {
  with_council: 'status',
  approved: 'status status-approved',
  declined: 'status status-declined',
  withdrawn: 'status status-withdrawn',
  paid: 'status status-approved',
};

const naira = (n: number) => `${n < 0 ? '−' : ''}₦${Math.abs(n).toLocaleString('en-NG')}`;

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(new Date(value));
}

export function BenefitsPage() {
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Ledger>('/benefits')
      .then(setLedger)
      .catch((err) => setError(messageFrom(err)));
  }, []);

  return (
    <div className="page wide">
      <h1>Benefit ledger</h1>
      <p className="lead">
        Money that comes back to the community: fees paid for using community data, plus grants and donations. The
        community council decides how it is spent. Every naira in and out is listed here.
      </p>

      {error && <div className="alert error">{error}</div>}
      {!ledger && !error && <p className="muted" style={{ marginTop: 24 }}>Loading…</p>}

      {ledger && (
        <>
          <section className="ledger-tiles">
            <div className="ledger-tile">
              <span>Received</span>
              <strong>{naira(ledger.fund.received)}</strong>
            </div>
            <div className="ledger-tile">
              <span>Paid out</span>
              <strong>{naira(ledger.fund.paidOut)}</strong>
            </div>
            <div className="ledger-tile">
              <span>Approved, not yet paid</span>
              <strong>{naira(ledger.fund.committed)}</strong>
            </div>
            <div className="ledger-tile main">
              <span>Available</span>
              <strong>{naira(ledger.fund.available)}</strong>
            </div>
          </section>

          <section className="stats-block">
            <h2>How it is spent</h2>
            <p className="muted small">
              The council votes on each item with the same rules as data requests. A facility head does not vote on
              spending for their own PHC. Vote counts are shown, never who voted how.
            </p>
            {ledger.spending.length === 0 && <div className="empty">Nothing has been proposed yet.</div>}
            <ol className="decisions">
              {ledger.spending.map((s) => (
                <li key={s.reference} className="decision">
                  <div className="track-head">
                    <div>
                      <h2>
                        {s.title} <span className="ledger-amount">{naira(s.amountNaira)}</span>
                      </h2>
                      <p className="muted small">
                        {s.reference}. For {s.benefits}.
                      </p>
                    </div>
                    <span className={STATUS_CLASS[s.status]}>{STATUS_LABELS[s.status]}</span>
                  </div>
                  <p className="decision-summary">{s.purpose}</p>
                  {s.summary && <p className="decision-summary">{s.summary}</p>}
                  {s.payout && (
                    <p>
                      <strong>Paid:</strong> {naira(s.payout.amountNaira)} on {formatDate(s.payout.paidOn)}, reference{' '}
                      {s.payout.reference}.
                    </p>
                  )}
                  <p className="muted small">
                    {s.decidedAt ? `Decided ${formatDate(s.decidedAt)}` : `Proposed ${formatDate(s.proposedAt)}`}
                    {s.votes &&
                      `. Votes: ${s.votes.approved} approved, ${s.votes.declined} declined` +
                        (s.votes.steppedBack ? `, ${s.votes.steppedBack} stepped back` : '') +
                        (s.votes.didNotVote ? `, ${s.votes.didNotVote} did not vote` : '')}
                    .
                  </p>
                </li>
              ))}
            </ol>
          </section>

          <section className="stats-block">
            <h2>Money received</h2>
            {ledger.income.length === 0 ? (
              <div className="empty">Nothing received yet.</div>
            ) : (
              <div className="table-wrap">
                <table className="stats-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Kind</th>
                      <th>From</th>
                      <th className="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.income.map((i, n) => (
                      <tr key={n}>
                        <td>{formatDate(i.receivedOn)}</td>
                        <td>{KIND_LABELS[i.kind]}</td>
                        <td>
                          {i.source}
                          {i.reference && (
                            <>
                              {' '}
                              (<Link to="/decisions">{i.reference}</Link>)
                            </>
                          )}
                          {i.note && <span className="muted small"> {i.note}</span>}
                        </td>
                        <td className="num">{naira(i.amountNaira)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="muted small">
              Fees are set by the community council for each approved request and listed with its{' '}
              <Link to="/decisions">decision</Link>. Entries are never changed; a mistake is fixed with a correction.
            </p>
          </section>
        </>
      )}
    </div>
  );
}