import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  History,
  Lock,
  ShieldCheck,
  UploadCloud,
  UserPlus,
  Wifi,
  WifiOff,
  ListChecks,
} from 'lucide-react';
import { FollowUpsCard } from '../components/FollowUpsCard';
import { SignInAgain } from '../components/SignInAgain';
import { Logo } from '../components/ui';
import type { DeviceInfo } from '../lib/db';
import type { DueFollowUp } from '../lib/followUps';
import { fetchHistory, type HistorySummary } from '../lib/history';
import { useOnline } from '../lib/hooks';
import { missingForVisits } from '../lib/reference';
import { useReference } from '../lib/useReference';
import { useUpload } from '../lib/useUpload';
import { deleteVisit, displayName, loadVisits, STEP_LABELS, type Visit } from '../lib/visits';

interface Props {
  device: DeviceInfo;
  dataKey: CryptoKey;
  onLock: () => void;
  onRevoked: () => void;
  onStartVisit: () => void;
  onOpenVisit: (visit: Visit) => void;
  onOpenHistory: () => void;
  onStartFollowUp: (followUp: DueFollowUp) => void;
  onOpenChoices: () => void;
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

export function HomeScreen({
  device,
  dataKey,
  onLock,
  onRevoked,
  onStartVisit,
  onOpenVisit,
  onOpenHistory,
  onStartFollowUp,
  onOpenChoices,
}: Props) {
  const online = useOnline();
  const { reference, sync, update } = useReference(device.deviceId, onRevoked);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [history, setHistory] = useState<HistorySummary | null>(null);

  const reloadVisits = useCallback(() => {
    void loadVisits(dataKey).then(setVisits);
  }, [dataKey]);

  useEffect(() => {
    reloadVisits();
  }, [reloadVisits]);

  // After each upload the follow-up list is downloaded again, so people just seen drop off it.
  const [uploads, setUploads] = useState(0);
  const afterUpload = useCallback(() => {
    reloadVisits();
    setUploads((n) => n + 1);
  }, [reloadVisits]);

  const { state: uploadState, upload } = useUpload(device, dataKey, onRevoked, afterUpload);

  // Counts of uploaded visits for this account. Counts only; nothing personal is kept.
  const loadHistorySummary = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      setHistory((await fetchHistory(device.deviceId, 'today')).summary);
    } catch {
      // The history screen shows any problem when opened.
    }
  }, [device.deviceId]);

  useEffect(() => {
    void loadHistorySummary();
  }, [loadHistorySummary, online]);

  useEffect(() => {
    if (uploadState.status === 'done') void loadHistorySummary();
  }, [uploadState, loadHistorySummary]);

  const firstName = device.fullName.split(' ')[0];
  const phcName = reference?.phc.name ?? device.phcName;
  const missing = reference ? missingForVisits(reference) : [];
  const ready = !!reference && missing.length === 0;
  const unfinished = visits.filter((v) => v.status !== 'screened');
  const completed = visits.filter((v) => v.status === 'screened');
  const uploading = uploadState.status === 'uploading';

  async function discard(visit: Visit) {
    if (!window.confirm(`Discard the unfinished visit for ${displayName(visit)}? This deletes it from this phone.`)) return;
    await deleteVisit(visit.localId);
    reloadVisits();
  }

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

        <button type="button" className="action-card" disabled={!ready} onClick={onStartVisit}>
          <span className="action-icon" aria-hidden="true">
            <UserPlus size={24} />
          </span>
          <span className="action-text">
            <strong>Start a visit</strong>
            <span>{ready ? 'Register, take consent and screen.' : 'Available once this phone is ready.'}</span>
          </span>
          <ChevronRight size={20} aria-hidden="true" className="action-arrow" />
        </button>

        <button type="button" className="action-card" onClick={onOpenHistory}>
          <span className="action-icon" aria-hidden="true">
            <History size={24} />
          </span>
          <span className="action-text">
            <strong>Uploaded visits</strong>
            <span>
              {history
                ? `${history.today} today, ${history.last7} in the last 7 days, ${history.total} in total`
                : online
                  ? 'Everything you’ve uploaded, from any phone.'
                  : 'Connect to the internet to see them.'}
            </span>
          </span>
          <ChevronRight size={20} aria-hidden="true" className="action-arrow" />
        </button>

        <button type="button" className="action-card" onClick={onOpenChoices}>
          <span className="action-icon" aria-hidden="true">
            <ListChecks size={24} />
          </span>
          <span className="action-text">
            <strong>Change someone’s choices</strong>
            <span>In person, or after a call or text to the PHC line. Needs their card code and date of birth.</span>
          </span>
          <ChevronRight size={20} aria-hidden="true" className="action-arrow" />
        </button>

        <FollowUpsCard
          device={device}
          dataKey={dataKey}
          startedIds={visits.map((v) => v.returning?.followUpId).filter((id): id is string => !!id)}
          refreshKey={uploads}
          ready={ready}
          onStart={onStartFollowUp}
        />

        {unfinished.length > 0 && (
          <section className="card">
            <h2>Unfinished visits</h2>
            <ul className="visit-list">
              {unfinished.map((visit) => (
                <li key={visit.localId}>
                  <div>
                    <strong>{displayName(visit)}</strong>
                    <span>
                      Started {formatTime(visit.createdAt)}, stopped at {STEP_LABELS[visit.step]}
                    </span>
                  </div>
                  <div className="visit-actions">
                    <button type="button" className="small" onClick={() => onOpenVisit(visit)}>
                      Continue
                    </button>
                    <button type="button" className="secondary small" onClick={() => void discard(visit)}>
                      Discard
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(completed.length > 0 || uploadState.status !== 'idle') && (
          <section className="card">
            <div className="card-head">
              <h2>Waiting to upload</h2>
              {completed.length > 0 && <span className="badge warn">{completed.length} on this phone</span>}
            </div>
            <p className="muted small">
              {completed.length > 0
                ? 'Saved encrypted on this phone. They upload automatically when you’re online, then leave the phone.'
                : 'Every completed visit has been uploaded.'}
            </p>

            {uploadState.status === 'done' && uploadState.uploaded > 0 && (
              <div className="alert success" role="status">
                <CheckCircle2 size={18} aria-hidden="true" />
                {uploadState.uploaded} {uploadState.uploaded === 1 ? 'visit' : 'visits'} uploaded and removed from this phone.
              </div>
            )}
            {uploadState.status === 'done' && uploadState.rejected.length > 0 && (
              <div className="alert error" role="alert">
                <strong>Not accepted by the server:</strong>
                <ul className="rejected-list">
                  {uploadState.rejected.map((r) => (
                    <li key={r.localId}>
                      {r.name}: {r.message}
                    </li>
                  ))}
                </ul>
                They stay on this phone. Contact your administrator.
              </div>
            )}
            {uploadState.status === 'error' && <div className="alert error">{uploadState.message}</div>}
            {uploadState.status === 'needsSignIn' && <SignInAgain device={device} onDone={() => void upload()} />}

            {completed.length > 0 && uploadState.status !== 'needsSignIn' && (
              <button type="button" className="block" disabled={!online || uploading} onClick={() => void upload()}>
                <UploadCloud size={18} aria-hidden="true" />
                {uploading ? 'Uploading…' : 'Upload now'}
              </button>
            )}
          </section>
        )}

        <section className="card">
          <div className="card-head">
            <h2>Ready for visits?</h2>
            {reference !== undefined && (
              <span className={ready ? 'badge good' : 'badge warn'}>{ready ? 'Ready' : 'Not yet'}</span>
            )}
          </div>

          {reference === null && (
            <p className="muted">
              {online ? 'Downloading what visits need…' : 'Connect to the internet once to download what visits need.'}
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
          {sync.status === 'needsSignIn' && uploadState.status !== 'needsSignIn' && (
            <SignInAgain device={device} onDone={() => void update()} />
          )}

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
          Records on this phone are encrypted, and they leave the phone once uploaded.
        </p>
      </main>
    </div>
  );
}