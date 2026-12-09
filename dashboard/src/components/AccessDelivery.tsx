import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { previewExtract, previewStatistics, previewSynthetic } from '../lib/access';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rq-card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** What the requester receives for "Approved statistics" and "Anonymised extract". Counts-only uses the tables preview. */
export function AccessDelivery({ grantId, accessType, onDone }: { grantId: string; accessType: string; onDone: () => void }) {
  if (accessType === 'statistics') return <StatisticsPreviewCard grantId={grantId} onDone={onDone} />;
  if (accessType === 'synthetic') return <SyntheticPreviewCard grantId={grantId} onDone={onDone} />;
  if (accessType === 'extract') return <ExtractPreviewCard grantId={grantId} onDone={onDone} />;
  return null;
}

function SyntheticPreviewCard({ grantId, onDone }: { grantId: string; onDone: () => void }) {
  const preview = useMutation({ mutationFn: () => previewSynthetic(grantId), onSuccess: onDone });
  const p = preview.data;

  return (
    <Card title="What the requester receives">
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        Made-up records, as many as there are real ones. Each is drawn from summaries of groups of at least 10 people,
        values seen in fewer than 5 people are left out, and nobody in the file is real. It follows the overall patterns,
        but rare extremes appear less often, so it is for building and testing, not for conclusions. The same grant
        always gives the same file. Previewing is logged.
      </p>
      {!p && (
        <button type="button" className="rq-btn" disabled={preview.isPending} onClick={() => preview.mutate()}>
          {preview.isPending ? 'Building…' : 'Preview the synthetic data'}
        </button>
      )}
      {preview.isError && <div className="rq-alert">{preview.error.message}</div>}
      {p && (
        <>
          <p className="rq-small" style={{ marginBottom: 8 }}>
            {p.totalRows} made-up records, {p.columns.length} columns. The first 10:
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table className="rq-table rq-table-compact">
              <thead>
                <tr>
                  {p.columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {p.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, j) => (
                      <td key={j}>{v ?? ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

function StatisticsPreviewCard({ grantId, onDone }: { grantId: string; onDone: () => void }) {
  const preview = useMutation({ mutationFn: () => previewStatistics(grantId), onSuccess: onDone });
  const sections = preview.data;

  return (
    <Card title="What the requester receives">
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        The system runs each approved analysis itself, from everyone’s current consent choices, every time the requester
        downloads. No person runs anything and no records leave. Figures about fewer than 5 people are hidden. Previewing
        is logged.
      </p>
      {!sections && (
        <button type="button" className="rq-btn" disabled={preview.isPending} onClick={() => preview.mutate()}>
          {preview.isPending ? 'Running…' : 'Preview the statistics'}
        </button>
      )}
      {preview.isError && <div className="rq-alert">{preview.error.message}</div>}
      {sections?.map((s) => (
        <div key={s.analysis} className="rq-stat-section">
          <h3>{s.title}</h3>
          <p className="rq-small rq-muted">{s.note}</p>
          <div style={{ overflowX: 'auto' }}>
            <table className="rq-table rq-table-compact">
              <thead>
                <tr>
                  {s.columns.map((c) => (
                    <th key={c}>{c.replace(/_/g, ' ')}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, j) => (
                      <td key={j}>{v ?? ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </Card>
  );
}

function ExtractPreviewCard({ grantId, onDone }: { grantId: string; onDone: () => void }) {
  const preview = useMutation({ mutationFn: () => previewExtract(grantId), onSuccess: onDone });
  const p = preview.data;

  return (
    <Card title="What the requester receives">
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        One row per completed questionnaire, only for people who agreed to this use. No names, phone numbers, ID, exact
        ages or dates. Each person gets a new code that exists only in this extract. The requester downloads it from the
        Track page, and must confirm deletion there when they are done. Previewing is logged.
      </p>
      {!p && (
        <button type="button" className="rq-btn" disabled={preview.isPending} onClick={() => preview.mutate()}>
          {preview.isPending ? 'Building…' : 'Preview the extract'}
        </button>
      )}
      {preview.isError && <div className="rq-alert">{preview.error.message}</div>}
      {p && (
        <>
          <p className="rq-small" style={{ marginBottom: 8 }}>
            {p.totalRows} rows for {p.people} people, {p.columns.length} columns. The first 10 rows:
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table className="rq-table rq-table-compact">
              <thead>
                <tr>
                  {p.columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {p.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, j) => (
                      <td key={j}>{v ?? ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}