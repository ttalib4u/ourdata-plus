import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { errorMessage } from '../lib/errors';
import { formatDateTime, timeAgo } from '../lib/format';
import {
  LEVEL_LABELS,
  OUTCOME_LABELS,
  personLine,
  STATUS_LABELS,
  type Referral,
  type ReferralCounts,
} from '../lib/referrals';

type View = 'active' | 'closed';

interface Phc {
  id: string;
  name: string;
  lga: string;
}

export function ReferralsPage() {
  const { user } = useAuth();
  const isSupervisor = !!user?.roles.includes('clinical_supervisor');
  const [view, setView] = useState<View>('active');
  const [phcId, setPhcId] = useState('');

  const counts = useQuery({
    queryKey: ['referral-counts'],
    queryFn: () => api<ReferralCounts>('/referrals/counts'),
  });

  const phcs = useQuery({
    queryKey: ['phcs'],
    queryFn: () => api<{ phcs: Phc[] }>('/locations/phcs'),
    enabled: isSupervisor,
  });

  const query = useQuery({
    queryKey: ['referrals', view, phcId],
    queryFn: () => {
      const params = new URLSearchParams({ view });
      if (phcId) params.set('phcId', phcId);
      return api<{ referrals: Referral[] }>(`/referrals?${params.toString()}`);
    },
    placeholderData: keepPreviousData,
  });

  const c = counts.data;
  const referrals = query.data?.referrals ?? [];

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Referrals</h1>
          <p className="muted">
            People whose screening showed a risk. Contact details stay hidden until you need them for follow-up.
          </p>
        </div>
      </div>

      {c && (
        <p className="summary-line">
          {c.urgentActive} urgent and {c.highActive} other {c.urgentActive + c.highActive === 1 ? 'referral' : 'referrals'}{' '}
          need action, {c.notStarted} not started yet.
          {c.overdue > 0 && <strong className="danger-text"> {c.overdue} overdue.</strong>}
        </p>
      )}

      <section className="panel filter-panel">
        <div className="filter-bar">
          <div className="field">
            <span className="field-label" id="referral-view-label">
              Show
            </span>
            <div className="segmented" role="group" aria-labelledby="referral-view-label">
              <button
                type="button"
                className={view === 'active' ? 'segment active' : 'segment'}
                aria-pressed={view === 'active'}
                onClick={() => setView('active')}
              >
                Needs action
              </button>
              <button
                type="button"
                className={view === 'closed' ? 'segment active' : 'segment'}
                aria-pressed={view === 'closed'}
                onClick={() => setView('closed')}
              >
                Closed
              </button>
            </div>
          </div>
          {isSupervisor && (
            <div className="field">
              <label htmlFor="referral-phc">PHC</label>
              <select id="referral-phc" value={phcId} onChange={(e) => setPhcId(e.target.value)}>
                <option value="">All PHCs</option>
                {phcs.data?.phcs.map((phc) => (
                  <option key={phc.id} value={phc.id}>
                    {phc.name} ({phc.lga})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </section>

      <section className="panel">
        {query.isPending && <p className="muted">Loading…</p>}
        {query.isError && <div className="alert error">{errorMessage(query.error)}</div>}
        {query.data && referrals.length === 0 && (
          <p className="muted empty-note">
            {view === 'active' ? 'No referrals need action right now.' : 'No closed referrals yet.'}
          </p>
        )}
        {referrals.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Priority</th>
                  <th>Person</th>
                  <th>Reason</th>
                  <th>PHC and health worker</th>
                  <th>{view === 'active' ? 'Raised' : 'Closed'}</th>
                  <th>{view === 'active' ? 'Status' : 'Outcome'}</th>
                  <th className="right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {referrals.map((r) => (
                  <tr key={r.id} className={r.overdue ? 'overdue-row' : undefined}>
                    <td>
                      <span className={r.level === 'urgent' ? 'status status-urgent' : 'status status-pending'}>
                        {LEVEL_LABELS[r.level]}
                      </span>
                    </td>
                    <td>
                      <div className="person-text">
                        <strong className="code-text">{r.receiptCode ?? r.personCode}</strong>
                        <span>{personLine(r)}</span>
                      </div>
                    </td>
                    <td className="reason-cell">
                      {r.reasons[0]?.message.en ?? 'Risk found during screening'}
                      {r.reasons.length > 1 && <span className="muted"> and {r.reasons.length - 1} more</span>}
                    </td>
                    <td>
                      <div className="person-text">
                        <strong>{r.phcName}</strong>
                        <span>{r.workerName}</span>
                      </div>
                    </td>
                    <td className="date">
                      {view === 'active' ? (
                        <>
                          <span title={formatDateTime(r.raisedAt)}>{timeAgo(r.raisedAt)}</span>
                          {r.overdue && <span className="overdue-tag">Overdue</span>}
                        </>
                      ) : (
                        formatDateTime(r.closedAt)
                      )}
                    </td>
                    <td>
                      {view === 'active' ? (
                        <span className={`status status-${STATUS_LABELS[r.status].tone}`}>
                          {STATUS_LABELS[r.status].label}
                        </span>
                      ) : (
                        <span>{r.outcome ? OUTCOME_LABELS[r.outcome] : '—'}</span>
                      )}
                    </td>
                    <td className="right">
                      <Link to={`/referrals/${r.id}`} className="button-link">
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}