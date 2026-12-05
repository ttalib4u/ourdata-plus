import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { errorMessage } from '../lib/errors';
import { formatDateTime, initialsOf } from '../lib/format';
import type { Role } from '../lib/roles';

type Preset = 'today' | '7d' | '30d' | 'month' | 'custom';
type Basis = 'visit' | 'upload';

const PRESETS: { id: Preset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
  { id: 'custom', label: 'Custom' },
];

const ALL_PHC_ROLES: Role[] = ['system_admin', 'host_admin', 'clinical_supervisor'];

interface WorkerActivity {
  id: string;
  fullName: string;
  email: string;
  isActive: boolean;
  phcName: string | null;
  visits: number;
  screenings: number;
  urgent: number;
  high: number;
  lastUploadAt: string | null;
}

interface ActivityResponse {
  from: string;
  to: string;
  basis: Basis;
  totals: { visits: number; screenings: number; urgent: number; high: number; activeWorkers: number };
  workers: WorkerActivity[];
}

interface Phc {
  id: string;
  name: string;
  lga: string;
  state: string;
}

/** Today's date in Nigeria, as YYYY-MM-DD. */
function lagosToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function shiftDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function rangeFor(preset: Exclude<Preset, 'custom'>, today: string): { from: string; to: string } {
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: shiftDays(today, -6), to: today };
    case '30d':
      return { from: shiftDays(today, -29), to: today };
    case 'month':
      return { from: `${today.slice(0, 8)}01`, to: today };
  }
}

function formatDay(date: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function ActivityPage() {
  const { user } = useAuth();
  const seesAll = !!user?.roles.some((r) => ALL_PHC_ROLES.includes(r));
  const today = lagosToday();

  const [preset, setPreset] = useState<Preset>('7d');
  const [custom, setCustom] = useState({ from: shiftDays(today, -6), to: today });
  const [phcId, setPhcId] = useState('');
  const [basis, setBasis] = useState<Basis>('visit');

  const range = preset === 'custom' ? custom : rangeFor(preset, today);
  const validRange = !!range.from && !!range.to && range.from <= range.to;

  const phcs = useQuery({
    queryKey: ['phcs'],
    queryFn: () => api<{ phcs: Phc[] }>('/locations/phcs'),
    enabled: seesAll,
  });

  const query = useQuery({
    queryKey: ['worker-activity', range.from, range.to, phcId, basis],
    queryFn: () => {
      const params = new URLSearchParams({ from: range.from, to: range.to, basis });
      if (phcId) params.set('phcId', phcId);
      return api<ActivityResponse>(`/reports/worker-activity?${params.toString()}`);
    },
    enabled: validRange,
    placeholderData: keepPreviousData,
  });

  const data = query.data;
  const rangeLabel = range.from === range.to ? formatDay(range.from) : `${formatDay(range.from)} to ${formatDay(range.to)}`;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Health worker activity</h1>
          <p className="muted">
            Visits each health worker has uploaded. Counts only: no participant details appear here.
          </p>
        </div>
      </div>

      <section className="panel filter-panel">
        <div className="filter-bar">
          <div className="field">
            <span className="field-label" id="period-label">
              Period
            </span>
            <div className="segmented" role="group" aria-labelledby="period-label">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={preset === p.id ? 'segment active' : 'segment'}
                  aria-pressed={preset === p.id}
                  onClick={() => setPreset(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {preset === 'custom' && (
            <>
              <div className="field">
                <label htmlFor="activity-from">From</label>
                <input
                  id="activity-from"
                  type="date"
                  max={today}
                  value={custom.from}
                  onChange={(e) => setCustom({ ...custom, from: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="activity-to">To</label>
                <input
                  id="activity-to"
                  type="date"
                  max={today}
                  value={custom.to}
                  onChange={(e) => setCustom({ ...custom, to: e.target.value })}
                />
              </div>
            </>
          )}

          {seesAll && (
            <div className="field">
              <label htmlFor="activity-phc">PHC</label>
              <select id="activity-phc" value={phcId} onChange={(e) => setPhcId(e.target.value)}>
                <option value="">All PHCs</option>
                {phcs.data?.phcs.map((phc) => (
                  <option key={phc.id} value={phc.id}>
                    {phc.name} ({phc.lga})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <label htmlFor="activity-basis">Count visits by</label>
            <select id="activity-basis" value={basis} onChange={(e) => setBasis(e.target.value as Basis)}>
              <option value="visit">Date of the visit</option>
              <option value="upload">Date uploaded</option>
            </select>
          </div>
        </div>
        {!validRange && <div className="alert error">The start date must be on or before the end date.</div>}
      </section>

      <section className="panel">
        {query.isPending && validRange && <p className="muted">Loading…</p>}
        {query.isError && <div className="alert error">{errorMessage(query.error)}</div>}

        {data && (
          <>
            <h2>{rangeLabel}</h2>
            <p className="summary-line">
              {plural(data.totals.visits, 'visit', 'visits')} by {data.totals.activeWorkers} of{' '}
              {plural(data.workers.length, 'health worker', 'health workers')},{' '}
              {plural(data.totals.screenings, 'questionnaire', 'questionnaires')},{' '}
              {data.totals.urgent} urgent and {data.totals.high} other{' '}
              {data.totals.urgent + data.totals.high === 1 ? 'referral' : 'referrals'}.
              {basis === 'upload' && ' Counted by the date each visit was uploaded.'}
            </p>

            {data.workers.length === 0 ? (
              <p className="muted empty-note">No health workers match these filters.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Health worker</th>
                      <th>PHC</th>
                      <th className="num">Visits</th>
                      <th className="num">Questionnaires</th>
                      <th>Referrals</th>
                      <th>Last upload (any date)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.workers.map((w) => (
                      <tr key={w.id} className={w.visits === 0 ? 'quiet-row' : undefined}>
                        <td>
                          <div className="person">
                            <span className="avatar" aria-hidden="true">
                              {initialsOf(w.fullName)}
                            </span>
                            <div className="person-text">
                              <strong>
                                {w.fullName}
                                {!w.isActive && <span className="muted"> (deactivated)</span>}
                              </strong>
                              <span>{w.email}</span>
                            </div>
                          </div>
                        </td>
                        <td className={w.phcName ? undefined : 'muted'}>{w.phcName ?? '—'}</td>
                        <td className="num strong-num">{w.visits}</td>
                        <td className="num">{w.screenings}</td>
                        <td>
                          {w.urgent + w.high === 0 ? (
                            <span className="muted">None</span>
                          ) : (
                            <span className="referral-counts">
                              {w.urgent > 0 && <span className="status status-urgent">{w.urgent} urgent</span>}
                              {w.high > 0 && <span className="status status-pending">{w.high} other</span>}
                            </span>
                          )}
                        </td>
                        <td className="date">{formatDateTime(w.lastUploadAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}