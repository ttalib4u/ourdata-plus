import { useEffect, useState, type FormEvent } from 'react';
import { Ban, CalendarCheck, CheckCircle2, RotateCcw, ShieldCheck } from 'lucide-react';
import { Frame, YesNo } from '../components/flow';
import { ErrorBox, Field } from '../components/ui';
import { LANGUAGE_NAMES, textIn, type ConsentContent, type Language, type LocalText } from '../lib/content';
import type { DeviceInfo } from '../lib/db';
import { formatDay, type DueFollowUp } from '../lib/followUps';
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
  type ConsentMethod,
  type IdType,
  type Returning,
  type Visit,
} from '../lib/visits';
import { FollowUpStep } from './FollowUpStep';
import { ScreeningFlow } from './ScreeningFlow';
import { SharingFlow } from './SharingFlow';

type Step =
  | 'start'
  | 'underAge'
  | 'care'
  | 'declined'
  | 'details'
  | 'kadchma'
  | 'identity'
  | 'review'
  | 'screening'
  | 'followUp'
  | 'sharing'
  | 'done';

const PROGRESS: Partial<Record<Step, number>> = { start: 1, care: 2, details: 3, kadchma: 4, identity: 4, review: 5 };
const TOTAL = 5;

function progressOf(step: Step): [number, number] | undefined {
  const position = PROGRESS[step];
  return position === undefined ? undefined : [position, TOTAL];
}

function initialStep(existing?: Visit): Step {
  if (!existing) return 'start';
  if (existing.status === 'screened') return 'done';
  if (existing.step === 'done') return 'screening';
  return existing.step;
}

interface Props {
  device: DeviceInfo;
  dataKey: CryptoKey;
  existing?: Visit;
  /** Set when the visit is started from someone's follow-up: their details are pre-filled for checking. */
  followUp?: DueFollowUp;
  onClose: () => void;
}

function shortDate(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

export function VisitFlow({ device, dataKey, existing, followUp, onClose }: Props) {
  const [reference, setReference] = useState<ReferenceData | null | undefined>(undefined);
  const [visit, setVisit] = useState<Visit | null>(existing ?? null);
  const [step, setStep] = useState<Step>(initialStep(existing));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [language, setLanguage] = useState<Language>(existing?.language ?? 'en');
  const [method, setMethod] = useState<ConsentMethod | null>(existing?.consentMethod ?? null);
  const known = followUp?.person;
  const [dob, setDob] = useState(existing?.person.dateOfBirth ?? known?.dateOfBirth ?? '');
  const [dobEstimated, setDobEstimated] = useState(existing?.person.dobEstimated ?? known?.dobEstimated ?? false);
  const [firstName, setFirstName] = useState(existing?.person.firstName ?? known?.firstName ?? '');
  const [middleName, setMiddleName] = useState(existing?.person.middleName ?? known?.middleName ?? '');
  const [lastName, setLastName] = useState(existing?.person.lastName ?? known?.lastName ?? '');
  const [sex, setSex] = useState<'female' | 'male' | ''>(existing?.person.sex ?? known?.sex ?? '');
  const [phone, setPhone] = useState(existing?.person.phone ?? '');
  const [address, setAddress] = useState(existing?.person.address ?? '');
  const [community, setCommunity] = useState(existing?.person.community ?? known?.community ?? '');

  // A returning person: the visit joins their earlier record when it uploads.
  const returning: Returning | undefined =
    existing?.returning ??
    (followUp
      ? {
          followUpId: followUp.id,
          personCode: followUp.personCode,
          name: [followUp.person.firstName, followUp.person.lastName].filter(Boolean).join(' '),
          hasPhone: followUp.hasPhone,
          lastVisitAt: followUp.lastVisitAt,
        }
      : undefined);
  const [idType, setIdType] = useState<IdType>(existing?.identity?.type ?? 'nin');
  const [idNumber, setIdNumber] = useState(existing?.identity?.number ?? '');

  useEffect(() => {
    void getReference().then((r) => setReference(r ?? null));
  }, []);

  const consent = reference?.consent ? (reference.consent.content as ConsentContent) : null;
  const consentVersionId = reference?.consent?.id ?? '';
  const t = (text: LocalText | undefined) => textIn(text, language);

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

  async function saveOnly(next: Visit) {
    await saveVisit(dataKey, next);
    setVisit(next);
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

  if (!reference || !consent) {
    return (
      <Frame title="Not ready for visits" onClose={onClose}>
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
      <Frame
        title={returning ? 'Follow-up visit' : 'New visit'}
        progress={progressOf(step)}
        onClose={leave}
        footer={
          <button type="submit" form="start-form" className="block">
            Continue
          </button>
        }
      >
        <form id="start-form" onSubmit={submit}>
          {returning && (
            <div className="returning-note">
              <RotateCcw size={18} aria-hidden="true" />
              <span>
                <strong>{returning.name}</strong>, last seen {shortDate(returning.lastVisitAt)}. Check their date of birth
                and details with them; this visit joins their earlier record.
              </span>
            </div>
          )}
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
      </Frame>
    );
  }

  if (step === 'underAge') {
    return (
      <Frame title="Under 18" onClose={onClose}>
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
      if (!method) return;
      const created = newVisit({
        device,
        language,
        consentMethod: method,
        dateOfBirth: dob,
        dobEstimated,
        careConsent: answer('yes'),
        returning,
      });
      void persist(created, 'details');
    };
    return (
      <Frame title="Before we start" progress={progressOf(step)} onClose={leave}>
        <p className="lead">{t(consent.introduction)}</p>
        <article className="consent-card">
          <h2>{t(consent.sections.care.title)}</h2>
          <p>{t(consent.sections.care.body)}</p>
        </article>
        <fieldset className="choice-group">
          <legend>How was this explained?</legend>
          <div className="segmented">
            {(['read_aloud', 'self_read'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={method === m ? 'segment active' : 'segment'}
                aria-pressed={method === m}
                onClick={() => setMethod(m)}
              >
                {m === 'read_aloud' ? 'I read it aloud' : 'They read it themselves'}
              </button>
            ))}
          </div>
        </fieldset>
        <ErrorBox message={error} />
        <YesNo disabled={saving || !method} onYes={yes} onNo={() => setStep('declined')} />
        {!method && <p className="hint center-text">Choose how it was explained first.</p>}
      </Frame>
    );
  }

  if (step === 'declined') {
    return (
      <Frame title="No screening today" onClose={onClose}>
        <div className="end-state">
          <ShieldCheck size={44} aria-hidden="true" />
          <p className="lead">That’s their choice. Nothing has been saved, and their care continues exactly as usual.</p>
        </div>
        <button type="button" className="block" onClick={onClose}>
          Back to home
        </button>
      </Frame>
    );
  }

  if (!visit) {
    return (
      <Frame title="Something went wrong" onClose={onClose}>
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
        title="Personal details"
        progress={progressOf(step)}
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
            hint={
              returning?.hasPhone
                ? 'Leave blank to keep the number we already have.'
                : 'Used only to call them about follow-ups and referrals.'
            }
            autoComplete="off"
          />
          <Field label="Community where they live" value={community} onChange={(e) => setCommunity(e.target.value)} autoComplete="off" />
          <Field
            label="Address (optional)"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            hint={returning ? 'Leave blank to keep the address we already have.' : undefined}
            autoComplete="off"
          />
        </form>
      </Frame>
    );
  }

  /* 4. KADCHMA insurance consent, and ID only if they agree */
  if (step === 'kadchma') {
    return (
      <Frame title="Health insurance" progress={progressOf(step)} onClose={leave}>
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
        title="ID for insurance"
        progress={progressOf(step)}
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

  /* 5. Review, then on to screening */
  if (step === 'review') {
    const p = visit.person;
    const kadchma = visit.consents.kadchma?.answer;
    return (
      <Frame
        title="Check and save"
        progress={progressOf(step)}
        onClose={leave}
        footer={
          <button
            type="button"
            className="block"
            disabled={saving}
            onClick={() =>
              void persist(
                { ...visit, status: 'registered', step: 'screening', registeredAt: new Date().toISOString() },
                'screening',
              )
            }
          >
            {saving ? 'Saving…' : 'Save and start screening'}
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
            <dd>{p.phone || (visit.returning?.hasPhone ? 'Keep the one we have' : 'Not given')}</dd>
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
            <dt>Explained by</dt>
            <dd>{visit.consentMethod === 'self_read' ? 'Read by the person' : 'Read aloud by you'}</dd>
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

  /* 6. Screening */
  if (step === 'screening') {
    return (
      <ScreeningFlow
        visit={visit}
        language={language}
        reference={reference}
        save={saveOnly}
        onClose={leave}
        onFinished={() => setStep('followUp')}
      />
    );
  }

  /* 7. Follow-up booking */
  if (step === 'followUp') {
    return <FollowUpStep visit={visit} save={saveOnly} onClose={leave} onFinished={() => setStep('sharing')} />;
  }

  /* 8. Sharing choices */
  if (step === 'sharing') {
    return (
      <SharingFlow
        visit={visit}
        language={language}
        consent={consent}
        consentVersionId={consentVersionId}
        save={saveOnly}
        onClose={leave}
        onFinished={() => setStep('done')}
      />
    );
  }

  /* Done */
  return (
    <Frame title="Visit complete" onClose={onClose}>
      <div className="end-state good">
        <CheckCircle2 size={48} aria-hidden="true" />
        <p className="lead">
          {visit.person.firstName}’s visit is complete and saved encrypted on this phone. It will upload to the PHC when
          this phone syncs.
        </p>
      </div>
      {visit.receiptCode && (
        <section className="receipt">
          <span className="receipt-label">Code for their card</span>
          <strong className="receipt-code">{visit.receiptCode}</strong>
          <p>
            Write on their card: this code, their date of birth as you entered it ({visit.person.dateOfBirth}
            {visit.person.dobEstimated ? ', an estimate' : ''}), and the PHC line
            {reference?.phc.phone ? ` ${reference.phc.phone}` : ''}. With the code and date of birth they can check or
            change their choices on the OurData+ website, by calling or texting the PHC line, or at any visit.
          </p>
          {!reference?.phc.phone && <p className="hint">This PHC has no phone line yet. Ask your administrator to add it.</p>}
        </section>
      )}
      {visit.followUp && (
        <section className="receipt">
          <span className="receipt-label">
            <CalendarCheck size={16} aria-hidden="true" /> Follow-up visit
          </span>
          <strong className="receipt-code follow-up-date">{formatDay(visit.followUp.dueOn)}</strong>
          <p>Tell them this date, and write it on their card. It appears on your follow-up list when it’s near.</p>
        </section>
      )}
      {visit.referral && <p className="lead warn-text">Make sure the referral is followed up today.</p>}
      <button type="button" className="block" onClick={onClose}>
        Back to home
      </button>
    </Frame>
  );
}