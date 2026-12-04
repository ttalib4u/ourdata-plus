import { useEffect } from 'react';
import { Delete } from 'lucide-react';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

interface Props {
  value: string;
  onChange: (value: string) => void;
  onComplete: (pin: string) => void;
  disabled?: boolean;
  shakeKey?: number;
  length?: number;
}

export function PinPad({ value, onChange, onComplete, disabled = false, shakeKey = 0, length = 6 }: Props) {
  function press(digit: string) {
    if (disabled || value.length >= length) return;
    const next = value + digit;
    onChange(next);
    if (next.length === length) onComplete(next);
  }

  function backspace() {
    if (!disabled) onChange(value.slice(0, -1));
  }

  // A physical keyboard works too, which helps when testing on a computer.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') backspace();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="pinpad">
      <div key={shakeKey} className={shakeKey > 0 ? 'pin-dots shake' : 'pin-dots'} aria-hidden="true">
        {Array.from({ length }, (_, i) => (
          <span key={i} className={i < value.length ? 'dot filled' : 'dot'} />
        ))}
      </div>
      <p className="sr-only" aria-live="polite">
        {value.length} of {length} digits entered
      </p>
      <div className="keys">
        {DIGITS.map((digit) => (
          <button key={digit} type="button" className="key" disabled={disabled} onClick={() => press(digit)}>
            {digit}
          </button>
        ))}
        <span aria-hidden="true" />
        <button type="button" className="key" disabled={disabled} onClick={() => press('0')}>
          0
        </button>
        <button
          type="button"
          className="key key-icon"
          disabled={disabled || value.length === 0}
          aria-label="Delete last digit"
          onClick={backspace}
        >
          <Delete size={26} />
        </button>
      </div>
    </div>
  );
}