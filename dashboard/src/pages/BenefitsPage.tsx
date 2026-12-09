import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { api } from '../api/client';
import {
  benefitsWho,
  fetchFund,
  fetchIncome,
  fetchProposals,
  INCOME_LABELS,
  naira,
  parseNaira,
  propose,
  recordIncome,
  STATUS_CLASS,
  STATUS_LABELS,
  VOTE_LABELS,
  type Fund,
} from '../lib/benefits';
import { timeAgo } from '../lib/format';
import { BENEFIT_ADMIN_ROLES } from '../lib/roles';
import './requests.css';

type Tab = 'open' | 'decided' | 'income';

export function BenefitsPage() {
  const { user } = useAuth();
  const isAdmin = !!user?.roles.some((r) => BENEFIT_ADMIN_ROLES.includes(r));
  const [tab, setTab] = useState<Tab>('open');
  const [form, setForm] = useState<'propose' | 'income' | null>(null);
  const fund = useQuery({ queryKey: ['benefit-fund'], queryFn: fetchFund });

  return (
    <div className="rq-page">
      <div>
        <h1>Benefit fund</h1>
        <p className="rq-muted">
          Money that comes back to the community from data access fees, grants and donations. The council votes on how
          to spend it, with the same rules as data requests. A facility head does not vote on spending for their own PHC.
          Everything here is published on the public ledger, without staff names.
        </p>
      </div>

      {fund.data && <FundTiles fund={fund.data} />}
      {fund.isError && <div className="rq-alert">{fund.error.message}</div>}

      <div className="rq-panel-actions">
        <button type="button" className="rq-btn primary" onClick={() => setForm(form === 'propose' ? null : 'propose')}>
          Propose spending
        </button>
        {isAdmin && (
          <button type="button" className="rq-btn" onClick={() => setForm(form === 'income' ? null : 'income')}>
            Record a grant or donation
          </button>
        )}
      </div>

      {form === 'propose' && fund.data && <ProposeForm available={fund.data.available} onClose={() => setForm(null)} />}
      {form === 'income' && <IncomeForm onClose={() => setForm(null)} />}

      <div className="rq-tabs" role="tablist">
        {(
          [
            ['open', 'Waiting for a vote'],
            ['decided', 'Decided'],
            ['income', 'Money received'],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'rq-tab active' : 'rq-tab'}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'income' ? <IncomeList /> : <ProposalList view={tab} />}
    </div>
  );
}

function FundTiles({ fund }: { fund: Fund }) {
  const tiles: [string, number, string][] = [
    ['Received', fund.received, 'Fees, grants and donations'],
    ['Approved, not yet paid', fund.committed, 'Set aside for decisions'],
    ['Paid out', fund.paidOut, 'Spent on approved items'],
    ['Free to spend', fund.available, 'For new proposals'],
  ];
  return (
    <div className="bf-tiles">
      {tiles.map(([label, value, note]) => (
        <div key={label} className={label === 'Free to spend' ? 'bf-tile bf-tile-main' : 'bf-tile'}>
          <span className="rq-small rq-muted">{label}</span>
          <strong>{naira(value)}</strong>
          <span className="rq-small rq-muted">{note}</span>
        </div>
      ))}
    </div>
  );
}

function ProposalList({ view }: { view: 'open' | 'decided' }) {
  const query = useQuery({ queryKey: ['benefit-proposals', view], queryFn: () => fetchProposals(view) });

  if (query.isPending) return <p className="rq-muted">Loading…</p>;
  if (query.isError) return <div className="rq-alert">{query.error.message}</div>;
  if (query.data.length === 0) {
    return (
      <div className="rq-empty">
        {view === 'open' ? 'No spending proposals are waiting for a vote.' : 'No spending has been decided yet.'}
      </div>
    );
  }

  return (
    <ul className="rq-list">
      {query.data.map((p) => (
        <li key={p.id}>
          <Link to={`/benefits/${p.id}`} className="rq-row">
            <h3>
              {p.title} <span className="bf-amount">{naira(p.amountNaira)}</span>
            </h3>
            {view === 'open' ? (
              <span className={p.myVote ? 'rq-status rq-status-approved' : 'rq-status rq-status-submitted'}>
                {p.myVote ? `You voted: ${VOTE_LABELS[p.myVote]}` : 'Voting open'}
              </span>
            ) : (
              <span className={STATUS_CLASS[p.status]}>{STATUS_LABELS[p.status]}</span>
            )}
            <p className="rq-muted rq-small">
              {p.reference}. For {benefitsWho(p)}. Proposed by {p.proposedBy}.
            </p>
            <p className="rq-muted rq-small">
              {view === 'open'
                ? `${p.votes ?? 0} ${p.votes === 1 ? 'member has' : 'members have'} voted. Proposed ${timeAgo(p.createdAt)}`
                : p.payout
                  ? `Paid ${naira(p.payout.amountNaira)} on ${p.payout.paidOn}`
                  : p.decidedAt
                    ? `Decided ${timeAgo(p.decidedAt)}`
                    : ''}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function IncomeList() {
  const query = useQuery({ queryKey: ['benefit-income'], queryFn: fetchIncome });

  if (query.isPending) return <p className="rq-muted">Loading…</p>;
  if (query.isError) return <div className="rq-alert">{query.error.message}</div>;
  if (query.data.length === 0) return <div className="rq-empty">Nothing received yet.</div>;

  return (
    <section className="rq-card">
      <table className="rq-table">
        <thead>
          <tr>
            <th>Received</th>
            <th>Kind</th>
            <th>From</th>
            <th>Reference</th>
            <th className="bf-num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {query.data.map((i) => (
            <tr key={i.id}>
              <td>{i.receivedOn}</td>
              <td>{INCOME_LABELS[i.kind]}</td>
              <td>
                {i.source}
                {!i.sourcePublic && <span className="rq-small rq-muted"> (anonymous on the public ledger)</span>}
                {i.note && <span className="rq-small rq-muted" style={{ display: 'block' }}>{i.note}</span>}
              </td>
              <td>{i.reference ?? ''}</td>
              <td className="bf-num">{naira(i.amountNaira)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="rq-small rq-muted" style={{ marginTop: 10 }}>
        Data access fees are added automatically when a payment is recorded on the Access page. Entries can never be
        changed or deleted; a mistake is fixed with a correction.
      </p>
    </section>
  );
}

function ProposeForm({ available, onClose }: { available: number; onClose: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [purpose, setPurpose] = useState('');
  const [amount, setAmount] = useState('');
  const [phcId, setPhcId] = useState<string | null>(null);
  const [beneficiary, setBeneficiary] = useState('');
  const phcs = useQuery({ queryKey: ['phcs'], queryFn: () => api<{ phcs: { id: string; name: string; lga: string }[] }>('/locations/phcs') });
  const value = parseNaira(amount);
  const amountProblem =
    amount.trim() === '' ? null : Number.isNaN(value) || value <= 0 ? 'Write the amount as a whole number of naira.' : value > available ? `The fund has ${naira(available)} free.` : null;

  const save = useMutation({
    mutationFn: () => propose({ title, purpose, amountNaira: value, phcId, beneficiary }),
    onSuccess: ({ id }) => {
      void queryClient.invalidateQueries({ queryKey: ['benefit-proposals'] });
      void queryClient.invalidateQueries({ queryKey: ['benefit-counts'] });
      navigate(`/benefits/${id}`);
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!amountProblem) save.mutate();
  }

  return (
    <section className="rq-card">
      <h2>Propose spending</h2>
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        The council votes on it. {naira(available)} is free to spend now.
      </p>
      <form className="rq-form" onSubmit={submit}>
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="For example: Transport for referred patients" />
        </label>
        <label>
          What the money is for, and who benefits
          <textarea rows={3} value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={2000} />
        </label>
        <label>
          Amount in naira
          <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="For example 60000" />
        </label>
        {amountProblem && <div className="rq-alert">{amountProblem}</div>}
        <label>
          Which PHC it benefits
          <select value={phcId ?? ''} onChange={(e) => setPhcId(e.target.value || null)}>
            <option value="">Both PHCs</option>
            {phcs.data?.phcs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.lga})
              </option>
            ))}
          </select>
          <span className="rq-small rq-muted">If you choose one PHC, its facility head does not vote on it.</span>
        </label>
        <label>
          Who else benefits (optional)
          <input value={beneficiary} onChange={(e) => setBeneficiary(e.target.value)} maxLength={200} placeholder="For example: Community volunteers" />
        </label>
        {save.isError && <div className="rq-alert">{save.error.message}</div>}
        <div className="rq-panel-actions">
          <button type="submit" className="rq-btn primary" disabled={save.isPending || !!amountProblem || !amount}>
            {save.isPending ? 'Sending…' : 'Send to the council'}
          </button>
          <button type="button" className="rq-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}

function IncomeForm({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<'grant' | 'donation' | 'correction'>('grant');
  const [amount, setAmount] = useState('');
  const [receivedOn, setReceivedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [source, setSource] = useState('');
  const [sourcePublic, setSourcePublic] = useState(true);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const value = parseNaira(amount);

  const save = useMutation({
    mutationFn: () => recordIncome({ kind, amountNaira: value, receivedOn, source, sourcePublic, reference, note }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['benefit-fund'] });
      void queryClient.invalidateQueries({ queryKey: ['benefit-income'] });
      onClose();
    },
  });

  function chooseKind(next: typeof kind) {
    setKind(next);
    // A private donor stays anonymous unless they agree to be named
    setSourcePublic(next !== 'donation');
  }

  return (
    <section className="rq-card">
      <h2>Record money received</h2>
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        Record it only once it is in the account. Entries can’t be edited later; fix a mistake with a correction.
      </p>
      <form
        className="rq-form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="rq-pills" role="radiogroup" aria-label="Kind">
          {(['grant', 'donation', 'correction'] as const).map((k) => (
            <label key={k} className={kind === k ? 'rq-pill selected' : 'rq-pill'}>
              <input type="radio" name="income-kind" checked={kind === k} onChange={() => chooseKind(k)} />
              {INCOME_LABELS[k]}
            </label>
          ))}
        </div>
        <label>
          Amount in naira{kind === 'correction' ? ' (use a minus sign to take money away, for example -5000)' : ''}
          <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          Received on
          <input type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
        </label>
        <label>
          {kind === 'correction' ? 'Which entry it corrects (who it came from)' : 'From'}
          <input value={source} onChange={(e) => setSource(e.target.value)} maxLength={200} placeholder={kind === 'grant' ? 'Organisation name' : 'Name'} />
        </label>
        {kind === 'donation' && (
          <label className="rq-tick">
            <input type="checkbox" checked={sourcePublic} onChange={(e) => setSourcePublic(e.target.checked)} />
            The donor agreed to be named on the public ledger
          </label>
        )}
        {kind !== 'correction' && (
          <label>
            Bank or receipt reference
            <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={200} />
          </label>
        )}
        <label>
          {kind === 'correction' ? 'Why the correction is needed' : 'Note (optional)'}
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </label>
        {save.isError && <div className="rq-alert">{save.error.message}</div>}
        <div className="rq-panel-actions">
          <button type="submit" className="rq-btn primary" disabled={save.isPending || Number.isNaN(value)}>
            {save.isPending ? 'Saving…' : 'Record'}
          </button>
          <button type="button" className="rq-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}