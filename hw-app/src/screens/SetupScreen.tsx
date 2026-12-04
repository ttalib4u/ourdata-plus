import { useState, type FormEvent } from 'react';
import { NewPinFlow } from '../components/NewPinFlow';
import { Busy, ErrorBox, Field, Screen } from '../components/ui';
import { api, messageFrom, type SessionUser } from '../lib/api';
import {
  generateDataKey,
  PBKDF2_ITERATIONS,
  pinWrappingKey,
  randomSalt,
  recoveryWrappingKey,
  wrapDataKey,
} from '../lib/crypto';
import { saveSetup, type DeviceInfo } from '../lib/db';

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
      setProgress('Registering this phone…');
      const registration = await api<{ deviceId: string; recoverySecret: string }>('/devices/register', {
        method: 'POST',
        body: { label: label.trim(), userAgent: navigator.userAgent.slice(0, 300) },
      });

      setProgress('Securing this phone…');
      const dataKey = await generateDataKey();
      const salt = randomSalt();
      const pinKey = await pinWrappingKey(pin, salt, PBKDF2_ITERATIONS);
      const recoveryKey = await recoveryWrappingKey(registration.recoverySecret);
      const [wrappedByPin, wrappedByRecovery] = await Promise.all([
        wrapDataKey(dataKey, pinKey),
        wrapDataKey(dataKey, recoveryKey),
      ]);

      const device: DeviceInfo = {
        deviceId: registration.deviceId,
        userId: user.id,
        fullName: user.fullName,
        email: user.email,
        phcId: user.phcId ?? '',
        phcName: user.phcName ?? '',
        label: label.trim(),
        registeredAt: new Date().toISOString(),
      };
      await saveSetup(device, { salt, iterations: PBKDF2_ITERATIONS, wrappedByPin, wrappedByRecovery });

      try {
        await navigator.storage?.persist?.();
      } catch {
        // Not critical.
      }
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