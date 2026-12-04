import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { ReviewDialog } from '../components/ReviewDialog';
import { LocalTextField } from '../components/tools/LocalTextField';
import { errorMessage } from '../lib/errors';
import { formatDateTime } from '../lib/format';
import { USER_ADMIN_ROLES } from '../lib/roles';
import { LANGUAGE_NAMES, LANGUAGES, STATUS_LABELS, type DefinitionIssue, type Language, type LocalText } from '../lib/tools';
import { CONSENT_PURPOSES, PURPOSE_INFO, type ConsentContent, type ConsentDetail } from '../lib/consent';

export function ConsentVersionPage() {
  const { id = '' } = useParams();
  const query = useQuery({
    queryKey: ['consent-version', id],
    queryFn: () => api<{ version: ConsentDetail }>(`/consent/${id}`),
  });

  if (query.isPending) return <p className="muted">Loading…</p>;
  if (query.isError) return <div className="alert error">{errorMessage(query.error)}</div>;

  const { version } = query.data;
  return <ConsentEditor key={`${version.id}-${version.updatedAt}`} version={version} />;
}

function ConsentPreview({ content }: { content: ConsentContent }) {
  const [chosen, setChosen] = useState<Language>('en');
  const language = content.languages.includes(chosen) ? chosen : 'en';
  const t = (text: LocalText) => text[language] || text.en;

  return (
    <div className="consent-preview">
      <div className="preview-toolbar">
        <p className="muted small">What the health worker reads or plays, one section at a time.</p>
        {content.languages.length > 1 && (
          <select aria-label="Preview language" value={language} onChange={(e) => setChosen(e.target.value as Language)}>
            {content.languages.map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_NAMES[l]}
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="preview-instructions">{t(content.introduction)}</p>
      <ol className="consent-sections">
        {CONSENT_PURPOSES.map((purpose) => (
          <li key={purpose}>
            <h3>
              {t(content.sections[purpose].title)}
              {PURPOSE_INFO[purpose].required && <span className="id-chip">Needed to screen</span>}
            </h3>
            <p>{t(content.sections[purpose].body)}</p>
            <div className="preview-options" aria-hidden="true">
              <span className="preview-option">Yes</span>
              <span className="preview-option">No</span>
            </div>
          </li>
        ))}
      </ol>
      <p className="muted">{t(content.withdrawal)}</p>
    </div>
  );
}

function ConsentEditor({ version }: { version: ConsentDetail }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const canEdit = !!user?.roles.some((r) => USER_ADMIN_ROLES.includes(r));
  const canReview = !!user?.roles.includes('safety_committee');
  const isDraft = version.status === 'draft';
  const readOnly = !(isDraft && canEdit);

  const [content, setContent] = useState<ConsentContent>(version.content);
  const [tab, setTab] = useState<'wording' | 'preview'>('wording');
  const [issues, setIssues] = useState<DefinitionIssue[]>(version.issues);
  const [reviewing, setReviewing] = useState<'approve' | 'reject' | null>(null);
  const dirty = JSON.stringify(content) !== JSON.stringify(version.content);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['consent-version', version.id] });
    void queryClient.invalidateQueries({ queryKey: ['consent-versions'] });
  };
  const showIssues = (err: unknown) => {
    if (err instanceof ApiError && err.issues.length > 0) setIssues(err.issues);
  };

  const save = useMutation({
    mutationFn: () => api(`/consent/${version.id}/content`, { method: 'PUT', body: { content } }),
    onSuccess: refresh,
    onError: showIssues,
  });
  const submit = useMutation({
    mutationFn: () => api(`/consent/${version.id}/submit`, { method: 'POST' }),
    onSuccess: refresh,
    onError: showIssues,
  });
  const publish = useMutation({
    mutationFn: () => api(`/consent/${version.id}/publish`, { method: 'POST' }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api<void>(`/consent/${version.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['consent-versions'] });
      navigate('/consent');
    },
  });

  const actionError = save.error ?? submit.error ?? publish.error ?? remove.error;
  const status = STATUS_LABELS[version.status];

  function toggleLanguage(language: Language, on: boolean) {
    const languages = on
      ? LANGUAGES.filter((l) => l === language || content.languages.includes(l))
      : content.languages.filter((l) => l !== language);
    setContent({ ...content, languages });
  }

  return (
    <>
      <Link to="/consent" className="back-link">
        <ArrowLeft size={16} aria-hidden="true" />
        Consent wording
      </Link>

      <div className="page-header">
        <div>
          <h1>Consent wording, version {version.version}</h1>
          <p className="muted version-line">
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
                    `Publish version ${version.version}? Health workers will use it from their next sync, and any earlier published wording is retired.`,
                  )
                ) {
                  publish.mutate();
                }
              }}
            >
              Publish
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
      {version.status === 'submitted' && (
        <div className="alert info">
          {canReview
            ? 'Read every section in each language, then approve it or send it back. You can’t review a version you submitted yourself.'
            : `Submitted by ${version.submittedBy ?? 'an administrator'}. Waiting for the PHC safety team to review it.`}
        </div>
      )}
      {version.status === 'approved' && (
        <div className="alert info">
          Approved by {version.reviewedBy ?? 'the PHC safety team'} on {formatDateTime(version.reviewedAt)}. Publish it to
          make it available on health workers’ phones.
        </div>
      )}
      {version.status === 'published' && (
        <div className="alert info">
          In use since {formatDateTime(version.publishedAt)}. Published wording can’t be changed; start a new version from
          the Consent wording page.
        </div>
      )}
      {version.status === 'retired' && (
        <div className="alert info">
          Replaced on {formatDateTime(version.retiredAt)}. Kept so everyone’s past consent can always be explained.
        </div>
      )}

      <div className="version-layout">
        <div>
          <div className="tabs" role="tablist" aria-label="Consent sections">
            <button type="button" role="tab" aria-selected={tab === 'wording'} className={tab === 'wording' ? 'tab active' : 'tab'} onClick={() => setTab('wording')}>
              Wording
            </button>
            <button type="button" role="tab" aria-selected={tab === 'preview'} className={tab === 'preview' ? 'tab active' : 'tab'} onClick={() => setTab('preview')}>
              Preview
            </button>
          </div>
          <div className="panel tab-panel" role="tabpanel">
            {tab === 'preview' ? (
              <ConsentPreview content={content} />
            ) : (
              <div className="editor-list">
                <fieldset>
                  <legend>Languages</legend>
                  <p className="muted small fieldset-note">
                    English is always included. Every text needs a translation in each added language before submitting.
                  </p>
                  <div className="role-picker">
                    {LANGUAGES.map((language) => (
                      <label key={language} className="role-option">
                        <input
                          type="checkbox"
                          checked={content.languages.includes(language)}
                          disabled={readOnly || language === 'en'}
                          onChange={(e) => toggleLanguage(language, e.target.checked)}
                        />
                        {LANGUAGE_NAMES[language]}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <LocalTextField
                  label="Introduction, read before any choice"
                  value={content.introduction}
                  languages={content.languages}
                  readOnly={readOnly}
                  multiline
                  onChange={(introduction) => setContent({ ...content, introduction })}
                />

                {CONSENT_PURPOSES.map((purpose) => {
                  const section = content.sections[purpose];
                  const info = PURPOSE_INFO[purpose];
                  const update = (patch: Partial<typeof section>) =>
                    setContent({ ...content, sections: { ...content.sections, [purpose]: { ...section, ...patch } } });
                  return (
                    <article key={purpose} className={info.required ? 'editor-item urgent' : 'editor-item'}>
                      <header className="editor-item-header">
                        <h3>
                          {info.label} {info.required && <span className="id-chip">Needed to screen</span>}
                        </h3>
                      </header>
                      <p className="muted small fieldset-note">{info.note}</p>
                      <LocalTextField
                        label="Heading"
                        value={section.title}
                        languages={content.languages}
                        readOnly={readOnly}
                        onChange={(title) => update({ title })}
                      />
                      <LocalTextField
                        label="What is read to the person, ending with the question"
                        value={section.body}
                        languages={content.languages}
                        readOnly={readOnly}
                        multiline
                        onChange={(body) => update({ body })}
                      />
                    </article>
                  );
                })}

                <LocalTextField
                  label="How to change or withdraw choices"
                  value={content.withdrawal}
                  languages={content.languages}
                  readOnly={readOnly}
                  multiline
                  onChange={(withdrawal) => setContent({ ...content, withdrawal })}
                />
              </div>
            )}
          </div>
        </div>

        <aside className="side-column">
          <section className="panel">
            <h2>Checks</h2>
            {dirty && <p className="muted small">You have unsaved changes. Save to re-check them.</p>}
            {issues.length === 0 ? (
              <p className="ok-note">
                <CheckCircle2 size={18} aria-hidden="true" />
                Ready for the PHC safety team.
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
            <h2>About this wording</h2>
            <p className="muted small">
              The starter text is a plain-language draft. The PHC safety team should revise it, add Hausa and Pidgin, and
              approve it before real use. Audio recordings are added in a later step.
            </p>
          </section>
        </aside>
      </div>

      {reviewing && (
        <ReviewDialog
          decision={reviewing}
          endpoint={`/consent/${version.id}/review`}
          approveDescription="An administrator can then publish it to health workers’ phones."
          onClose={() => setReviewing(null)}
          onDone={refresh}
        />
      )}
    </>
  );
}