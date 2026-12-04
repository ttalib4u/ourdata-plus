import { useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Languages, Phone } from 'lucide-react';
import { Frame } from '../components/flow';
import { ErrorBox } from '../components/ui';
import { LANGUAGE_NAMES, textIn, type Language, type LocalText } from '../lib/content';
import type { ReferenceData } from '../lib/reference';
import { evaluate, optionsFor, scoreRange, type Answers, type ToolDefinition, type TriggeredRisk } from '../lib/screening';
import { addReferralReasons, type ToolResult, type Visit } from '../lib/visits';

interface Props {
  visit: Visit;
  language: Language;
  reference: ReferenceData;
  save: (visit: Visit) => Promise<void>;
  onClose: () => void;
  onFinished: () => void;
}

/** Answers for questions that come before the given question, in the tool's order. */
function keepBefore(def: ToolDefinition, answers: Answers, questionId: string): Answers {
  const order = def.questions.map((q) => q.id);
  const limit = order.indexOf(questionId);
  const kept: Answers = {};
  for (const [id, value] of Object.entries(answers)) {
    if (order.indexOf(id) < limit) kept[id] = value;
  }
  return kept;
}

/** Records the current questionnaire's result and moves to the next one, or to the summary. */
function finishTool(visit: Visit, answers: Answers, complete: boolean, stopAll: boolean): Visit {
  const screening = visit.screening!;
  const current = screening.current!;
  const tool = screening.tools[current.index];
  const ev = evaluate(tool.definition, answers);

  const withReferral = addReferralReasons(
    visit,
    ev.risks.map((r) => ({ toolCode: tool.code, riskId: r.id, level: r.level, message: r.message })),
  );

  const results = [...screening.results];
  if (complete || Object.keys(answers).length > 0) {
    const result: ToolResult = {
      versionId: tool.versionId,
      toolId: tool.toolId,
      code: tool.code,
      name: tool.name,
      version: tool.version,
      answers,
      score: ev.score,
      maxScore: scoreRange(tool.definition).max,
      band: ev.band ? { id: ev.band.id, label: ev.band.label } : null,
      risks: ev.risks,
      complete,
      completedAt: new Date().toISOString(),
    };
    results.push(result);
  }

  const nextIndex = current.index + 1;
  const nextCurrent =
    !stopAll && nextIndex < screening.tools.length
      ? { index: nextIndex, answers: {}, acknowledged: [], started: false }
      : null;

  return { ...withReferral, screening: { ...screening, results, current: nextCurrent } };
}

function ResultCard({ result, t }: { result: ToolResult; t: (text?: LocalText) => string }) {
  const hasUrgent = result.risks.some((r) => r.level === 'urgent');
  const hasHigh = result.risks.some((r) => r.level === 'high');
  return (
    <section className="result-card">
      <div className="result-head">
        <h2>{result.name}</h2>
        {!result.complete && <span className="badge warn">Stopped early</span>}
      </div>
      <p className="result-score">
        <strong>{result.score}</strong> of {result.maxScore}
      </p>
      <p className="result-band">{result.band ? t(result.band.label) : 'No severity band for this score'}</p>
      {(hasUrgent || hasHigh) && (
        <p className={hasUrgent ? 'result-risk urgent' : 'result-risk'}>
          <AlertTriangle size={16} aria-hidden="true" />
          {hasUrgent ? 'Urgent risk found' : 'Referral advised'}
        </p>
      )}
    </section>
  );
}

function LanguageNotice({ def, language, name }: { def: ToolDefinition; language: Language; name: string }) {
  if (def.languages.includes(language)) return null;
  return (
    <p className="language-notice">
      <Languages size={18} aria-hidden="true" />
      {name} isn’t available in {LANGUAGE_NAMES[language]} yet, so it shows in English. Read each question in English, or
      explain carefully without changing its meaning.
    </p>
  );
}

export function ScreeningFlow({ visit, language, reference, save, onClose, onFinished }: Props) {
  const [selected, setSelected] = useState<string[]>(reference.tools.map((tool) => tool.versionId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alert, setAlert] = useState<TriggeredRisk[] | null>(null);

  const t = (text?: LocalText) => textIn(text, language);
  const phcPhone = reference.phc.phone;
  const screening = visit.screening;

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

  let body: ReactNode;

  if (!screening) {
    /* Choose which questionnaires to use */
    const start = () => {
      const tools = reference.tools
        .filter((tool) => selected.includes(tool.versionId))
        .map((tool) => ({
          versionId: tool.versionId,
          toolId: tool.toolId,
          code: tool.code,
          name: tool.name,
          version: tool.version,
          definition: tool.definition as ToolDefinition,
        }));
      if (tools.length === 0) return setError('Choose at least one questionnaire.');
      void commit({
        ...visit,
        screening: { tools, results: [], current: { index: 0, answers: {}, acknowledged: [], started: false } },
      });
    };

    body =
      reference.tools.length === 0 ? (
        <Frame title="No questionnaires yet" onClose={onClose}>
          <p className="lead">No screening questionnaire is published yet. Continue this visit later, once one is published.</p>
        </Frame>
      ) : (
        <Frame
          title="Screening"
          onClose={onClose}
          footer={
            <button type="button" className="block" disabled={busy} onClick={start}>
              Continue
            </button>
          }
        >
          <p className="lead">Choose the questionnaires for this visit. They run one after another, with a pause between them.</p>
          <ErrorBox message={error} />
          <div className="tool-choices">
            {reference.tools.map((tool) => {
              const def = tool.definition as ToolDefinition;
              const inLanguage = def.languages.includes(language);
              return (
                <label key={tool.versionId} className="tool-choice">
                  <input
                    type="checkbox"
                    checked={selected.includes(tool.versionId)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked ? [...selected, tool.versionId] : selected.filter((id) => id !== tool.versionId),
                      )
                    }
                  />
                  <span>
                    <strong>{tool.name}</strong>
                    <span>
                      {def.questions.length} questions
                      {inLanguage ? '' : `, English only (not yet in ${LANGUAGE_NAMES[language]})`}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </Frame>
      );
  } else if (!screening.current) {
    /* All results together */
    const finish = async () => {
      if (await commit({ ...visit, status: 'screened', step: 'done', screenedAt: new Date().toISOString() })) onFinished();
    };

    body = (
      <Frame
        title="All results"
        onClose={onClose}
        footer={
          <button type="button" className="block" disabled={busy} onClick={() => void finish()}>
            Finish visit
          </button>
        }
      >
        <ErrorBox message={error} />
        <p className="lead">
          {screening.results.length === 0
            ? 'No questionnaire was completed.'
            : `${screening.results.length} ${screening.results.length === 1 ? 'questionnaire' : 'questionnaires'} done. `}
          {screening.results.length > 0 &&
            (visit.referral
              ? visit.referral.level === 'urgent'
                ? 'An urgent referral has been recorded.'
                : 'A referral has been recorded.'
              : 'No referral is needed based on these results.')}
        </p>

        {visit.referral && (
          <section className={visit.referral.level === 'urgent' ? 'referral-card urgent' : 'referral-card'}>
            <h2>
              <AlertTriangle size={20} aria-hidden="true" />
              {visit.referral.level === 'urgent' ? 'Urgent referral' : 'Referral'}
            </h2>
            <ul>
              {visit.referral.reasons.map((reason) => (
                <li key={`${reason.toolCode}-${reason.riskId}`}>{t(reason.message)}</li>
              ))}
            </ul>
            {phcPhone && (
              <a className="call-link" href={`tel:${phcPhone}`}>
                <Phone size={18} aria-hidden="true" />
                Call the PHC
              </a>
            )}
          </section>
        )}

        {screening.results.map((result) => (
          <ResultCard key={result.versionId} result={result} t={t} />
        ))}

        <p className="hint">Explain the results with care, and follow your PHC’s guidance for next steps.</p>
      </Frame>
    );
  } else {
    const current = screening.current;
    const tool = screening.tools[current.index];
    const def = tool.definition;
    const hasStarted = current.started ?? Object.keys(current.answers).length > 0;

    if (!hasStarted) {
      /* Pause before each questionnaire, showing the one just finished */
      const previous = current.index > 0 ? screening.results[screening.results.length - 1] : undefined;
      const begin = () =>
        void commit({ ...visit, screening: { ...screening, current: { ...current, started: true } } });

      body = (
        <Frame
          title={previous ? `${previous.name} complete` : tool.name}
          onClose={onClose}
          footer={
            <button type="button" className="block" disabled={busy} onClick={begin}>
              Start {tool.name}
            </button>
          }
        >
          <ErrorBox message={error} />
          {previous && (
            <>
              <p className="done-line">
                <CheckCircle2 size={20} aria-hidden="true" />
                Questionnaire {current.index} of {screening.tools.length} finished.
              </p>
              <ResultCard result={previous} t={t} />
              <h2 className="next-heading">Next: {tool.name}</h2>
            </>
          )}
          <p className="lead">
            Questionnaire {current.index + 1} of {screening.tools.length}, {def.questions.length} questions.
          </p>
          <LanguageNotice def={def} language={language} name={tool.name} />
          <article className="consent-card">
            <p>{t(def.instructions)}</p>
          </article>
        </Frame>
      );
    } else {
      /* One question at a time */
      const ev = evaluate(def, current.answers);
      const questionId = ev.nextQuestionId;

      if (!questionId) {
        body = (
          <Frame
            title={tool.name}
            onClose={onClose}
            footer={
              <button
                type="button"
                className="block"
                disabled={busy}
                onClick={() => void commit(finishTool(visit, current.answers, true, false))}
              >
                Continue
              </button>
            }
          >
            <ErrorBox message={error} />
            <p className="lead">Every question in {tool.name} is answered.</p>
          </Frame>
        );
      } else {
        const question = def.questions.find((q) => q.id === questionId)!;

        const answer = async (value: number) => {
          const answers: Answers = { ...keepBefore(def, current.answers, questionId), [questionId]: value };
          const result = evaluate(def, answers);
          const newUrgent = result.risks.filter((r) => r.level === 'urgent' && !current.acknowledged.includes(r.id));

          let next: Visit = {
            ...visit,
            screening: {
              ...screening,
              current: { ...current, answers, acknowledged: [...current.acknowledged, ...newUrgent.map((r) => r.id)] },
            },
          };
          if (newUrgent.length > 0) {
            next = addReferralReasons(
              next,
              newUrgent.map((r) => ({ toolCode: tool.code, riskId: r.id, level: r.level, message: r.message })),
            );
          }
          if (result.complete) next = finishTool(next, answers, true, false);

          if ((await commit(next)) && newUrgent.length > 0) setAlert(newUrgent);
        };

        const back = () => {
          const previousQuestion = ev.path[ev.path.length - 2];
          void commit({
            ...visit,
            screening: { ...screening, current: { ...current, answers: keepBefore(def, current.answers, previousQuestion) } },
          });
        };

        body = (
          <Frame title={tool.name} progress={[ev.path.length, def.questions.length]} onClose={onClose}>
            {screening.tools.length > 1 && (
              <p className="muted small">
                Questionnaire {current.index + 1} of {screening.tools.length}
              </p>
            )}
            <LanguageNotice def={def} language={language} name={tool.name} />
            <p className="question-intro">{t(def.instructions)}</p>
            <h2 className="question-text">{t(question.text)}</h2>
            <ErrorBox message={error} />
            <div className="answer-list">
              {optionsFor(def, questionId).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={current.answers[questionId] === option.value ? 'answer selected' : 'answer'}
                  disabled={busy}
                  onClick={() => void answer(option.value)}
                >
                  {t(option.label)}
                </button>
              ))}
            </div>
            {ev.path.length > 1 && (
              <button type="button" className="text-button" disabled={busy} onClick={back}>
                Previous question
              </button>
            )}
          </Frame>
        );
      }
    }
  }

  const stopScreening = async () => {
    if (!visit.screening?.current) {
      setAlert(null);
      return;
    }
    if (await commit(finishTool(visit, visit.screening.current.answers, false, true))) setAlert(null);
  };

  return (
    <>
      {body}
      {alert && (
        <div className="risk-overlay" role="alertdialog" aria-modal="true" aria-labelledby="risk-title">
          <div className="risk-panel">
            <AlertTriangle size={40} aria-hidden="true" />
            <h2 id="risk-title">Urgent: act now</h2>
            {alert.map((risk) => (
              <p key={risk.id} className="risk-message">
                {t(risk.message)}
              </p>
            ))}
            <p className="muted">A referral has been recorded for this visit. Stay with the person.</p>
            {phcPhone && (
              <a className="call-link big" href={`tel:${phcPhone}`}>
                <Phone size={20} aria-hidden="true" />
                Call the PHC now
              </a>
            )}
            <button type="button" className="block" onClick={() => setAlert(null)}>
              Continue screening
            </button>
            <button type="button" className="secondary block" disabled={busy} onClick={() => void stopScreening()}>
              Stop screening
            </button>
          </div>
        </div>
      )}
    </>
  );
}