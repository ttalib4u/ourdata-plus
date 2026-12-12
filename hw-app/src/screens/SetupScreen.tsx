import { useState, type FormEvent } from 'react';
import { NewPinFlow } from '../components/NewPinFlow';
import { Busy, ErrorBox, Field, Screen } from '../components/ui';
import { messageFrom, type SessionUser } from '../lib/api';
import type { DeviceInfo } from '../lib/db';
import { registerThisPhone } from '../lib/setup';

interface Props {
  user: SessionUser;
  onDone: (device: DeviceInfo, dataKey: CryptoKey) => void;
}

type Step = 'name' | 'pin' | 'working';

export function SetupScreen({ user, onDone }: Props) {
  const firstName = user.fullName.split(' ')[0];
  const [step, setStep] = useState<Step>('name');
  const [label, setLabel] = useState(`${firstName}'s phone`);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState('Registering this phone…');

  function submitName(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (label.trim().length < 2) return setError('Give this phone a name of at least 2 characters.');
    setError(null);
    setStep('pin');
  }

  async function finish(pin: string) {
    if (!navigator.onLine) {
      setError('Connect to the internet to finish setting up this phone.');
      setStep('name');
      return;
    }
    setStep('working');
    try {
      const { device, dataKey } = await registerThisPhone(user, label.trim(), pin, setProgress);
      onDone(device, dataKey);
    } catch (err) {
      setError(messageFrom(err));
      setStep('name');
    }
  }

  if (step === 'pin') {
    return (
      <NewPinFlow
        chooseTitle="Choose your PIN"
        intro="You’ll use these 6 digits to open the app every day. Don’t share them."
        stepLabels={['Step 2 of 3', 'Step 3 of 3']}
        onPin={(pin) => void finish(pin)}
        onBack={() => setStep('name')}
      />
    );
  }

  if (step === 'working') {
    return (
      <Screen title="Securing this phone" intro="This takes a few seconds. Keep the app open.">
        <Busy text={progress} />
      </Screen>
    );
  }

  return (
    <Screen
      title="Set up this phone"
      step="Step 1 of 3"
      intro={
        <>
          Signed in as <strong>{user.fullName}</strong> at <strong>{user.phcName}</strong>.
        </>
      }
    >
      <form onSubmit={submitName}>
        <ErrorBox message={error} />
        <Field
          label="Name for this phone"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          hint="Helps your administrator recognise it if it’s ever lost."
          required
          minLength={2}
          maxLength={80}
        />
        <button type="submit" className="block">
          Continue
        </button>
      </form>
    </Screen>
  );
}