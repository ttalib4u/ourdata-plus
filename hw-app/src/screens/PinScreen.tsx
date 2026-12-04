import { useState, type FormEvent } from 'react';
import { ErrorBox, PinField, Screen } from '../components/ui';
import { pinWrappingKey, unwrapDataKey } from '../lib/crypto';
import { getKeys, getLock, saveLock, type DeviceInfo } from '../lib/db';
import { MAX_PIN_ATTEMPTS } from '../lib/pin';

interface Props {
  device: DeviceInfo;
  onUnlocked: (dataKey: CryptoKey) => void;
  onLockedOut: () => void;
  onForgot: () => void;
}

export function PinScreen({ device, onUnlocked, onLockedOut, onForgot }: Props) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pin.length !== 6) return setError('Enter your 6-digit PIN.');
    setError(null);
    setBusy(true);
    try {
      const keys = await getKeys();
      if (!keys) throw new Error('Keys missing');
      const pinKey = await pinWrappingKey(pin, keys.salt, keys.iterations);
      const dataKey = await unwrapDataKey(keys.wrappedByPin, pinKey, false);
      await saveLock({ failedAttempts: 0, lockedOut: false });
      onUnlocked(dataKey);
    } catch {
      const lock = await getLock();
      const failed = lock.failedAttempts + 1;
      const lockedOut = failed >= MAX_PIN_ATTEMPTS;
      await saveLock({ failedAttempts: failed, lockedOut });
      setPin('');
      if (lockedOut) {
        onLockedOut();
      } else {
        const left = MAX_PIN_ATTEMPTS - failed;
        setError(`Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left before the app locks.`);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      title={`Welcome back, ${device.fullName.split(' ')[0]}`}
      intro={<>{device.phcName}. Enter your PIN to open OurData+.</>}
    >
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <PinField label="PIN" value={pin} onChange={setPin} autoFocus />
        <button type="submit" className="block" disabled={busy}>
          {busy ? 'Unlocking…' : 'Unlock'}
        </button>
      </form>
      <button type="button" className="text-button" onClick={onForgot}>
        Forgot your PIN?
      </button>
    </Screen>
  );
}