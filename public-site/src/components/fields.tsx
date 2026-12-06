import { useId, type ReactNode } from 'react';

interface TextProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  type?: string;
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  optional?: boolean;
  inputMode?: 'text' | 'email' | 'tel' | 'numeric' | 'decimal';
  autoComplete?: string;
}

export function TextInput({
  label,
  value,
  onChange,
  hint,
  type = 'text',
  multiline,
  rows = 4,
  maxLength,
  optional,
  inputMode,
  autoComplete,
}: TextProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {optional && <span className="optional"> (optional)</span>}
      </label>
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {multiline ? (
        <textarea
          id={id}
          rows={rows}
          value={value}
          maxLength={maxLength}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          id={id}
          type={type}
          value={value}
          maxLength={maxLength}
          inputMode={inputMode}
          autoComplete={autoComplete}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {maxLength && multiline && (
        <p className="counter">
          {value.length} of {maxLength} characters
        </p>
      )}
    </div>
  );
}

interface ChoiceCardsProps<T extends string> {
  legend: string;
  hint?: string;
  value: T | '';
  options: Record<T, { title: string; detail: string }>;
  onChange: (value: T) => void;
}

export function ChoiceCards<T extends string>({ legend, hint, value, options, onChange }: ChoiceCardsProps<T>) {
  const name = useId();
  return (
    <fieldset className="choice-set">
      <legend>{legend}</legend>
      {hint && <p className="hint">{hint}</p>}
      <div className="choice-cards">
        {(Object.keys(options) as T[]).map((key) => (
          <label key={key} className={value === key ? 'choice-card selected' : 'choice-card'}>
            <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)} />
            <span>
              <strong>{options[key].title}</strong>
              <span>{options[key].detail}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface CheckListProps {
  legend: string;
  hint?: string;
  children: ReactNode;
}

export function CheckList({ legend, hint, children }: CheckListProps) {
  return (
    <fieldset className="choice-set">
      <legend>{legend}</legend>
      {hint && <p className="hint">{hint}</p>}
      <div className="check-list">{children}</div>
    </fieldset>
  );
}

interface CheckProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}

export function Check({ checked, onChange, children }: CheckProps) {
  return (
    <label className={checked ? 'check selected' : 'check'}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

interface YesNoProps {
  legend: string;
  hint?: string;
  value: boolean | null;
  onChange: (value: boolean) => void;
}

export function YesNoField({ legend, hint, value, onChange }: YesNoProps) {
  const name = useId();
  return (
    <fieldset className="choice-set">
      <legend>{legend}</legend>
      {hint && <p className="hint">{hint}</p>}
      <div className="yes-no">
        <label className={value === true ? 'pill selected' : 'pill'}>
          <input type="radio" name={name} checked={value === true} onChange={() => onChange(true)} />
          Yes
        </label>
        <label className={value === false ? 'pill selected' : 'pill'}>
          <input type="radio" name={name} checked={value === false} onChange={() => onChange(false)} />
          No
        </label>
      </div>
    </fieldset>
  );
}