import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Pencil, Plus } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { TextField } from '../components/fields';
import { Modal } from '../components/Modal';
import { childLevelOf, LEVEL_LABELS, type Location, type LocationLevel } from '../lib/locations';

interface ListResponse {
  path: Location[];
  children: Location[];
}

type DialogMode =
  | { kind: 'create'; level: LocationLevel; parentId: string | null; parentName: string | null }
  | { kind: 'edit'; location: Location };

function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    const issue = err.issues[0];
    return issue ? issue.message : err.message;
  }
  return 'Could not reach the server. Check your connection and try again.';
}

function insideSummary(location: Location): string {
  const childLevel = childLevelOf(location.level);
  if (!childLevel) return '';
  if (location.childCount === 0) return 'Nothing added yet';
  const labels = LEVEL_LABELS[childLevel];
  return `${location.childCount} ${location.childCount === 1 ? labels.noun : labels.nouns}`;
}

interface LocationDialogProps {
  mode: DialogMode;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: (location: Location) => void;
}

function LocationDialog({ mode, onClose, onSaved, onDeleted }: LocationDialogProps) {
  const editing = mode.kind === 'edit' ? mode.location : null;
  const level = mode.kind === 'edit' ? mode.location.level : mode.level;
  const labels = LEVEL_LABELS[level];
  const isPhc = level === 'phc';

  const [name, setName] = useState(editing?.name ?? '');
  const [code, setCode] = useState(editing?.code ?? '');
  const [phone, setPhone] = useState(editing?.phone ?? '');
  const [address, setAddress] = useState(editing?.address ?? '');

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name,
        code: code.trim() || null,
        ...(isPhc ? { phone: phone.trim() || null, address: address.trim() || null } : {}),
      };
      if (mode.kind === 'edit') {
        return api(`/locations/${mode.location.id}`, { method: 'PATCH', body });
      }
      return api('/locations', { method: 'POST', body: { ...body, parentId: mode.parentId } });
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });

  const toggleActive = useMutation({
    mutationFn: (location: Location) =>
      api(`/locations/${location.id}`, { method: 'PATCH', body: { isActive: !location.isActive } }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });

  const remove = useMutation({
    mutationFn: (location: Location) => api<void>(`/locations/${location.id}`, { method: 'DELETE' }),
    onSuccess: (_data, location) => {
      onDeleted(location);
      onClose();
    },
  });

  const error = save.error ?? toggleActive.error ?? remove.error;

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    save.mutate();
  }

  const title = editing ? editing.name : `Add ${labels.noun}`;
  const description = editing
    ? labels.title
    : mode.kind === 'create' && mode.parentName
      ? `Inside ${mode.parentName}`
      : 'A new state at the top of the list';

  return (
    <Modal title={title} description={description} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        {error && <div className="alert error">{errorMessage(error)}</div>}
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
        <TextField
          label="Code (optional)"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          hint="For example the DHIS2 organisation unit ID, so reports match the state system."
        />
        {isPhc && (
          <div className="form-grid">
            <TextField label="Phone (optional)" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <TextField label="Address (optional)" value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : editing ? 'Save changes' : `Add ${labels.noun}`}
          </button>
        </div>
      </form>

      {editing && (
        <section className="access-zone" aria-label="Availability">
          <div className="access-row">
            <div>
              <h3>{editing.isActive ? `Deactivate ${labels.noun}` : `Activate ${labels.noun}`}</h3>
              <p className="muted">
                {editing.isActive
                  ? editing.childCount > 0
                    ? 'It and every place inside it stop appearing in lists. Their history is kept.'
                    : 'It stops appearing in lists. Its history is kept.'
                  : 'It appears in lists again. Places inside it stay deactivated until you activate them.'}
              </p>
            </div>
            <button
              type="button"
              className={editing.isActive ? 'danger small' : 'secondary small'}
              disabled={toggleActive.isPending}
              onClick={() => {
                if (
                  editing.isActive &&
                  editing.childCount > 0 &&
                  !window.confirm(`Deactivate ${editing.name} and everything inside it?`)
                ) {
                  return;
                }
                toggleActive.mutate(editing);
              }}
            >
              {editing.isActive ? 'Deactivate' : 'Activate'}
            </button>
          </div>
          <div className="access-row">
            <div>
              <h3>Delete {labels.noun}</h3>
              <p className="muted">
                {editing.childCount > 0
                  ? 'Only empty places can be deleted. Deactivate it instead, or remove what’s inside first.'
                  : 'For places added by mistake. This can’t be undone.'}
              </p>
            </div>
            <button
              type="button"
              className="danger small"
              disabled={editing.childCount > 0 || remove.isPending}
              onClick={() => {
                if (window.confirm(`Delete ${editing.name}? This can’t be undone.`)) remove.mutate(editing);
              }}
            >
              Delete
            </button>
          </div>
        </section>
      )}
    </Modal>
  );
}

export function LocationsPage() {
  const { id } = useParams();
  const parentId = id ?? null;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<DialogMode | null>(null);

  const query = useQuery({
    queryKey: ['locations', parentId ?? 'root'],
    queryFn: () => api<ListResponse>(parentId ? `/locations?parentId=${parentId}` : '/locations'),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['locations'] });
  };

  const path = query.data?.path ?? [];
  const current = path.length > 0 ? path[path.length - 1] : null;
  const childLevel: LocationLevel | null = current ? childLevelOf(current.level) : 'state';
  const childLabels = childLevel ? LEVEL_LABELS[childLevel] : null;
  const children = query.data?.children ?? [];

  function handleDeleted(location: Location) {
    refresh();
    if (location.id === parentId) {
      navigate(location.parentId ? `/locations/${location.parentId}` : '/locations');
    }
  }

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        {path.length === 0 ? (
          <span aria-current="page">All states</span>
        ) : (
          <Link to="/locations">All states</Link>
        )}
        {path.map((place, index) => (
          <span key={place.id} className="breadcrumb-item">
            <ChevronRight size={14} aria-hidden="true" />
            {index === path.length - 1 ? (
              <span aria-current="page">{place.name}</span>
            ) : (
              <Link to={`/locations/${place.id}`}>{place.name}</Link>
            )}
          </span>
        ))}
      </nav>

      <div className="page-header">
        <div>
          <h1>{current ? current.name : 'Locations'}</h1>
          <p className="muted">
            {current
              ? `${LEVEL_LABELS[current.level].title}${current.code ? `, code ${current.code}` : ''}`
              : 'The states, LGAs, wards, communities and PHCs used across OurData+.'}
          </p>
        </div>
        <div className="actions">
          {current && (
            <button type="button" className="secondary" onClick={() => setDialog({ kind: 'edit', location: current })}>
              <Pencil size={16} aria-hidden="true" />
              Edit {LEVEL_LABELS[current.level].noun}
            </button>
          )}
          {childLevel && childLabels && (
            <button
              type="button"
              disabled={!!current && !current.isActive}
              onClick={() =>
                setDialog({
                  kind: 'create',
                  level: childLevel,
                  parentId: current?.id ?? null,
                  parentName: current?.name ?? null,
                })
              }
            >
              <Plus size={18} aria-hidden="true" />
              Add {childLabels.noun}
            </button>
          )}
        </div>
      </div>

      {current && !current.isActive && (
        <div className="alert info">
          This {LEVEL_LABELS[current.level].noun} is deactivated. Activate it to add places inside it.
        </div>
      )}

      <section className="panel">
        {query.isPending && <p className="muted">Loading…</p>}
        {query.isError && <div className="alert error">{errorMessage(query.error)}</div>}

        {query.data && childLabels && (
          <>
            <h2>{childLabels.plural}</h2>
            {children.length === 0 ? (
              <p className="muted empty-note">
                No {childLabels.nouns} added yet. Use “Add {childLabels.noun}” to create the first one.
              </p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Code</th>
                      <th>{childLevel === 'phc' ? 'Phone' : 'Inside'}</th>
                      <th>Status</th>
                      <th className="right">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {children.map((place) => (
                      <tr key={place.id} className={place.isActive ? undefined : 'inactive'}>
                        <td>
                          {place.level === 'phc' ? (
                            <strong>{place.name}</strong>
                          ) : (
                            <Link to={`/locations/${place.id}`} className="row-link">
                              {place.name}
                            </Link>
                          )}
                        </td>
                        <td className="muted">{place.code ?? '—'}</td>
                        <td className="muted">{place.level === 'phc' ? (place.phone ?? '—') : insideSummary(place)}</td>
                        <td>
                          <span className={place.isActive ? 'status status-on' : 'status status-off'}>
                            {place.isActive ? 'Active' : 'Deactivated'}
                          </span>
                        </td>
                        <td className="right">
                          <button
                            type="button"
                            className="secondary small"
                            onClick={() => setDialog({ kind: 'edit', location: place })}
                          >
                            Manage
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      {dialog && (
        <LocationDialog
          key={dialog.kind === 'edit' ? dialog.location.id : `new-${dialog.parentId ?? 'root'}`}
          mode={dialog}
          onClose={() => setDialog(null)}
          onSaved={refresh}
          onDeleted={handleDeleted}
        />
      )}
    </>
  );
}