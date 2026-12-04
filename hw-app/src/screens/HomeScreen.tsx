import { useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, ChevronRight, Lock, ShieldCheck, UserPlus, Wifi, WifiOff } from 'lucide-react';
import { ChangePasswordForm } from '../components/ChangePasswordForm';
import { ErrorBox, Field, Logo } from '../components/ui';
import { login, messageFrom } from '../lib/api';
import type { DeviceInfo } from '../lib/db';
import { useOnline } from '../lib/hooks';
import { missingForVisits } from '../lib/reference';
import { useReference } from '../lib/useReference';

interface Props {
  device: DeviceInfo;
  onLock: () => void;
  onRevoked: () => void;
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

function SignInAgain({ device, onDone }: { device: DeviceInfo; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mustChange, setMustChange] = useState(false);

  if (mustChange) {
    return (
      <div className="inline-panel">
        <p className="hint">Your administrator reset your password. Choose a new one to continue.</p>
        <ChangePasswordForm onDone={() => onDone()} />
      </div>
    );
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user = await login(device.email, password);
      if (user.id !== device.userId) return setError('This phone belongs to a different account.');
      if (user.mustChangePassword) return setMustChange(true);
      onDone();
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inline-panel" onSubmit={submit}>
      <p className="hint">Your online session has ended. Enter your password to update. Nothing on this phone is lost.</p>
      <ErrorBox message={error} />
      <Field
        label="Password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
      />
      <button type="submit" className="block" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in and update'}
      </button>
    </form>
  );
}

export function HomeScreen({ device, onLock, onRevoked }: Props) {
  const online = useOnline();
  const { reference, sync, update } = useReference(device.deviceId, onRevoked);
  const firstName = device.fullName.split(' ')[0];
  const phcName = reference?.phc.name ?? device.phcName;
  const missing = reference ? missingForVisits(reference) : [];
  const ready = !!reference && missing.length === 0;

  return (
    <div className="home">
      <header className="app-bar">
        <Logo size={36} />
        <div className="app-bar-text">
          <strong>{device.fullName}</strong>
          <span>{phcName}</span>
        </div>
        <button type="button" className="icon-button" aria-label="Lock the app" onClick={onLock}>
          <Lock size={22} />
        </button>
      </header>

      <main className="home-body">
        <section className="hero-card weave">
          <h1>
            {greeting()}, {firstName}
          </h1>
          <p>{ready ? `Ready for today’s visits at ${phcName}.` : `Getting ${phcName} ready for visits.`}</p>
          <span className="chip">
            {online ? <Wifi size={16} aria-hidden="true" /> : <WifiOff size={16} aria-hidden="true" />}
            {online ? 'Online' : 'Offline, still works'}
          </span>
        </section>

        <button type="button" className="action-card" disabled>
          <span className="action-icon" aria-hidden="true">
            <UserPlus size={24} />
          </span>
          <span className="action-text">
            <strong>Start a visit</strong>
            <span>Register a person, take consent and screen.</span>
          </span>
          <span className="soon">Coming soon</span>
          <ChevronRight size={20} aria-hidden="true" className="action-arrow" />
        </button>

        <section className="card">
          <div className="card-head">
            <h2>Ready for visits?</h2>
            {reference !== undefined && (
              <span className={ready ? 'badge good' : 'badge warn'}>{ready ? 'Ready' : 'Not yet'}</span>
            )}
          </div>

          {reference === null && (
            <p className="muted">
              {online
                ? 'Downloading what visits need…'
                : 'Connect to the internet once to download what visits need.'}
            </p>
          )}

          {reference && (
            <>
              <ul className="check-list">
                <li className={reference.tools.length > 0 ? 'ok' : 'missing'}>
                  {reference.tools.length > 0 ? <CheckCircle2 size={20} aria-hidden="true" /> : <AlertCircle size={20} aria-hidden="true" />}
                  <span>
                    <strong>Screening tools</strong>
                    {reference.tools.length > 0
                      ? reference.tools.map((t) => `${t.name}, version ${t.version}`).join('; ')
                      : 'None published yet'}
                  </span>
                </li>
                <li className={reference.consent ? 'ok' : 'missing'}>
                  {reference.consent ? <CheckCircle2 size={20} aria-hidden="true" /> : <AlertCircle size={20} aria-hidden="true" />}
                  <span>
                    <strong>Consent wording</strong>
                    {reference.consent ? `Version ${reference.consent.version}` : 'Not published yet'}
                  </span>
                </li>
                <li className={reference.phc.isActive ? 'ok' : 'missing'}>
                  {reference.phc.isActive ? <CheckCircle2 size={20} aria-hidden="true" /> : <AlertCircle size={20} aria-hidden="true" />}
                  <span>
                    <strong>{reference.phc.name}</strong>
                    {reference.phc.isActive
                      ? `${reference.phc.community}, ${reference.phc.ward} ward, ${reference.phc.lga}`
                      : 'This PHC is deactivated'}
                  </span>
                </li>
              </ul>
              {missing.length > 0 && <p className="hint">Ask your administrator for {missing.join(' and ')}.</p>}
              <p className="muted small">Updated {formatTime(reference.downloadedAt)}</p>
            </>
          )}

          {sync.status === 'done' && (
            <div className="alert success" role="status">
              <CheckCircle2 size={18} aria-hidden="true" />
              {sync.changed ? 'Updated. New changes were downloaded.' : 'Already up to date. Nothing new to download.'}
            </div>
          )}
          {sync.status === 'error' && <div className="alert error">{sync.message}</div>}
          {sync.status === 'needsSignIn' && <SignInAgain device={device} onDone={() => void update()} />}

          {sync.status !== 'needsSignIn' && (
            <button
              type="button"
              className="secondary block"
              disabled={!online || sync.status === 'updating'}
              onClick={() => void update()}
            >
              {sync.status === 'updating' ? 'Updating…' : sync.status === 'done' ? 'Up to date' : 'Update now'}
            </button>
          )}
        </section>

        {reference?.phc.phone && (
          <section className="card">
            <h2>Your PHC</h2>
            <dl className="facts">
              <dt>Phone</dt>
              <dd>
                <a href={`tel:${reference.phc.phone}`}>{reference.phc.phone}</a>
              </dd>
              {reference.phc.address && (
                <>
                  <dt>Address</dt>
                  <dd>{reference.phc.address}</dd>
                </>
              )}
            </dl>
          </section>
        )}

        <p className="footnote">
          <ShieldCheck size={18} aria-hidden="true" />
          Records on this phone are encrypted, and they leave the phone once synced.
        </p>
      </main>
    </div>
  );
}