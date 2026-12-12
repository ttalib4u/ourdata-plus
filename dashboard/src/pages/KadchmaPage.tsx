import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileUp } from 'lucide-react';
import { Modal } from '../components/Modal';
import { errorMessage } from '../lib/errors';
import { formatDateTime } from '../lib/format';
import {
  downloadBatchAgain,
  fetchKadchmaPeople,
  fetchKadchmaSummary,
  makeBatch,
  readResultsFile,
  recordResults,
  resultsTemplate,
  saveFile,
  type KadchmaBatch,
  type KadchmaCounts,
  type KadchmaPerson,
  type KadchmaView,
  type ResultOutcome,
  type ResultRow,
} from '../lib/kadchma';
import './requests.css';

type Tab = KadchmaView | 'files';

const TABS: [Tab, string][] = [
  ['sent', 'Waiting for KADCHMA'],
  ['enrolled', 'Enrolled'],
  ['rejected', 'Rejected'],
  ['ready', 'Ready to send'],
  ['missing_id', 'Missing ID number'],
  ['files', 'Files sent'],
];

export function KadchmaPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('sent');
  const [form, setForm] = useState<'make' | 'upload' | null>(null);
  const summary = useQuery({ queryKey: ['kadchma-summary'], queryFn: fetchKadchmaSummary });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['kadchma-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['kadchma-people'] });
  };
  const c = summary.data?.counts;

  return (
    <div className="rq-page">
      <div>
        <h1>KADCHMA enrolment</h1>
        <p className="rq-muted">
          People who agreed at a visit to be enrolled in the state health insurance scheme. Make a file of everyone ready,
          send it to KADCHMA, then record what KADCHMA says for each person. The file holds ID numbers and phone numbers:
          every file made or downloaded is recorded with your reason. Send it only through the channel KADCHMA has agreed,
          and delete your copy once they confirm they have it.
        </p>
      </div>

      {c && <Tiles counts={c} />}
      {summary.isError && <div className="rq-alert">{errorMessage(summary.error)}</div>}

      <div className="rq-panel-actions">
        <button
          type="button"
          className="rq-btn primary"
          disabled={!c || c.ready === 0}
          onClick={() => setForm(form === 'make' ? null : 'make')}
        >
          <Download size={16} aria-hidden="true" />
          Make enrolment file{c ? ` (${c.ready})` : ''}
        </button>
        <button type="button" className="rq-btn" onClick={() => setForm(form === 'upload' ? null : 'upload')}>
          <FileUp size={16} aria-hidden="true" />
          Record KADCHMA’s results
        </button>
      </div>

      {form === 'make' && c && (
        <MakeFileForm
          ready={c.ready}
          onClose={() => setForm(null)}
          onDone={() => {
            refresh();
            setForm(null);
            setTab('sent');
          }}
        />
      )}
      {form === 'upload' && <UploadForm onClose={() => setForm(null)} onDone={refresh} />}

      <div className="rq-tabs" role="tablist">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'rq-tab active' : 'rq-tab'}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'files' ? <FileList batches={summary.data?.batches ?? []} /> : <PeopleList view={tab} onChanged={refresh} />}
    </div>
  );
}

function Tiles({ counts }: { counts: KadchmaCounts }) {
  const tiles: [string, number, string, boolean][] = [
    ['Ready to send', counts.ready, 'Agreed, with an ID number', true],
    ['Waiting for KADCHMA', counts.sent, 'In a file, no answer yet', false],
    ['Enrolled', counts.enrolled, 'With a KADCHMA enrolee ID', false],
    ['Rejected', counts.rejected, 'Sent again after a visit corrects them', false],
    ['Missing ID number', counts.missingId, 'Agreed, but no ID recorded', false],
  ];
  return (
    <div className="bf-tiles">
      {tiles.map(([label, value, note, main]) => (
        <div key={label} className={main ? 'bf-tile bf-tile-main' : 'bf-tile'}>
          <span className="rq-small rq-muted">{label}</span>
          <strong>{value}</strong>
          <span className="rq-small rq-muted">{note}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------- Making the file ---------- */
function MakeFileForm({ ready, onClose, onDone }: { ready: number; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const make = useMutation({
    mutationFn: () => makeBatch(reason.trim()),
    onSuccess: (data) => {
      saveFile(data.fileName, data.csv);
      onDone();
    },
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    make.mutate();
  }

  return (
    <form className="rq-panel rq-form" onSubmit={submit}>
      <p>
        <strong>{ready} {ready === 1 ? 'person' : 'people'}</strong> will go in the file and be marked as sent. People who
        agree later go in the next file.
      </p>
      {make.isError && <div className="rq-alert">{errorMessage(make.error)}</div>}
      <label>
        Reason
        <textarea
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="For example: monthly enrolment file for December, requested by the KADCHMA desk officer"
          required
          minLength={5}
        />
      </label>
      <div className="rq-panel-actions">
        <button type="submit" className="rq-btn primary" disabled={make.isPending || reason.trim().length < 5}>
          <Download size={16} aria-hidden="true" />
          {make.isPending ? 'Making the file…' : 'Make file and download'}
        </button>
        <button type="button" className="rq-btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/* ---------- KADCHMA's answers from a file ---------- */
function UploadForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ResultRow[] | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ResultOutcome[] | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const template = useMutation({ mutationFn: () => fetchKadchmaPeople('sent') });

  const check = useMutation({
    mutationFn: (r: ResultRow[]) => recordResults(r, 'upload', false),
    onSuccess: (data) => setPreview(data.outcomes),
  });
  const apply = useMutation({
    mutationFn: () => recordResults(rows ?? [], 'upload', true),
    onSuccess: (data) => {
      setSaved(data.recorded);
      setPreview(null);
      setRows(null);
      onDone();
    },
  });

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    setPreview(null);
    setSaved(null);
    setReadError(null);
    if (!file) return;
    setFileName(file.name);
    try {
      const read = readResultsFile(await file.text());
      if (read.length === 0) throw new Error('No row in this file has a result filled in yet.');
      setRows(read);
      check.mutate(read);
    } catch (err) {
      setRows(null);
      setReadError(err instanceof Error ? err.message : 'Could not read that file.');
    }
  }

  const good = preview?.filter((o) => o.ok).length ?? 0;
  const bad = preview?.filter((o) => !o.ok).length ?? 0;

  return (
    <section className="rq-panel rq-form">
      <p>
        Upload KADCHMA’s answer as a CSV file with the columns <strong>reference</strong>, <strong>result</strong>{' '}
        (Enrolled or Rejected), <strong>enrolee_id</strong> for people enrolled, and <strong>note</strong> with the reason
        for people rejected. You will see what will change before anything is saved.
      </p>
      <p className="rq-small rq-muted">
        No such file from KADCHMA?{' '}
        <button
          type="button"
          className="kd-link"
          disabled={template.isPending}
          onClick={() =>
            template.mutate(undefined, {
              onSuccess: (people) => saveFile('kadchma-results-sheet.csv', resultsTemplate(people)),
            })
          }
        >
          Download a results sheet
        </button>{' '}
        with one row for each person waiting, for KADCHMA to fill in. It has references only, no names or ID numbers.
      </p>
      {template.isError && <div className="rq-alert">{errorMessage(template.error)}</div>}

      <label>
        KADCHMA’s file
        <input type="file" accept=".csv,text/csv" onChange={(e) => void pick(e)} />
      </label>
      {fileName && rows && <p className="rq-small rq-muted">{fileName}: {rows.length} rows with a result.</p>}
      {readError && <div className="rq-alert">{readError}</div>}
      {check.isError && <div className="rq-alert">{errorMessage(check.error)}</div>}
      {apply.isError && <div className="rq-alert">{errorMessage(apply.error)}</div>}
      {saved !== null && (
        <div className="alert success" role="status">
          Saved {saved} {saved === 1 ? 'result' : 'results'}.
        </div>
      )}

      {preview && (
        <>
          <p>
            <strong>{good}</strong> {good === 1 ? 'row is' : 'rows are'} ready to save
            {bad > 0 && (
              <>
                , <strong className="danger-text">{bad}</strong> {bad === 1 ? 'has a problem and will be skipped' : 'have problems and will be skipped'}
              </>
            )}
            .
          </p>
          <OutcomeTable outcomes={preview} />
        </>
      )}

      <div className="rq-panel-actions">
        {preview && good > 0 && (
          <button type="button" className="rq-btn primary" disabled={apply.isPending} onClick={() => apply.mutate()}>
            {apply.isPending ? 'Saving…' : `Save ${good} ${good === 1 ? 'result' : 'results'}`}
          </button>
        )}
        <button type="button" className="rq-btn" onClick={onClose}>
          {saved !== null ? 'Done' : 'Cancel'}
        </button>
      </div>
    </section>
  );
}

function OutcomeTable({ outcomes }: { outcomes: ResultOutcome[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Reference</th>
            <th>Card code</th>
            <th>What happens</th>
          </tr>
        </thead>
        <tbody>
          {outcomes.map((o, i) => (
            <tr key={`${o.reference}-${i}`}>
              <td className="code-text">{o.reference}</td>
              <td className="code-text">{o.cardCode ?? '—'}</td>
              <td>
                <span className={o.ok ? 'status status-on' : 'status status-urgent'}>{o.ok ? 'Will save' : 'Skipped'}</span>{' '}
                {o.message}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- People ---------- */
const EMPTY: Record<KadchmaView, string> = {
  sent: 'Nobody is waiting for an answer from KADCHMA.',
  enrolled: 'Nobody has been enrolled yet.',
  rejected: 'KADCHMA has not rejected anyone.',
  ready: 'Nobody is waiting to be sent. People appear here after they agree at a visit.',
  missing_id: 'Everyone who agreed has an ID number.',
};

function PeopleList({ view, onChanged }: { view: KadchmaView; onChanged: () => void }) {
  const [marking, setMarking] = useState<KadchmaPerson | null>(null);
  const query = useQuery({ queryKey: ['kadchma-people', view], queryFn: () => fetchKadchmaPeople(view) });

  if (query.isPending) return <p className="rq-muted">Loading…</p>;
  if (query.isError) return <div className="rq-alert">{errorMessage(query.error)}</div>;
  if (query.data.length === 0) return <div className="rq-empty">{EMPTY[view]}</div>;

  const sentViews = view === 'sent' || view === 'enrolled' || view === 'rejected';

  return (
    <section className="panel">
      {view === 'missing_id' && (
        <p className="muted small">
          These people agreed to enrolment, but no ID number was recorded. At their next visit, the health worker can add
          it and they will be ready to send.
        </p>
      )}
      {view === 'rejected' && (
        <p className="muted small">
          When a health worker corrects their details at their next visit, they move back to Ready to send.
        </p>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {sentViews && <th>Reference</th>}
              <th>Card code</th>
              <th>Person</th>
              <th>PHC</th>
              <th>{sentViews ? 'Sent' : 'Agreed'}</th>
              {view !== 'sent' && sentViews && <th>KADCHMA said</th>}
              {sentViews && (
                <th className="right">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {query.data.map((p) => (
              <tr key={p.reference ?? p.cardCode}>
                {sentViews && <td className="code-text">{p.reference}</td>}
                <td className="code-text">{p.cardCode ?? '—'}</td>
                <td>
                  Age {p.age}, {p.sex}
                </td>
                <td>{p.phc}</td>
                <td className="date">{formatDateTime(sentViews ? p.sentAt : p.agreedAt)}</td>
                {view === 'enrolled' && <td>Enrolee ID {p.enroleeId}</td>}
                {view === 'rejected' && <td>{p.note}</td>}
                {sentViews && (
                  <td className="right">
                    <button type="button" className="secondary small" onClick={() => setMarking(p)}>
                      {view === 'sent' ? 'Record result' : 'Change'}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {query.data.length >= 500 && <p className="muted small">Showing the first 500.</p>}
      {marking && (
        <MarkDialog
          person={marking}
          onClose={() => setMarking(null)}
          onDone={() => {
            setMarking(null);
            onChanged();
          }}
        />
      )}
    </section>
  );
}

function MarkDialog({ person, onClose, onDone }: { person: KadchmaPerson; onClose: () => void; onDone: () => void }) {
  const [result, setResult] = useState<'enrolled' | 'rejected'>(person.note && !person.enroleeId ? 'rejected' : 'enrolled');
  const [enroleeId, setEnroleeId] = useState(person.enroleeId ?? '');
  const [note, setNote] = useState(person.note ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      recordResults(
        [{ reference: person.reference!, result, enroleeId: result === 'enrolled' ? enroleeId.trim() : '', note: note.trim() }],
        'hand',
        true,
      ),
    onSuccess: (data) => {
      const o = data.outcomes[0];
      if (o && !o.ok) setProblem(o.message);
      else onDone();
    },
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setProblem(null);
    save.mutate();
  }

  return (
    <Modal title={`KADCHMA result for ${person.reference}`} description={`Card code ${person.cardCode ?? '—'}, ${person.phc}.`} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="segmented" role="group" aria-label="Result" style={{ marginBottom: 16 }}>
          {(
            [
              ['enrolled', 'Enrolled'],
              ['rejected', 'Rejected'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={result === key ? 'segment active' : 'segment'}
              aria-pressed={result === key}
              onClick={() => setResult(key)}
            >
              {label}
            </button>
          ))}
        </div>
        {(problem || save.isError) && <div className="alert error">{problem ?? errorMessage(save.error)}</div>}
        {result === 'enrolled' ? (
          <div className="field">
            <label htmlFor="kd-enrolee">KADCHMA enrolee ID</label>
            <input id="kd-enrolee" value={enroleeId} onChange={(e) => setEnroleeId(e.target.value)} required autoComplete="off" />
          </div>
        ) : (
          <div className="field">
            <label htmlFor="kd-note">Reason KADCHMA gave</label>
            <textarea id="kd-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} required />
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save result'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- Files already sent ---------- */
function FileList({ batches }: { batches: KadchmaBatch[] }) {
  const [again, setAgain] = useState<KadchmaBatch | null>(null);
  if (batches.length === 0) return <div className="rq-empty">No enrolment file has been made yet.</div>;

  return (
    <section className="panel">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>File</th>
              <th>Made</th>
              <th>People</th>
              <th>KADCHMA said</th>
              <th>Reason</th>
              <th className="right">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {batches.map((b) => (
              <tr key={b.id}>
                <td className="code-text">{b.reference}</td>
                <td className="date">
                  {formatDateTime(b.createdAt)}
                  <div className="muted small">by {b.createdBy}</div>
                </td>
                <td>{b.people}</td>
                <td>
                  {b.enrolled} enrolled, {b.rejected} rejected
                  {b.waiting > 0 && <div className="muted small">{b.waiting} waiting</div>}
                </td>
                <td className="reason-cell">{b.reason}</td>
                <td className="right">
                  <button type="button" className="secondary small" onClick={() => setAgain(b)}>
                    Download again
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {again && <DownloadAgainDialog batch={again} onClose={() => setAgain(null)} />}
    </section>
  );
}

function DownloadAgainDialog({ batch, onClose }: { batch: KadchmaBatch; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const download = useMutation({
    mutationFn: () => downloadBatchAgain(batch.id, reason.trim()),
    onSuccess: (data) => {
      saveFile(data.fileName, data.csv);
      onClose();
    },
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    download.mutate();
  }

  return (
    <Modal
      title={`Download ${batch.reference} again`}
      description="The file shows each person’s details as they are now. Your reason is recorded."
      onClose={onClose}
    >
      <form onSubmit={submit}>
        {download.isError && <div className="alert error">{errorMessage(download.error)}</div>}
        <div className="field">
          <label htmlFor="kd-again-reason">Reason</label>
          <textarea
            id="kd-again-reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="For example: KADCHMA asked for the file again"
            required
            minLength={5}
          />
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={download.isPending || reason.trim().length < 5}>
            <Download size={16} aria-hidden="true" />
            {download.isPending ? 'Preparing…' : 'Download'}
          </button>
        </div>
      </form>
    </Modal>
  );
}