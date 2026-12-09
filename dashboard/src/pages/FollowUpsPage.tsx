import { useState, type FormEvent } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Phone } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { Modal } from '../components/Modal';
import { errorMessage } from '../lib/errors';
import { formatDateTime } from '../lib/format';
import {
  closeFollowUp,
  fetchFollowUpCounts,
  fetchFollowUps,
  formatDay,
  REASON_LABELS,
  rescheduleFollowUp,
  revealFollowUpContact,
  STATUS_LABELS,
  type FollowUp,
  type FollowUpContact,
  type FollowUpView,
} from '../lib/followUps';
import { REVEAL_REASON_LABELS, REVEAL_REASONS, type RevealReason } from '../lib/referrals';

interface Phc {
  id: string;
  name: string;
  lga: string;
}

const VIEW_LABELS: Record<FollowUpView, string> = {
  due: 'Due and overdue',
  upcoming: 'Coming up',
  closed: 'Closed',
};

function personLine(f: FollowUp): string {
  const sex = f.sex === 'female' ? 'female' : f.sex === 'male' ? 'male' : '';
  return [`Age ${f.ageYears}`, sex].filter(Boolean).join(', ');
}

function resultsLine(f: FollowUp): string {
  return f.results
    .map((r) => `${r.toolName} ${r.score}/${r.maxScore}${r.bandLabel ? ` (${r.bandLabel.en})` : ''}`)
    .join(', ');
}

export function FollowUpsPage() {
  const { user } = useAuth();
  const isSupervisor = !!user?.roles.includes('clinical_supervisor');
  const [view, setView] = useState<FollowUpView>('due');
  const [phcId, setPhcId] = useState('');
  const [managing, setManaging] = useState<FollowUp | null>(null);

  const counts = useQuery({ queryKey: ['follow-up-counts'], queryFn: fetchFollowUpCounts });
  const phcs = useQuery({
    queryKey: ['phcs'],
    queryFn: () => api<{ phcs: Phc[] }>('/locations/phcs'),
    enabled: isSupervisor,
  });
  const query = useQuery({
    queryKey: ['follow-ups', view, phcId],
    queryFn: () => fetchFollowUps(view, phcId),
    placeholderData: keepPreviousData,
  });

  const c = counts.data;
  const followUps = query.data?.followUps ?? [];

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Follow-ups</h1>
          <p className="muted">
            Return visits booked by health workers. When the person comes back, the visit closes the follow-up by itself.
          </p>
        </div>
      </div>

      {c && (
        <p className="summary-line">
          {c.dueToday} due today, {c.next7Days} in the next 7 days.
          {c.overdue > 0 && <strong className="danger-text"> {c.overdue} overdue.</strong>}
        </p>
      )}

      <section className="panel filter-panel">
        <div className="filter-bar">
          <div className="field">
            <span className="field-label" id="follow-up-view-label">
              Show
            </span>
            <div className="segmented" role="group" aria-labelledby="follow-up-view-label">
              {(Object.keys(VIEW_LABELS) as FollowUpView[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  className={view === v ? 'segment active' : 'segment'}
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                >
                  {VIEW_LABELS[v]}
                </button>
              ))}
            </div>
          </div>
          {isSupervisor && (
            <div className="field">
              <label htmlFor="follow-up-phc">PHC</label>
              <select id="follow-up-phc" value={phcId} onChange={(e) => setPhcId(e.target.value)}>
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
        {query.data && followUps.length === 0 && (
          <p className="muted empty-note">
            {view === 'due'
              ? 'Nobody is due back today, and nothing is overdue.'
              : view === 'upcoming'
                ? 'No follow-ups are booked yet.'
                : 'No follow-ups closed in the last 90 days.'}
          </p>
        )}
        {followUps.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{view === 'closed' ? 'Was due' : 'Due'}</th>
                  <th>Person</th>
                  <th>Why</th>
                  <th>PHC and booked by</th>
                  <th>Status</th>
                  <th className="right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {followUps.map((f) => (
                  <tr key={f.id} className={f.daysLate > 0 ? 'overdue-row' : undefined}>
                    <td className="date">
                      {formatDay(f.dueOn)}
                      {f.daysLate > 0 && (
                        <span className="overdue-tag">
                          {f.daysLate} {f.daysLate === 1 ? 'day' : 'days'} late
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="person-text">
                        <strong className="code-text">{f.receiptCode ?? f.personCode}</strong>
                        <span>{personLine(f)}</span>
                      </div>
                    </td>
                    <td className="reason-cell">
                      <div className="person-text">
                        <strong>{REASON_LABELS[f.reason]}</strong>
                        <span>{resultsLine(f) || 'No results recorded'}</span>
                        {f.note && <span>Note: {f.note}</span>}
                      </div>
                    </td>
                    <td>
                      <div className="person-text">
                        <strong>{f.phcName}</strong>
                        <span>
                          {f.bookedBy}, visit {formatDateTime(f.fromVisitAt)}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="person-text">
                        <span className={`status status-${STATUS_LABELS[f.status].tone}`}>{STATUS_LABELS[f.status].label}</span>
                        {f.status === 'done' && f.doneVisitAt && <span>Visited {formatDateTime(f.doneVisitAt)}</span>}
                        {f.closeNote && <span>{f.closeNote}</span>}
                        {f.closedBy && f.status !== 'done' && <span>By {f.closedBy}</span>}
                      </div>
                    </td>
                    <td className="right">
                      {f.status === 'scheduled' && (
                        <button type="button" className="secondary small" onClick={() => setManaging(f)}>
                          Manage
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {managing && <ManageDialog followUp={managing} today={query.data?.today ?? ''} onClose={() => setManaging(null)} />}
    </>
  );
}

type Tab = 'contact' | 'move' | 'close';

function ManageDialog({ followUp: f, today, onClose }: { followUp: FollowUp; today: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('contact');
  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ['follow-ups'] });
    void queryClient.invalidateQueries({ queryKey: ['follow-up-counts'] });
    onClose();
  };

  return (
    <Modal
      title={`Follow-up for ${f.receiptCode ?? f.personCode}`}
      description={`Due ${formatDay(f.dueOn)}. ${REASON_LABELS[f.reason]}.`}
      onClose={onClose}
    >
      <div className="segmented" role="group" aria-label="What to do" style={{ marginBottom: 16 }}>
        {(
          [
            ['contact', 'Contact them'],
            ['move', 'Move the date'],
            ['close', 'Close it'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={tab === key ? 'segment active' : 'segment'}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'contact' && <ContactForm id={f.id} onClose={onClose} />}
      {tab === 'move' && <MoveForm id={f.id} today={today} onClose={onClose} onDone={done} />}
      {tab === 'close' && <CloseForm id={f.id} onClose={onClose} onDone={done} />}
    </Modal>
  );
}

function ContactForm({ id, onClose }: { id: string; onClose: () => void }) {
  const [reason, setReason] = useState<RevealReason>('follow_up_call');
  const [note, setNote] = useState('');
  const [contact, setContact] = useState<FollowUpContact | null>(null);
  const reveal = useMutation({
    mutationFn: () => revealFollowUpContact(id, { reason, note: note.trim() || undefined }),
    onSuccess: (data) => setContact(data.contact),
  });

  if (contact) {
    return (
      <>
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
        </dl>
        <p className="muted small">This view was recorded. The details are hidden again when you close this window.</p>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Done
          </button>
        </div>
      </>
    );
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    reveal.mutate();
  }

  return (
    <form onSubmit={submit}>
      <p className="muted small">Contact details are hidden to protect the person’s privacy. Each view is recorded.</p>
      {reveal.isError && <div className="alert error">{errorMessage(reveal.error)}</div>}
      <div className="field">
        <label htmlFor="fu-reveal-reason">Reason</label>
        <select id="fu-reveal-reason" value={reason} onChange={(e) => setReason(e.target.value as RevealReason)}>
          {REVEAL_REASONS.map((r) => (
            <option key={r} value={r}>
              {REVEAL_REASON_LABELS[r]}
            </option>
          ))}
        </select>
      </div>
      {reason === 'other' && (
        <div className="field">
          <label htmlFor="fu-reveal-note">Explain why</label>
          <textarea id="fu-reveal-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} required />
        </div>
      )}
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" disabled={reveal.isPending}>
          <Eye size={16} aria-hidden="true" />
          {reveal.isPending ? 'Checking…' : 'Show contact details'}
        </button>
      </div>
    </form>
  );
}

function MoveForm({ id, today, onClose, onDone }: { id: string; today: string; onClose: () => void; onDone: () => void }) {
  const [dueOn, setDueOn] = useState('');
  const [note, setNote] = useState('');
  const move = useMutation({ mutationFn: () => rescheduleFollowUp(id, { dueOn, note }), onSuccess: onDone });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        move.mutate();
      }}
    >
      {move.isError && <div className="alert error">{errorMessage(move.error)}</div>}
      <div className="field">
        <label htmlFor="fu-due">New date</label>
        <input id="fu-due" type="date" min={today || undefined} value={dueOn} onChange={(e) => setDueOn(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="fu-move-note">Why it’s moving</label>
        <textarea
          id="fu-move-note"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="For example: they asked to come on market day"
          required
        />
      </div>
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" disabled={move.isPending}>
          {move.isPending ? 'Saving…' : 'Move follow-up'}
        </button>
      </div>
    </form>
  );
}

function CloseForm({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [status, setStatus] = useState<'missed' | 'cancelled'>('missed');
  const [note, setNote] = useState('');
  const close = useMutation({ mutationFn: () => closeFollowUp(id, { status, note }), onSuccess: onDone });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        close.mutate();
      }}
    >
      <p className="muted small">
        A missed follow-up stays on the health workers’ phones for 60 days, so if the person comes back their visit still
        joins their record. Choose “No longer needed” to remove it from the phones.
      </p>
      {close.isError && <div className="alert error">{errorMessage(close.error)}</div>}
      <div className="field">
        <span className="field-label" id="fu-close-label">
          What happened
        </span>
        <div className="segmented" role="group" aria-labelledby="fu-close-label">
          <button
            type="button"
            className={status === 'missed' ? 'segment active' : 'segment'}
            aria-pressed={status === 'missed'}
            onClick={() => setStatus('missed')}
          >
            They missed it
          </button>
          <button
            type="button"
            className={status === 'cancelled' ? 'segment active' : 'segment'}
            aria-pressed={status === 'cancelled'}
            onClick={() => setStatus('cancelled')}
          >
            No longer needed
          </button>
        </div>
      </div>
      <div className="field">
        <label htmlFor="fu-close-note">Note</label>
        <textarea
          id="fu-close-note"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={status === 'missed' ? 'For example: called twice, no answer' : 'For example: moved away'}
          required
        />
      </div>
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={status === 'missed' ? 'danger' : undefined} disabled={close.isPending}>
          {close.isPending ? 'Saving…' : 'Close follow-up'}
        </button>
      </div>
    </form>
  );
}