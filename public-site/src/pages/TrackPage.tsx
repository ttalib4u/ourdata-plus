import { useState, type FormEvent } from 'react';
import { TextInput } from '../components/fields';
import { api, messageFrom } from '../lib/api';
import { STATUS_LABELS } from '../lib/request';

interface TrackResponse {
  request: {
    reference: string;
    title: string;
    orgName: string;
    status: string;
    submittedAt: string;
    updatedAt: string;
  };
  events: { at: string; status: string | null; message: string }[];
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

export function TrackPage() {
  const [reference, setReference] = useState('');
  const [trackingKey, setTrackingKey] = useState('');
  const [result, setResult] = useState<TrackResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      setResult(await api<TrackResponse>('/requests/track', { method: 'POST', body: { reference, trackingKey } }));
    } catch (err) {
      setResult(null);
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page narrow">
      <h1>Track a request</h1>
      <p className="lead">Enter the reference and private tracking key you received when you sent the request.</p>

      <form className="form-card" onSubmit={submit}>
        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}
        <TextInput label="Reference" value={reference} onChange={setReference} maxLength={12} autoComplete="off" />
        <TextInput label="Private tracking key" value={trackingKey} onChange={setTrackingKey} maxLength={40} autoComplete="off" />
        <div className="form-actions end">
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? 'Checking…' : 'Show progress'}
          </button>
        </div>
      </form>

      {result && (
        <section className="track-result">
          <div className="track-head">
            <div>
              <h2>{result.request.title}</h2>
              <p className="muted">
                {result.request.reference}, {result.request.orgName}
              </p>
            </div>
            <span className={`status status-${result.request.status}`}>
              {STATUS_LABELS[result.request.status] ?? result.request.status}
            </span>
          </div>
          <ol className="timeline">
            {result.events.map((event, index) => (
              <li key={index}>
                <span className="muted small">{formatTime(event.at)}</span>
                <p>{event.message}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}