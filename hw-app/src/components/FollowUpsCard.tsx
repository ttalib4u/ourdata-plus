import { useCallback, useEffect, useState } from 'react';
import { Phone, RefreshCw } from 'lucide-react';
import { messageFrom } from '../lib/api';
import { textIn } from '../lib/content';
import type { DeviceInfo } from '../lib/db';
import {
  cachedFollowUps,
  daysFromToday,
  downloadFollowUps,
  dueLabel,
  REASON_LABELS,
  revealPhone,
  type DueFollowUp,
  type FollowUpList,
} from '../lib/followUps';
import { useOnline } from '../lib/hooks';

interface Props {
  device: DeviceInfo;
  dataKey: CryptoKey;
  /** Follow-ups already started as a visit on this phone; they are hidden from the list. */
  startedIds: string[];
  /** Changes after each upload, so the list is downloaded again. */
  refreshKey: number;
  ready: boolean;
  onStart: (followUp: DueFollowUp) => void;
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

export function FollowUpsCard({ device, dataKey, startedIds, refreshKey, ready, onStart }: Props) {
  const online = useOnline();
  const [list, setList] = useState<FollowUpList | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!navigator.onLine) return;
    setLoading(true);
    setError(null);
    try {
      setList(await downloadFollowUps(device.deviceId, dataKey));
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setLoading(false);
    }
  }, [device.deviceId, dataKey]);

  useEffect(() => {
    void cachedFollowUps(dataKey).then((cached) => {
      if (cached) setList((current) => current ?? cached);
    });
  }, [dataKey]);

  useEffect(() => {
    void refresh();
  }, [refresh, online, refreshKey]);

  const shown = (list?.followUps ?? []).filter((f) => !startedIds.includes(f.id));
  const late = shown.filter((f) => f.status === 'missed' || daysFromToday(f.dueOn) < 0).length;
  const dueToday = shown.filter((f) => f.status === 'scheduled' && daysFromToday(f.dueOn) === 0).length;

  if (!list && !online) return null;

  return (
    <section className="card">
      <div className="card-head">
        <h2>Follow-ups</h2>
        {late > 0 ? (
          <span className="badge warn">{late} late</span>
        ) : dueToday > 0 ? (
          <span className="badge good">{dueToday} today</span>
        ) : null}
      </div>
      <p className="muted small">
        People due back at your PHC in the next {list?.windowDays ?? 14} days, and anyone who missed theirs. Start their
        visit here so it joins their earlier record.
      </p>

      {error && <div className="alert error">{error}</div>}
      {list && shown.length === 0 && <p className="muted">Nobody is due back soon.</p>}

      {shown.length > 0 && (
        <ul className="visit-list">
          {shown.map((f) => (
            <FollowUpItem key={f.id} device={device} followUp={f} ready={ready} onStart={() => onStart(f)} />
          ))}
        </ul>
      )}

      <p className="muted small follow-up-updated">
        {list ? `Updated ${formatTime(list.generatedAt)}.` : ''} {online ? '' : 'Offline: showing the last copy.'}
        {online && (
          <button type="button" className="link-button" disabled={loading} onClick={() => void refresh()}>
            <RefreshCw size={14} aria-hidden="true" />
            {loading ? 'Updating…' : 'Update'}
          </button>
        )}
      </p>
    </section>
  );
}

function FollowUpItem({
  device,
  followUp: f,
  ready,
  onStart,
}: {
  device: DeviceInfo;
  followUp: DueFollowUp;
  ready: boolean;
  onStart: () => void;
}) {
  const [phone, setPhone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const days = daysFromToday(f.dueOn);
  const late = f.status === 'missed' || days < 0;

  async function showPhone() {
    if (!navigator.onLine) return setError('Connect to the internet to see their number.');
    setBusy(true);
    setError(null);
    try {
      setPhone(await revealPhone(device.deviceId, f.id));
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  const results = f.lastResults
    .map((r) => `${r.toolName}: ${r.bandLabel ? textIn(r.bandLabel, 'en') : `${r.score}/${r.maxScore}`}`)
    .join(', ');

  return (
    <li>
      <div>
        <strong>
          {[f.person.firstName, f.person.lastName].filter(Boolean).join(' ')}
          <span className={late ? 'due-tag late' : days === 0 ? 'due-tag today' : 'due-tag'}>{dueLabel(f)}</span>
        </strong>
        <span>
          {REASON_LABELS[f.reason]}
          {results ? `. Last time: ${results}` : ''}
        </span>
        {f.note && <span>Note: {f.note}</span>}
        {f.receiptCode && <span>Card code {f.receiptCode}</span>}
      </div>
      {error && <div className="alert error">{error}</div>}
      <div className="visit-actions">
        <button type="button" className="small" disabled={!ready} onClick={onStart}>
          Start their visit
        </button>
        {f.hasPhone &&
          (phone ? (
            <a className="button secondary small" href={`tel:${phone}`}>
              <Phone size={16} aria-hidden="true" />
              {phone}
            </a>
          ) : (
            <button type="button" className="secondary small" disabled={busy} onClick={() => void showPhone()}>
              <Phone size={16} aria-hidden="true" />
              {busy ? 'Getting…' : 'Call'}
            </button>
          ))}
      </div>
    </li>
  );
}