import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDateTime } from '../lib/format';
import {
  checkOutput,
  fetchDelivery,
  OUTPUT_STATUS_LABELS,
  previewExtract,
  readOutput,
  uploadOutput,
  type Output,
} from '../lib/access';

const MAX_CHARS = 1_000_000;

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rq-card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const OUTPUT_CLASS: Record<Output['status'], string> = {
  pending_check: 'rq-result rq-result-concern',
  released: 'rq-result rq-result-pass',
  rejected: 'rq-result rq-result-fail',
};

/** Delivery for "Analysis run for you" and "Anonymised extract". Counts-only uses the tables preview instead. */
export function AccessDelivery({ grantId, onDone }: { grantId: string; onDone: () => void }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['access-delivery', grantId], queryFn: () => fetchDelivery(grantId) });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['access-delivery', grantId] });
    onDone();
  };

  if (query.isPending) return null;
  if (query.isError) return <div className="rq-alert">{query.error.message}</div>;
  const d = query.data;

  if (d.accessType === 'extract') return <ExtractPreviewCard grantId={grantId} onDone={onDone} />;
  if (d.accessType !== 'secure_environment') return null;

  return (
    <>
      <Card title="Results for the requester">
        <p className="rq-small rq-muted" style={{ marginBottom: 12 }}>
          The data steward runs the requester’s analysis inside OurData+ and uploads only the results. A safety committee
          member who did not upload it must check each result, including that no number describes fewer than 5 people,
          before the requester can download it.
        </p>
        {d.outputs.length === 0 ? (
          <p className="rq-small rq-muted">No results uploaded yet.</p>
        ) : (
          <ul className="rq-checks">
            {d.outputs.map((o) => (
              <OutputRow key={o.id} grantId={grantId} output={o} canCheck={d.you.canCheck && !o.youUploaded} onDone={refresh} />
            ))}
          </ul>
        )}
      </Card>
      {d.you.canUpload && <UploadForm grantId={grantId} onDone={refresh} />}
    </>
  );
}

function OutputRow({ grantId, output: o, canCheck, onDone }: { grantId: string; output: Output; canCheck: boolean; onDone: () => void }) {
  const [content, setContent] = useState<string | null>(null);
  const [decision, setDecision] = useState<'release' | 'reject' | ''>('');
  const [note, setNote] = useState('');
  const read = useMutation({ mutationFn: () => readOutput(grantId, o.id), onSuccess: (r) => setContent(r.content) });
  const check = useMutation({
    mutationFn: () => checkOutput(grantId, o.id, { decision: decision as 'release' | 'reject', note }),
    onSuccess: onDone,
  });

  return (
    <li className="rq-check">
      <div className="rq-check-head">
        <div>
          <h3>{o.fileName}</h3>
          <p className="rq-muted rq-small">{o.description}</p>
        </div>
        <span className={OUTPUT_CLASS[o.status]}>{OUTPUT_STATUS_LABELS[o.status]}</span>
      </div>
      <p className="rq-small rq-muted">
        Uploaded by {o.uploadedByName}, {formatDateTime(o.uploadedAt)} ({Math.ceil(o.size / 1024)} KB).
        {o.checkedByName && o.checkedAt && ` Checked by ${o.checkedByName}, ${formatDateTime(o.checkedAt)}.`}
        {o.checkNote && ` “${o.checkNote}”`}
      </p>

      {content === null ? (
        <div>
          <button type="button" className="rq-btn" disabled={read.isPending} onClick={() => read.mutate()}>
            {read.isPending ? 'Opening…' : 'Read the full result'}
          </button>
        </div>
      ) : (
        <pre className="rq-output">{content}</pre>
      )}
      {read.isError && <div className="rq-alert">{read.error.message}</div>}

      {canCheck && o.status === 'pending_check' && (
        <form
          className="rq-form"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (decision) check.mutate();
          }}
        >
          <div className="rq-pills" role="radiogroup" aria-label="Check result">
            <label className={decision === 'release' ? 'rq-pill selected' : 'rq-pill'}>
              <input type="radio" name={`check-${o.id}`} checked={decision === 'release'} onChange={() => setDecision('release')} />
              Safe to release
            </label>
            <label className={decision === 'reject' ? 'rq-pill selected' : 'rq-pill'}>
              <input type="radio" name={`check-${o.id}`} checked={decision === 'reject'} onChange={() => setDecision('reject')} />
              Reject
            </label>
          </div>
          {decision && (
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={decision === 'reject' ? 'What must change (required)' : 'Note (optional)'}
              maxLength={2000}
            />
          )}
          {check.isError && <div className="rq-alert">{check.error.message}</div>}
          {decision && (
            <div>
              <button type="submit" className={decision === 'reject' ? 'rq-btn danger' : 'rq-btn primary'} disabled={check.isPending}>
                {check.isPending ? 'Saving…' : decision === 'release' ? 'Release to the requester' : 'Reject'}
              </button>
            </div>
          )}
        </form>
      )}
      {o.youUploaded && o.status === 'pending_check' && (
        <p className="rq-small rq-muted">You uploaded this, so another person must check it.</p>
      )}
    </li>
  );
}

function UploadForm({ grantId, onDone }: { grantId: string; onDone: () => void }) {
  const [fileName, setFileName] = useState('');
  const [content, setContent] = useState('');
  const [description, setDescription] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const upload = useMutation({
    mutationFn: () => uploadOutput(grantId, { fileName, description, content }),
    onSuccess: () => {
      setFileName('');
      setContent('');
      setDescription('');
      onDone();
    },
  });

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    setFileError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    if (text.length > MAX_CHARS) {
      setFileError('The file is larger than 1 MB. Upload a smaller summary of the results.');
      return;
    }
    setFileName(file.name);
    setContent(text);
  }

  return (
    <Card title="Upload a result">
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        A .csv, .txt or .md file of results only, never records. It stays hidden from the requester until it is checked.
      </p>
      <form
        className="rq-form"
        onSubmit={(e) => {
          e.preventDefault();
          upload.mutate();
        }}
      >
        <label>
          File
          <input type="file" accept=".csv,.txt,.md,text/csv,text/plain,text/markdown" onChange={(e) => void pick(e)} />
        </label>
        {fileError && <div className="rq-alert">{fileError}</div>}
        <label>
          What it shows
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
        </label>
        {upload.isError && <div className="rq-alert">{upload.error.message}</div>}
        <div>
          <button type="submit" className="rq-btn primary" disabled={upload.isPending || !content}>
            {upload.isPending ? 'Uploading…' : 'Upload for checking'}
          </button>
        </div>
      </form>
    </Card>
  );
}

function ExtractPreviewCard({ grantId, onDone }: { grantId: string; onDone: () => void }) {
  const preview = useMutation({ mutationFn: () => previewExtract(grantId), onSuccess: onDone });
  const p = preview.data;

  return (
    <Card title="What the requester receives">
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        One row per completed questionnaire, only for people who agreed to this use. No names, phone numbers, ID, exact
        ages or dates. Each person gets a new code that exists only in this extract. The requester downloads it from the
        Track page, and must confirm deletion there when they are done. Previewing is logged.
      </p>
      {!p && (
        <button type="button" className="rq-btn" disabled={preview.isPending} onClick={() => preview.mutate()}>
          {preview.isPending ? 'Building…' : 'Preview the extract'}
        </button>
      )}
      {preview.isError && <div className="rq-alert">{preview.error.message}</div>}
      {p && (
        <>
          <p className="rq-small" style={{ marginBottom: 8 }}>
            {p.totalRows} rows for {p.people} people, {p.columns.length} columns. The first 10 rows:
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table className="rq-table rq-table-compact">
              <thead>
                <tr>
                  {p.columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {p.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, j) => (
                      <td key={j}>{v ?? ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}