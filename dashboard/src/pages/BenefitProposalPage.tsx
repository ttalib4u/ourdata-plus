import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import {
  benefitsWho,
  castBenefitVote,
  closeProposal,
  fetchProposal,
  naira,
  parseNaira,
  payOut,
  STATUS_CLASS,
  STATUS_LABELS,
  VOTE_LABELS,
  withdrawProposal,
  type BenefitVote,
  type ProposalDetail,
} from '../lib/benefits';
import { COMMUNITY_SEATS, outcomeReason, SEAT_LABELS } from '../lib/council';
import { formatDateTime } from '../lib/format';
import './requests.css';

export function BenefitProposalPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['benefit-proposal', id], queryFn: () => fetchProposal(id) });

  const refresh = () => {
    for (const key of ['benefit-proposal', 'benefit-proposals', 'benefit-counts', 'benefit-fund']) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  if (query.isPending) return <p className="rq-muted">Loading…</p>;
  if (query.isError) {
    return (
      <div className="rq-page">
        <Link to="/benefits" className="rq-back">
          <ArrowLeft size={16} aria-hidden="true" /> Benefit fund
        </Link>
        <div className="rq-alert">{query.error.message}</div>
      </div>
    );
  }

  const d = query.data;
  const p = d.proposal;
  const open = p.status === 'with_council';

  return (
    <div className="rq-page">
      <Link to="/benefits" className="rq-back">
        <ArrowLeft size={16} aria-hidden="true" /> Benefit fund
      </Link>

      <header className="rq-head">
        <div>
          <p className="rq-ref">{p.reference}</p>
          <h1>{p.title}</h1>
          <p className="rq-muted">
            {naira(p.amountNaira)} for {benefitsWho(p)}. Proposed by {p.proposedBy}, {formatDateTime(p.createdAt)}.
          </p>
        </div>
        <span className={STATUS_CLASS[p.status]}>{STATUS_LABELS[p.status]}</span>
      </header>

      {!open && (
        <section className="rq-panel">
          {p.decidedAt && (
            <p>
              <strong>
                The council {p.status === 'declined' ? 'declined' : 'approved'} this on {formatDateTime(p.decidedAt)}.
              </strong>{' '}
              Voting was closed by {p.decidedBy}.
            </p>
          )}
          {p.publicSummary && <p>{p.publicSummary}</p>}
          {p.payout && (
            <p>
              <strong>Paid out:</strong> {naira(p.payout.amountNaira)} on {p.payout.paidOn}, reference {p.payout.reference}
              {p.payout.paidBy ? `, recorded by ${p.payout.paidBy}` : ''}.{p.payout.note ? ` ${p.payout.note}` : ''}
            </p>
          )}
        </section>
      )}

      {open && d.you.excluded && (
        <section className="rq-panel">
          <p>This spending is for your own PHC, so you don’t vote on it. You can still enter votes given at a meeting.</p>
        </section>
      )}

      <div className="rq-grid">
        <div className="rq-main">
          <Card title="What it is for">
            <p className="rq-pre">{p.purpose}</p>
            <dl className="rq-dl" style={{ marginTop: 12 }}>
              <dt>Amount</dt>
              <dd>{naira(p.amountNaira)}</dd>
              <dt>Benefits</dt>
              <dd>{benefitsWho(p)}</dd>
              <dt>Fund now</dt>
              <dd>
                {naira(d.fund.available)} free to spend{open ? ', before this proposal' : ''}
              </dd>
            </dl>
          </Card>

          {d.you.canVote && <VoteForm detail={d} onDone={refresh} />}
          {d.you.canEnterForOthers && <ProxyForm detail={d} onDone={refresh} />}
          {d.you.canClose && <CloseForm detail={d} onDone={refresh} />}
          {d.you.canPayOut && <PayoutForm detail={d} onDone={refresh} />}
          {d.you.canWithdraw && <WithdrawForm id={p.id} onDone={refresh} />}
        </div>

        <aside className="rq-side">
          <TallyCard detail={d} />
          <VotesCard detail={d} />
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

function TallyCard({ detail }: { detail: ProposalDetail }) {
  const t = detail.tally;
  const open = detail.proposal.status === 'with_council';
  return (
    <Card title={open ? 'Count so far' : 'Final count'}>
      <dl className="rq-dl rq-dl-tight">
        <dt>Voted</dt>
        <dd>
          {t.voted} of {t.members} who can vote (at least {t.quorum} needed)
        </dd>
        <dt>Approve</dt>
        <dd>{t.approve}</dd>
        <dt>Decline</dt>
        <dd>{t.decline}</dd>
        <dt>Community seats</dt>
        <dd>
          {t.communityApprove} approve, {t.communityDecline} decline
        </dd>
        {t.recused > 0 && (
          <>
            <dt>Stepped back</dt>
            <dd>{t.recused}</dd>
          </>
        )}
      </dl>
      {open && (
        <p className={t.outcome === 'approved' ? 'rq-small rq-ok' : 'rq-small rq-muted'} style={{ marginTop: 10 }}>
          If voting closed now: <strong>{t.outcome}</strong>. {outcomeReason(t)}
        </p>
      )}
    </Card>
  );
}

function VotesCard({ detail }: { detail: ProposalDetail }) {
  return (
    <Card title="Votes">
      <ul className="rq-members">
        {detail.members.map((m) => (
          <li key={m.id}>
            <span>
              <strong>{m.name}</strong>
              {m.isYou && <span className="rq-muted"> (you)</span>}
              <span className="rq-small rq-muted" style={{ display: 'block' }}>
                {m.seat ? SEAT_LABELS[m.seat] : 'No seat'}
                {m.seat && COMMUNITY_SEATS.includes(m.seat) ? ', community seat' : ''}
              </span>
            </span>
            <span className={m.vote ? `rq-result rq-vote-${m.vote.vote}` : 'rq-result'}>
              {m.excluded ? 'Own PHC, does not vote' : m.vote ? VOTE_LABELS[m.vote.vote] : 'Not voted'}
            </span>
            {m.vote && (m.vote.comment || m.vote.enteredByName) && (
              <span className="rq-small rq-muted rq-member-reason">
                {m.vote.comment && <>“{m.vote.comment}” </>}
                {m.vote.enteredByName && (
                  <>
                    Entered by {m.vote.enteredByName}: {m.vote.meetingNote}.
                  </>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="rq-small rq-muted" style={{ marginTop: 10 }}>
        Names are visible here only. The public ledger shows the counts, never who voted how.
      </p>
    </Card>
  );
}

const VOTE_CHOICES: BenefitVote[] = ['approve', 'decline', 'recuse'];

function VoteFields({
  vote,
  setVote,
  comment,
  setComment,
  name,
}: {
  vote: BenefitVote | '';
  setVote: (v: BenefitVote) => void;
  comment: string;
  setComment: (v: string) => void;
  name: string;
}) {
  return (
    <>
      <div className="rq-pills" role="radiogroup" aria-label="Vote">
        {VOTE_CHOICES.map((v) => (
          <label key={v} className={vote === v ? 'rq-pill selected' : 'rq-pill'}>
            <input type="radio" name={name} checked={vote === v} onChange={() => setVote(v)} />
            {v === 'recuse' ? 'Step back (conflict of interest)' : VOTE_LABELS[v]}
          </label>
        ))}
      </div>
      {vote && (
        <label>
          {vote === 'recuse' ? 'Why you are stepping back' : 'Comment (optional)'}
          <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} />
        </label>
      )}
    </>
  );
}

function VoteForm({ detail, onDone }: { detail: ProposalDetail; onDone: () => void }) {
  const mine = detail.members.find((m) => m.isYou)?.vote ?? null;
  const [vote, setVote] = useState<BenefitVote | ''>('');
  const [comment, setComment] = useState('');
  const save = useMutation({
    mutationFn: () => castBenefitVote(detail.proposal.id, { vote: vote as BenefitVote, comment }),
    onSuccess: () => {
      setVote('');
      setComment('');
      onDone();
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (vote) save.mutate();
  }

  return (
    <section className="rq-card">
      <h2>Your vote</h2>
      {mine && (
        <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
          You voted <strong>{VOTE_LABELS[mine.vote]}</strong> on {formatDateTime(mine.at)}. You can change it until voting
          closes.
        </p>
      )}
      <form className="rq-form" onSubmit={submit}>
        <VoteFields vote={vote} setVote={setVote} comment={comment} setComment={setComment} name="my-benefit-vote" />
        {save.isError && <div className="rq-alert">{save.error.message}</div>}
        {vote && (
          <div>
            <button type="submit" className="rq-btn primary" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : mine ? 'Change my vote' : 'Cast my vote'}
            </button>
          </div>
        )}
      </form>
    </section>
  );
}

function ProxyForm({ detail, onDone }: { detail: ProposalDetail; onDone: () => void }) {
  const [memberId, setMemberId] = useState('');
  const [vote, setVote] = useState<BenefitVote | ''>('');
  const [comment, setComment] = useState('');
  const [meetingNote, setMeetingNote] = useState('');
  const save = useMutation({
    mutationFn: () => castBenefitVote(detail.proposal.id, { vote: vote as BenefitVote, comment, memberId, meetingNote }),
    onSuccess: () => {
      setMemberId('');
      setVote('');
      setComment('');
      onDone();
    },
  });
  const others = detail.members.filter((m) => !m.isYou && m.seat && !m.excluded);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (vote && memberId) save.mutate();
  }

  return (
    <section className="rq-card">
      <h2>Enter a vote given at a meeting</h2>
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        For members who voted in person. The record shows that you entered it, and when and where they gave it.
      </p>
      <form className="rq-form" onSubmit={submit}>
        <label>
          Member
          <select value={memberId} onChange={(e) => setMemberId(e.target.value)}>
            <option value="">Choose a member</option>
            {others.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.vote ? ` (now: ${VOTE_LABELS[m.vote.vote]})` : ''}
              </option>
            ))}
          </select>
        </label>
        {memberId && (
          <>
            <VoteFields vote={vote} setVote={setVote} comment={comment} setComment={setComment} name="proxy-benefit-vote" />
            <label>
              When and where they gave this vote
              <input
                value={meetingNote}
                onChange={(e) => setMeetingNote(e.target.value)}
                placeholder="For example: Town hall, Community A, 12 March"
                maxLength={300}
              />
            </label>
          </>
        )}
        {save.isError && <div className="rq-alert">{save.error.message}</div>}
        {vote && memberId && (
          <div>
            <button type="submit" className="rq-btn primary" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Enter this vote'}
            </button>
          </div>
        )}
      </form>
    </section>
  );
}

function CloseForm({ detail, onDone }: { detail: ProposalDetail; onDone: () => void }) {
  const [summary, setSummary] = useState('');
  const t = detail.tally;
  const close = useMutation({ mutationFn: () => closeProposal(detail.proposal.id, summary), onSuccess: onDone });

  return (
    <section className="rq-card">
      <h2>Close voting</h2>
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        The system works out the decision from the votes: it would be <strong>{t.outcome}</strong>. {outcomeReason(t)}
      </p>
      <form
        className="rq-form"
        onSubmit={(e) => {
          e.preventDefault();
          close.mutate();
        }}
      >
        <label>
          Public summary of the decision (published without names)
          <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={2000} />
        </label>
        {close.isError && <div className="rq-alert">{close.error.message}</div>}
        <div>
          <button type="submit" className="rq-btn primary" disabled={close.isPending || !t.quorumMet}>
            {close.isPending ? 'Closing…' : t.quorumMet ? `Close voting: ${t.outcome}` : `Waiting for ${t.quorum - t.voted} more vote(s)`}
          </button>
        </div>
      </form>
    </section>
  );
}

function PayoutForm({ detail, onDone }: { detail: ProposalDetail; onDone: () => void }) {
  const p = detail.proposal;
  const [amount, setAmount] = useState(String(p.amountNaira));
  const [paidOn, setPaidOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const value = parseNaira(amount);
  const problem =
    Number.isNaN(value) || value <= 0
      ? 'Write the amount as a whole number of naira.'
      : value > p.amountNaira
        ? `The council approved ${naira(p.amountNaira)}. You can’t pay out more.`
        : null;
  const save = useMutation({ mutationFn: () => payOut(p.id, { amountNaira: value, paidOn, reference, note }), onSuccess: onDone });

  return (
    <section className="rq-card">
      <h2>Record the payout</h2>
      <p className="rq-small rq-muted" style={{ marginBottom: 10 }}>
        Once the money has gone out. If less was spent than approved, enter what was actually paid; the rest goes back
        to the fund.
      </p>
      <form
        className="rq-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem) save.mutate();
        }}
      >
        <label>
          Amount paid in naira
          <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        {problem && amount && <div className="rq-alert">{problem}</div>}
        <label>
          Paid on
          <input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </label>
        <label>
          Transfer or receipt reference (published)
          <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={200} />
        </label>
        <label>
          Note (optional)
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </label>
        {save.isError && <div className="rq-alert">{save.error.message}</div>}
        <div>
          <button type="submit" className="rq-btn primary" disabled={save.isPending || !!problem}>
            {save.isPending ? 'Saving…' : 'Record payout'}
          </button>
        </div>
      </form>
    </section>
  );
}

function WithdrawForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const save = useMutation({ mutationFn: () => withdrawProposal(id, reason), onSuccess: onDone });

  return (
    <section className="rq-card">
      <h2>Withdraw this proposal</h2>
      {!open ? (
        <button type="button" className="rq-btn" onClick={() => setOpen(true)}>
          Withdraw
        </button>
      ) : (
        <form
          className="rq-form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <label>
            Why (published)
            <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
          </label>
          {save.isError && <div className="rq-alert">{save.error.message}</div>}
          <div className="rq-panel-actions">
            <button type="submit" className="rq-btn" disabled={save.isPending}>
              {save.isPending ? 'Withdrawing…' : 'Withdraw now'}
            </button>
            <button type="button" className="rq-btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}