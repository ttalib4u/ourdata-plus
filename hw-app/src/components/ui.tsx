import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

interface LogoProps {
  size?: number;
}

export function Logo({ size = 40 }: LogoProps) {
  return <img src="/icon.svg" width={size} height={size} alt="OurData+" className="logo" />;
}

interface ScreenProps {
  title: string;
  intro?: ReactNode;
  step?: string;
  children: ReactNode;
}

/** Sign-in style screen: woven indigo header with the logo, white sheet below for the form. */
export function Screen({ title, intro, step, children }: ScreenProps) {
  return (
    <div className="auth weave">
      <header className="auth-hero">
        <Logo size={52} />
        {step && <p className="step">{step}</p>}
        <h1>{title}</h1>
        {intro && <p className="hero-intro">{intro}</p>}
      </header>
      <main className="auth-sheet">
        <div className="sheet-inner">{children}</div>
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
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-describedby={hintId} {...inputProps} />
      {hint && (
        <p id={hintId} className="hint">
          {hint}
        </p>
      )}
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

export function Busy({ text }: { text: string }) {
  return (
    <div className="busy" role="status">
      <span className="spinner" aria-hidden="true" />
      {text}
    </div>
  );
}