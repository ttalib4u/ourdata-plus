import { useId } from 'react';
import { LANGUAGE_NAMES, type Language, type LocalText } from '../../lib/tools';

interface Props {
  label: string;
  value: LocalText | undefined;
  languages: Language[];
  onChange: (value: LocalText) => void;
  readOnly: boolean;
  multiline?: boolean;
  hint?: string;
}

export function LocalTextField({ label, value, languages, onChange, readOnly, multiline = false, hint }: Props) {
  const id = useId();
  const showLanguageNames = languages.length > 1;

  function update(language: Language, text: string) {
    const next: LocalText = { ...(value ?? { en: '' }) };
    next[language] = text;
    onChange(next);
  }

  return (
    <div className="field">
      <label htmlFor={`${id}-en`}>{label}</label>
      <div className="lang-inputs">
        {languages.map((language) => {
          const inputId = `${id}-${language}`;
          const current = value?.[language] ?? '';
          return (
            <div key={language} className="lang-input">
              {showLanguageNames && (
                <label htmlFor={inputId} className="lang-tag">
                  {LANGUAGE_NAMES[language]}
                </label>
              )}
              {multiline ? (
                <textarea
                  id={inputId}
                  rows={2}
                  value={current}
                  readOnly={readOnly}
                  onChange={(e) => update(language, e.target.value)}
                />
              ) : (
                <input id={inputId} value={current} readOnly={readOnly} onChange={(e) => update(language, e.target.value)} />
              )}
            </div>
          );
        })}
      </div>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}