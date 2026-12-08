import { useState } from 'react';
import { Download } from 'lucide-react';

export interface AccessInfo {
  status: 'awaiting_agreement' | 'active' | 'expired' | 'revoked' | 'closed';
  accessType: string;
  conditions: string | null;
  startsAt: string | null;
  endsAt: string | null;
  endedReason: string | null;
  canDownloadTables: boolean;
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(new Date(iso));
}

/** The requester's approved access: its state, conditions, and the download for counts-only access. */
export function AccessPanel({ access, creds }: { access: AccessInfo; creds: { reference: string; trackingKey: string } }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/public/requests/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(creds),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? 'The download failed. Try again.');
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `${creds.reference.toUpperCase()}-counts.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The download failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="access-panel">
      <h3>Your access</h3>
      {access.status === 'awaiting_agreement' && (
        <p>Approved. Access opens once your data sharing agreement is signed. The OurData+ team will contact you.</p>
      )}
      {access.status === 'active' && access.endsAt && (
        <p>
          Open until <strong>{formatDate(access.endsAt)}</strong>. Every download is logged and the count of uses is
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

      {access.canDownloadTables && (
        <>
          <p className="hint">
            Counts for the people who agreed to your kind of use, broken down by the data you were approved for. Any
            count under 5 is shown as “&lt;5”.
          </p>
          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}
          <div>
            <button type="button" className="button primary" disabled={busy} onClick={() => void download()}>
              <Download size={18} aria-hidden="true" />
              {busy ? 'Preparing…' : 'Download your tables (CSV)'}
            </button>
          </div>
        </>
      )}
      {access.status === 'active' && !access.canDownloadTables && (
        <p className="hint">The OurData+ team will deliver your data in the way the council approved.</p>
      )}
    </section>
  );
}