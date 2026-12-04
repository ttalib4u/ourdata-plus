import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { errorMessage } from '../lib/errors';
import { formatDateTime } from '../lib/format';
import { USER_ADMIN_ROLES } from '../lib/roles';
import { STATUS_LABELS } from '../lib/tools';
import type { ConsentVersion } from '../lib/consent';

export function ConsentPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canEdit = !!user?.roles.some((r) => USER_ADMIN_ROLES.includes(r));

  const query = useQuery({
    queryKey: ['consent-versions'],
    queryFn: () => api<{ versions: ConsentVersion[] }>('/consent'),
  });

  const create = useMutation({
    mutationFn: () => api<{ id: string }>('/consent', { method: 'POST' }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['consent-versions'] });
      navigate(`/consent/${data.id}`);
    },
  });

  const versions = query.data?.versions ?? [];
  const published = versions.find((v) => v.status === 'published');
  const inProgress = versions.find((v) => ['draft', 'submitted', 'approved'].includes(v.status));

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Consent wording</h1>
          <p className="muted">
            What health workers read or play to each person before screening. Every version is approved by the PHC
            safety team before it’s published.
          </p>
        </div>
        {canEdit && !inProgress && query.data && (
          <button type="button" disabled={create.isPending} onClick={() => create.mutate()}>
            <Plus size={18} aria-hidden="true" />
            {versions.length === 0 ? 'Create first version' : 'Start new version'}
          </button>
        )}
      </div>

      {create.isError && <div className="alert error">{errorMessage(create.error)}</div>}

      <div className="overview-grid">
        <section className="panel">
          <h2>In use</h2>
          {published ? (
            <p>
              <Link to={`/consent/${published.id}`}>Version {published.version}</Link>, published{' '}
              {formatDateTime(published.publishedAt)}
              {published.publishedBy ? ` by ${published.publishedBy}` : ''}.
            </p>
          ) : (
            <p className="muted">
              Nothing published yet. Health workers can’t start visits until consent wording is published.
            </p>
          )}
        </section>
        <section className="panel">
          <h2>In progress</h2>
          {inProgress ? (
            <p>
              <Link to={`/consent/${inProgress.id}`}>Version {inProgress.version}</Link>{' '}
              <span className={`status status-${STATUS_LABELS[inProgress.status].tone}`}>
                {STATUS_LABELS[inProgress.status].label}
              </span>
            </p>
          ) : (
            <p className="muted">No draft or version under review.</p>
          )}
        </section>
      </div>

      <section className="panel history-panel">
        <h2>All versions</h2>
        {query.isPending && <p className="muted">Loading…</p>}
        {query.isError && <div className="alert error">{errorMessage(query.error)}</div>}
        {query.data && versions.length === 0 && <p className="muted empty-note">No versions yet.</p>}
        {versions.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Last change</th>
                </tr>
              </thead>
              <tbody>
                {versions.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <Link to={`/consent/${v.id}`} className="row-link">
                        Version {v.version}
                      </Link>
                    </td>
                    <td>
                      <span className={`status status-${STATUS_LABELS[v.status].tone}`}>{STATUS_LABELS[v.status].label}</span>
                    </td>
                    <td className="date">{formatDateTime(v.updatedAt)}</td>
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