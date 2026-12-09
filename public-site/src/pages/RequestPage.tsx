import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Copy } from 'lucide-react';
import { Check, CheckList, ChoiceCards, TextInput, YesNoField } from '../components/fields';
import { api, ApiError, messageFrom } from '../lib/api';
import {
  ACCESS_TYPES,
  ANALYSES, 
  ANALYSIS_NEEDS,
  DATA_FIELDS,
  DECLARATIONS,
  EMPTY_FORM,
  ETHICS_STATUSES,
  ORG_TYPES,
  PURPOSES,
  toPayload,
  type Analysis,
  type DataField,
  type DeclarationKey,
  type EthicsStatus,
  type OrgType,
  type Options,
  type RequestForm,
} from '../lib/request';

const STEPS = ['About you', 'Your project', 'Data you need', 'Ethics and law', 'Benefits and commitments', 'Check and send'];

function problemsFor(step: number, f: RequestForm): string[] {
  const p: string[] = [];
  if (step === 0) {
    if (f.orgName.trim().length < 2) p.push('Enter your organisation’s name.');
    if (!f.orgType) p.push('Choose the type of organisation.');
    if (f.contactName.trim().length < 2) p.push('Enter your name.');
    if (!/^\S+@\S+\.\S+$/.test(f.contactEmail.trim())) p.push('Enter a valid email address.');
    if (f.country.trim().length < 2) p.push('Enter your country.');
  }
  if (step === 1) {
    if (f.title.trim().length < 5) p.push('Give the project a title.');
    if (!f.purpose) p.push('Choose what the data is for.');
    if (f.summary.trim().length < 30) p.push('Write a plain-language summary of at least 30 characters.');
    if (f.description.trim().length < 50) p.push('Describe the project in at least 50 characters.');
    if (f.commercial === null) p.push('Say whether the project is commercial.');
  }
  if (step === 2) {
    if (!f.accessType) p.push('Choose how you need to access the data.');
    if (f.tools.length === 0) p.push('Choose at least one questionnaire.');
    if (f.fields.length === 0) p.push('Choose at least one kind of data.');
    if ((f.accessType === 'aggregate' || f.accessType === 'statistics') && f.fields.includes('item_answers')) {
      p.push('Answers to individual questions are only available in synthetic data or an anonymised extract.');
    }
    if (f.accessType === 'statistics') {
      if (f.analyses.length === 0) p.push('Choose at least one analysis.');
      for (const a of f.analyses) {
        const need = ANALYSIS_NEEDS[a];
        const missing = need.fields.filter((x) => !f.fields.includes(x)).map((x) => DATA_FIELDS[x].toLowerCase());
        if (missing.length) p.push(`“${ANALYSES[a].title}” needs: ${missing.join(', ')}.`);
        if (need.anyOf && !need.anyOf.some((x) => f.fields.includes(x))) {
          p.push(`“${ANALYSES[a].title}” needs ${need.anyOf.map((x) => DATA_FIELDS[x].toLowerCase()).join(' or ')}.`);
        }
        if (need.minTools && f.tools.length < need.minTools) {
          p.push(`“${ANALYSES[a].title}” needs at least ${need.minTools} questionnaires.`);
        }
      }
    }
    if (!f.allPhcs && f.phcIds.length === 0) p.push('Choose at least one PHC, or all PHCs.');
    if (!f.periodFrom || !f.periodTo) p.push('Give the period the data should cover.');
    else if (f.periodFrom > f.periodTo) p.push('The period must start before it ends.');
    const months = Number(f.durationMonths);
    if (!Number.isInteger(months) || months < 1 || months > 36) p.push('Access lasts 1 to 36 months.');
  }
  if (step === 3) {
    if (!f.ethicsStatus) p.push('Choose the ethics approval status.');
    if (f.ethicsStatus && f.ethicsStatus !== 'not_required' && !f.ethicsCommittee.trim()) p.push('Name the ethics committee.');
    if (f.ethicsStatus === 'approved' && !f.ethicsReference.trim()) p.push('Give the ethics approval reference.');
    if (f.leavesNigeria === null) p.push('Say whether data would leave Nigeria.');
    if (f.leavesNigeria && (!f.destination.trim() || f.safeguards.trim().length < 20)) {
      p.push('Give the destination and describe the safeguards.');
    }
  }
  if (step === 4) {
    if (f.benefits.trim().length < 20) p.push('Describe what the community would receive.');
    if (f.fee && Number.isNaN(Number(f.fee.replace(/[,\s]/g, '')))) p.push('Enter the access fee as a number.');
    if (!Object.values(f.declarations).every(Boolean)) p.push('Agree to every commitment to continue.');
  }
  return p;
}

function toggle<T>(list: T[], item: T, on: boolean): T[] {
  return on ? [...new Set([...list, item])] : list.filter((x) => x !== item);
}

interface Submitted {
  reference: string;
  trackingKey: string;
}

export function RequestPage() {
  const [form, setForm] = useState<RequestForm>(EMPTY_FORM);
  const [step, setStep] = useState(0);
  const [problems, setProblems] = useState<string[]>([]);
  const [options, setOptions] = useState<Options | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState<Submitted | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api<Options>('/options')
      .then(setOptions)
      .catch((err) => setOptionsError(messageFrom(err)));
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step, submitted]);

  const set = <K extends keyof RequestForm>(key: K, value: RequestForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  function next() {
    const found = problemsFor(step, form);
    setProblems(found);
    if (found.length === 0) setStep((s) => s + 1);
  }

  function back() {
    setProblems([]);
    setStep((s) => s - 1);
  }

  async function send() {
    for (let s = 0; s < STEPS.length - 1; s++) {
      const found = problemsFor(s, form);
      if (found.length > 0) {
        setStep(s);
        setProblems(found);
        return;
      }
    }
    setSending(true);
    setProblems([]);
    try {
      setSubmitted(await api<Submitted>('/requests', { method: 'POST', body: toPayload(form) }));
    } catch (err) {
      if (err instanceof ApiError && err.issues.length > 0) setProblems(err.issues.map((i) => i.message));
      else setProblems([messageFrom(err)]);
    } finally {
      setSending(false);
    }
  }

  if (submitted) {
    return (
      <div className="page narrow">
        <div className="success">
          <CheckCircle2 size={44} aria-hidden="true" />
          <h1>Request sent</h1>
          <p>
            Thank you. The PHC safety committee checks it first, then the community council decides. Save both of these:
            you need them to track your request, and the key is shown only now.
          </p>
        </div>
        <dl className="key-card">
          <dt>Reference</dt>
          <dd>{submitted.reference}</dd>
          <dt>Private tracking key</dt>
          <dd>{submitted.trackingKey}</dd>
        </dl>
        <div className="actions">
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              void navigator.clipboard
                .writeText(`OurData+ data request\nReference: ${submitted.reference}\nTracking key: ${submitted.trackingKey}`)
                .then(() => setCopied(true));
            }}
          >
            <Copy size={16} aria-hidden="true" />
            {copied ? 'Copied' : 'Copy both'}
          </button>
          <Link to="/track" className="button primary">
            Track your request
          </Link>
        </div>
        <p className="hint">Keep the private key secret. Anyone with it can see your request’s progress.</p>
      </div>
    );
  }

  return (
    <div className="page form-page">
      <div className="form-head">
        <h1>Request access to data</h1>
        <p className="lead">
          Step {step + 1} of {STEPS.length}: {STEPS[step]}
        </p>
        <div className="progress" aria-hidden="true">
          <span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
      </div>

      {optionsError && <div className="alert error">{optionsError}</div>}
      {problems.length > 0 && (
        <div className="alert error" role="alert">
          <strong>Please fix the following:</strong>
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      <form
        className="form-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (step < STEPS.length - 1) next();
          else void send();
        }}
      >
        {/* Hidden from people; spam tools fill it in */}
        <div className="trap" aria-hidden="true">
          <label>
            Website
            <input tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set('website', e.target.value)} />
          </label>
        </div>

        {step === 0 && (
          <>
            <TextInput label="Organisation" value={form.orgName} onChange={(v) => set('orgName', v)} maxLength={160} autoComplete="organization" />
            <div className="field">
              <label htmlFor="org-type">Type of organisation</label>
              <select id="org-type" value={form.orgType} onChange={(e) => set('orgType', e.target.value as OrgType)}>
                <option value="">Choose one</option>
                {(Object.keys(ORG_TYPES) as OrgType[]).map((key) => (
                  <option key={key} value={key}>
                    {ORG_TYPES[key]}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid-2">
              <TextInput label="Your name" value={form.contactName} onChange={(v) => set('contactName', v)} maxLength={120} autoComplete="name" />
              <TextInput label="Email" type="email" value={form.contactEmail} onChange={(v) => set('contactEmail', v)} maxLength={200} inputMode="email" autoComplete="email" />
              <TextInput label="Phone" optional type="tel" value={form.contactPhone} onChange={(v) => set('contactPhone', v)} maxLength={30} inputMode="tel" autoComplete="tel" />
              <TextInput label="Country" value={form.country} onChange={(v) => set('country', v)} maxLength={80} autoComplete="country-name" />
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <TextInput label="Project title" value={form.title} onChange={(v) => set('title', v)} maxLength={160} />
            <ChoiceCards legend="What is the data for?" value={form.purpose} options={PURPOSES} onChange={(v) => set('purpose', v)} />
            <TextInput
              label="Plain-language summary"
              hint="The council reads this first. Write it for someone without a research background: what you want to learn, and why it matters to the community."
              multiline
              rows={4}
              maxLength={600}
              value={form.summary}
              onChange={(v) => set('summary', v)}
            />
            <TextInput
              label="Full description"
              hint="Methods, questions, who will see the data, and how results will be used."
              multiline
              rows={8}
              maxLength={6000}
              value={form.description}
              onChange={(v) => set('description', v)}
            />
            <YesNoField
              legend="Is this project commercial?"
              hint="For example, building a product you will sell. Commercial use is not refused, but the council weighs it."
              value={form.commercial}
              onChange={(v) => set('commercial', v)}
            />
          </>
        )}

        {step === 2 && (
          <>
            <ChoiceCards legend="How do you need to access the data?" value={form.accessType} options={ACCESS_TYPES} onChange={(v) => set('accessType', v)} />
            {form.accessType === 'statistics' && (
              <CheckList legend="Analyses" hint="The system runs only the analyses you choose and approve. Each one needs certain kinds of data, chosen below.">
                {(Object.keys(ANALYSES) as Analysis[]).map((key) => (
                  <Check key={key} checked={form.analyses.includes(key)} onChange={(on) => set('analyses', toggle(form.analyses, key, on))}>
                    <strong>{ANALYSES[key].title}</strong>
                    <span className="check-detail">
                      {ANALYSES[key].detail} Needs {ANALYSES[key].needs}.
                    </span>
                  </Check>
                ))}
              </CheckList>
            )}
            <CheckList legend="Questionnaires">
              {!options && !optionsError && <p className="hint">Loading…</p>}
              {options?.tools.length === 0 && <p className="hint">No questionnaires are in use yet.</p>}
              {options?.tools.map((tool) => (
                <Check key={tool.code} checked={form.tools.includes(tool.code)} onChange={(on) => set('tools', toggle(form.tools, tool.code, on))}>
                  {tool.name}
                </Check>
              ))}
            </CheckList>
            <CheckList legend="Kinds of data" hint="Ask only for what you need. Every extra kind of data makes approval harder.">
              {(Object.keys(DATA_FIELDS) as DataField[]).map((key) => (
                <Check key={key} checked={form.fields.includes(key)} onChange={(on) => set('fields', toggle(form.fields, key, on))}>
                  {DATA_FIELDS[key]}
                </Check>
              ))}
            </CheckList>
            <CheckList legend="Which PHCs">
              <Check checked={form.allPhcs} onChange={(on) => set('allPhcs', on)}>
                All PHCs in the pilot
              </Check>
              {!form.allPhcs &&
                options?.phcs.map((phc) => (
                  <Check key={phc.id} checked={form.phcIds.includes(phc.id)} onChange={(on) => set('phcIds', toggle(form.phcIds, phc.id, on))}>
                    {phc.name}, {phc.lga}
                  </Check>
                ))}
            </CheckList>
            <div className="grid-3">
              <TextInput label="Data from" type="date" value={form.periodFrom} onChange={(v) => set('periodFrom', v)} />
              <TextInput label="Data until" type="date" value={form.periodTo} onChange={(v) => set('periodTo', v)} />
              <TextInput label="Access for (months)" type="number" inputMode="numeric" value={form.durationMonths} onChange={(v) => set('durationMonths', v)} />
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div className="field">
              <label htmlFor="ethics-status">Ethics approval</label>
              <select id="ethics-status" value={form.ethicsStatus} onChange={(e) => set('ethicsStatus', e.target.value as EthicsStatus)}>
                <option value="">Choose one</option>
                {(Object.keys(ETHICS_STATUSES) as EthicsStatus[]).map((key) => (
                  <option key={key} value={key}>
                    {ETHICS_STATUSES[key]}
                  </option>
                ))}
              </select>
              {form.purpose !== 'planning' && form.ethicsStatus === 'not_required' && (
                <p className="hint warn">Research and AI requests almost always need ethics approval. The safety committee will check this.</p>
              )}
            </div>
            {form.ethicsStatus && form.ethicsStatus !== 'not_required' && (
              <div className="grid-2">
                <TextInput label="Ethics committee" value={form.ethicsCommittee} onChange={(v) => set('ethicsCommittee', v)} maxLength={200} />
                <TextInput
                  label="Approval reference"
                  optional={form.ethicsStatus === 'pending'}
                  value={form.ethicsReference}
                  onChange={(v) => set('ethicsReference', v)}
                  maxLength={100}
                />
                <TextInput label="Approval valid until" optional type="date" value={form.ethicsExpires} onChange={(v) => set('ethicsExpires', v)} />
              </div>
            )}
            <YesNoField
              legend="Would any data, even anonymised, leave Nigeria?"
              hint="Including storage or analysis on servers outside Nigeria."
              value={form.leavesNigeria}
              onChange={(v) => set('leavesNigeria', v)}
            />
            {form.leavesNigeria && (
              <>
                <TextInput label="Destination country" value={form.destination} onChange={(v) => set('destination', v)} maxLength={120} />
                <TextInput
                  label="Safeguards"
                  hint="How the data stays protected there, and the legal basis for the transfer under the Nigeria Data Protection Act."
                  multiline
                  rows={4}
                  maxLength={2000}
                  value={form.safeguards}
                  onChange={(v) => set('safeguards', v)}
                />
              </>
            )}
          </>
        )}

        {step === 4 && (
          <>
            <TextInput
              label="What would the community receive?"
              hint="For example findings explained at a town hall meeting, services, equipment for the PHCs, or training."
              multiline
              rows={5}
              maxLength={3000}
              value={form.benefits}
              onChange={(v) => set('benefits', v)}
            />
            <TextInput
              label="Access fee offered, in naira"
              optional
              hint="Fees go into the community benefit fund, which the council spends on the two health centres."
              inputMode="decimal"
              value={form.fee}
              onChange={(v) => set('fee', v)}
            />
            <CheckList legend="Your commitments" hint="All are required.">
              {(Object.keys(DECLARATIONS) as DeclarationKey[]).map((key) => (
                <Check
                  key={key}
                  checked={form.declarations[key]}
                  onChange={(on) => set('declarations', { ...form.declarations, [key]: on })}
                >
                  {DECLARATIONS[key]}
                </Check>
              ))}
            </CheckList>
          </>
        )}

        {step === 5 && (
          <div className="review">
            <section>
              <h2>About you</h2>
              <p>
                {form.contactName}, {form.orgName} ({form.orgType && ORG_TYPES[form.orgType]}), {form.contactEmail}
              </p>
            </section>
            <section>
              <h2>{form.title}</h2>
              <p className="muted">{form.purpose && PURPOSES[form.purpose].title}{form.commercial ? ', commercial' : ''}</p>
              <p>{form.summary}</p>
            </section>
            <section>
              <h2>Data</h2>
              <p>
                {form.accessType && ACCESS_TYPES[form.accessType].title}: {form.fields.map((f) => DATA_FIELDS[f].toLowerCase()).join(', ')} from{' '}
                {form.tools.join(' and ')}, {form.allPhcs ? 'all PHCs' : `${form.phcIds.length} PHC(s)`}, {form.periodFrom} to {form.periodTo}, for{' '}
                {form.durationMonths} months.
              </p>
              {form.accessType === 'statistics' && (
                <p>Analyses: {form.analyses.map((a) => ANALYSES[a].title.toLowerCase()).join(', ')}.</p>
              )}
            </section>
            <section>
              <h2>Ethics and law</h2>
              <p>
                {form.ethicsStatus && ETHICS_STATUSES[form.ethicsStatus]}
                {form.ethicsCommittee ? `, ${form.ethicsCommittee}` : ''}
                {form.ethicsReference ? ` (${form.ethicsReference})` : ''}.{' '}
                {form.leavesNigeria ? `Data would leave Nigeria for ${form.destination}.` : 'Data stays in Nigeria.'}
              </p>
            </section>
            <section>
              <h2>Benefits</h2>
              <p>
                {form.benefits}
                {form.fee ? ` Access fee offered: ₦${Number(form.fee.replace(/[,\s]/g, '')).toLocaleString('en-NG')}.` : ''}
              </p>
            </section>
          </div>
        )}

        <div className="form-actions">
          {step > 0 ? (
            <button type="button" className="button secondary" onClick={back}>
              <ArrowLeft size={16} aria-hidden="true" />
              Back
            </button>
          ) : (
            <span />
          )}
          <button type="submit" className="button primary" disabled={sending}>
            {step < STEPS.length - 1 ? (
              <>
                Continue
                <ArrowRight size={16} aria-hidden="true" />
              </>
            ) : sending ? (
              'Sending…'
            ) : (
              'Send request'
            )}
          </button>
        </div>
      </form>
    </div>
  );
}