import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { Modal } from '../components/Modal';
import { BandsEditor, OptionSetsEditor, QuestionsEditor, RulesEditor, SetupEditor } from '../components/tools/editors';
import { PreviewPanel } from '../components/tools/PreviewPanel';
import { errorMessage } from '../lib/errors';
import { formatDateTime } from '../lib/format';
import { USER_ADMIN_ROLES } from '../lib/roles';
import {
  STATUS_LABELS,
  type DefinitionIssue,
  type ToolDefinition,
  type ToolInfo,
  type VersionDetail,
  type VersionInfo,
} from '../lib/tools';

type Tab = 'questions' | 'options' | 'bands' | 'rules' | 'setup' | 'preview';

const TABS: { id: Tab; label: string }[] = [
  { id: 'questions', label: 'Questions' },
  { id: 'options', label: 'Answer options' },
  { id: 'bands', label: 'Severity bands' },
  { id: 'rules', label: 'Rules' },
  { id: 'setup', label: 'Languages and instructions' },
  { id: 'preview', label: 'Preview' },
];

interface VersionResponse {
  tool: ToolInfo;
  version: VersionDetail;
}

export function ToolVersionPage() {
  const { versionId = '' } = useParams();
  const query = useQuery({
    queryKey: ['tool-version', versionId],
    queryFn: () => api<VersionResponse>(`/screening-tools/versions/${versionId}`),
  });

  if (query.isPending) return <p className="muted">Loading…</p>;
  if (query.isError) return <div className="alert error">{errorMessage(query.error)}</div>;

  const { tool, version } = query.data;
  return <VersionEditor key={`${version.id}-${version.updatedAt}`} tool={tool} version={version} />;
}

interface ReviewDialogProps {
  decision: 'approve' | 'reject';
  versionId: string;
  onClose: () => void;
  onDone: () => void;
}

function ReviewDialog({ decision, versionId, onClose, onDone }: ReviewDialogProps) {
  const [note, setNote] = useState('');
  const review = useMutation({
    mutationFn: () =>
      api(`/screening-tools/versions/${versionId}/review`, {
        method: 'POST',
        body: { decision, note: note.trim() || undefined },
      }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    review.mutate();
  }

  const approving = decision === 'approve';
  return (
    <Modal
      title={approving ? 'Approve this version' : 'Send back for changes'}
      description={
        approving
          ? 'An administrator can then publish it to the health worker app.'
          : 'The draft goes back to the administrators with your note.'
      }
      onClose={onClose}
    >
      <form onSubmit={handleSubmit}>
        {review.isError && <div className="alert error">{errorMessage(review.error)}</div>}
        <div className="field">
          <label htmlFor="review-note">{approving ? 'Note (optional)' : 'What needs to change'}</label>
          <textarea
            id="review-note"
            rows={4}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            required={!approving}
          />
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={review.isPending}>
            {approving ? 'Approve' : 'Send back'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function VersionEditor({ tool, version }: VersionResponse) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const canEdit = !!user?.roles.some((r) => USER_ADMIN_ROLES.includes(r));
  const canReview = !!user?.roles.includes('safety_committee');
  const isDraft = version.status === 'draft';
  const readOnly = !(isDraft && canEdit);

  const [definition, setDefinition] = useState<ToolDefinition>(version.definition);
  const [tab, setTab] = useState<Tab>('questions');
  const [issues, setIssues] = useState<DefinitionIssue[]>(version.issues);
  const [reviewing, setReviewing] = useState<'approve' | 'reject' | null>(null);
  const dirty = JSON.stringify(definition) !== JSON.stringify(version.definition);

  const history = useQuery({
    queryKey: ['tool', tool.id],
    queryFn: () => api<{ tool: ToolInfo; versions: VersionInfo[] }>(`/screening-tools/${tool.id}`),
  });
  const hasInProgress = !!history.data?.versions.some((v) => ['draft', 'submitted', 'approved'].includes(v.status));

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['tool-version', version.id] });
    void queryClient.invalidateQueries({ queryKey: ['tool', tool.id] });
    void queryClient.invalidateQueries({ queryKey: ['tools'] });
  };

  const showIssues = (err: unknown) => {
    if (err instanceof ApiError && err.issues.length > 0) setIssues(err.issues);
  };

  const save = useMutation({
    mutationFn: () =>
      api(`/screening-tools/versions/${version.id}/definition`, { method: 'PUT', body: { definition } }),
    onSuccess: refresh,
    onError: showIssues,
  });

  const submit = useMutation({
    mutationFn: () => api(`/screening-tools/versions/${version.id}/submit`, { method: 'POST' }),
    onSuccess: refresh,
    onError: showIssues,
  });

  const publish = useMutation({
    mutationFn: () => api(`/screening-tools/versions/${version.id}/publish`, { method: 'POST' }),
    onSuccess: refresh,
  });

  const remove = useMutation({
    mutationFn: () => api<void>(`/screening-tools/versions/${version.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tools'] });
      navigate('/tools');
    },
  });

  const startNewVersion = useMutation({
    mutationFn: () => api<{ versionId: string }>(`/screening-tools/${tool.id}/versions`, { method: 'POST' }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['tools'] });
      void queryClient.invalidateQueries({ queryKey: ['tool', tool.id] });
      navigate(`/tools/versions/${data.versionId}`);
    },
  });

  const actionError = save.error ?? submit.error ?? publish.error ?? remove.error ?? startNewVersion.error;
  const status = STATUS_LABELS[version.status];

  return (
    <>
      <Link to="/tools" className="back-link">
        <ArrowLeft size={16} aria-hidden="true" />
        All screening tools
      </Link>

      <div className="page-header">
        <div>
          <h1>{tool.name}</h1>
          <p className="muted version-line">
            Version {version.version}
            <span className={`status status-${status.tone}`}>{status.label}</span>
          </p>
        </div>
        <div className="actions">
          {isDraft && canEdit && (
            <>
              <button
                type="button"
                className="danger"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm('Delete this draft? This can’t be undone.')) remove.mutate();
                }}
              >
                Delete draft
              </button>
              <button type="button" className="secondary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
                {save.isPending ? 'Saving…' : 'Save draft'}
              </button>
              <button
                type="button"
                disabled={dirty || submit.isPending}
                title={dirty ? 'Save your changes first' : undefined}
                onClick={() => submit.mutate()}
              >
                Submit for review
              </button>
            </>
          )}
          {version.status === 'submitted' && canReview && (
            <>
              <button type="button" className="secondary" onClick={() => setReviewing('reject')}>
                Send back
              </button>
              <button type="button" onClick={() => setReviewing('approve')}>
                Approve
              </button>
            </>
          )}
          {version.status === 'approved' && canEdit && (
            <button
              type="button"
              disabled={publish.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    `Publish version ${version.version}? Health workers will use it from their next sync, and any earlier published version is retired.`,
                  )
                ) {
                  publish.mutate();
                }
              }}
            >
              Publish
            </button>
          )}
          {(version.status === 'published' || version.status === 'retired') && canEdit && !hasInProgress && (
            <button type="button" disabled={startNewVersion.isPending} onClick={() => startNewVersion.mutate()}>
              Start new version
            </button>
          )}
        </div>
      </div>

      {actionError && <div className="alert error">{errorMessage(actionError)}</div>}

      {isDraft && version.reviewNote && (
        <div className="alert info">
          Sent back by {version.reviewedBy ?? 'a reviewer'} on {formatDateTime(version.reviewedAt)}:{' '}
          <strong>{version.reviewNote}</strong>
        </div>
      )}
      {isDraft && !canEdit && <div className="alert info">Only administrators can edit drafts.</div>}
      {version.status === 'submitted' && (
        <div className="alert info">
          {canReview
            ? 'Check the questions, rules and preview, then approve it or send it back. You can’t review a version you submitted yourself.'
            : `Submitted by ${version.submittedBy ?? 'an administrator'} on ${formatDateTime(version.submittedAt)}. Waiting for a safety committee member to review it.`}
        </div>
      )}
      {version.status === 'approved' && (
        <div className="alert info">
          Approved by {version.reviewedBy ?? 'the safety committee'} on {formatDateTime(version.reviewedAt)}. Publish it
          to make it available in the health worker app.
        </div>
      )}
      {version.status === 'published' && (
        <div className="alert info">
          In use since {formatDateTime(version.publishedAt)}. Published versions can’t be changed; start a new version to
          make changes.
        </div>
      )}
      {version.status === 'retired' && (
        <div className="alert info">
          Replaced on {formatDateTime(version.retiredAt)}. Kept so past screenings can always be explained.
        </div>
      )}

      <div className="version-layout">
        <div>
          <div className="tabs" role="tablist" aria-label="Tool sections">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={tab === t.id ? 'tab active' : 'tab'}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="panel tab-panel" role="tabpanel">
            {tab === 'questions' && <QuestionsEditor definition={definition} onChange={setDefinition} readOnly={readOnly} />}
            {tab === 'options' && <OptionSetsEditor definition={definition} onChange={setDefinition} readOnly={readOnly} />}
            {tab === 'bands' && <BandsEditor definition={definition} onChange={setDefinition} readOnly={readOnly} />}
            {tab === 'rules' && <RulesEditor definition={definition} onChange={setDefinition} readOnly={readOnly} />}
            {tab === 'setup' && <SetupEditor definition={definition} onChange={setDefinition} readOnly={readOnly} />}
            {tab === 'preview' && <PreviewPanel definition={definition} />}
          </div>
        </div>

        <aside className="side-column">
          <section className="panel">
            <h2>Checks</h2>
            {dirty && <p className="muted small">You have unsaved changes. Save to re-check them.</p>}
            {issues.length === 0 ? (
              <p className="ok-note">
                <CheckCircle2 size={18} aria-hidden="true" />
                Everything needed for review is in place.
              </p>
            ) : (
              <ul className="issue-list">
                {issues.map((issue, index) => (
                  <li key={`${issue.path}-${index}`}>{issue.message}</li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <h2>Versions</h2>
            <ul className="history-list">
              {history.data?.versions.map((v) => (
                <li key={v.id} className={v.id === version.id ? 'current' : undefined}>
                  <Link to={`/tools/versions/${v.id}`}>Version {v.version}</Link>
                  <span className={`status status-${STATUS_LABELS[v.status].tone}`}>{STATUS_LABELS[v.status].label}</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      {reviewing && (
        <ReviewDialog
          decision={reviewing}
          versionId={version.id}
          onClose={() => setReviewing(null)}
          onDone={refresh}
        />
      )}
    </>
  );
}