import { useState, type FormEvent } from 'react';
import { ErrorBox, Field, PinField, Screen } from '../components/ui';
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
import { pinProblem } from '../lib/pin';

interface Props {
  user: SessionUser;
  onDone: (device: DeviceInfo, dataKey: CryptoKey) => void;
}

export function SetupScreen({ user, onDone }: Props) {
  const firstName = user.fullName.split(' ')[0];
  const [label, setLabel] = useState(`${firstName}'s phone`);
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const problem = pinProblem(pin);
    if (problem) return setError(problem);
    if (pin !== confirm) return setError('The two PINs do not match.');
    if (!navigator.onLine) return setError('Connect to the internet to finish setting up this phone.');

    try {
      setProgress('Registering this phone…');
      const registration = await api<{ deviceId: string; recoverySecret: string }>('/devices/register', {
        method: 'POST',
        body: { label, userAgent: navigator.userAgent.slice(0, 300) },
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
        label,
        registeredAt: new Date().toISOString(),
      };
      await saveSetup(device, { salt, iterations: PBKDF2_ITERATIONS, wrappedByPin, wrappedByRecovery });

      try {
        await navigator.storage?.persist?.();
      } catch {
        // Not critical: the app still works, Chrome may just clear data under heavy storage pressure.
      }
      onDone(device, dataKey);
    } catch (err) {
      setError(messageFrom(err));
      setProgress(null);
    }
  }

  return (
    <Screen
      title="Set up this phone"
      intro={
        <>
          Signed in as <strong>{user.fullName}</strong> at <strong>{user.phcName}</strong>. Choose a 6-digit PIN you’ll
          use to open the app every day.
        </>
      }
    >
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <Field label="Name for this phone" value={label} onChange={(e) => setLabel(e.target.value)} required minLength={2} maxLength={80} />
        <PinField label="Choose a PIN" value={pin} onChange={setPin} />
        <PinField label="Enter the PIN again" value={confirm} onChange={setConfirm} />
        <p className="hint">Don’t share your PIN. If you forget it, you can set a new one with your password.</p>
        <button type="submit" className="block" disabled={!!progress}>
          {progress ?? 'Set up this phone'}
        </button>
      </form>
    </Screen>
  );
}