import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { timeAgo } from '../lib/format';
import {
  ACCESS_LABELS,
  errorText,
  fetchRequestCounts,
  fetchRequests,
  PURPOSE_LABELS,
  STATUS_LABELS,
  type RequestSummary,
  type RequestView,
} from '../lib/requests';
import './requests.css';

const TABS: { view: RequestView; label: string }[] = [
  { view: 'review', label: 'Safety review' },
  { view: 'council', label: 'With council' },
  { view: 'closed', label: 'Closed' },
];

export function RequestsPage() {
  const [view, setView] = useState<RequestView>('review');
  const [rows, setRows] = useState<RequestSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setRows(null);
    setError(null);
    fetchRequests(view)
      .then((r) => live && setRows(r))
      .catch((err) => live && setError(errorText(err)));
    return () => {
      live = false;
    };
  }, [view]);

  return (
    <div className="rq-page">
      <div>
        <h1>Data requests</h1>
        <p className="rq-muted">
          Requests from outside organisations. The safety committee checks the law, ethics and consent, then sends each
          request to the community council or stops it.
        </p>
      </div>

      <div className="rq-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.view}
            type="button"
            role="tab"
            aria-selected={view === t.view}
            className={view === t.view ? 'rq-tab active' : 'rq-tab'}
            onClick={() => setView(t.view)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <div className="rq-alert">{error}</div>}
      {!rows && !error && <p className="rq-muted">Loading…</p>}
      {rows?.length === 0 && <div className="rq-empty">No requests here.</div>}
      {rows && rows.length > 0 && (
        <ul className="rq-list">
          {rows.map((r) => (
            <li key={r.id}>
              <Link to={`/requests/${r.id}`} className="rq-row">
                <h3>{r.title}</h3>
                <span className={`rq-status rq-status-${r.status}`}>{STATUS_LABELS[r.status]}</span>
                <p className="rq-muted rq-small">
                  {r.reference}, {r.orgName}. {PURPOSE_LABELS[r.purpose] ?? r.purpose}, {ACCESS_LABELS[r.accessType] ?? r.accessType}.
                </p>
                <p className="rq-muted rq-small">
                  {view === 'closed' ? `Updated ${timeAgo(r.updatedAt)}` : `Submitted ${timeAgo(r.submittedAt)}`}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Sidebar badge: requests that are new or under safety review. */
export function RequestsBadge() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let live = true;
    const load = () =>
      fetchRequestCounts()
        .then((c) => live && setCount(c.waiting))
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);
  return count > 0 ? <span className="rq-nav-badge">{count}</span> : null;
}