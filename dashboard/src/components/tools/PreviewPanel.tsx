import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/errors';
import {
  LANGUAGE_NAMES,
  optionsForQuestion,
  type Evaluation,
  type Language,
  type LocalText,
  type ToolDefinition,
} from '../../lib/tools';

export function PreviewPanel({ definition }: { definition: ToolDefinition }) {
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [chosenLanguage, setChosenLanguage] = useState<Language>('en');
  const language = definition.languages.includes(chosenLanguage) ? chosenLanguage : 'en';

  const query = useQuery({
    queryKey: ['tool-preview', JSON.stringify(definition), answers],
    queryFn: () =>
      api<{ result: Evaluation }>('/screening-tools/preview', { method: 'POST', body: { definition, answers } }),
    placeholderData: keepPreviousData,
  });
  const result = query.data?.result;
  const order = definition.questions.map((q) => q.id);

  const t = (text?: LocalText) => (text ? text[language] || text.en : '');

  function answer(questionId: string, value: number) {
    // Changing an earlier answer clears later ones, because the route may change.
    const position = order.indexOf(questionId);
    const next: Record<string, number> = {};
    for (const [id, v] of Object.entries(answers)) {
      if (order.indexOf(id) < position) next[id] = v;
    }
    next[questionId] = value;
    setAnswers(next);
  }

  return (
    <div className="preview">
      <div className="preview-toolbar">
        <p className="muted small">Try the draft as a health worker would. Nothing is saved.</p>
        <div className="actions">
          {definition.languages.length > 1 && (
            <select
              aria-label="Preview language"
              value={language}
              onChange={(e) => setChosenLanguage(e.target.value as Language)}
            >
              {definition.languages.map((l) => (
                <option key={l} value={l}>
                  {LANGUAGE_NAMES[l]}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="secondary small" onClick={() => setAnswers({})}>
            Start again
          </button>
        </div>
      </div>

      {query.isError && (
        <div className="alert error">The draft has a problem that stops the preview: {errorMessage(query.error)}</div>
      )}

      <div className="preview-layout">
        <div>
          <p className="preview-instructions">{t(definition.instructions)}</p>
          {result && (
            <ol className="preview-questions">
              {result.path.map((questionId) => {
                const question = definition.questions.find((q) => q.id === questionId);
                if (!question) return null;
                return (
                  <li key={questionId} className={questionId === result.nextQuestionId ? 'current' : undefined}>
                    <fieldset>
                      <legend>{t(question.text)}</legend>
                      <div className="preview-options">
                        {optionsForQuestion(definition, questionId).map((option) => (
                          <label key={option.value} className="preview-option">
                            <input
                              type="radio"
                              name={`preview-${questionId}`}
                              checked={answers[questionId] === option.value}
                              onChange={() => answer(questionId, option.value)}
                            />
                            {t(option.label)}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {result && (
          <aside className="preview-result" aria-live="polite">
            <div className="result-score">
              <span className="muted small">Score</span>
              <strong>{result.score}</strong>
            </div>
            <p>
              {result.band ? t(result.band.label) : 'No band matches this score'}
              {result.complete ? '' : ' so far'}
            </p>
            {result.band?.guidance && <p className="muted small">{t(result.band.guidance)}</p>}
            {result.risks.map((risk) => (
              <div key={risk.id} className={risk.level === 'urgent' ? 'alert error' : 'alert warning'} role="alert">
                <strong>{risk.level === 'urgent' ? 'Urgent. ' : 'High risk. '}</strong>
                {t(risk.message)}
              </div>
            ))}
            <span className={result.complete ? 'status status-on' : 'status status-pending'}>
              {result.complete ? 'Screening complete' : 'In progress'}
            </span>
          </aside>
        )}
      </div>
    </div>
  );
}