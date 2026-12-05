import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ShieldCheck, WifiOff } from 'lucide-react';
import { SignInAgain } from '../components/SignInAgain';
import { Busy } from '../components/ui';
import { ApiError, messageFrom } from '../lib/api';
import { textIn } from '../lib/content';
import type { DeviceInfo } from '../lib/db';
import {
  fetchHistory,
  PERIOD_LABELS,
  type HistoryPeriod,
  type HistorySummary,
  type HistoryVisit,
} from '../lib/history';
import { useOnline } from '../lib/hooks';

interface Props {
  device: DeviceInfo;
  onBack: () => void;
  onRevoked: () => void;
}

type LoadState = 'loading' | 'ready' | 'offline' | 'needsSignIn' | 'error';

const PERIODS: HistoryPeriod[] = ['today', '7d', '30d', 'all'];

const REFERRAL_STATUS: Record<string, string> = {
  open: 'open',
  in_progress: 'being followed up',
  closed: 'closed',
};

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

export function HistoryScreen({ device, onBack, onRevoked }: Props) {
  const online = useOnline();
  const [period, setPeriod] = useState<HistoryPeriod>('7d');
  const [visits, setVisits] = useState<HistoryVisit[]>([]);
  const [summary, setSummary] = useState<HistorySummary | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const revokedRef = useRef(onRevoked);
  useEffect(() => {
    revokedRef.current = onRevoked;
  });

  const handleError = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 410) {
      revokedRef.current();
      return;
    }
    if (err instanceof ApiError && err.status === 401) {
      setState('needsSignIn');
      return;
    }
    setError(messageFrom(err));
    setState('error');
  }, []);

  const load = useCallback(
    async (p: HistoryPeriod) => {
      if (!navigator.onLine) {
        setState('offline');
        return;
      }
      setState('loading');
      setError(null);
      try {
        const page = await fetchHistory(device.deviceId, p);
        setVisits(page.visits);
        setSummary(page.summary);
        setHasMore(page.hasMore);
        setState('ready');
      } catch (err) {
        handleError(err);
      }
    },
    [device.deviceId, handleError],
  );

  // Reload when the period changes, and when the phone comes back online
  useEffect(() => {
    void load(period);
  }, [load, period, online]);

  async function loadMore() {
    const last = visits[visits.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const page = await fetchHistory(device.deviceId, period, last.completedAt);
      setVisits((current) => [...current, ...page.visits]);
      setHasMore(page.hasMore);
    } catch (err) {
      handleError(err);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="home">
      <header className="app-bar">
        <button type="button" className="icon-button" aria-label="Back to home" onClick={onBack}>
          <ArrowLeft size={22} />
        </button>
        <div className="app-bar-text">
          <strong>Uploaded visits</strong>
          <span>From your account, on any phone</span>
        </div>
      </header>

      <main className="home-body">
        <div className="segmented period-tabs" role="group" aria-label="Time period">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              className={period === p ? 'segment active' : 'segment'}
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
            >
              {PERIOD_LABELS[p]}
            </button>
          ))}
        </div>

        {summary && (
          <p className="muted">
            {summary.today} today, {summary.last7} in the last 7 days, {summary.total} in total.
          </p>
        )}

        {state === 'offline' && (
          <section className="card empty-card">
            <WifiOff size={28} aria-hidden="true" />
            <p>
              Connect to the internet to see uploaded visits. They aren’t kept on this phone, so they only show while
              you’re online.
            </p>
          </section>
        )}

        {state === 'loading' && <Busy text="Loading uploaded visits…" />}

        {state === 'error' && (
          <>
            <div className="alert error">{error}</div>
            <button type="button" className="secondary block" onClick={() => void load(period)}>
              Try again
            </button>
          </>
        )}

        {state === 'needsSignIn' && (
          <SignInAgain
            device={device}
            hint="Your online session has ended. Enter your password to see uploaded visits."
            onDone={() => void load(period)}
          />
        )}

        {state === 'ready' && visits.length === 0 && (
          <p className="muted">{period === 'all' ? 'No visits uploaded yet.' : 'No visits in this period.'}</p>
        )}

        {state === 'ready' && visits.length > 0 && (
          <ul className="history-list">
            {visits.map((v) => (
              <li key={v.id} className="history-item">
                <div className="history-head">
                  <strong>{v.personName}</strong>
                  {v.receiptCode && <span className="code-chip">{v.receiptCode}</span>}
                </div>
                <span className="history-meta">
                  {formatTime(v.completedAt)}, {v.phcName}, age {v.ageYears}
                </span>
                {v.screenings.length > 0 ? (
                  <ul className="score-lines">
                    {v.screenings.map((s) => (
                      <li key={s.toolCode}>
                        <span>{s.toolName}</span>
                        <span>
                          {s.score} of {s.maxScore}
                          {s.bandLabel ? `, ${textIn(s.bandLabel, 'en')}` : ''}
                          {s.complete ? '' : ' (stopped early)'}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="history-meta">No questionnaire completed</span>
                )}
                {v.referral && (
                  <span className={v.referral.level === 'urgent' ? 'referral-tag urgent' : 'referral-tag'}>
                    <AlertTriangle size={15} aria-hidden="true" />
                    {v.referral.level === 'urgent' ? 'Urgent referral' : 'Referral'},{' '}
                    {REFERRAL_STATUS[v.referral.status] ?? v.referral.status}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        {state === 'ready' && hasMore && (
          <button type="button" className="secondary block" disabled={loadingMore} onClick={() => void loadMore()}>
            {loadingMore ? 'Loading…' : 'Show more'}
          </button>
        )}

        <p className="footnote">
          <ShieldCheck size={18} aria-hidden="true" />
          Names are shortened, nothing here is saved on this phone, and each time you view this list it’s recorded.
        </p>
      </main>
    </div>
  );
}