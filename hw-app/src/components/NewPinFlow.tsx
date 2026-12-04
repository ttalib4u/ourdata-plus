import { useState, type ReactNode } from 'react';
import { pinProblem } from '../lib/pin';
import { PinPad } from './PinPad';
import { ErrorBox, Screen } from './ui';

interface Props {
  chooseTitle: string;
  intro: ReactNode;
  stepLabels?: [string, string];
  onPin: (pin: string) => void;
  onBack?: () => void;
}

/** Two screens: choose a PIN, then enter it again to confirm. */
export function NewPinFlow({ chooseTitle, intro, stepLabels, onPin, onBack }: Props) {
  const [phase, setPhase] = useState<'choose' | 'confirm'>('choose');
  const [firstPin, setFirstPin] = useState('');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);

  function fail(message: string) {
    setError(message);
    setValue('');
    setShakeKey((k) => k + 1);
  }

  function complete(pin: string) {
    if (phase === 'choose') {
      const problem = pinProblem(pin);
      if (problem) return fail(problem);
      setFirstPin(pin);
      setValue('');
      setError(null);
      setPhase('confirm');
      return;
    }
    if (pin !== firstPin) {
      setFirstPin('');
      setPhase('choose');
      return fail('The two PINs didn’t match. Choose your PIN again.');
    }
    onPin(pin);
  }

  function back() {
    setError(null);
    setValue('');
    if (phase === 'confirm') {
      setFirstPin('');
      setPhase('choose');
    } else {
      onBack?.();
    }
  }

  const choosing = phase === 'choose';

  return (
    <Screen
      title={choosing ? chooseTitle : 'Confirm your PIN'}
      intro={choosing ? intro : 'Enter the same 6 digits again.'}
      step={stepLabels?.[choosing ? 0 : 1]}
    >
      <ErrorBox message={error} />
      <PinPad
        value={value}
        onChange={(v) => {
          setValue(v);
          if (error && v.length > 0) setError(null);
        }}
        onComplete={complete}
        shakeKey={shakeKey}
      />
      {(onBack || !choosing) && (
        <button type="button" className="text-button" onClick={back}>
          Back
        </button>
      )}
    </Screen>
  );
}