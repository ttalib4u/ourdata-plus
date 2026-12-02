import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { TextField } from '../components/fields';
import { Modal } from '../components/Modal';
import { errorMessage } from '../lib/errors';
import { USER_ADMIN_ROLES } from '../lib/roles';
import { STATUS_LABELS, type ToolSummary } from '../lib/tools';

function AddToolDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const create = useMutation({
    mutationFn: () =>
      api<{ toolId: string; versionId: string }>('/screening-tools', {
        method: 'POST',
        body: { code, name, description: description.trim() || null },
      }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['tools'] });
      navigate(`/tools/versions/${data.versionId}`);
    },
  });

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    create.mutate();
  }

  return (
    <Modal title="Add screening tool" description="It starts as a draft with one example question." onClose={onClose}>
      <form onSubmit={handleSubmit}>
        {create.isError && <div className="alert error">{errorMessage(create.error)}</div>}
        <div className="form-grid">
          <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
          <TextField
            label="Short code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            required
            hint="Capital letters and numbers, such as PHQ9."
          />
        </div>
        <TextField
          label="Description (optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create draft'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ToolsPage() {
  const { user } = useAuth();
  const canEdit = !!user?.roles.some((r) => USER_ADMIN_ROLES.includes(r));
  const [adding, setAdding] = useState(false);

  const query = useQuery({
    queryKey: ['tools'],
    queryFn: () => api<{ tools: ToolSummary[] }>('/screening-tools'),
  });

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Screening tools</h1>
          <p className="muted">
            Questionnaires used in the health worker app. Every change is reviewed by the PHC safety team before it’s
            published.
          </p>
        </div>
        {canEdit && (
          <button type="button" onClick={() => setAdding(true)}>
            <Plus size={18} aria-hidden="true" />
            Add tool
          </button>
        )}
      </div>

      <section className="panel">
        {query.isPending && <p className="muted">Loading…</p>}
        {query.isError && <div className="alert error">{errorMessage(query.error)}</div>}
        {query.data && query.data.tools.length === 0 && (
          <p className="muted empty-note">No screening tools yet. Add one, or run the seed script for PHQ-9 and GAD-7.</p>
        )}
        {query.data && query.data.tools.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tool</th>
                  <th>In use</th>
                  <th>In progress</th>
                  <th className="right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {query.data.tools.map((tool) => {
                  const open = tool.inProgress ?? tool.published;
                  return (
                    <tr key={tool.id}>
                      <td>
                        <div className="person-text">
                          <strong>{tool.name}</strong>
                          <span>{tool.code}</span>
                        </div>
                      </td>
                      <td>
                        {tool.published ? (
                          <Link to={`/tools/versions/${tool.published.id}`}>Version {tool.published.version}</Link>
                        ) : (
                          <span className="muted">Not published yet</span>
                        )}
                      </td>
                      <td>
                        {tool.inProgress ? (
                          <span className={`status status-${STATUS_LABELS[tool.inProgress.status].tone}`}>
                            Version {tool.inProgress.version}: {STATUS_LABELS[tool.inProgress.status].label}
                          </span>
                        ) : (
                          <span className="muted">Nothing in progress</span>
                        )}
                      </td>
                      <td className="right">
                        {open && (
                          <Link to={`/tools/versions/${open.id}`} className="button-link">
                            Open
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {adding && <AddToolDialog onClose={() => setAdding(false)} />}
    </>
  );
}