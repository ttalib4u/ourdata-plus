import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { timeAgo } from '../lib/format';
import { fetchCouncilRequests, fetchMembers, SEAT_LABELS, SEATS, setSeat, VOTE_LABELS, type Seat } from '../lib/council';
import { PURPOSE_LABELS } from '../lib/requests';
import { SEAT_ADMIN_ROLES } from '../lib/roles';
import './requests.css';

type Tab = 'open' | 'decided' | 'members';

export function CouncilPage() {
  const [tab, setTab] = useState<Tab>('open');

  return (
    <div className="rq-page">
      <div>
        <h1>Community council</h1>
        <p className="rq-muted">
          Requests the safety committee has cleared. Each member votes. A request is approved only if at least two thirds
          of members vote, more approve than decline, and the community seats support it.
        </p>
      </div>

      <div className="rq-tabs" role="tablist">
        {(
          [
            ['open', 'Waiting for a vote'],
            ['decided', 'Decided'],
            ['members', 'Members and seats'],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'rq-tab active' : 'rq-tab'}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'members' ? <MembersTab /> : <RequestList view={tab} />}
    </div>
  );
}

function RequestList({ view }: { view: 'open' | 'decided' }) {
  const query = useQuery({ queryKey: ['council-requests', view], queryFn: () => fetchCouncilRequests(view) });

  if (query.isPending) return <p className="rq-muted">Loading…</p>;
  if (query.isError) return <div className="rq-alert">{query.error.message}</div>;
  if (query.data.length === 0) {
    return <div className="rq-empty">{view === 'open' ? 'Nothing is waiting for the council.' : 'No decisions yet.'}</div>;
  }

  return (
    <ul className="rq-list">
      {query.data.map((r) => (
        <li key={r.id}>
          <Link to={`/council/${r.id}`} className="rq-row">
            <h3>{r.title}</h3>
            {view === 'open' ? (
              <span className={r.myVote ? 'rq-status rq-status-approved' : 'rq-status rq-status-submitted'}>
                {r.myVote ? `You voted: ${VOTE_LABELS[r.myVote]}` : 'Your vote needed'}
              </span>
            ) : (
              <span className={`rq-status rq-status-${r.outcome}`}>{r.outcome === 'approved' ? 'Approved' : 'Declined'}</span>
            )}
            <p className="rq-muted rq-small">
              {r.reference}, {r.orgName}. {PURPOSE_LABELS[r.purpose] ?? r.purpose}.
            </p>
            <p className="rq-muted rq-small">
              {view === 'open'
                ? `${r.votes} ${r.votes === 1 ? 'member has' : 'members have'} voted. Sent ${timeAgo(r.sentAt)}`
                : `Decided ${r.decidedAt ? timeAgo(r.decidedAt) : ''}`}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function MembersTab() {
  const { user } = useAuth();
  const canEdit = !!user?.roles.some((r) => SEAT_ADMIN_ROLES.includes(r));
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['council-members'], queryFn: fetchMembers });
  const save = useMutation({
    mutationFn: ({ userId, seat }: { userId: string; seat: Seat | null }) => setSeat(userId, seat),
    onSuccess: (members) => queryClient.setQueryData(['council-members'], members),
  });

  if (query.isPending) return <p className="rq-muted">Loading…</p>;
  if (query.isError) return <div className="rq-alert">{query.error.message}</div>;

  const missing = query.data.filter((m) => !m.seat).length;

  return (
    <section className="rq-card">
      <h2>Members and seats</h2>
      <p className="rq-muted rq-small" style={{ marginBottom: 12 }}>
        Everyone with the council member role is listed. A member needs a seat before they can vote. Young people, lived
        experience and community members are the community seats. To add someone, give them the council member role on
        the Users page.
      </p>
      {missing > 0 && (
        <div className="rq-alert" style={{ marginBottom: 12 }}>
          {missing} {missing === 1 ? 'member has' : 'members have'} no seat yet.
        </div>
      )}
      {save.isError && <div className="rq-alert">{save.error.message}</div>}
      <table className="rq-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Seat</th>
          </tr>
        </thead>
        <tbody>
          {query.data.map((m) => (
            <tr key={m.id}>
              <td>{m.name}</td>
              <td>
                {canEdit ? (
                  <select
                    value={m.seat ?? ''}
                    disabled={save.isPending}
                    onChange={(e) => save.mutate({ userId: m.id, seat: (e.target.value || null) as Seat | null })}
                  >
                    <option value="">No seat</option>
                    {SEATS.map((s) => (
                      <option key={s} value={s}>
                        {SEAT_LABELS[s]}
                      </option>
                    ))}
                  </select>
                ) : m.seat ? (
                  SEAT_LABELS[m.seat]
                ) : (
                  'No seat'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}