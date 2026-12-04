import { useState } from 'react';
import { Frame, YesNo } from '../components/flow';
import { ErrorBox } from '../components/ui';
import { textIn, type ConsentContent, type Language, type LocalText } from '../lib/content';
import {
  generateReceiptCode,
  SHARING_PURPOSES,
  type ConsentAnswer,
  type SharingPurpose,
  type Visit,
} from '../lib/visits';

interface Props {
  visit: Visit;
  language: Language;
  consent: ConsentContent;
  consentVersionId: string;
  save: (visit: Visit) => Promise<void>;
  onClose: () => void;
  onFinished: () => void;
}

const SUMMARY_LABELS: Record<'care' | 'kadchma' | SharingPurpose, string> = {
  care: 'Screening and care record',
  kadchma: 'Insurance (KADCHMA)',
  planning: 'Community health planning',
  research: 'Approved research',
  ai: 'AI training',
};

export function SharingFlow({ visit, language, consent, consentVersionId, save, onClose, onFinished }: Props) {
  const [changing, setChanging] = useState<SharingPurpose | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = (text: LocalText) => textIn(text, language);

  async function commit(next: Visit): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await save(next);
      return true;
    } catch {
      setError('Could not save on this phone. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const unanswered = SHARING_PURPOSES.find((p) => !visit.consents[p]);
  const purpose = changing ?? unanswered;

  /* One choice per screen */
  if (purpose) {
    const position = SHARING_PURPOSES.indexOf(purpose) + 1;
    const record = async (value: 'yes' | 'no') => {
      const answer: ConsentAnswer = { answer: value, at: new Date().toISOString(), consentVersionId, language };
      if (await commit({ ...visit, consents: { ...visit.consents, [purpose]: answer } })) setChanging(null);
    };
    const section = consent.sections[purpose];
    return (
      <Frame title="Sharing choices" progress={[position, SHARING_PURPOSES.length]} onClose={onClose}>
        <p className="muted small">
          Choice {position} of {SHARING_PURPOSES.length}. Saying no never changes their care.
        </p>
        <article className="consent-card">
          <h2>{t(section.title)}</h2>
          <p>{t(section.body)}</p>
        </article>
        <ErrorBox message={error} />
        <YesNo disabled={busy} onYes={() => void record('yes')} onNo={() => void record('no')} />
        {changing && (
          <button type="button" className="text-button" onClick={() => setChanging(null)}>
            Keep the current answer
          </button>
        )}
      </Frame>
    );
  }

  /* Summary of every choice */
  const finish = async () => {
    const now = new Date().toISOString();
    const done: Visit = {
      ...visit,
      status: 'screened',
      step: 'done',
      completedAt: now,
      receiptCode: visit.receiptCode ?? generateReceiptCode(),
      receiptSms: visit.person.phone ? 'queued' : 'none',
    };
    if (await commit(done)) onFinished();
  };

  const rows: Array<['care' | 'kadchma' | SharingPurpose, ConsentAnswer | undefined]> = [
    ['care', visit.consents.care],
    ['kadchma', visit.consents.kadchma],
    ...SHARING_PURPOSES.map((p) => [p, visit.consents[p]] as [SharingPurpose, ConsentAnswer | undefined]),
  ];

  return (
    <Frame
      title="Their choices"
      onClose={onClose}
      footer={
        <button type="button" className="block" disabled={busy} onClick={() => void finish()}>
          Finish visit
        </button>
      }
    >
      <p className="lead">Read these back to them, and change any sharing choice they want to.</p>
      <ErrorBox message={error} />
      <ul className="choice-summary">
        {rows.map(([key, answer]) => {
          const canChange = (SHARING_PURPOSES as readonly string[]).includes(key);
          return (
            <li key={key}>
              <span className="choice-name">{SUMMARY_LABELS[key]}</span>
              <span className={answer?.answer === 'yes' ? 'choice-answer yes' : 'choice-answer no'}>
                {answer?.answer === 'yes' ? 'Yes' : 'No'}
              </span>
              {canChange && (
                <button type="button" className="link-button" onClick={() => setChanging(key as SharingPurpose)}>
                  Change
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <article className="consent-card">
        <p>{t(consent.withdrawal)}</p>
      </article>
    </Frame>
  );
}