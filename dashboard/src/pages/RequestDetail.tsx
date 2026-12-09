import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Check, CircleAlert, Info, X } from 'lucide-react';
import { formatDateTime } from '../lib/format';
import {
  ACCESS_LABELS,
  ANALYSIS_LABELS,
  CHECK_KEYS,
  CHECK_RESULT_LABELS,
  CHECK_RESULTS,
  CHECKS,
  DECISION_LABELS,
  errorText,
  ETHICS_LABELS,
  EVENT_LABELS,
  fetchRequest,
  FIELD_LABELS,
  ORG_TYPE_LABELS,
  PURPOSE_LABELS,
  recordCheck,
  recordDecision,
  runAction,
  STATUS_LABELS,
  STOP_GROUND_LABELS,
  type ActionBody,
  type CheckKey,
  type CheckRecord,
  type CheckResult,
  type CommitteeDecision,
  type Flag,
  type RequestDetail,
  type ReviewAction,
  type StopGround,
} from '../lib/requests';
import './requests.css';

export function RequestDetailPage() {
  const { id = '' } = useParams();
  const [data, setData] = useState<RequestDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const queryClient = useQueryClient();

  const load = useCallback(async () => {
    try {
      setData(await fetchRequest(id));
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['request-counts'] });
      void queryClient.invalidateQueries({ queryKey: ['council-counts'] });
    } catch (err) {
      setError(errorText(err));
    }
  }, [id, queryClient]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data) {
    return (
      <div className="rq-page">
        <Link to="/requests" className="rq-back">
          <ArrowLeft size={16} aria-hidden="true" /> All requests
        </Link>
        {error ? <div className="rq-alert">{error}</div> : <p className="rq-muted">Loading…</p>}
      </div>
    );
  }

  const r = data.request;

  return (
    <div className="rq-page">
      <Link to="/requests" className="rq-back">
        <ArrowLeft size={16} aria-hidden="true" /> All requests
      </Link>

      <header className="rq-head">
        <div>
          <p className="rq-ref">{r.reference}</p>
          <h1>{r.title}</h1>
          <p className="rq-muted">
            {r.orgName} ({ORG_TYPE_LABELS[r.orgType] ?? r.orgType}), submitted {formatDateTime(r.submittedAt)}
          </p>
        </div>
        <span className={`rq-status rq-status-${r.status}`}>{STATUS_LABELS[r.status]}</span>
      </header>

      {error && <div className="rq-alert">{error}</div>}

      <ActionsPanel data={data} onDone={load} />

      <div className="rq-grid">
        <div className="rq-main">
          <Section title="Summary">
            <p>{r.summary}</p>
            <p className="rq-muted rq-small">
              {PURPOSE_LABELS[r.purpose] ?? r.purpose}
              {r.commercial ? ', commercial' : ', not commercial'}
            </p>
          </Section>

          <Section title="Full description">
            <p className="rq-pre">{r.description}</p>
          </Section>

          <Section title="Data asked for">
            <dl className="rq-dl">
              <dt>Access</dt>
              <dd>{ACCESS_LABELS[r.accessType] ?? r.accessType}</dd>
              {r.data.analyses && r.data.analyses.length > 0 && (
                <>
                  <dt>Analyses</dt>
                  <dd>{r.data.analyses.map((a) => ANALYSIS_LABELS[a] ?? a).join(', ')}</dd>
                </>
              )}
              <dt>Questionnaires</dt>
              <dd>{r.data.tools.join(', ')}</dd>
              <dt>Kinds of data</dt>
              <dd>{r.data.fields.map((f) => FIELD_LABELS[f] ?? f).join(', ')}</dd>
              <dt>PHCs</dt>
              <dd>{r.phcNames.length > 0 ? r.phcNames.join(', ') : 'All PHCs'}</dd>
              <dt>Period</dt>
              <dd>
                {r.data.periodFrom} to {r.data.periodTo}
              </dd>
              <dt>Access for</dt>
              <dd>{r.durationMonths} months</dd>
            </dl>
          </Section>

          <Section title="Ethics and law">
            <dl className="rq-dl">
              <dt>Ethics</dt>
              <dd>{ETHICS_LABELS[r.ethics.status] ?? r.ethics.status}</dd>
              {r.ethics.committee && (
                <>
                  <dt>Committee</dt>
                  <dd>{r.ethics.committee}</dd>
                </>
              )}
              {r.ethics.reference && (
                <>
                  <dt>Reference</dt>
                  <dd>{r.ethics.reference}</dd>
                </>
              )}
              {r.ethics.expiresOn && (
                <>
                  <dt>Valid until</dt>
                  <dd>{r.ethics.expiresOn}</dd>
                </>
              )}
              <dt>Leaves Nigeria</dt>
              <dd>{r.crossBorder.leavesNigeria ? `Yes, to ${r.crossBorder.destination}` : 'No'}</dd>
              {r.crossBorder.leavesNigeria && (
                <>
                  <dt>Safeguards</dt>
                  <dd className="rq-pre">{r.crossBorder.safeguards}</dd>
                </>
              )}
            </dl>
          </Section>

          <Section title="Benefits to the community">
            <p className="rq-pre">{r.benefits}</p>
            {r.feeNaira !== null && <p>Access fee offered: ₦{r.feeNaira.toLocaleString('en-NG')}</p>}
          </Section>

          <Section title="Contact">
            <dl className="rq-dl">
              <dt>Name</dt>
              <dd>{r.contactName}</dd>
              <dt>Email</dt>
              <dd>
                <a href={`mailto:${r.contactEmail}`}>{r.contactEmail}</a>
              </dd>
              {r.contactPhone && (
                <>
                  <dt>Phone</dt>
                  <dd>{r.contactPhone}</dd>
                </>
              )}
              <dt>Country</dt>
              <dd>{r.country}</dd>
            </dl>
          </Section>

          <Section title="Safety checklist">
            <p className="rq-muted rq-small" style={{ marginBottom: 12 }}>
              {data.canRecordChecks
                ? 'Record each check. A concern goes to the council with your note. A failed check means the request should be stopped.'
                : r.status === 'submitted'
                  ? 'Checks can be recorded once the review has started.'
                  : 'Only the safety committee records checks.'}
            </p>
            <ul className="rq-checks">
              {CHECK_KEYS.map((key) => (
                <CheckRow
                  key={key}
                  requestId={r.id}
                  checkKey={key}
                  flags={data.flags.filter((f) => f.check === key)}
                  latest={data.checks[key]}
                  canRecord={data.canRecordChecks}
                  onSaved={load}
                />
              ))}
            </ul>
          </Section>
        </div>

        <aside className="rq-side">
          <ConsentMatchCard data={data} />
          <Timeline data={data} onDone={load} />
        </aside>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rq-card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function FlagList({ flags }: { flags: Flag[] }) {
  if (flags.length === 0) return null;
  return (
    <ul className="rq-flags">
      {flags.map((f, i) => (
        <li key={i} className={`rq-flag rq-flag-${f.level}`}>
          {f.level === 'problem' ? (
            <CircleAlert size={16} aria-label="Problem" />
          ) : f.level === 'attention' ? (
            <AlertTriangle size={16} aria-label="Needs attention" />
          ) : (
            <Info size={16} aria-label="Information" />
          )}
          <span>{f.message}</span>
        </li>
      ))}
    </ul>
  );
}

interface CheckRowProps {
  requestId: string;
  checkKey: CheckKey;
  flags: Flag[];
  latest?: CheckRecord;
  canRecord: boolean;
  onSaved: () => Promise<void>;
}

function CheckRow({ requestId, checkKey, flags, latest, canRecord, onSaved }: CheckRowProps) {
  const [result, setResult] = useState<CheckResult | ''>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!result) return;
    setBusy(true);
    setError(null);
    try {
      await recordCheck(requestId, { key: checkKey, result, note });
      setResult('');
      setNote('');
      await onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rq-check">
      <div className="rq-check-head">
        <div>
          <h3>{CHECKS[checkKey].title}</h3>
          <p className="rq-muted rq-small">{CHECKS[checkKey].question}</p>
        </div>
        <span className={latest ? `rq-result rq-result-${latest.result}` : 'rq-result'}>
          {latest ? CHECK_RESULT_LABELS[latest.result] : 'Not checked'}
        </span>
      </div>

      <FlagList flags={flags} />

      {latest && (
        <p className="rq-muted rq-small">
          {latest.note ? `“${latest.note}” ` : ''}
          Recorded by {latest.reviewerName}, {formatDateTime(latest.at)}
        </p>
      )}

      {canRecord && (
        <form className="rq-form" onSubmit={save}>
          <div className="rq-pills" role="radiogroup" aria-label={`Result for ${CHECKS[checkKey].title}`}>
            {CHECK_RESULTS.map((option) => (
              <label key={option} className={result === option ? 'rq-pill selected' : 'rq-pill'}>
                <input type="radio" name={`${checkKey}-result`} checked={result === option} onChange={() => setResult(option)} />
                {CHECK_RESULT_LABELS[option]}
              </label>
            ))}
          </div>
          {result && (
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={result === 'pass' ? 'Note (optional)' : 'Explain, in a few words (required)'}
              maxLength={2000}
            />
          )}
          {error && <div className="rq-alert">{error}</div>}
          {result && (
            <div>
              <button type="submit" className="rq-btn primary" disabled={busy}>
                {busy ? 'Saving…' : latest ? 'Update check' : 'Save check'}
              </button>
            </div>
          )}
        </form>
      )}
    </li>
  );
}

const STATUS_HELP: Record<string, string> = {
  submitted: 'New request. Start the review to record checks.',
  needs_info: 'Waiting for the requester to reply on the Track page. You can resume without a reply.',
  under_review: 'The safety committee is checking this request. It moves on when enough members agree.',
  with_council: 'With the community council for a vote.',
  approved: 'Approved by the council.',
  declined: 'Declined.',
  withdrawn: 'Withdrawn.',
  closed: 'Closed.',
};

function ActionsPanel({ data, onDone }: { data: RequestDetail; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState<'ask_info' | 'withdraw' | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const r = data.request;
  const has = (a: ReviewAction) => data.actions.includes(a);

  async function run(body: ActionBody) {
    setBusy(true);
    setError(null);
    try {
      await runAction(r.id, body);
      setOpen(null);
      setText('');
      await onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (open === 'ask_info') void run({ action: 'ask_info', message: text });
    if (open === 'withdraw') void run({ action: 'withdraw', note: text });
  }

  return (
    <section className="rq-panel">
      <p>{STATUS_HELP[r.status]}</p>

      {!open && (has('start_review') || has('resume') || has('ask_info') || has('withdraw')) && (
        <div className="rq-panel-actions">
          {has('start_review') && (
            <button type="button" className="rq-btn primary" disabled={busy} onClick={() => void run({ action: 'start_review' })}>
              Start review
            </button>
          )}
          {has('resume') && (
            <button type="button" className="rq-btn primary" disabled={busy} onClick={() => void run({ action: 'resume' })}>
              Resume review
            </button>
          )}
          {has('ask_info') && (
            <button type="button" className="rq-btn" onClick={() => setOpen('ask_info')}>
              Ask the requester for more information
            </button>
          )}
          {has('withdraw') && (
            <button type="button" className="rq-btn" onClick={() => setOpen('withdraw')}>
              Mark as withdrawn
            </button>
          )}
        </div>
      )}

      {open && (
        <form className="rq-form" onSubmit={submit}>
          <label>
            {open === 'ask_info'
              ? 'Message to the requester (they see this on the Track page)'
              : 'Why was it withdrawn? (internal)'}
            <textarea rows={open === 'ask_info' ? 4 : 2} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} />
          </label>
          <div className="rq-panel-actions">
            <button type="submit" className="rq-btn primary" disabled={busy}>
              {busy ? 'Saving…' : open === 'ask_info' ? 'Send message' : 'Mark as withdrawn'}
            </button>
            <button type="button" className="rq-btn" onClick={() => setOpen(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && <div className="rq-alert">{error}</div>}

      {(r.status === 'under_review' || data.committee.members.some((m) => m.decision)) && (
        <CommitteePanel data={data} onDone={onDone} />
      )}
    </section>
  );
}

function CommitteePanel({ data, onDone }: { data: RequestDetail; onDone: () => Promise<void> }) {
  const [choice, setChoice] = useState<CommitteeDecision | ''>('');
  const [reason, setReason] = useState('');
  const [ground, setGround] = useState<StopGround | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const c = data.committee;
  const me = c.members.find((m) => m.isYou);
  const checksDone = CHECK_KEYS.every((k) => data.checks[k]);
  const noFails = !CHECK_KEYS.some((k) => data.checks[k]?.result === 'fail');
  const enoughPeople = data.consentMatch.eligible >= data.minPeople;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!choice) return;
    setBusy(true);
    setError(null);
    try {
      if (choice === 'stop') {
        if (!ground) throw new Error('Choose the ground for stopping');
        await recordDecision(data.request.id, { decision: 'stop', ground, reason });
      } else {
        await recordDecision(data.request.id, { decision: choice, reason });
      }
      setChoice('');
      setReason('');
      setGround('');
      await onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rq-committee">
      <h2>Committee decision</h2>
      <p className="rq-small rq-muted">
        {c.result === 'no_members'
          ? 'Every committee member has stepped back. Add another safety committee member to decide this request.'
          : `${c.needed} of ${c.eligible} members must agree to clear or to stop this request. Members with a conflict of interest step back.`}
      </p>
      <ul className="rq-members">
        {c.members.map((m) => (
          <li key={m.id}>
            <span>
              <strong>{m.name}</strong>
              {m.isYou && <span className="rq-muted"> (you)</span>}
            </span>
            <span className={m.decision ? `rq-result rq-decision-${m.decision}` : 'rq-result'}>
              {m.decision ? DECISION_LABELS[m.decision] : 'Not decided'}
            </span>
            {m.reason && (
              <span className="rq-small rq-muted rq-member-reason">
                {m.ground ? `${STOP_GROUND_LABELS[m.ground]}: ` : ''}
                {m.reason}
              </span>
            )}
          </li>
        ))}
      </ul>

      {data.canDecide && me && (
        <form className="rq-form" onSubmit={submit}>
          <div className="rq-pills" role="radiogroup" aria-label="Your decision">
            {(['clear', 'stop', 'recuse'] as CommitteeDecision[]).map((d) => (
              <label key={d} className={choice === d ? 'rq-pill selected' : 'rq-pill'}>
                <input type="radio" name="committee-decision" checked={choice === d} onChange={() => setChoice(d)} />
                {d === 'recuse' ? 'Step back (conflict of interest)' : DECISION_LABELS[d]}
              </label>
            ))}
          </div>

          {choice === 'clear' && (
            <>
              <ul className="rq-ready">
                <ReadyItem ok={checksDone}>Every check recorded</ReadyItem>
                <ReadyItem ok={noFails}>No failed checks</ReadyItem>
                <ReadyItem ok={enoughPeople}>
                  At least {data.minPeople} people agreed ({data.consentMatch.eligible} now)
                </ReadyItem>
              </ul>
              {!(checksDone && noFails && enoughPeople) && (
                <p className="rq-alert">
                  {!checksDone
                    ? `You can clear this request once all six checks in the Safety checklist below are recorded (${CHECK_KEYS.filter((k) => data.checks[k]).length} of 6 done).`
                    : !noFails
                      ? 'A check has failed, so this request cannot be cleared. Stop it instead, or change the check if it was recorded by mistake.'
                      : `Only ${data.consentMatch.eligible} people agreed to this use, so nothing can be shared. Stop the request, or ask the requester to widen the period or PHCs.`}
                </p>
              )}
            </>
          )}

          {choice === 'stop' && (
            <label>
              Ground
              <select value={ground} onChange={(e) => setGround(e.target.value as StopGround)}>
                <option value="">Choose one</option>
                {(Object.keys(STOP_GROUND_LABELS) as StopGround[]).map((g) => (
                  <option key={g} value={g}>
                    {STOP_GROUND_LABELS[g]}
                  </option>
                ))}
              </select>
            </label>
          )}

          {choice && (
            <label>
              {choice === 'clear'
                ? 'Note for the council (optional)'
                : choice === 'stop'
                  ? 'Reason (the requester sees this if the request is stopped)'
                  : 'Why you are stepping back'}
              <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} />
            </label>
          )}

          {error && <div className="rq-alert">{error}</div>}

          {choice && (
            <div>
              <button
                type="submit"
                className={choice === 'stop' ? 'rq-btn danger' : 'rq-btn primary'}
                disabled={busy || (choice === 'clear' && !(checksDone && noFails && enoughPeople))}
              >
                {busy ? 'Saving…' : me.decision ? 'Change my decision' : 'Record my decision'}
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}

function ReadyItem({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li>
      {ok ? <Check size={16} className="ok" aria-label="Done" /> : <X size={16} className="no" aria-label="Not yet" />}
      <span>{children}</span>
    </li>
  );
}

function ConsentMatchCard({ data }: { data: RequestDetail }) {
  const m = data.consentMatch;
  const low = m.eligible < data.minPeople;
  return (
    <section className="rq-card">
      <h2>Consent match</h2>
      <p className={low ? 'rq-big low' : 'rq-big'}>{m.eligible}</p>
      <p className="rq-muted rq-small">
        of {m.screened} people screened in scope currently allow {PURPOSE_LABELS[data.request.purpose]?.toLowerCase() ?? 'this use'}.
        {low && ` Below ${data.minPeople}, nothing can be shared.`}
      </p>
      {m.byPhc.length > 0 && (
        <table className="rq-table">
          <thead>
            <tr>
              <th>PHC</th>
              <th>Screened</th>
              <th>Agreed</th>
            </tr>
          </thead>
          <tbody>
            {m.byPhc.map((p) => (
              <tr key={p.phcId}>
                <td>{p.name}</td>
                <td>{p.screened}</td>
                <td>{p.eligible}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="rq-muted rq-small" style={{ marginTop: 10 }}>
        Counted live from each person’s current choice. If someone changes their mind, this number changes.
      </p>
    </section>
  );
}

function Timeline({ data, onDone }: { data: RequestDetail; onDone: () => Promise<void> }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addNote(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await runAction(data.request.id, { action: 'note', note });
      setNote('');
      await onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rq-card">
      <h2>History</h2>
      <ol className="rq-timeline">
        {data.events.map((e) => (
          <li key={e.id}>
            <strong>{EVENT_LABELS[e.event] ?? e.event}</strong>
            <span className="rq-muted rq-small">
              {formatDateTime(e.at)}
              {e.actorName ? `, ${e.actorName}` : ''}
            </span>
            {e.publicMessage && (
              <p className="rq-small">
                <span className="rq-tag">Requester sees</span>
                {e.publicMessage}
              </p>
            )}
            {e.internalNote && (
              <p className="rq-small">
                <span className="rq-tag internal">Internal</span>
                {e.internalNote}
              </p>
            )}
          </li>
        ))}
      </ol>

      {data.actions.includes('note') && (
        <form className="rq-form" onSubmit={addNote} style={{ marginTop: 16 }}>
          <label>
            Add an internal note
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          </label>
          {error && <div className="rq-alert">{error}</div>}
          <div>
            <button type="submit" className="rq-btn" disabled={busy || note.trim().length < 2}>
              {busy ? 'Saving…' : 'Add note'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}