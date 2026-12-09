import { useState } from 'react';
import { CalendarCheck } from 'lucide-react';
import { Frame } from '../components/flow';
import { ErrorBox } from '../components/ui';
import { addDays, formatDay, suggestFollowUp, today } from '../lib/followUps';
import type { PlannedFollowUp, Visit } from '../lib/visits';

interface Props {
  visit: Visit;
  save: (visit: Visit) => Promise<void>;
  onClose: () => void;
  onFinished: () => void;
}

const QUICK = [
  { days: 7, label: '1 week' },
  { days: 14, label: '2 weeks' },
  { days: 28, label: '4 weeks' },
];

export function FollowUpStep({ visit, save, onClose, onFinished }: Props) {
  const suggestion = suggestFollowUp(visit);
  const start = today();
  const initial = visit.followUp?.dueOn ?? (suggestion ? addDays(start, suggestion.days) : '');
  const [dueOn, setDueOn] = useState(initial);
  const [note, setNote] = useState(visit.followUp?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = addDays(start, 365);
  const name = visit.person.firstName || 'them';

  async function commit(followUp: PlannedFollowUp | null) {
    setBusy(true);
    setError(null);
    try {
      await save({ ...visit, step: 'sharing', followUp });
      onFinished();
    } catch {
      setError('Could not save on this phone. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function book() {
    if (!dueOn) return setError('Choose a date, or tap “No follow-up needed”.');
    if (dueOn <= start) return setError('Choose a date after today.');
    if (dueOn > latest) return setError('Choose a date within a year.');
    void commit({
      localId: visit.followUp?.localId ?? crypto.randomUUID(),
      dueOn,
      reason: suggestion?.reason ?? 'worker_choice',
      ...(note.trim() ? { note: note.trim() } : {}),
    });
  }

  function skip() {
    if (suggestion && !window.confirm(`A follow-up is suggested because ${suggestion.why}. Skip it anyway?`)) return;
    void commit(null);
  }

  return (
    <Frame
      title="Follow-up visit"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="block" disabled={busy} onClick={book}>
            <CalendarCheck size={18} aria-hidden="true" />
            {busy ? 'Saving…' : dueOn ? `Book for ${formatDay(dueOn)}` : 'Book follow-up'}
          </button>
          <button type="button" className="text-button" disabled={busy} onClick={skip}>
            No follow-up needed
          </button>
        </>
      }
    >
      <p className="lead">
        {suggestion
          ? `Because ${suggestion.why}, see ${name} again in ${suggestion.days === 7 ? '1 week' : `${suggestion.days / 7} weeks`}. Agree a day that works for them.`
          : `${name}’s result doesn’t need a follow-up, but you can book one if you think it would help.`}
      </p>
      <ErrorBox message={error} />
      <fieldset className="choice-group">
        <legend>When</legend>
        <div className="segmented">
          {QUICK.map((q) => {
            const day = addDays(start, q.days);
            return (
              <button
                key={q.days}
                type="button"
                className={dueOn === day ? 'segment active' : 'segment'}
                aria-pressed={dueOn === day}
                onClick={() => setDueOn(day)}
              >
                {q.label}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor="follow-up-date">Or pick a date</label>
        <input
          id="follow-up-date"
          type="date"
          min={addDays(start, 1)}
          max={latest}
          value={dueOn}
          onChange={(e) => setDueOn(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="follow-up-note">Note for the follow-up (optional)</label>
        <input
          id="follow-up-note"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          placeholder="For example: prefers market day"
          autoComplete="off"
        />
        <p className="hint">Don’t write anything about their answers here.</p>
      </div>
    </Frame>
  );
}