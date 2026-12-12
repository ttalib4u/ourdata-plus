import { useState, type FormEvent } from 'react';
import { TextInput } from '../components/fields';
import { api, messageFrom } from '../lib/api';
import { STATUS_LABELS } from '../lib/request';
import { AccessPanel, type AccessInfo } from '../components/AccessPanel';
import { DemoRequestPick } from '../components/DemoPick';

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
  access: AccessInfo | null;
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

export function TrackPage() {
  const [reference, setReference] = useState('');
  const [trackingKey, setTrackingKey] = useState('');
  const [creds, setCreds] = useState<{ reference: string; trackingKey: string } | null>(null);
  const [result, setResult] = useState<TrackResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [reply, setReply] = useState('');
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replying, setReplying] = useState(false);
  const [replySent, setReplySent] = useState(false);

  async function load(c: { reference: string; trackingKey: string }) {
    setResult(await api<TrackResponse>('/requests/track', { method: 'POST', body: c }));
    setCreds(c);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setReplySent(false);
    setBusy(true);
    try {
      await load({ reference, trackingKey });
    } catch (err) {
      setResult(null);
      setCreds(null);
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!creds) return;
    setReplyError(null);
    setReplying(true);
    try {
      await api('/requests/reply', { method: 'POST', body: { ...creds, message: reply } });
      setReply('');
      setReplySent(true);
      await load(creds);
    } catch (err) {
      setReplyError(messageFrom(err));
    } finally {
      setReplying(false);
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
        <DemoRequestPick
          onPick={(r, k) => {
            setReference(r);
            setTrackingKey(k);
          }}
        />
        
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

          {result.access && creds && <AccessPanel access={result.access} creds={creds} onChanged={() => load(creds)} />}

          {replySent && <p className="hint" style={{ marginTop: 16 }}>Reply sent. The review has resumed.</p>}

          {result.request.status === 'needs_info' && (
            <form className="reply-form" onSubmit={sendReply}>
              <h3>Reply to the reviewers</h3>
              <p className="hint">Answer the latest message above. Your reply restarts the review.</p>
              {replyError && (
                <div className="alert error" role="alert">
                  {replyError}
                </div>
              )}
              <TextInput label="Your reply" multiline rows={5} maxLength={3000} value={reply} onChange={setReply} />
              <div className="form-actions end">
                <button type="submit" className="button primary" disabled={replying || reply.trim().length < 10}>
                  {replying ? 'Sending…' : 'Send reply'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </div>
  );
}