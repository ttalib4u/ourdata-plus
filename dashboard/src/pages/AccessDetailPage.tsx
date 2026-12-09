import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { AccessDelivery } from '../components/AccessDelivery';
import { formatDateTime } from '../lib/format';
import {
  fetchGrant,
  GRANT_STATUS_CLASS,
  GRANT_STATUS_LABELS,
  LOG_LABELS,
  naira,
  PAYMENT_METHOD_LABELS,
  previewTables,
  recordAgreement,
  recordPayment,
  revokeGrant,
  type GrantDetail,
  type PaymentMethod,
} from '../lib/access';
import { ACCESS_LABELS, ANALYSIS_LABELS, FIELD_LABELS, PURPOSE_LABELS } from '../lib/requests';
import './requests.css';

export function AccessDetailPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['access-grant', id], queryFn: () => fetchGrant(id) });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['access-grant', id] });
    void queryClient.invalidateQueries({ queryKey: ['access-grants'] });
  };

  if (query.isPending) return <p className="rq-muted">Loading…</p>;
  if (query.isError) {
    return (
      <div className="rq-page">
        <Link to="/access" className="rq-back">
          <ArrowLeft size={16} aria-hidden="true" /> Access
        </Link>
        <div className="rq-alert">{query.error.message}</div>
      </div>
    );
  }

  const { grant: g, you } = query.data;

  return (
    <div className="rq-page">
      <Link to="/access" className="rq-back">
        <ArrowLeft size={16} aria-hidden="true" /> Access
      </Link>

      <header className="rq-head">
        <div>
          <p className="rq-ref">{g.reference}</p>
          <h1>{g.title}</h1>
          <p className="rq-muted">
            {g.orgName}. Contact: {g.contactName}, <a href={`mailto:${g.contactEmail}`}>{g.contactEmail}</a>
          </p>
        </div>
        <span className={GRANT_STATUS_CLASS[g.status]}>{GRANT_STATUS_LABELS[g.status]}</span>
      </header>

      <section className="rq-panel">
        <p>
          {g.status === 'awaiting_agreement' &&
            (g.feeNaira > 0 && !g.payment
              ? `Approved by the council. Access opens once the data sharing agreement is signed and the fee of ${naira(g.feeNaira)} is received, both recorded here.`
              : g.payment
                ? 'Approved by the council and the fee is paid. Access opens once the data sharing agreement is signed and recorded here.'
                : 'Approved by the council. Access opens once the data sharing agreement is signed and recorded here.')}
          {g.status === 'awaiting_payment' &&
            `The agreement is recorded. Access opens once the fee of ${naira(g.feeNaira)} is received and recorded here.`}
          {g.status === 'active' && g.endsAt && `Open until ${formatDateTime(g.endsAt)}. It closes on its own at that time.`}
          {g.status === 'expired' && g.endsAt && `Ended on ${formatDateTime(g.endsAt)}.`}
          {g.status === 'revoked' && `Revoked: ${g.endedReason}`}
          {g.status === 'closed' && `Closed: ${g.endedReason}`}
        </p>
      </section>

      <div className="rq-grid">
        <div className="rq-main">
          <Card title="What this grant allows">
            <dl className="rq-dl">
              <dt>Access</dt>
              <dd>{ACCESS_LABELS[g.accessType] ?? g.accessType}</dd>
              <dt>Purpose</dt>
              <dd>{PURPOSE_LABELS[g.purpose] ?? g.purpose}. Only people who agreed to this are included.</dd>
              {g.scope.analyses && g.scope.analyses.length > 0 && (
                <>
                  <dt>Analyses</dt>
                  <dd>{g.scope.analyses.map((a) => ANALYSIS_LABELS[a] ?? a).join(', ')}</dd>
                </>
              )}
              <dt>Questionnaires</dt>
              <dd>{g.scope.tools.join(', ')}</dd>
              <dt>Kinds of data</dt>
              <dd>{g.scope.fields.map((f) => FIELD_LABELS[f] ?? f).join(', ')}</dd>
              <dt>Visits</dt>
              <dd>
                {g.scope.periodFrom} to {g.scope.periodTo}
                {g.scope.phcIds.length ? `, ${g.scope.phcIds.length} PHC(s)` : ', all PHCs'}
              </dd>
              <dt>Length</dt>
              <dd>{g.durationMonths} months from the agreement</dd>
              {g.conditions && (
                <>
                  <dt>Conditions</dt>
                  <dd className="rq-pre">{g.conditions}</dd>
                </>
              )}
              <dt>Fee</dt>
              <dd>
                {g.feeNaira > 0 ? `${naira(g.feeNaira)}, set by the council` : 'Waived by the council'}
                {g.payment &&
                  `. Paid ${naira(g.payment.amountNaira)} on ${g.payment.paidOn} by ${PAYMENT_METHOD_LABELS[g.payment.method].toLowerCase()}, reference ${g.payment.reference}`}
              </dd>
              {g.agreement && (
                <>
                  <dt>Agreement</dt>
                  <dd>
                    {g.agreement.reference}, signed by {g.agreement.signedBy} on {g.agreement.signedOn}
                  </dd>
                </>
              )}
            </dl>
          </Card>

          {you.canRecordPayment && <PaymentForm id={g.id} fee={g.feeNaira} onDone={refresh} />}
          {you.canRecordAgreement && <AgreementForm id={g.id} willOpen={g.feeNaira === 0 || !!g.payment} onDone={refresh} />}
          {you.canPreview && <TablesPreview id={g.id} onDone={refresh} />}
          {g.accessType !== 'aggregate' && !g.status.startsWith('awaiting') && <AccessDelivery grantId={g.id} accessType={g.accessType} onDone={refresh} />}
          {you.canRevoke && <RevokeForm id={g.id} onDone={refresh} />}
        </div>

        <aside className="rq-side">
          <LogCard log={query.data.log} />
        </aside>
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rq-card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function AgreementForm({ id, willOpen, onDone }: { id: string; willOpen: boolean; onDone: () => void }) {
  const [signedOn, setSignedOn] = useState(new Date().toISOString().slice(0, 10));
  const [signedBy, setSignedBy] = useState('');
  const [reference, setReference] = useState('');
  const save = useMutation({ mutationFn: () => recordAgreement(id, { signedOn, signedBy, reference }), onSuccess: onDone });

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <Card title="Record the signed agreement">
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        Only record it once you hold the signed copy.{' '}
        {willOpen
          ? 'Access opens straight away and the requester is told the end date.'
          : 'Access opens once the fee is also recorded.'}
      </p>
      <form className="rq-form" onSubmit={submit}>
        <label>
          Signed on
          <input type="date" value={signedOn} onChange={(e) => setSignedOn(e.target.value)} />
        </label>
        <label>
          Signed for the requester by
          <input value={signedBy} onChange={(e) => setSignedBy(e.target.value)} maxLength={200} placeholder="Name and role" />
        </label>
        <label>
          Agreement reference or file name
          <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={200} placeholder="For example DSA-2027-001" />
        </label>
        {save.isError && <div className="rq-alert">{save.error.message}</div>}
        <div>
          <button type="submit" className="rq-btn primary" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : willOpen ? 'Record agreement and open access' : 'Record agreement'}
          </button>
        </div>
      </form>
    </Card>
  );
}

function PaymentForm({ id, fee, onDone }: { id: string; fee: number; onDone: () => void }) {
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [reference, setReference] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const save = useMutation({
    mutationFn: () => recordPayment(id, { amountNaira: fee, paidOn, method, reference }),
    onSuccess: onDone,
  });

  return (
    <Card title="Record the payment">
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        The council set a fee of <strong>{naira(fee)}</strong>. Record it only once the full amount is in the account. If
        the agreement is already recorded, access opens straight away.
      </p>
      <form
        className="rq-form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <label>
          Received on
          <input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </label>
        <label>
          How it was paid
          <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {Object.entries(PAYMENT_METHOD_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Receipt or transfer reference
          <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={200} placeholder="From the bank alert or receipt" />
        </label>
        <label className="rq-tick">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          I have checked that {naira(fee)} was received in full.
        </label>
        {save.isError && <div className="rq-alert">{save.error.message}</div>}
        <div>
          <button type="submit" className="rq-btn primary" disabled={save.isPending || !confirmed}>
            {save.isPending ? 'Saving…' : 'Record payment'}
          </button>
        </div>
      </form>
    </Card>
  );
}

function TablesPreview({ id, onDone }: { id: string; onDone: () => void }) {
  const preview = useMutation({ mutationFn: () => previewTables(id), onSuccess: onDone });
  const t = preview.data;

  return (
    <Card title="What the requester receives">
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        The same tables the requester downloads from the Track page. Counts under 5 are hidden. Previewing is logged.
      </p>
      {!t && (
        <button type="button" className="rq-btn" disabled={preview.isPending} onClick={() => preview.mutate()}>
          {preview.isPending ? 'Building…' : 'Preview the tables'}
        </button>
      )}
      {preview.isError && <div className="rq-alert">{preview.error.message}</div>}
      {t && (
        <>
          <p className="rq-small" style={{ marginBottom: 8 }}>
            {t.totals.map((x) => `${x.tool}: ${x.people ?? `<${t.minPeople}`} people`).join('. ')}. {t.rows.length} rows,{' '}
            {t.suppressedCells} hidden because they are under {t.minPeople}.
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table className="rq-table">
              <thead>
                <tr>
                  <th>Questionnaire</th>
                  {t.columns.map((c) => (
                    <th key={c}>{c.replace('_', ' ')}</th>
                  ))}
                  <th>People</th>
                  {t.includesScores && <th>Mean score</th>}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.tool}</td>
                    {t.columns.map((c) => (
                      <td key={c}>{r.values[c]}</td>
                    ))}
                    <td>{r.suppressed ? `<${t.minPeople}` : r.people}</td>
                    {t.includesScores && <td>{r.meanScore ?? ''}</td>}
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

function RevokeForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const revoke = useMutation({ mutationFn: () => revokeGrant(id, reason), onSuccess: onDone });

  return (
    <Card title="Revoke access">
      {!open ? (
        <button type="button" className="rq-btn danger" onClick={() => setOpen(true)}>
          Revoke this access
        </button>
      ) : (
        <form
          className="rq-form"
          onSubmit={(e) => {
            e.preventDefault();
            revoke.mutate();
          }}
        >
          <label>
            Reason (the requester sees this)
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} />
          </label>
          {revoke.isError && <div className="rq-alert">{revoke.error.message}</div>}
          <div className="rq-panel-actions">
            <button type="submit" className="rq-btn danger" disabled={revoke.isPending}>
              {revoke.isPending ? 'Revoking…' : 'Revoke now'}
            </button>
            <button type="button" className="rq-btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}

function LogCard({ log }: { log: GrantDetail['log'] }) {
  return (
    <Card title="Access log">
      {log.length === 0 ? (
        <p className="rq-small rq-muted">Nothing yet.</p>
      ) : (
        <ol className="rq-timeline">
          {log.map((l) => (
            <li key={l.id}>
              <strong>{LOG_LABELS[l.action] ?? l.action}</strong>
              <span className="rq-muted rq-small">
                {formatDateTime(l.at)}, {l.by}
                {l.ip ? `, ${l.ip}` : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="rq-small rq-muted" style={{ marginTop: 10 }}>
        This log can never be changed or deleted.
      </p>
    </Card>
  );
}