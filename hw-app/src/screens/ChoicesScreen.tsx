import { useState, type FormEvent } from 'react';
import { CheckCircle2, Phone, UserRound } from 'lucide-react';
import { Frame, YesNo } from '../components/flow';
import { SignInAgain } from '../components/SignInAgain';
import { ErrorBox, Field } from '../components/ui';
import { ApiError, messageFrom } from '../lib/api';
import { changeChoice, lookUpChoices, type ChangeablePurpose, type ChangeSource, type PersonChoices } from '../lib/choices';
import { LANGUAGE_NAMES, textIn, type Language } from '../lib/content';
import type { DeviceInfo } from '../lib/db';
import { useOnline } from '../lib/hooks';

interface Props {
  device: DeviceInfo;
  onClose: () => void;
}

const LABELS: Record<ChangeablePurpose, string> = {
  planning: 'Community health planning',
  research: 'Approved research',
  ai: 'AI training',
};

export function ChoicesScreen({ device, onClose }: Props) {
  const online = useOnline();
  const [source, setSource] = useState<ChangeSource>('health_worker');
  const [code, setCode] = useState('');
  const [dob, setDob] = useState('');
  const [data, setData] = useState<PersonChoices | null>(null);
  const [language, setLanguage] = useState<Language>('en');
  const [changing, setChanging] = useState<ChangeablePurpose | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [today] = useState(() => new Date().toISOString().slice(0, 10));

  async function find(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!online) return setError('Connect to the internet to look someone up.');
    if (code.replace(/[^0-9a-z]/gi, '').length !== 8) return setError('The card code has 8 letters and numbers, such as FRDF-HZKR.');
    if (!dob) return setError('Enter their date of birth.');
    setBusy(true);
    setError(null);
    try {
      setData(await lookUpChoices(device.deviceId, code, dob));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return setNeedsSignIn(true);
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function answer(purpose: ChangeablePurpose, value: 'yes' | 'no') {
    setBusy(true);
    setError(null);
    try {
      const next = await changeChoice(device.deviceId, { code, dateOfBirth: dob, source, language, purpose, answer: value });
      setData(next);
      setSaved(next.changed.length ? `${LABELS[purpose]} is now ${value === 'yes' ? 'Yes' : 'No'}.` : 'No change: that was already their choice.');
      setChanging(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return setNeedsSignIn(true);
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  if (needsSignIn) {
    return (
      <Frame title="Sign in again" onClose={onClose}>
        <SignInAgain device={device} onDone={() => setNeedsSignIn(false)} />
      </Frame>
    );
  }

  /* 1. Find the person */
  if (!data) {
    return (
      <Frame
        title="Change someone’s choices"
        onClose={onClose}
        footer={
          <button type="submit" form="find-form" className="block" disabled={busy}>
            {busy ? 'Checking…' : 'Find their choices'}
          </button>
        }
      >
        <p className="lead">
          For someone at the PHC, or who called or texted the PHC line. They must give both the code on their card and
          their date of birth. Never change choices for someone who can’t give both.
        </p>
        <form id="find-form" onSubmit={find}>
          <fieldset className="choice-group">
            <legend>How did they ask?</legend>
            <div className="segmented">
              <button
                type="button"
                className={source === 'health_worker' ? 'segment active' : 'segment'}
                aria-pressed={source === 'health_worker'}
                onClick={() => setSource('health_worker')}
              >
                <UserRound size={16} aria-hidden="true" /> In person
              </button>
              <button
                type="button"
                className={source === 'phone_line' ? 'segment active' : 'segment'}
                aria-pressed={source === 'phone_line'}
                onClick={() => setSource('phone_line')}
              >
                <Phone size={16} aria-hidden="true" /> By phone or text
              </button>
            </div>
          </fieldset>
          <ErrorBox message={error} />
          <Field
            label="Code on their card"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="FRDF-HZKR"
            autoComplete="off"
            autoCapitalize="characters"
            required
          />
          <Field label="Their date of birth" type="date" max={today} value={dob} onChange={(e) => setDob(e.target.value)} required />
          {!online && <p className="hint">You’re offline. Looking someone up needs the internet.</p>}
        </form>
      </Frame>
    );
  }

  const t = (text: Parameters<typeof textIn>[0]) => textIn(text, language);

  /* 3. Read the wording, then ask */
  if (changing) {
    const section = data.wording.sections[changing];
    return (
      <Frame title={LABELS[changing]} onClose={() => setChanging(null)}>
        <p className="lead">
          {source === 'phone_line' ? 'Read this to them on the call, then ask.' : 'Read this to them, then ask.'}
        </p>
        <article className="consent-card">
          <h2>{t(section.title)}</h2>
          <p>{t(section.body)}</p>
        </article>
        <ErrorBox message={error} />
        <YesNo disabled={busy} onYes={() => void answer(changing, 'yes')} onNo={() => void answer(changing, 'no')} />
        <button type="button" className="text-button" onClick={() => setChanging(null)}>
          Back
        </button>
      </Frame>
    );
  }

  /* 2. Their current choices */
  return (
    <Frame
      title="Their choices"
      onClose={onClose}
      footer={
        <button type="button" className="block" onClick={onClose}>
          Done
        </button>
      }
    >
      <p className="lead">
        <strong>{data.person.name}</strong>
        {data.person.phc ? `, ${data.person.phc}` : ''}. Check this is the person you are talking to.
      </p>
      {data.wording.languages.length > 1 && (
        <fieldset className="choice-group">
          <legend>Language</legend>
          <div className="segmented">
            {data.wording.languages.map((l) => (
              <button
                key={l}
                type="button"
                className={language === l ? 'segment active' : 'segment'}
                aria-pressed={language === l}
                onClick={() => setLanguage(l)}
              >
                {LANGUAGE_NAMES[l]}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {saved && (
        <div className="alert success" role="status">
          <CheckCircle2 size={18} aria-hidden="true" /> {saved}
        </div>
      )}
      <ErrorBox message={error} />
      <ul className="choice-summary">
        {data.choices.map((c) => (
          <li key={c.purpose}>
            <span className="choice-name">{LABELS[c.purpose]}</span>
            <span className={c.answer === 'yes' ? 'choice-answer yes' : 'choice-answer no'}>{c.answer === 'yes' ? 'Yes' : 'No'}</span>
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setSaved(null);
                setChanging(c.purpose);
              }}
            >
              Change
            </button>
          </li>
        ))}
      </ul>
      <p className="hint">
        Screening and care, and insurance enrolment, are changed at a visit. Every change is recorded with your name
        {source === 'phone_line' ? ' and that it was made by phone' : ''}.
      </p>
    </Frame>
  );
}