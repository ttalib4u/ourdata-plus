import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, messageFrom } from '../lib/api';
import { ACCESS_TYPES, PURPOSES, type AccessType, type Purpose } from '../lib/request';

interface Decision {
  reference: string;
  title: string;
  orgName: string;
  purpose: Purpose;
  accessType: AccessType;
  decidedBy: 'council' | 'safety_committee';
  outcome: 'approved' | 'declined' | 'stopped';
  decidedAt: string;
  votes: { approved: number; declined: number; steppedBack: number; didNotVote: number } | null;
  conditions: string | null;
  summary: string;
  access: { status: string; endsAt: string | null; uses: number } | null;
  feeNaira: number | null;
}

const OUTCOME_LABELS = {
  approved: 'Approved by the council',
  declined: 'Declined by the council',
  stopped: 'Stopped by the safety committee',
};

const ACCESS_STATUS: Record<string, string> = {
  awaiting_agreement: 'Access waits for a signed agreement',
  awaiting_payment: 'Access waits for the fee',
  active: 'Access open',
  expired: 'Access ended',
  revoked: 'Access revoked',
  closed: 'Access closed',
};

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(new Date(iso));
}

export function DecisionsPage() {
  const [decisions, setDecisions] = useState<Decision[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ decisions: Decision[] }>('/decisions')
      .then((d) => setDecisions(d.decisions))
      .catch((err) => setError(messageFrom(err)));
  }, []);

  return (
    <div className="page">
      <h1>Decisions</h1>
      <p className="lead">
        Every decision about a data request, published in full. Vote counts are shown, but never who voted how.
      </p>

      {error && <div className="alert error">{error}</div>}
      {!decisions && !error && <p className="muted" style={{ marginTop: 24 }}>Loading…</p>}
      {decisions?.length === 0 && (
        <div className="empty">
          No decisions yet. <Link to="/request">Requests</Link> are reviewed by the safety committee, then decided by the
          community council.
        </div>
      )}

      <ol className="decisions">
        {decisions?.map((d) => (
          <li key={`${d.reference}-${d.decidedBy}`} className="decision">
            <div className="track-head">
              <div>
                <h2>{d.title}</h2>
                <p className="muted small">
                  {d.reference}, {d.orgName}. {PURPOSES[d.purpose]?.title ?? d.purpose}, {ACCESS_TYPES[d.accessType]?.title.toLowerCase() ?? d.accessType}.
                </p>
              </div>
              <span className={`status status-${d.outcome === 'approved' ? 'approved' : 'declined'}`}>{OUTCOME_LABELS[d.outcome]}</span>
            </div>
            <p className="decision-summary">{d.summary}</p>
            {d.conditions && (
              <p>
                <strong>Conditions:</strong> {d.conditions}
              </p>
            )}
            {d.feeNaira !== null && (
              <p>
                <strong>Fee:</strong> {d.feeNaira > 0 ? `₦${d.feeNaira.toLocaleString('en-NG')}` : 'Waived'}
              </p>
            )}
            <p className="muted small">
              {formatDate(d.decidedAt)}
              {d.votes &&
                `. Votes: ${d.votes.approved} approved, ${d.votes.declined} declined` +
                  (d.votes.steppedBack ? `, ${d.votes.steppedBack} stepped back` : '') +
                  (d.votes.didNotVote ? `, ${d.votes.didNotVote} did not vote` : '')}
              .
              {d.access &&
                ` ${d.access.status === 'active' && d.access.endsAt ? `Access open until ${formatDate(d.access.endsAt)}` : (ACCESS_STATUS[d.access.status] ?? '')}. Data released ${d.access.uses} ${d.access.uses === 1 ? 'time' : 'times'}, every release logged.`}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}