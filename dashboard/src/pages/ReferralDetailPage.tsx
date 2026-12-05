import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Eye, Lock, Phone } from 'lucide-react';
import { api } from '../api/client';
import { errorMessage } from '../lib/errors';
import { formatDateTime, timeAgo } from '../lib/format';
import {
  LEVEL_LABELS,
  OUTCOME_LABELS,
  OUTCOMES,
  personLine,
  REVEAL_REASON_LABELS,
  REVEAL_REASONS,
  STATUS_LABELS,
  type Contact,
  type Outcome,
  type Referral,
  type ReferralDetail,
  type RevealReason,
} from '../lib/referrals';

export function ReferralDetailPage() {
  const { id = '' } = useParams();
  const query = useQuery({
    queryKey: ['referral', id],
    queryFn: () => api<ReferralDetail>(`/referrals/${id}`),
  });

  if (query.isPending) return <p className="muted">Loading…</p>;
  if (query.isError) return <div className="alert error">{errorMessage(query.error)}</div>;
  return <ReferralView key={id} detail={query.data} />;
}

function useRefreshReferral(id: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['referral', id] });
    void queryClient.invalidateQueries({ queryKey: ['referrals'] });
    void queryClient.invalidateQueries({ queryKey: ['referral-counts'] });
  };
}

function ContactPanel({ referralId }: { referralId: string }) {
  const refresh = useRefreshReferral(referralId);
  const [reason, setReason] = useState<RevealReason>('follow_up_call');
  const [note, setNote] = useState('');
  const [contact, setContact] = useState<Contact | null>(null);

  const reveal = useMutation({
    mutationFn: () =>
      api<{ contact: Contact }>(`/referrals/${referralId}/reveal`, {
        method: 'POST',
        body: { reason, note: note.trim() || undefined },
      }),
    onSuccess: (data) => {
      setContact(data.contact);
      refresh();
    },
  });

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    reveal.mutate();
  }

  if (contact) {
    return (
      <section className="panel contact-panel revealed">
        <h2>Contact details</h2>
        <dl className="detail-list">
          <dt>Name</dt>
          <dd>{contact.fullName}</dd>
          <dt>Phone</dt>
          <dd>
            {contact.phone ? (
              <a href={`tel:${contact.phone}`} className="phone-link">
                <Phone size={16} aria-hidden="true" />
                {contact.phone}
              </a>
            ) : (
              'Not given'
            )}
          </dd>
          <dt>Community</dt>
          <dd>{contact.community || 'Not given'}</dd>
          <dt>Address</dt>
          <dd>{contact.address || 'Not given'}</dd>
          <dt>Date of birth</dt>
          <dd>
            {contact.dateOfBirth}
            {contact.dobEstimated ? ' (estimate)' : ''}
          </dd>
        </dl>
        <p className="muted small">This view was recorded. The details are hidden again when you leave this page.</p>
        <button type="button" className="secondary small" onClick={() => setContact(null)}>
          <Lock size={14} aria-hidden="true" />
          Hide now
        </button>
      </section>
    );
  }

  return (
    <section className="panel contact-panel">
      <h2>Contact details</h2>
      <p className="muted small">
        Hidden to protect the person’s privacy. Choose why you need them; each view is recorded on this referral.
      </p>
      <form onSubmit={handleSubmit}>
        {reveal.isError && <div className="alert error">{errorMessage(reveal.error)}</div>}
        <div className="field">
          <label htmlFor="reveal-reason">Reason</label>
          <select id="reveal-reason" value={reason} onChange={(e) => setReason(e.target.value as RevealReason)}>
            {REVEAL_REASONS.map((r) => (
              <option key={r} value={r}>
                {REVEAL_REASON_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
        {reason === 'other' && (
          <div className="field">
            <label htmlFor="reveal-note">Explain why</label>
            <textarea id="reveal-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} required />
          </div>
        )}
        <button type="submit" className="block" disabled={reveal.isPending}>
          <Eye size={16} aria-hidden="true" />
          {reveal.isPending ? 'Checking…' : 'Show contact details'}
        </button>
      </form>
    </section>
  );
}

function NoteForm({ referral }: { referral: Referral }) {
  const refresh = useRefreshReferral(referral.id);
  const closed = referral.status === 'closed';
  const [note, setNote] = useState('');
  const [action, setAction] = useState<'keep' | 'in_progress' | 'closed'>('keep');
  const [outcome, setOutcome] = useState<Outcome | ''>('');

  const save = useMutation({
    mutationFn: () =>
      api(`/referrals/${referral.id}/notes`, {
        method: 'POST',
        body: {
          note,
          status: action === 'keep' ? undefined : action,
          outcome: action === 'closed' && outcome ? outcome : undefined,
        },
      }),
    onSuccess: () => {
      setNote('');
      setAction('keep');
      setOutcome('');
      refresh();
    },
  });

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    save.mutate();
  }

  const keepLabel = closed
    ? 'Keep it closed'
    : referral.status === 'open'
      ? 'Mark as following up'
      : 'Keep following up';

  return (
    <form className="note-form" onSubmit={handleSubmit}>
      <h3>Add a follow-up note</h3>
      {save.isError && <div className="alert error">{errorMessage(save.error)}</div>}
      <div className="field">
        <label htmlFor="note-text">What happened</label>
        <textarea
          id="note-text"
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="For example: called, booked a review at the PHC for Monday."
          required
          minLength={2}
        />
      </div>
      <fieldset>
        <legend>After this note</legend>
        <div className="role-picker">
          <label className="role-option">
            <input type="radio" name="note-action" checked={action === 'keep'} onChange={() => setAction('keep')} />
            {keepLabel}
          </label>
          {closed ? (
            <label className="role-option">
              <input
                type="radio"
                name="note-action"
                checked={action === 'in_progress'}
                onChange={() => setAction('in_progress')}
              />
              Reopen it
            </label>
          ) : (
            <label className="role-option">
              <input type="radio" name="note-action" checked={action === 'closed'} onChange={() => setAction('closed')} />
              Close the referral
            </label>
          )}
        </div>
      </fieldset>
      {action === 'closed' && (
        <div className="field">
          <label htmlFor="note-outcome">Outcome</label>
          <select id="note-outcome" value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)} required>
            <option value="">Choose an outcome</option>
            {OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {OUTCOME_LABELS[o]}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="modal-actions">
        <button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : action === 'closed' ? 'Save and close' : 'Save note'}
        </button>
      </div>
    </form>
  );
}

function ReferralView({ detail }: { detail: ReferralDetail }) {
  const { referral: r, notes, reveals } = detail;
  const status = STATUS_LABELS[r.status];

  const timeline = [
    ...notes.map((n) => ({ kind: 'note' as const, at: n.createdAt, note: n })),
    ...reveals.map((v) => ({ kind: 'reveal' as const, at: v.at, reveal: v })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  return (
    <>
      <Link to="/referrals" className="back-link">
        <ArrowLeft size={16} aria-hidden="true" />
        All referrals
      </Link>

      <div className="page-header">
        <div>
          <h1>Referral {r.receiptCode ?? r.personCode}</h1>
          <p className="muted version-line">
            <span className={r.level === 'urgent' ? 'status status-urgent' : 'status status-pending'}>
              {LEVEL_LABELS[r.level]}
            </span>
            <span className={`status status-${status.tone}`}>{status.label}</span>
            Raised {timeAgo(r.raisedAt)}
          </p>
        </div>
      </div>

      {r.overdue && (
        <div className="alert error">
          <AlertTriangle size={16} aria-hidden="true" /> Overdue: {r.level === 'urgent' ? 'urgent referrals' : 'referrals'}{' '}
          should be acted on within {r.level === 'urgent' ? '24 hours' : '7 days'}.
        </div>
      )}
      {r.status === 'closed' && r.outcome && (
        <div className="alert info">
          Closed {formatDateTime(r.closedAt)}
          {r.closedBy ? ` by ${r.closedBy}` : ''}: <strong>{OUTCOME_LABELS[r.outcome]}</strong>.
        </div>
      )}

      <div className="version-layout">
        <div className="stack">
          <section className="panel">
            <h2>Why they were referred</h2>
            <ul className="reason-list">
              {r.reasons.map((reason) => (
                <li key={`${reason.toolCode}-${reason.riskId}`} className={reason.level === 'urgent' ? 'urgent' : undefined}>
                  {reason.message.en}
                </li>
              ))}
            </ul>
          </section>

          <section className="panel">
            <h2>Screening results</h2>
            {r.screenings.length === 0 ? (
              <p className="muted">No questionnaire was completed.</p>
            ) : (
              <ul className="score-list">
                {r.screenings.map((s) => (
                  <li key={s.toolCode}>
                    <strong>{s.toolName}</strong>
                    <span>
                      {s.score} of {s.maxScore}
                      {s.bandLabel ? `, ${s.bandLabel.en}` : ''}
                      {s.complete ? '' : ' (stopped early)'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <h2>Follow-up</h2>
            {timeline.length === 0 ? (
              <p className="muted">Nothing recorded yet.</p>
            ) : (
              <ol className="timeline">
                {timeline.map((item, index) =>
                  item.kind === 'note' ? (
                    <li key={`n-${item.note.id}`} className="timeline-note">
                      <div className="timeline-head">
                        <strong>{item.note.author}</strong>
                        <span className="muted small">{formatDateTime(item.note.createdAt)}</span>
                      </div>
                      {item.note.statusFrom !== item.note.statusTo && (
                        <p className="muted small">
                          {STATUS_LABELS[item.note.statusFrom].label} to {STATUS_LABELS[item.note.statusTo].label}
                          {item.note.outcome ? `: ${OUTCOME_LABELS[item.note.outcome]}` : ''}
                        </p>
                      )}
                      <p>{item.note.note}</p>
                    </li>
                  ) : (
                    <li key={`r-${index}`} className="timeline-reveal">
                      <Eye size={14} aria-hidden="true" />
                      <span>
                        {item.reveal.viewer} viewed contact details
                        {item.reveal.reason
                          ? ` (${REVEAL_REASON_LABELS[item.reveal.reason as keyof typeof REVEAL_REASON_LABELS] ?? item.reveal.reason})`
                          : ''}
                        , {formatDateTime(item.reveal.at)}
                      </span>
                    </li>
                  ),
                )}
              </ol>
            )}
            <NoteForm referral={r} />
          </section>
        </div>

        <aside className="side-column">
          <ContactPanel referralId={r.id} />
          <section className="panel">
            <h2>Visit</h2>
            <dl className="detail-list">
              <dt>Person</dt>
              <dd>{personLine(r)}</dd>
              <dt>Receipt code</dt>
              <dd className="code-text">{r.receiptCode ?? '—'}</dd>
              <dt>Person code</dt>
              <dd className="code-text">{r.personCode}</dd>
              <dt>PHC</dt>
              <dd>{r.phcName}</dd>
              <dt>Health worker</dt>
              <dd>{r.workerName}</dd>
              <dt>Visit</dt>
              <dd>{formatDateTime(r.visitAt)}</dd>
            </dl>
          </section>
        </aside>
      </div>
    </>
  );
}