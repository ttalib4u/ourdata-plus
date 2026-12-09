import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, messageFrom } from '../lib/api';

type Cell = string | number | null;

interface Section {
  analysis: string;
  title: string;
  note: string;
  columns: string[];
  rows: Cell[][];
}

interface CommunityStatistics {
  generatedAt: string;
  periodFrom: string;
  periodTo: string;
  minPeople: number;
  peopleScreened: number | null;
  byPhc: { phc: string; people: number | null }[];
  severity: Section[];
  severityByPhc: Section[];
  monthly: Section[];
  referrals: { month: string; people: number | null }[];
  referralsTotal: number | null;
  governance: {
    requestsReceived: number;
    beingReviewed: number;
    approved: number;
    declined: number;
    stopped: number;
    accessOpen: number;
    dataReleases: number;
  };
}

const BANDS: Record<string, string> = {
  minimal: 'Minimal',
  mild: 'Mild',
  moderate: 'Moderate',
  moderately_severe: 'Moderately severe',
  severe: 'Severe',
  not_banded: 'Not banded',
};
const BAND_ORDER = Object.keys(BANDS);
const TOOLS: Record<string, string> = { PHQ9: 'PHQ-9 (depression)', GAD7: 'GAD-7 (anxiety)' };

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(new Date(iso));
}

function formatMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Intl.DateTimeFormat('en-NG', { month: 'short', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, 1)));
}

const byBand = (a: Cell[], b: Cell[], col: number) => BAND_ORDER.indexOf(String(a[col])) - BAND_ORDER.indexOf(String(b[col]));
const shown = (v: Cell, few: string) => (v === null || v === undefined || String(v).startsWith('<') ? few : String(v));

export function StatisticsPage() {
  const [data, setData] = useState<CommunityStatistics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<CommunityStatistics>('/statistics')
      .then(setData)
      .catch((err) => setError(messageFrom(err)));
  }, []);

  const few = data ? `fewer than ${data.minPeople}` : '';
  const tools = data ? [...new Set(data.severity[0]?.rows.map((r) => String(r[0])) ?? [])] : [];

  return (
    <div className="page wide">
      <h1>Community statistics</h1>
      <p className="lead">
        What the two health centres’ screening shows, published for everyone. Only people who said yes to their answers
        being used for community planning are counted.
      </p>

      {error && <div className="alert error">{error}</div>}
      {!data && !error && <p className="muted" style={{ marginTop: 24 }}>Loading…</p>}

      {data && (
        <>
          <p className="stats-period muted small">
            {formatDate(data.periodFrom)} to {formatDate(data.periodTo)}. Any figure about {few} people is hidden, along
            with any figure that would let a hidden one be worked out.
          </p>

          <section className="stats-block">
            <h2>People screened</h2>
            <p className="stats-headline">
              {data.peopleScreened === null ? (
                `Fewer than ${data.minPeople} people so far.`
              ) : (
                <>
                  <strong>{data.peopleScreened}</strong> people were screened and agreed to community planning
                  {data.byPhc.length > 0 && data.byPhc.every((p) => p.people !== null)
                    ? `: ${data.byPhc.map((p) => `${p.people} at ${p.phc}`).join(' and ')}.`
                    : '.'}
                </>
              )}
            </p>
          </section>

          <section className="stats-block">
            <h2>How severe were the results?</h2>
            <div className="stats-grid">
              {tools.map((tool) => {
                const rows = data.severity[0].rows.filter((r) => r[0] === tool).sort((a, b) => byBand(a, b, 1));
                return (
                  <div key={tool} className="stats-card">
                    <h3>{TOOLS[tool] ?? tool}</h3>
                    <ul className="bars">
                      {rows.map((r) => {
                        const pct = typeof r[3] === 'number' ? r[3] : null;
                        return (
                          <li key={String(r[1])}>
                            <span className="bar-label">{BANDS[String(r[1])] ?? r[1]}</span>
                            <span className="bar-track" aria-hidden="true">
                              {pct !== null && <span className={`bar-fill band-${r[1]}`} style={{ width: `${pct}%` }} />}
                            </span>
                            <span className="bar-value">{pct !== null ? `${pct}%` : few}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
            <p className="muted small">
              Screening results are not a diagnosis. Anyone with a moderate or worse result is offered support at the
              health centre.
            </p>
          </section>

          {data.severityByPhc[0] && (
            <section className="stats-block">
              <h2>By health centre</h2>
              <div className="table-wrap">
                <table className="stats-table">
                  <thead>
                    <tr>
                      <th>Questionnaire</th>
                      <th>Health centre</th>
                      <th>Severity</th>
                      <th>People</th>
                      <th>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.severityByPhc[0].rows]
                      .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1])) || byBand(a, b, 2))
                      .map((r, i) => (
                        <tr key={i}>
                          <td>{TOOLS[String(r[0])] ?? r[0]}</td>
                          <td>{r[1]}</td>
                          <td>{BANDS[String(r[2])] ?? r[2]}</td>
                          <td>{shown(r[3], few)}</td>
                          <td>{typeof r[4] === 'number' ? `${r[4]}%` : ''}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {data.monthly[0] && (
            <section className="stats-block">
              <h2>Month by month</h2>
              <div className="table-wrap">
                <table className="stats-table">
                  <thead>
                    <tr>
                      <th>Month</th>
                      {tools.map((t) => (
                        <th key={t} colSpan={2}>
                          {TOOLS[t] ?? t}
                        </th>
                      ))}
                    </tr>
                    <tr>
                      <th />
                      {tools.map((t) => [<th key={`${t}p`}>People</th>, <th key={`${t}a`}>Average score</th>])}
                    </tr>
                  </thead>
                  <tbody>
                    {[...new Set(data.monthly[0].rows.map((r) => String(r[1])))].sort().map((month) => (
                      <tr key={month}>
                        <td>{formatMonth(month)}</td>
                        {tools.map((t) => {
                          const r = data.monthly[0].rows.find((x) => x[0] === t && x[1] === month);
                          return [
                            <td key={`${t}p`}>{r ? shown(r[2], few) : '0'}</td>,
                            <td key={`${t}a`}>{r && typeof r[3] === 'number' ? r[3] : ''}</td>,
                          ];
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="stats-block">
            <h2>Referred for support</h2>
            <p>
              {data.referralsTotal === null
                ? `Fewer than ${data.minPeople} people were referred for urgent or extra support in this period.`
                : `${data.referralsTotal} people were referred for urgent or extra support in this period.`}{' '}
              {data.referrals.every((r) => r.people === null) && data.referrals.length > 0
                ? 'Monthly numbers are each too small to show.'
                : ''}
            </p>
            {data.referrals.some((r) => r.people !== null) && (
              <ul className="plain-list">
                {data.referrals.map((r) => (
                  <li key={r.month}>
                    {formatMonth(r.month)}: {r.people ?? few}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="stats-block">
            <h2>How the data is being used</h2>
            <ul className="plain-list">
              <li>{data.governance.requestsReceived} requests received, {data.governance.beingReviewed} still being reviewed or decided.</li>
              <li>
                {data.governance.approved} approved and {data.governance.declined} declined by the community council;{' '}
                {data.governance.stopped} stopped by the safety committee.
              </li>
              <li>
                {data.governance.accessOpen} with access open now. Data has been released {data.governance.dataReleases} times,
                and every release is logged.
              </li>
            </ul>
            <p>
              <Link to="/decisions">See every decision</Link> or <Link to="/request">request access</Link>.
            </p>
          </section>

          <p className="muted small">Updated {formatDate(data.generatedAt)}. Figures refresh every few minutes.</p>
        </>
      )}
    </div>
  );
}