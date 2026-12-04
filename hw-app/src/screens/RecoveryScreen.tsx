import { useState, type FormEvent } from 'react';
import { ChangePasswordForm } from '../components/ChangePasswordForm';
import { ErrorBox, Field, PinField, Screen } from '../components/ui';
import { api, ApiError, login, messageFrom } from '../lib/api';
import {
  PBKDF2_ITERATIONS,
  pinWrappingKey,
  randomSalt,
  recoveryWrappingKey,
  unwrapDataKey,
  wrapDataKey,
} from '../lib/crypto';
import { getKeys, saveKeys, saveLock, type DeviceInfo } from '../lib/db';
import { pinProblem } from '../lib/pin';

interface Props {
  device: DeviceInfo;
  reason: 'lockedOut' | 'forgot';
  onRecovered: (dataKey: CryptoKey) => void;
  onRevoked: () => void;
  onBack: () => void;
}

type Step = 'password' | 'changePassword' | 'newPin';

export function RecoveryScreen({ device, reason, onRecovered, onRevoked, onBack }: Props) {
  const [step, setStep] = useState<Step>('password');
  const [password, setPassword] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function fetchSecret() {
    try {
      const { recoverySecret } = await api<{ recoverySecret: string }>(`/devices/${device.deviceId}/recovery`, {
        method: 'POST',
      });
      setSecret(recoverySecret);
      setStep('newPin');
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) onRevoked();
      else setError(messageFrom(err));
    }
  }

  async function submitPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (!navigator.onLine) return setError('Connect to the internet to set a new PIN.');
    setBusy(true);
    try {
      const user = await login(device.email, password);
      if (user.id !== device.userId) return setError('This phone belongs to a different account.');
      if (user.mustChangePassword) return setStep('changePassword');
      await fetchSecret();
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitPin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const problem = pinProblem(pin);
    if (problem) return setError(problem);
    if (pin !== confirm) return setError('The two PINs do not match.');
    if (!secret) return setError('Something went wrong. Start again.');
    setBusy(true);
    try {
      const keys = await getKeys();
      if (!keys) throw new Error('Keys missing');
      const dataKey = await unwrapDataKey(keys.wrappedByRecovery, await recoveryWrappingKey(secret), true);
      const salt = randomSalt();
      const wrappedByPin = await wrapDataKey(dataKey, await pinWrappingKey(pin, salt, PBKDF2_ITERATIONS));
      await saveKeys({ ...keys, salt, iterations: PBKDF2_ITERATIONS, wrappedByPin });
      await saveLock({ failedAttempts: 0, lockedOut: false });
      setSecret(null);
      onRecovered(dataKey);
    } catch {
      setError('Could not unlock this phone’s data. Contact your administrator.');
    } finally {
      setBusy(false);
    }
  }

  const intro =
    reason === 'lockedOut'
      ? 'Too many wrong PINs, so the app is locked. Sign in with your password to set a new PIN. Records saved on this phone are safe.'
      : 'Sign in with your password to set a new PIN. Records saved on this phone are safe.';

  return (
    <Screen title="Set a new PIN" intro={step === 'newPin' ? 'Choose a new 6-digit PIN.' : intro}>
      {step === 'password' && (
        <form onSubmit={submitPassword}>
          <ErrorBox message={error} />
          <Field label="Email" type="email" value={device.email} readOnly />
          <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button type="submit" className="block" disabled={busy}>
            {busy ? 'Checking…' : 'Continue'}
          </button>
        </form>
      )}

      {step === 'changePassword' && (
        <>
          <p className="hint">Your administrator reset your password. Choose a new one first.</p>
          <ChangePasswordForm onDone={() => void fetchSecret()} />
          <ErrorBox message={error} />
        </>
      )}

      {step === 'newPin' && (
        <form onSubmit={submitPin}>
          <ErrorBox message={error} />
          <PinField label="New PIN" value={pin} onChange={setPin} autoFocus />
          <PinField label="Enter the new PIN again" value={confirm} onChange={setConfirm} />
          <button type="submit" className="block" disabled={busy}>
            {busy ? 'Saving…' : 'Save PIN and open'}
          </button>
        </form>
      )}

      {reason === 'forgot' && step === 'password' && (
        <button type="button" className="text-button" onClick={onBack}>
          Back to PIN
        </button>
      )}
    </Screen>
  );
}