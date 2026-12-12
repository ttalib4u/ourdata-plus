import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { TextInput } from '../components/fields';
import { api, messageFrom } from '../lib/api';
import { DemoParticipantPick } from '../components/DemoPick';

type Purpose = 'planning' | 'research' | 'ai';
type Language = 'en' | 'ha' | 'pcm';
type LocalText = Partial<Record<Language, string>> & { en: string };

interface MyData {
  choices: { purpose: Purpose; answer: 'yes' | 'no' | null; since: string | null }[];
  uses: {
    reference: string;
    title: string;
    organisation: string;
    purpose: string;
    accessType: string;
    from: string;
    until: string | null;
    status: string;
  }[];
  phc: { name: string; phone: string | null } | null;
  wording: {
    languages: Language[];
    sections: Record<Purpose, { title: LocalText; body: LocalText }>;
    withdrawal: LocalText;
  };
  changed?: Purpose[];
}

const LABELS: Record<Purpose, string> = {
  planning: 'Planning health services in your community',
  research: 'Approved research',
  ai: 'Training computer systems (AI)',
};

const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', ha: 'Hausa', pcm: 'Pidgin' };

const ACCESS_NAMES: Record<string, string> = {
  aggregate: 'counts only',
  statistics: 'approved statistics',
  synthetic: 'synthetic data',
  extract: 'a data extract without names',
};

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(new Date(iso));
}

export function MyDataPage() {
  const [code, setCode] = useState('');
  const [dob, setDob] = useState('');
  const [data, setData] = useState<MyData | null>(null);
  const [language, setLanguage] = useState<Language>('en');
  const [changing, setChanging] = useState<Purpose | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = (text: LocalText) => text[language]?.trim() || text.en;

  async function find(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setData(await api<MyData>('/my-data', { method: 'POST', body: { code, dateOfBirth: dob } }));
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function answer(purpose: Purpose, value: 'yes' | 'no') {
    setBusy(true);
    setError(null);
    try {
      const next = await api<MyData>('/my-data/choices', {
        method: 'POST',
        body: { code, dateOfBirth: dob, language, changes: { [purpose]: value } },
      });
      setData(next);
      setChanging(null);
      setSaved(`Saved. ${LABELS[purpose]}: ${value === 'yes' ? 'Yes' : 'No'}, from today.`);
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  // Nothing is kept in the browser: leaving clears the code and date of birth
  function leave() {
    setData(null);
    setCode('');
    setDob('');
    setSaved(null);
    setChanging(null);
  }

  if (!data) {
    return (
      <div className="page narrow">
        <h1>Your data</h1>
        <p className="lead">
          See your sharing choices and how community data has been used, and change your choices. You need the code on
          your OurData+ card and your date of birth as written on the card.
        </p>
        <form className="form-card" onSubmit={find}>
          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}
          <DemoParticipantPick
            onPick={(c, d) => {
              setCode(c);
              setDob(d);
            }}
          />
          <TextInput label="Code on your card" value={code} onChange={(v) => setCode(v.toUpperCase())} maxLength={12} autoComplete="off" hint="For example FRDF-HZKR" />
          <TextInput label="Date of birth" type="date" value={dob} onChange={setDob} />
          <div className="form-actions end">
            <button type="submit" className="button primary" disabled={busy || !code || !dob}>
              {busy ? 'Checking…' : 'Show my data'}
            </button>
          </div>
        </form>
        <p className="muted small">
          No card, or the date doesn’t work? Ask at your PHC, or call or text the PHC line on your card. A health worker
          can help you with the same code and date of birth.
        </p>
      </div>
    );
  }

  if (changing) {
    const section = data.wording.sections[changing];
    const current = data.choices.find((c) => c.purpose === changing)?.answer;
    return (
      <div className="page narrow">
        <h1>{LABELS[changing]}</h1>
        <p className="muted">Your choice now: {current === 'yes' ? 'Yes' : 'No'}. Read this, then choose.</p>
        <LanguagePicker languages={data.wording.languages} value={language} onChange={setLanguage} />
        <article className="form-card mydata-wording">
          <h2>{t(section.title)}</h2>
          <p>{t(section.body)}</p>
        </article>
        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}
        <div className="mydata-yesno">
          <button type="button" className="button" disabled={busy} onClick={() => void answer(changing, 'no')}>
            No
          </button>
          <button type="button" className="button primary" disabled={busy} onClick={() => void answer(changing, 'yes')}>
            Yes, I agree
          </button>
        </div>
        <p>
          <button type="button" className="link-like" onClick={() => setChanging(null)}>
            Back
          </button>
        </p>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <h1>Your data</h1>
      {saved && (
        <div className="alert success" role="status">
          {saved}
        </div>
      )}

      <section className="stats-block">
        <h2>Your sharing choices</h2>
        <ul className="mydata-choices">
          {data.choices.map((c) => (
            <li key={c.purpose}>
              <div>
                <strong>{LABELS[c.purpose]}</strong>
                {c.since && <span className="muted small"> Since {formatDate(c.since)}</span>}
              </div>
              <span className={c.answer === 'yes' ? 'status status-approved' : 'status status-withdrawn'}>
                {c.answer === 'yes' ? 'Yes' : 'No'}
              </span>
              <button type="button" className="button" onClick={() => { setSaved(null); setChanging(c.purpose); }}>
                Change
              </button>
            </li>
          ))}
        </ul>
        <p className="muted small">
          A change applies from today. {t(data.wording.withdrawal)} Saying no never changes the care you receive.
          Screening and care, and insurance enrolment, are changed at your PHC.
        </p>
      </section>

      <section className="stats-block">
        <h2>How community data that could include yours was used</h2>
        {data.uses.length === 0 ? (
          <p>No approved use has included answers from your visits so far.</p>
        ) : (
          <ul className="plain-list">
            {data.uses.map((u) => (
              <li key={u.reference}>
                <strong>{u.title}</strong> by {u.organisation}, as {ACCESS_NAMES[u.accessType] ?? u.accessType}, from{' '}
                {formatDate(u.from)}
                {u.until ? ` to ${formatDate(u.until)}` : ''}. <Link to="/decisions">{u.reference}</Link>
              </li>
            ))}
          </ul>
        )}
        <p className="muted small">
          These are uses the community council approved, for a purpose you had said yes to at the time, covering your PHC
          and the dates of your visits. Your name was never shared.
        </p>
      </section>

      {data.phc && (
        <section className="stats-block">
          <h2>Your PHC</h2>
          <p>
            {data.phc.name}
            {data.phc.phone ? (
              <>
                . Call or text <a href={`tel:${data.phc.phone}`}>{data.phc.phone}</a> with your card code and date of birth
                to change a choice or ask a question.
              </>
            ) : (
              '. Ask there to change a choice or ask a question.'
            )}
          </p>
        </section>
      )}

      <div className="form-actions">
        <button type="button" className="button primary" onClick={leave}>
          Done, clear my details
        </button>
      </div>
    </div>
  );
}

function LanguagePicker({ languages, value, onChange }: { languages: Language[]; value: Language; onChange: (l: Language) => void }) {
  if (languages.length < 2) return null;
  return (
    <div className="mydata-langs" role="group" aria-label="Language">
      {languages.map((l) => (
        <button key={l} type="button" className={value === l ? 'button primary' : 'button'} onClick={() => onChange(l)}>
          {LANGUAGE_NAMES[l]}
        </button>
      ))}
    </div>
  );
}