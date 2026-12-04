import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

export function Brand() {
  return (
    <span className="brand" aria-label="OurData+">
      <span aria-hidden="true">OurData</span>
      <span className="brand-plus" aria-hidden="true">
        +
      </span>
    </span>
  );
}

interface ScreenProps {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}

export function Screen({ title, intro, children }: ScreenProps) {
  return (
    <div className="screen">
      <header className="screen-brand">
        <Brand />
      </header>
      <main className="screen-body">
        <h1>{title}</h1>
        {intro && <p className="intro">{intro}</p>}
        {children}
      </main>
    </div>
  );
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
}

export function Field({ label, hint, ...inputProps }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...inputProps} />
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

interface PinFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}

export function PinField({ label, value, onChange, autoFocus }: PinFieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="pin-input"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      />
    </div>
  );
}

export function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="alert error" role="alert">
      {message}
    </div>
  );
}