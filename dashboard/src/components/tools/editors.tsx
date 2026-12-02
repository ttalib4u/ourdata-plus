import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  describeOptionSet,
  hasText,
  LANGUAGE_NAMES,
  LANGUAGES,
  nextId,
  OPERATOR_LABELS,
  OPERATORS,
  optionsForQuestion,
  questionLabel,
  scoreRange,
  type Condition,
  type Language,
  type OptionSet,
  type Operator,
  type ProgressionRule,
  type Question,
  type RiskRule,
  type SeverityBand,
  type ToolDefinition,
} from '../../lib/tools';
import { LocalTextField } from './LocalTextField';

interface EditorProps {
  definition: ToolDefinition;
  onChange: (definition: ToolDefinition) => void;
  readOnly: boolean;
}

/* Languages and instructions */

export function SetupEditor({ definition, onChange, readOnly }: EditorProps) {
  function toggle(language: Language, on: boolean) {
    const languages = on
      ? LANGUAGES.filter((l) => l === language || definition.languages.includes(l))
      : definition.languages.filter((l) => l !== language);
    onChange({ ...definition, languages });
  }

  return (
    <div className="editor-list">
      <fieldset>
        <legend>Languages</legend>
        <p className="muted small fieldset-note">
          English is always included. Every text needs a translation in each added language before the tool can be
          submitted.
        </p>
        <div className="role-picker">
          {LANGUAGES.map((language) => (
            <label key={language} className="role-option">
              <input
                type="checkbox"
                checked={definition.languages.includes(language)}
                disabled={readOnly || language === 'en'}
                onChange={(e) => toggle(language, e.target.checked)}
              />
              {LANGUAGE_NAMES[language]}
            </label>
          ))}
        </div>
      </fieldset>
      <LocalTextField
        label="Instructions read before the first question"
        value={definition.instructions}
        languages={definition.languages}
        readOnly={readOnly}
        multiline
        onChange={(instructions) => onChange({ ...definition, instructions })}
      />
    </div>
  );
}

/* Questions */

export function QuestionsEditor({ definition, onChange, readOnly }: EditorProps) {
  const { questions } = definition;
  const setQuestions = (next: Question[]) => onChange({ ...definition, questions: next });
  const update = (index: number, patch: Partial<Question>) =>
    setQuestions(questions.map((q, i) => (i === index ? { ...q, ...patch } : q)));

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= questions.length) return;
    const next = [...questions];
    [next[index], next[target]] = [next[target], next[index]];
    setQuestions(next);
  }

  function remove(index: number) {
    if (window.confirm('Remove this question? Any rules that use it will need updating.')) {
      setQuestions(questions.filter((_, i) => i !== index));
    }
  }

  function add() {
    setQuestions([
      ...questions,
      {
        id: nextId('q', questions.map((q) => q.id)),
        text: { en: '' },
        optionSetId: definition.optionSets[0]?.id ?? '',
        scored: true,
      },
    ]);
  }

  return (
    <div className="editor-list">
      {questions.map((question, index) => (
        <article key={question.id} className="editor-item">
          <header className="editor-item-header">
            <h3>
              Question {index + 1} <span className="id-chip">{question.id}</span>
            </h3>
            {!readOnly && (
              <div className="item-actions">
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move question ${index + 1} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp size={16} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move question ${index + 1} down`}
                  disabled={index === questions.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={16} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove question ${index + 1}`}
                  onClick={() => remove(index)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            )}
          </header>
          <LocalTextField
            label="Question text"
            value={question.text}
            languages={definition.languages}
            readOnly={readOnly}
            multiline
            onChange={(text) => update(index, { text })}
          />
          <div className="inline-fields">
            <div className="field grow">
              <label htmlFor={`set-${question.id}`}>Answer options</label>
              <select
                id={`set-${question.id}`}
                value={question.optionSetId}
                disabled={readOnly}
                onChange={(e) => update(index, { optionSetId: e.target.value })}
              >
                {definition.optionSets.map((set) => (
                  <option key={set.id} value={set.id}>
                    {describeOptionSet(set)}
                  </option>
                ))}
              </select>
            </div>
            <label className="role-option">
              <input
                type="checkbox"
                checked={question.scored}
                disabled={readOnly}
                onChange={(e) => update(index, { scored: e.target.checked })}
              />
              Counts towards the score
            </label>
          </div>
        </article>
      ))}
      {!readOnly && (
        <div>
          <button type="button" className="secondary" onClick={add}>
            <Plus size={16} aria-hidden="true" />
            Add question
          </button>
        </div>
      )}
    </div>
  );
}

/* Answer options */

export function OptionSetsEditor({ definition, onChange, readOnly }: EditorProps) {
  const sets = definition.optionSets;
  const setSets = (next: OptionSet[]) => onChange({ ...definition, optionSets: next });
  const updateSet = (index: number, set: OptionSet) => setSets(sets.map((s, i) => (i === index ? set : s)));
  const usage = (id: string) => definition.questions.filter((q) => q.optionSetId === id).length;

  function addSet() {
    setSets([
      ...sets,
      {
        id: nextId('options', sets.map((s) => s.id)),
        options: [
          { value: 0, label: { en: '' } },
          { value: 1, label: { en: '' } },
        ],
      },
    ]);
  }

  return (
    <div className="editor-list">
      <p className="muted">
        Each question uses one set of answer options. The value of the option chosen is what gets added to the score.
      </p>
      {sets.map((set, setIndex) => {
        const used = usage(set.id);
        return (
          <article key={set.id} className="editor-item">
            <header className="editor-item-header">
              <h3>
                {set.id}{' '}
                <span className="id-chip">
                  used by {used} {used === 1 ? 'question' : 'questions'}
                </span>
              </h3>
              {!readOnly && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Delete option set ${set.id}`}
                  disabled={used > 0}
                  title={used > 0 ? 'A question still uses this set' : undefined}
                  onClick={() => setSets(sets.filter((_, i) => i !== setIndex))}
                >
                  <Trash2 size={16} />
                </button>
              )}
            </header>
            <div className="option-rows">
              {set.options.map((option, optionIndex) => (
                <div key={optionIndex} className="option-row">
                  <div className="field value-field">
                    <label htmlFor={`${set.id}-value-${optionIndex}`}>Value</label>
                    <input
                      id={`${set.id}-value-${optionIndex}`}
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={option.value}
                      readOnly={readOnly}
                      onChange={(e) =>
                        updateSet(setIndex, {
                          ...set,
                          options: set.options.map((o, i) =>
                            i === optionIndex ? { ...o, value: Number(e.target.value) } : o,
                          ),
                        })
                      }
                    />
                  </div>
                  <div className="grow">
                    <LocalTextField
                      label="Label"
                      value={option.label}
                      languages={definition.languages}
                      readOnly={readOnly}
                      onChange={(label) =>
                        updateSet(setIndex, {
                          ...set,
                          options: set.options.map((o, i) => (i === optionIndex ? { ...o, label } : o)),
                        })
                      }
                    />
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      className="icon-button option-remove"
                      aria-label={`Remove option ${optionIndex + 1}`}
                      disabled={set.options.length <= 2}
                      onClick={() =>
                        updateSet(setIndex, { ...set, options: set.options.filter((_, i) => i !== optionIndex) })
                      }
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {!readOnly && (
              <div>
                <button
                  type="button"
                  className="secondary small"
                  onClick={() =>
                    updateSet(setIndex, {
                      ...set,
                      options: [
                        ...set.options,
                        { value: Math.max(...set.options.map((o) => o.value)) + 1, label: { en: '' } },
                      ],
                    })
                  }
                >
                  <Plus size={14} aria-hidden="true" />
                  Add option
                </button>
              </div>
            )}
          </article>
        );
      })}
      {!readOnly && (
        <div>
          <button type="button" className="secondary" onClick={addSet}>
            <Plus size={16} aria-hidden="true" />
            Add option set
          </button>
        </div>
      )}
    </div>
  );
}

/* Severity bands */

export function BandsEditor({ definition, onChange, readOnly }: EditorProps) {
  const range = scoreRange(definition);
  const bands = definition.severityBands;
  const setBands = (next: SeverityBand[]) => onChange({ ...definition, severityBands: next });
  const update = (index: number, patch: Partial<SeverityBand>) =>
    setBands(bands.map((b, i) => (i === index ? { ...b, ...patch } : b)));

  function add() {
    const last = bands[bands.length - 1];
    const min = last ? last.max + 1 : range.min;
    setBands([
      ...bands,
      { id: nextId('band', bands.map((b) => b.id)), min, max: Math.max(min, range.max), label: { en: '' } },
    ]);
  }

  return (
    <div className="editor-list">
      <p className="muted">
        Possible scores run from <strong>{range.min}</strong> to <strong>{range.max}</strong>. Bands must cover every
        score exactly once.
      </p>
      {bands.map((band, index) => (
        <article key={band.id} className="editor-item">
          <header className="editor-item-header">
            <h3>
              {band.label.en || 'Untitled band'}{' '}
              <span className="id-chip">
                {band.min} to {band.max}
              </span>
            </h3>
            {!readOnly && (
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove band ${band.label.en || band.id}`}
                onClick={() => setBands(bands.filter((_, i) => i !== index))}
              >
                <Trash2 size={16} />
              </button>
            )}
          </header>
          <div className="inline-fields">
            <div className="field value-field">
              <label htmlFor={`${band.id}-min`}>From</label>
              <input
                id={`${band.id}-min`}
                type="number"
                step={1}
                value={band.min}
                readOnly={readOnly}
                onChange={(e) => update(index, { min: Number(e.target.value) })}
              />
            </div>
            <div className="field value-field">
              <label htmlFor={`${band.id}-max`}>To</label>
              <input
                id={`${band.id}-max`}
                type="number"
                step={1}
                value={band.max}
                readOnly={readOnly}
                onChange={(e) => update(index, { max: Number(e.target.value) })}
              />
            </div>
          </div>
          <LocalTextField
            label="Label"
            value={band.label}
            languages={definition.languages}
            readOnly={readOnly}
            onChange={(label) => update(index, { label })}
          />
          <LocalTextField
            label="Guidance for health workers (optional)"
            value={band.guidance}
            languages={definition.languages}
            readOnly={readOnly}
            multiline
            onChange={(guidance) => update(index, { guidance: hasText(guidance) ? guidance : undefined })}
          />
        </article>
      ))}
      {!readOnly && (
        <div>
          <button type="button" className="secondary" onClick={add}>
            <Plus size={16} aria-hidden="true" />
            Add band
          </button>
        </div>
      )}
    </div>
  );
}

/* Conditions used by rules */

interface ConditionEditorProps {
  idPrefix: string;
  condition: Condition;
  definition: ToolDefinition;
  allowedQuestionIds: string[];
  onChange: (condition: Condition) => void;
  readOnly: boolean;
}

function ConditionEditor({ idPrefix, condition, definition, allowedQuestionIds, onChange, readOnly }: ConditionEditorProps) {
  const options = condition.source === 'answer' ? optionsForQuestion(definition, condition.questionId) : [];

  function changeSource(source: 'answer' | 'score') {
    if (source === 'score') {
      onChange({ source: 'score', operator: condition.operator, value: condition.value });
    } else {
      onChange({
        source: 'answer',
        questionId: allowedQuestionIds[0] ?? '',
        operator: condition.operator,
        value: condition.value,
      });
    }
  }

  return (
    <div className="condition">
      <div className="field">
        <label htmlFor={`${idPrefix}-source`}>Check</label>
        <select
          id={`${idPrefix}-source`}
          value={condition.source}
          disabled={readOnly}
          onChange={(e) => changeSource(e.target.value as 'answer' | 'score')}
        >
          <option value="answer">The answer to a question</option>
          <option value="score">The total score so far</option>
        </select>
      </div>
      {condition.source === 'answer' && (
        <div className="field">
          <label htmlFor={`${idPrefix}-question`}>Question</label>
          <select
            id={`${idPrefix}-question`}
            value={condition.questionId}
            disabled={readOnly}
            onChange={(e) =>
              onChange({
                source: 'answer',
                questionId: e.target.value,
                operator: condition.operator,
                value: condition.value,
              })
            }
          >
            {allowedQuestionIds.map((id) => (
              <option key={id} value={id}>
                {questionLabel(definition, id)}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor={`${idPrefix}-operator`}>Condition</label>
        <select
          id={`${idPrefix}-operator`}
          value={condition.operator}
          disabled={readOnly}
          onChange={(e) => onChange({ ...condition, operator: e.target.value as Operator })}
        >
          {OPERATORS.map((op) => (
            <option key={op} value={op}>
              {OPERATOR_LABELS[op]}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-value`}>Value</label>
        {options.length > 0 ? (
          <select
            id={`${idPrefix}-value`}
            value={condition.value}
            disabled={readOnly}
            onChange={(e) => onChange({ ...condition, value: Number(e.target.value) })}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.value}: {option.label.en || 'Untitled'}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={`${idPrefix}-value`}
            type="number"
            step={1}
            value={condition.value}
            readOnly={readOnly}
            onChange={(e) => onChange({ ...condition, value: Number(e.target.value) })}
          />
        )}
      </div>
    </div>
  );
}

/* Risk and progression rules */

export function RulesEditor({ definition, onChange, readOnly }: EditorProps) {
  const questionIds = definition.questions.map((q) => q.id);
  const ruleIds = [...definition.riskRules.map((r) => r.id), ...definition.progressionRules.map((r) => r.id)];

  const setRiskRules = (riskRules: RiskRule[]) => onChange({ ...definition, riskRules });
  const setProgressionRules = (progressionRules: ProgressionRule[]) => onChange({ ...definition, progressionRules });

  function addRiskRule() {
    setRiskRules([
      ...definition.riskRules,
      {
        id: nextId('risk', ruleIds),
        when: { source: 'answer', questionId: questionIds[0] ?? '', operator: 'gte', value: 1 },
        level: 'urgent',
        message: { en: '' },
      },
    ]);
  }

  function addProgressionRule() {
    setProgressionRules([
      ...definition.progressionRules,
      {
        id: nextId('rule', ruleIds),
        afterQuestionId: questionIds[0] ?? '',
        when: { source: 'score', operator: 'eq', value: 0 },
        goTo: 'end',
      },
    ]);
  }

  return (
    <div className="editor-list">
      <section className="rules-section">
        <h3>Risk rules</h3>
        <p className="muted">
          Checked after every answer, even when a question is skipped. When one matches, the health worker sees the
          message straight away.
        </p>
        {definition.riskRules.map((rule, index) => (
          <article key={rule.id} className={rule.level === 'urgent' ? 'editor-item urgent' : 'editor-item'}>
            <header className="editor-item-header">
              <h3>
                {rule.level === 'urgent' ? 'Urgent' : 'High'} risk <span className="id-chip">{rule.id}</span>
              </h3>
              {!readOnly && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove risk rule ${rule.id}`}
                  onClick={() => setRiskRules(definition.riskRules.filter((_, i) => i !== index))}
                >
                  <Trash2 size={16} />
                </button>
              )}
            </header>
            <div className="field narrow">
              <label htmlFor={`${rule.id}-level`}>Level</label>
              <select
                id={`${rule.id}-level`}
                value={rule.level}
                disabled={readOnly}
                onChange={(e) =>
                  setRiskRules(
                    definition.riskRules.map((r, i) =>
                      i === index ? { ...r, level: e.target.value as 'urgent' | 'high' } : r,
                    ),
                  )
                }
              >
                <option value="urgent">Urgent: act now</option>
                <option value="high">High: refer</option>
              </select>
            </div>
            <ConditionEditor
              idPrefix={rule.id}
              condition={rule.when}
              definition={definition}
              allowedQuestionIds={questionIds}
              readOnly={readOnly}
              onChange={(when) =>
                setRiskRules(definition.riskRules.map((r, i) => (i === index ? { ...r, when } : r)))
              }
            />
            <LocalTextField
              label="Message shown to the health worker"
              value={rule.message}
              languages={definition.languages}
              readOnly={readOnly}
              multiline
              onChange={(message) =>
                setRiskRules(definition.riskRules.map((r, i) => (i === index ? { ...r, message } : r)))
              }
            />
          </article>
        ))}
        {!readOnly && (
          <div>
            <button type="button" className="secondary" onClick={addRiskRule}>
              <Plus size={16} aria-hidden="true" />
              Add risk rule
            </button>
          </div>
        )}
      </section>

      <section className="rules-section">
        <h3>Progression rules</h3>
        <p className="muted">
          Decide which question comes next. Without a rule, questions follow their order. Rules can only jump forward.
        </p>
        {definition.progressionRules.map((rule, index) => {
          const afterIndex = questionIds.indexOf(rule.afterQuestionId);
          const askedSoFar = afterIndex === -1 ? questionIds : questionIds.slice(0, afterIndex + 1);
          const laterQuestions = afterIndex === -1 ? [] : questionIds.slice(afterIndex + 1);
          const update = (patch: Partial<ProgressionRule>) =>
            setProgressionRules(definition.progressionRules.map((r, i) => (i === index ? { ...r, ...patch } : r)));

          return (
            <article key={rule.id} className="editor-item">
              <header className="editor-item-header">
                <h3>
                  Skip rule <span className="id-chip">{rule.id}</span>
                </h3>
                {!readOnly && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Remove progression rule ${rule.id}`}
                    onClick={() => setProgressionRules(definition.progressionRules.filter((_, i) => i !== index))}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </header>
              <div className="field">
                <label htmlFor={`${rule.id}-after`}>After answering</label>
                <select
                  id={`${rule.id}-after`}
                  value={rule.afterQuestionId}
                  disabled={readOnly}
                  onChange={(e) => update({ afterQuestionId: e.target.value, goTo: 'end' })}
                >
                  {questionIds.map((id) => (
                    <option key={id} value={id}>
                      {questionLabel(definition, id)}
                    </option>
                  ))}
                </select>
              </div>
              <ConditionEditor
                idPrefix={rule.id}
                condition={rule.when}
                definition={definition}
                allowedQuestionIds={askedSoFar}
                readOnly={readOnly}
                onChange={(when) => update({ when })}
              />
              <div className="field">
                <label htmlFor={`${rule.id}-goto`}>Then go to</label>
                <select
                  id={`${rule.id}-goto`}
                  value={rule.goTo}
                  disabled={readOnly}
                  onChange={(e) => update({ goTo: e.target.value })}
                >
                  {laterQuestions.map((id) => (
                    <option key={id} value={id}>
                      {questionLabel(definition, id)}
                    </option>
                  ))}
                  <option value="end">End of screening</option>
                </select>
              </div>
            </article>
          );
        })}
        {!readOnly && (
          <div>
            <button type="button" className="secondary" onClick={addProgressionRule}>
              <Plus size={16} aria-hidden="true" />
              Add progression rule
            </button>
          </div>
        )}
      </section>
    </div>
  );
}