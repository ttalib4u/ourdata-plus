import { useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';

export interface AccessInfo {
  status: 'awaiting_agreement' | 'awaiting_payment' | 'active' | 'expired' | 'revoked' | 'closed';
  feeNaira: number;
  paid: boolean;
  accessType: string;
  conditions: string | null;
  startsAt: string | null;
  endsAt: string | null;
  endedReason: string | null;
  canDownloadTables: boolean;
}

interface Creds {
  reference: string;
  trackingKey: string;
}

/*interface Output {
  id: string;
  fileName: string;
  description: string;
  releasedAt: string;
}*/

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(new Date(iso));
}

/** Posts the private key and saves the file the server sends back. */
async function downloadFile(path: string, body: object, fallbackName: string) {
  const res = await fetch(`/api/public${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message ?? 'The download failed. Try again.');
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** The requester's approved access: its state, conditions, and how they receive the data. */
export function AccessPanel({ access, creds, onChanged }: { access: AccessInfo; creds: Creds; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = access.status === 'active';
  const ref = creds.reference.toUpperCase();

  async function run(key: string, task: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="access-panel">
      <h3>Your access</h3>
      {access.status === 'awaiting_agreement' && (
        <p>
          Approved. Access opens once your data sharing agreement is signed
          {access.feeNaira > 0 && !access.paid
            ? ` and the fee of ₦${access.feeNaira.toLocaleString('en-NG')} set by the community council is paid`
            : ''}
          . The OurData+ team will contact you{access.feeNaira > 0 && !access.paid ? ' with payment details' : ''}.
          {access.paid ? ' Your payment is received.' : ''}
        </p>
      )}
      {access.status === 'awaiting_payment' && (
        <p>
          Your agreement is recorded. Access opens once the fee of{' '}
          <strong>₦{access.feeNaira.toLocaleString('en-NG')}</strong> is received. Quote your reference {ref} when you pay.
        </p>
      )}
      {active && access.endsAt && (
        <p>
          Open until <strong>{formatDate(access.endsAt)}</strong>. Every download is logged and the number of releases is
          public.
        </p>
      )}
      {access.status === 'expired' && access.endsAt && <p>Your access ended on {formatDate(access.endsAt)}.</p>}
      {access.status === 'revoked' && <p>Your access was revoked. {access.endedReason}</p>}
      {access.status === 'closed' && <p>Your access is closed. {access.endedReason}</p>}

      {access.conditions && (
        <p>
          <strong>Conditions you agreed to:</strong> {access.conditions}
        </p>
      )}

      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}

      {access.canDownloadTables && (
        <>
          <p className="hint">
            Counts for the people who agreed to your kind of use, broken down by the data you were approved for. Any
            count under 5 is shown as “&lt;5”.
          </p>
          <div>
            <button
              type="button"
              className="button primary"
              disabled={busy !== null}
              onClick={() => void run('tables', () => downloadFile('/requests/data', creds, `${ref}-counts.csv`))}
            >
              <Download size={18} aria-hidden="true" />
              {busy === 'tables' ? 'Preparing…' : 'Download your tables (CSV)'}
            </button>
          </div>
        </>
      )}

      {access.accessType === 'statistics' && active && (
        <>
          <p className="hint">
            The system runs your approved analyses each time you download, using everyone’s current consent choices. Any
            figure about fewer than 5 people is hidden.
          </p>
          <div>
            <button
              type="button"
              className="button primary"
              disabled={busy !== null}
              onClick={() => void run('statistics', () => downloadFile('/requests/statistics', creds, `${ref}-statistics.csv`))}
            >
              <Download size={18} aria-hidden="true" />
              {busy === 'statistics' ? 'Running…' : 'Download your statistics (CSV)'}
            </button>
          </div>
        </>
      )}

      {access.accessType === 'synthetic' && active && (
        <>
          <p className="hint">
            Made-up records with the same overall patterns as the real ones. Nobody in them is a real person, so use them
            to build and test, not to draw conclusions.
          </p>
          <div>
            <button
              type="button"
              className="button primary"
              disabled={busy !== null}
              onClick={() => void run('synthetic', () => downloadFile('/requests/synthetic', creds, `${ref}-synthetic.csv`))}
            >
              <Download size={18} aria-hidden="true" />
              {busy === 'synthetic' ? 'Preparing…' : 'Download the synthetic data (CSV)'}
            </button>
          </div>
        </>
      )}

      {access.accessType === 'extract' && active && (
        <>
          <p className="hint">
            One row per completed questionnaire from people who agreed to your kind of use. Each person has a code that
            exists only in your extract. You must never try to identify anyone, and you must delete every copy when you
            are done.
          </p>
          <div>
            <button
              type="button"
              className="button primary"
              disabled={busy !== null}
              onClick={() => void run('extract', () => downloadFile('/requests/extract', creds, `${ref}-extract.csv`))}
            >
              <Download size={18} aria-hidden="true" />
              {busy === 'extract' ? 'Preparing…' : 'Download the anonymised extract (CSV)'}
            </button>
          </div>
        </>
      )}

      {access.accessType === 'extract' && (active || access.status === 'expired') && (
        <DeletionForm creds={creds} onDone={onChanged} />
      )}
    </section>
  );
}

/*function Outputs({
  creds,
  active,
  busy,
  run,
}: {
  creds: Creds;
  active: boolean;
  busy: string | null;
  run: (key: string, task: () => Promise<void>) => Promise<void>;
}) {
  const [outputs, setOutputs] = useState<Output[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/public/requests/outputs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(creds),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.message ?? 'Could not load your results');
        setOutputs(data.outputs);
      })
      .catch((err: Error) => setLoadError(err.message));
  }, [creds]);

  return (
    <div className="outputs">
      <p className="hint">
        The OurData+ team runs your analysis. You receive only results that a second person has checked, so no number
        describes fewer than 5 people.
      </p>
      {loadError && <div className="alert error">{loadError}</div>}
      {outputs?.length === 0 && <p className="hint">No results released yet.</p>}
      {outputs && outputs.length > 0 && (
        <ul className="output-list">
          {outputs.map((o) => (
            <li key={o.id}>
              <div>
                <strong>{o.fileName}</strong>
                <span className="muted small">
                  {o.description} Released {formatDate(o.releasedAt)}.
                </span>
              </div>
              {active && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy !== null}
                  onClick={() =>
                    void run(o.id, () => downloadFile('/requests/outputs/download', { ...creds, outputId: o.id }, o.fileName))
                  }
                >
                  <Download size={16} aria-hidden="true" />
                  {busy === o.id ? 'Preparing…' : 'Download'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}*/

function DeletionForm({ creds, onDone }: { creds: Creds; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [confirmedBy, setConfirmedBy] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/public/requests/confirm-deletion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...creds, confirmedBy, confirm }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.issues?.[0]?.message ?? data.message ?? 'Could not record the confirmation');
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the confirmation');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div>
        <button type="button" className="button secondary" onClick={() => setOpen(true)}>
          I have finished: confirm deletion
        </button>
      </div>
    );
  }

  return (
    <form className="deletion-form" onSubmit={submit}>
      <h4>Confirm deletion</h4>
      <p className="hint">This closes your access for good. The confirmation is recorded and shown on the public record.</p>
      <label className="field">
        <span>Your name and role</span>
        <input value={confirmedBy} onChange={(e) => setConfirmedBy(e.target.value)} maxLength={200} />
      </label>
      <label className="check selected-on-check">
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
        <span>
          I confirm that every copy of the extract, including backups and copies held by anyone on my team, has been
          deleted.
        </span>
      </label>
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      <div className="form-actions end">
        <button type="button" className="button secondary" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button type="submit" className="button primary" disabled={busy || !confirm || confirmedBy.trim().length < 3}>
          {busy ? 'Saving…' : 'Confirm deletion and close access'}
        </button>
      </div>
    </form>
  );
}