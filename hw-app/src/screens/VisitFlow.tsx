import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Ban, CheckCircle2, ShieldCheck, X } from 'lucide-react';
import { ErrorBox, Field } from '../components/ui';
import { LANGUAGE_NAMES, textIn, type ConsentContent, type Language } from '../lib/content';
import type { DeviceInfo } from '../lib/db';
import { getReference, type ReferenceData } from '../lib/reference';
import {
  ageOn,
  ID_TYPES,
  idNumberProblem,
  maskId,
  newVisit,
  normalisePhone,
  phoneProblem,
  saveVisit,
  type ConsentAnswer,
  type IdType,
  type Visit,
} from '../lib/visits';

type Step = 'start' | 'underAge' | 'care' | 'declined' | 'details' | 'kadchma' | 'identity' | 'review' | 'done';

const PROGRESS: Partial<Record<Step, number>> = { start: 1, care: 2, details: 3, kadchma: 4, identity: 4, review: 5 };
const TOTAL = 5;

interface FrameProps {
  step: Step;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

function Frame({ step, title, onClose, children, footer }: FrameProps) {
  const position = PROGRESS[step];
  return (
    <div className="flow">
      <header className="flow-bar">
        <button type="button" className="icon-button" aria-label="Leave this visit" onClick={onClose}>
          <X size={22} />
        </button>
        {position !== undefined ? (
          <>
            <div
              className="flow-progress"
              role="progressbar"
              aria-label="Visit progress"
              aria-valuemin={1}
              aria-valuemax={TOTAL}
              aria-valuenow={position}
            >
              <span style={{ width: `${(position / TOTAL) * 100}%` }} />
            </div>
            <span className="flow-count">
              {position} of {TOTAL}
            </span>
          </>
        ) : (
          <span className="flow-spacer" />
        )}
      </header>
      <main className="flow-body">
        <h1>{title}</h1>
        {children}
      </main>
      {footer && <footer className="flow-footer">{footer}</footer>}
    </div>
  );
}

function YesNo({ onYes, onNo, disabled }: { onYes: () => void; onNo: () => void; disabled: boolean }) {
  return (
    <div className="yes-no">
      <button type="button" className="secondary" disabled={disabled} onClick={onNo}>
        No
      </button>
      <button type="button" disabled={disabled} onClick={onYes}>
        Yes, I agree
      </button>
    </div>
  );
}

interface Props {
  device: DeviceInfo;
  dataKey: CryptoKey;
  existing?: Visit;
  onClose: () => void;
}

export function VisitFlow({ device, dataKey, existing, onClose }: Props) {
  const [reference, setReference] = useState<ReferenceData | null | undefined>(undefined);
  const [visit, setVisit] = useState<Visit | null>(existing ?? null);
  const [step, setStep] = useState<Step>(existing && existing.step !== 'done' ? existing.step : 'start');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [language, setLanguage] = useState<Language>(existing?.language ?? 'en');
  const [dob, setDob] = useState(existing?.person.dateOfBirth ?? '');
  const [dobEstimated, setDobEstimated] = useState(existing?.person.dobEstimated ?? false);
  const [firstName, setFirstName] = useState(existing?.person.firstName ?? '');
  const [middleName, setMiddleName] = useState(existing?.person.middleName ?? '');
  const [lastName, setLastName] = useState(existing?.person.lastName ?? '');
  const [sex, setSex] = useState<'female' | 'male' | ''>(existing?.person.sex ?? '');
  const [phone, setPhone] = useState(existing?.person.phone ?? '');
  const [address, setAddress] = useState(existing?.person.address ?? '');
  const [community, setCommunity] = useState(existing?.person.community ?? '');
  const [idType, setIdType] = useState<IdType>(existing?.identity?.type ?? 'nin');
  const [idNumber, setIdNumber] = useState(existing?.identity?.number ?? '');

  useEffect(() => {
    void getReference().then((r) => setReference(r ?? null));
  }, []);

  const consent = reference?.consent ? (reference.consent.content as ConsentContent) : null;
  const consentVersionId = reference?.consent?.id ?? '';
  const t = (text: Parameters<typeof textIn>[0]) => textIn(text, language);

  function answer(value: 'yes' | 'no'): ConsentAnswer {
    return { answer: value, at: new Date().toISOString(), consentVersionId, language };
  }

  async function persist(next: Visit, nextStep: Step) {
    setSaving(true);
    setError(null);
    try {
      await saveVisit(dataKey, next);
      setVisit(next);
      setStep(nextStep);
    } catch {
      setError('Could not save on this phone. Try again.');
    } finally {
      setSaving(false);
    }
  }

  function leave() {
    const message = visit
      ? 'Leave this visit? It’s saved on this phone, and you can continue it from the home screen.'
      : 'Leave this visit? Nothing has been saved yet.';
    if (step === 'done' || step === 'underAge' || step === 'declined' || window.confirm(message)) onClose();
  }

  if (reference === undefined) {
    return <div className="loading">Opening the visit…</div>;
  }

  if (!consent) {
    return (
      <Frame step="declined" title="Not ready for visits" onClose={onClose}>
        <p className="lead">
          This phone doesn’t have published consent wording yet. Go back and tap “Update now”, or ask your administrator.
        </p>
      </Frame>
    );
  }

  /* 1. Language and date of birth */
  if (step === 'start') {
    const today = new Date().toISOString().slice(0, 10);
    const submit = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!dob) return setError('Enter the person’s date of birth.');
      const age = ageOn(dob);
      if (age > 120 || dob > today) return setError('Check the date of birth.');
      setError(null);
      setStep(age < 18 ? 'underAge' : 'care');
    };
    return (
      <Frame step={step} title="New visit" onClose={leave}>
        <form id="start-form" onSubmit={submit}>
          {consent.languages.length > 1 && (
            <fieldset className="choice-group">
              <legend>Language for this visit</legend>
              <div className="segmented">
                {consent.languages.map((l) => (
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
          <ErrorBox message={error} />
          <Field label="Date of birth" type="date" max={today} value={dob} onChange={(e) => setDob(e.target.value)} required />
          <label className="check-row">
            <input type="checkbox" checked={dobEstimated} onChange={(e) => setDobEstimated(e.target.checked)} />
            The date of birth is an estimate
          </label>
          <p className="hint">OurData+ is only for people aged 18 and over.</p>
        </form>
        <div className="flow-actions">
          <button type="submit" form="start-form" className="block">
            Continue
          </button>
        </div>
      </Frame>
    );
  }

  if (step === 'underAge') {
    return (
      <Frame step={step} title="Under 18" onClose={onClose}>
        <div className="end-state">
          <Ban size={44} aria-hidden="true" />
          <p className="lead">
            OurData+ is only for people aged 18 and over. Nothing has been saved. Continue their care as usual.
          </p>
        </div>
        <button type="button" className="block" onClick={onClose}>
          Back to home
        </button>
      </Frame>
    );
  }

  /* 2. Introduction and consent to screening and the care record */
  if (step === 'care') {
    const yes = () => {
      const created = newVisit({ device, language, dateOfBirth: dob, dobEstimated, careConsent: answer('yes') });
      void persist(created, 'details');
    };
    return (
      <Frame step={step} title="Before we start" onClose={leave}>
        <p className="lead">{t(consent.introduction)}</p>
        <article className="consent-card">
          <h2>{t(consent.sections.care.title)}</h2>
          <p>{t(consent.sections.care.body)}</p>
        </article>
        <ErrorBox message={error} />
        <YesNo disabled={saving} onYes={yes} onNo={() => setStep('declined')} />
      </Frame>
    );
  }

  if (step === 'declined') {
    return (
      <Frame step={step} title="No screening today" onClose={onClose}>
        <div className="end-state">
          <ShieldCheck size={44} aria-hidden="true" />
          <p className="lead">
            That’s their choice. Nothing has been saved, and their care continues exactly as usual.
          </p>
        </div>
        <button type="button" className="block" onClick={onClose}>
          Back to home
        </button>
      </Frame>
    );
  }

  if (!visit) {
    return (
      <Frame step="declined" title="Something went wrong" onClose={onClose}>
        <p className="lead">This visit could not be opened. Start a new visit from the home screen.</p>
      </Frame>
    );
  }

  /* 3. Personal details */
  if (step === 'details') {
    const submit = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (firstName.trim().length < 2 || lastName.trim().length < 2) return setError('Enter the first and last name.');
      if (!sex) return setError('Choose female or male.');
      const problem = phoneProblem(phone);
      if (problem) return setError(problem);
      void persist(
        {
          ...visit,
          step: 'kadchma',
          person: {
            ...visit.person,
            firstName: firstName.trim(),
            middleName: middleName.trim(),
            lastName: lastName.trim(),
            sex,
            phone: normalisePhone(phone),
            address: address.trim(),
            community: community.trim(),
          },
        },
        'kadchma',
      );
    };
    return (
      <Frame
        step={step}
        title="Personal details"
        onClose={leave}
        footer={
          <button type="submit" form="details-form" className="block" disabled={saving}>
            {saving ? 'Saving…' : 'Continue'}
          </button>
        }
      >
        <form id="details-form" onSubmit={submit}>
          <ErrorBox message={error} />
          <Field label="First name" value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="off" required />
          <Field label="Middle name (optional)" value={middleName} onChange={(e) => setMiddleName(e.target.value)} autoComplete="off" />
          <Field label="Last name" value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="off" required />
          <fieldset className="choice-group">
            <legend>Sex</legend>
            <div className="segmented">
              {(['female', 'male'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  className={sex === value ? 'segment active' : 'segment'}
                  aria-pressed={sex === value}
                  onClick={() => setSex(value)}
                >
                  {value === 'female' ? 'Female' : 'Male'}
                </button>
              ))}
            </div>
          </fieldset>
          <Field
            label="Phone (optional)"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            hint="Used to send their consent receipt by SMS."
            autoComplete="off"
          />
          <Field label="Community where they live" value={community} onChange={(e) => setCommunity(e.target.value)} autoComplete="off" />
          <Field label="Address (optional)" value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="off" />
        </form>
      </Frame>
    );
  }

  /* 4. KADCHMA insurance consent, and ID only if they agree */
  if (step === 'kadchma') {
    return (
      <Frame step={step} title="Health insurance" onClose={leave}>
        <article className="consent-card">
          <h2>{t(consent.sections.kadchma.title)}</h2>
          <p>{t(consent.sections.kadchma.body)}</p>
        </article>
        <ErrorBox message={error} />
        <YesNo
          disabled={saving}
          onYes={() =>
            void persist({ ...visit, step: 'identity', consents: { ...visit.consents, kadchma: answer('yes') } }, 'identity')
          }
          onNo={() =>
            void persist(
              { ...visit, step: 'review', identity: undefined, consents: { ...visit.consents, kadchma: answer('no') } },
              'review',
            )
          }
        />
        <button type="button" className="text-button" onClick={() => setStep('details')}>
          Back
        </button>
      </Frame>
    );
  }

  if (step === 'identity') {
    const submit = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const problem = idNumberProblem(idType, idNumber);
      if (problem) return setError(problem);
      void persist(
        { ...visit, step: 'review', identity: { type: idType, number: idNumber.replace(/\s/g, '').toUpperCase() } },
        'review',
      );
    };
    return (
      <Frame
        step={step}
        title="ID for insurance"
        onClose={leave}
        footer={
          <button type="submit" form="identity-form" className="block" disabled={saving}>
            {saving ? 'Saving…' : 'Continue'}
          </button>
        }
      >
        <p className="lead">Only needed because they agreed to insurance enrolment.</p>
        <form id="identity-form" onSubmit={submit}>
          <ErrorBox message={error} />
          <div className="field">
            <label htmlFor="id-type">Type of ID</label>
            <select id="id-type" value={idType} onChange={(e) => setIdType(e.target.value as IdType)}>
              {(Object.keys(ID_TYPES) as IdType[]).map((type) => (
                <option key={type} value={type}>
                  {ID_TYPES[type]}
                </option>
              ))}
            </select>
          </div>
          <Field
            label="ID number"
            value={idNumber}
            onChange={(e) => setIdNumber(e.target.value)}
            inputMode={idType === 'nin' ? 'numeric' : 'text'}
            autoComplete="off"
            required
          />
        </form>
        <button type="button" className="text-button" onClick={() => setStep('kadchma')}>
          Back
        </button>
      </Frame>
    );
  }

  /* 5. Review and save */
  if (step === 'review') {
    const p = visit.person;
    const kadchma = visit.consents.kadchma?.answer;
    return (
      <Frame
        step={step}
        title="Check and save"
        onClose={leave}
        footer={
          <button
            type="button"
            className="block"
            disabled={saving}
            onClick={() =>
              void persist(
                { ...visit, status: 'registered', step: 'done', registeredAt: new Date().toISOString() },
                'done',
              )
            }
          >
            {saving ? 'Saving…' : 'Save registration'}
          </button>
        }
      >
        <ErrorBox message={error} />
        <section className="review-card">
          <div className="review-head">
            <h2>Person</h2>
            <button type="button" className="link-button" onClick={() => setStep('details')}>
              Change
            </button>
          </div>
          <dl className="facts">
            <dt>Name</dt>
            <dd>{[p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ')}</dd>
            <dt>Date of birth</dt>
            <dd>
              {p.dateOfBirth}
              {p.dobEstimated ? ' (estimate)' : ''}
            </dd>
            <dt>Sex</dt>
            <dd>{p.sex === 'female' ? 'Female' : 'Male'}</dd>
            <dt>Phone</dt>
            <dd>{p.phone || 'Not given'}</dd>
            <dt>Community</dt>
            <dd>{p.community || 'Not given'}</dd>
          </dl>
        </section>
        <section className="review-card">
          <div className="review-head">
            <h2>Choices</h2>
            <button type="button" className="link-button" onClick={() => setStep('kadchma')}>
              Change
            </button>
          </div>
          <dl className="facts">
            <dt>Screening and care record</dt>
            <dd className="good">Agreed</dd>
            <dt>Insurance (KADCHMA)</dt>
            <dd className={kadchma === 'yes' ? 'good' : undefined}>{kadchma === 'yes' ? 'Agreed' : 'Declined'}</dd>
            {visit.identity && (
              <>
                <dt>{ID_TYPES[visit.identity.type]}</dt>
                <dd>{maskId(visit.identity.number)}</dd>
              </>
            )}
          </dl>
        </section>
      </Frame>
    );
  }

  /* Done */
  return (
    <Frame step={step} title="Registered" onClose={onClose}>
      <div className="end-state good">
        <CheckCircle2 size={48} aria-hidden="true" />
        <p className="lead">
          {visit.person.firstName} is registered. The record is encrypted on this phone. Screening will be added to this
          step in the next update.
        </p>
      </div>
      <button type="button" className="block" onClick={onClose}>
        Back to home
      </button>
    </Frame>
  );
}