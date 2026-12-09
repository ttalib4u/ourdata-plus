import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { formatDateTime } from '../lib/format';
import {
  castVote,
  CHECK_TITLES,
  closeVoting,
  COMMUNITY_SEATS,
  fetchCouncilRequest,
  outcomeReason,
  PLAIN_ACCESS,
  PLAIN_ANALYSES,
  PLAIN_FIELDS,
  PLAIN_PURPOSE,
  SEAT_LABELS,
  VOTE_LABELS,
  type CouncilDetail,
  type Vote,
  type VoteBody,
} from '../lib/council';
import './requests.css';

export function CouncilRequestPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['council-request', id], queryFn: () => fetchCouncilRequest(id) });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['council-request', id] });
    void queryClient.invalidateQueries({ queryKey: ['council-requests'] });
    void queryClient.invalidateQueries({ queryKey: ['council-counts'] });
  };

  if (query.isPending) return <p className="rq-muted">Loading…</p>;
  if (query.isError) {
    return (
      <div className="rq-page">
        <Link to="/council" className="rq-back">
          <ArrowLeft size={16} aria-hidden="true" /> Council
        </Link>
        <div className="rq-alert">{query.error.message}</div>
      </div>
    );
  }

  const d = query.data;
  const r = d.request;

  return (
    <div className="rq-page">
      <Link to="/council" className="rq-back">
        <ArrowLeft size={16} aria-hidden="true" /> Council
      </Link>

      <header className="rq-head">
        <div>
          <p className="rq-ref">{r.reference}</p>
          <h1>{r.title}</h1>
          <p className="rq-muted">
            From {r.orgName} ({r.country}). With the council since {formatDateTime(r.sentAt)}.
          </p>
        </div>
        {d.decision ? (
          <span className={`rq-status rq-status-${d.decision.outcome}`}>
            {d.decision.outcome === 'approved' ? 'Approved' : 'Declined'}
          </span>
        ) : (
          <span className="rq-status">Voting open</span>
        )}
      </header>

      {d.decision && (
        <section className="rq-panel">
          <p>
            <strong>
              The council {d.decision.outcome} this request on {formatDateTime(d.decision.decidedAt)}.
            </strong>{' '}
            Voting was closed by {d.decision.decidedByName}.
          </p>
          <p>{d.decision.publicSummary}</p>
          {d.decision.conditions && (
            <p>
              <strong>Conditions:</strong> {d.decision.conditions}
            </p>
          )}
          {d.decision.feeNaira !== null && (
            <p>
              <strong>Fee:</strong> {d.decision.feeNaira > 0 ? `${naira(d.decision.feeNaira)}, paid before access opens` : 'Waived'}
            </p>
          )}
        </section>
      )}

      <div className="rq-grid">
        <div className="rq-main">
          <Card title="In short">
            <p>{r.summary}</p>
          </Card>

          <Card title="What they are asking for">
            <ul className="rq-plain">
              <li>{PLAIN_PURPOSE[r.purpose] ?? r.purpose}{r.commercial ? ', by a business that hopes to make money from it.' : '.'}</li>
              <li>{PLAIN_ACCESS[r.accessType] ?? r.accessType}</li>
              {r.data.analyses && r.data.analyses.length > 0 && (
                <li>The analyses: {r.data.analyses.map((a) => PLAIN_ANALYSES[a] ?? a).join('; ')}.</li>
              )}
              <li>
                Information about: {r.data.fields.map((f) => PLAIN_FIELDS[f] ?? f).join(', ')}, from the {r.data.tools.join(' and ')}{' '}
                {r.data.tools.length > 1 ? 'questionnaires' : 'questionnaire'}.
              </li>
              <li>
                From {r.phcNames.length ? r.phcNames.join(' and ') : 'both health centres'}, for visits between{' '}
                {r.data.periodFrom} and {r.data.periodTo}.
              </li>
              <li>For {r.durationMonths} months.</li>
              <li>
                {r.leavesNigeria
                  ? `The data would leave Nigeria, to ${r.destination}.`
                  : 'The data stays in Nigeria.'}
              </li>
            </ul>
            <details className="rq-details">
              <summary>Their full description</summary>
              <p className="rq-pre">{r.description}</p>
            </details>
          </Card>

          <Card title="What the community would get">
            <p className="rq-pre">{r.benefits}</p>
            {r.feeNaira !== null && (
              <p>
                They offer an access fee of <strong>₦{r.feeNaira.toLocaleString('en-NG')}</strong>, which would go to the
                health centres.
              </p>
            )}
          </Card>

          <Card title="What the safety committee said">
            <p>
              The committee found no legal or clinical reason to stop this request. Ethics approval:{' '}
              {r.ethicsStatus === 'approved' ? 'approved' : r.ethicsStatus === 'pending' ? 'still pending' : 'not needed'}.
            </p>
            {d.committee.concerns.length > 0 && (
              <>
                <p>
                  <strong>Concerns they want you to weigh:</strong>
                </p>
                <ul className="rq-plain">
                  {d.committee.concerns.map((c) => (
                    <li key={c.check}>
                      {CHECK_TITLES[c.check] ?? c.check}: {c.note}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {d.committee.note && <p className="rq-small rq-muted">{d.committee.note}</p>}
          </Card>

          {d.you.canVote && <VoteForm detail={d} onDone={refresh} />}
          {d.you.canEnterForOthers && <ProxyForm detail={d} onDone={refresh} />}
          {d.you.canClose && <CloseForm detail={d} onDone={refresh} />}
          {!d.decision && d.you.isMember && !d.you.seat && (
            <div className="rq-alert">You have no council seat yet, so you can’t vote. Ask the host admin to set it.</div>
          )}
        </div>

        <aside className="rq-side">
          <Card title="People who agreed">
            <p className="rq-big">{d.peopleAgreed}</p>
            <p className="rq-muted rq-small">
              of {d.peopleScreened} people screened in this period allow their answers to be used this way. Nobody who
              said no is included.
            </p>
          </Card>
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

function TallyCard({ detail }: { detail: CouncilDetail }) {
  const t = detail.decision?.tally ?? detail.tally;
  return (
    <Card title={detail.decision ? 'Final count' : 'Count so far'}>
      <dl className="rq-dl rq-dl-tight">
        <dt>Voted</dt>
        <dd>
          {t.voted} of {t.members} (at least {t.quorum} needed)
        </dd>
        <dt>Approve</dt>
        <dd>
          {t.approve + t.approveWithConditions}
          {t.approveWithConditions ? ` (${t.approveWithConditions} with conditions)` : ''}
        </dd>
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
      {!detail.decision && (
        <p className={t.outcome === 'approved' ? 'rq-small rq-ok' : 'rq-small rq-muted'} style={{ marginTop: 10 }}>
          If voting closed now: <strong>{t.outcome === 'approved' ? 'approved' : 'declined'}</strong>. {outcomeReason(t)}
        </p>
      )}
    </Card>
  );
}

function VotesCard({ detail }: { detail: CouncilDetail }) {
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
              {m.vote ? VOTE_LABELS[m.vote.vote] : 'Not voted'}
            </span>
            {m.vote && (m.vote.comment || m.vote.conditions || m.vote.enteredByName) && (
              <span className="rq-small rq-muted rq-member-reason">
                {m.vote.conditions && <>Conditions: {m.vote.conditions} </>}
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
        Names are visible here only. The public sees the counts, never who voted how.
      </p>
    </Card>
  );
}

const VOTE_CHOICES: Vote[] = ['approve', 'approve_conditions', 'decline', 'recuse'];

interface VoteFieldsProps {
  vote: Vote | '';
  setVote: (v: Vote) => void;
  comment: string;
  setComment: (v: string) => void;
  conditions: string;
  setConditions: (v: string) => void;
  name: string;
}

function VoteFields({ vote, setVote, comment, setComment, conditions, setConditions, name }: VoteFieldsProps) {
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
      {vote === 'approve_conditions' && (
        <label>
          Conditions
          <textarea rows={3} value={conditions} onChange={(e) => setConditions(e.target.value)} maxLength={3000} />
        </label>
      )}
      {vote && (
        <label>
          {vote === 'recuse' ? 'Why you are stepping back' : 'Comment (optional)'}
          <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} />
        </label>
      )}
    </>
  );
}

function useVote(detail: CouncilDetail, onDone: () => void) {
  return useMutation({
    mutationFn: (body: VoteBody) => castVote(detail.request.id, body),
    onSuccess: onDone,
  });
}

function VoteForm({ detail, onDone }: { detail: CouncilDetail; onDone: () => void }) {
  const mine = detail.members.find((m) => m.isYou)?.vote ?? null;
  const [vote, setVote] = useState<Vote | ''>('');
  const [comment, setComment] = useState('');
  const [conditions, setConditions] = useState('');
  const save = useVote(detail, () => {
    setVote('');
    setComment('');
    setConditions('');
    onDone();
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (vote) save.mutate({ vote, comment, conditions });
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
        <VoteFields
          vote={vote}
          setVote={setVote}
          comment={comment}
          setComment={setComment}
          conditions={conditions}
          setConditions={setConditions}
          name="my-vote"
        />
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

function ProxyForm({ detail, onDone }: { detail: CouncilDetail; onDone: () => void }) {
  const [memberId, setMemberId] = useState('');
  const [vote, setVote] = useState<Vote | ''>('');
  const [comment, setComment] = useState('');
  const [conditions, setConditions] = useState('');
  const [meetingNote, setMeetingNote] = useState('');
  const save = useVote(detail, () => {
    setMemberId('');
    setVote('');
    setComment('');
    setConditions('');
    onDone();
  });
  const others = detail.members.filter((m) => !m.isYou && m.seat);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (vote && memberId) save.mutate({ vote, comment, conditions, memberId, meetingNote });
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
            <VoteFields
              vote={vote}
              setVote={setVote}
              comment={comment}
              setComment={setComment}
              conditions={conditions}
              setConditions={setConditions}
              name="proxy-vote"
            />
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

function naira(n: number) {
  return `₦${n.toLocaleString('en-NG')}`;
}

function CloseForm({ detail, onDone }: { detail: CouncilDetail; onDone: () => void }) {
  const proposed = detail.members
    .map((m) => m.vote?.conditions)
    .filter((c): c is string => !!c)
    .join('\n');
  const [conditions, setConditions] = useState(proposed);
  const [summary, setSummary] = useState('');
  const offered = detail.request.feeNaira;
  const [fee, setFee] = useState(offered !== null ? String(offered) : '');
  const t = detail.tally;
  const approving = t.outcome === 'approved';
  const needsConditions = approving && t.approveWithConditions > 0;
  const feeValue = fee.trim() === '' ? undefined : Number(fee.replace(/[,\s₦]/g, ''));
  const feeInvalid = approving && feeValue !== undefined && (!Number.isInteger(feeValue) || feeValue < 0);
  const close = useMutation({
    mutationFn: () => closeVoting(detail.request.id, { conditions, publicSummary: summary, ...(approving ? { feeNaira: feeValue } : {}) }),
    onSuccess: onDone,
  });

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
        {needsConditions && (
          <label>
            Agreed conditions (from the members’ votes; edit to the final wording)
            <textarea rows={4} value={conditions} onChange={(e) => setConditions(e.target.value)} maxLength={3000} />
          </label>
        )}
        {approving && (
          <label>
            Fee the requester pays, in naira
            <input
              inputMode="numeric"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              placeholder="For example 50000, or 0 to waive it"
            />
            <span className="rq-small rq-muted">
              {offered !== null ? `The requester offered ${naira(offered)}. ` : 'The requester did not offer a fee. '}
              Write the fee the council agreed. Access opens only once it is paid in full. Enter 0 to waive it, for example for a
              community group or a PHC. The fee is published with the decision.
              {feeValue !== undefined && Number.isInteger(feeValue) && feeValue > 0 ? ` That is ${naira(feeValue)}.` : ''}
            </span>
          </label>
        )}
        <label>
          Public summary of the decision (published without names)
          <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={2000} />
        </label>
        {feeInvalid && <div className="rq-alert">Write the fee as a whole number of naira, for example 50000.</div>}
        {close.isError && <div className="rq-alert">{close.error.message}</div>}
        <div>
          <button type="submit" className="rq-btn primary" disabled={close.isPending || !t.quorumMet || feeInvalid}>
            {close.isPending ? 'Closing…' : t.quorumMet ? `Close voting: ${t.outcome}` : `Waiting for ${t.quorum - t.voted} more vote(s)`}
          </button>
        </div>
      </form>
    </section>
  );
}