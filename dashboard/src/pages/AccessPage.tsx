import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { formatDateTime } from '../lib/format';
import { fetchGrants, GRANT_STATUS_CLASS, GRANT_STATUS_LABELS } from '../lib/access';
import { ACCESS_LABELS } from '../lib/requests';
import './requests.css';

export function AccessPage() {
  const query = useQuery({ queryKey: ['access-grants'], queryFn: fetchGrants });

  return (
    <div className="rq-page">
      <div>
        <h1>Access</h1>
        <p className="rq-muted">
          Every request the council approved becomes an access grant. It opens only once the data sharing agreement is
          signed, ends on its own after the approved number of months, and every use is logged.
        </p>
      </div>

      {query.isPending && <p className="rq-muted">Loading…</p>}
      {query.isError && <div className="rq-alert">{query.error.message}</div>}
      {query.data?.length === 0 && <div className="rq-empty">No approved requests yet.</div>}
      {query.data && query.data.length > 0 && (
        <ul className="rq-list">
          {query.data.map((g) => (
            <li key={g.id}>
              <Link to={`/access/${g.id}`} className="rq-row">
                <h3>{g.title}</h3>
                <span className={GRANT_STATUS_CLASS[g.status]}>{GRANT_STATUS_LABELS[g.status]}</span>
                <p className="rq-muted rq-small">
                  {g.reference}, {g.orgName}. {ACCESS_LABELS[g.accessType] ?? g.accessType}.
                </p>
                <p className="rq-muted rq-small">
                  {g.endsAt ? `${g.status === 'active' ? 'Open until' : 'Ended'} ${formatDateTime(g.endsAt)}. ` : ''}
                  Downloaded by the requester {g.uses} {g.uses === 1 ? 'time' : 'times'}.
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}