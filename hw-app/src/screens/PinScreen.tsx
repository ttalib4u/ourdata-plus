import { useState } from 'react';
import { DemoPinHint, DemoWorkerPicker } from '../components/DemoWorkerPicker';
import { PinPad } from '../components/PinPad';
import { Busy, ErrorBox, Screen } from '../components/ui';
import { pinWrappingKey, unwrapDataKey } from '../lib/crypto';
import { getKeys, getLock, saveLock, type DeviceInfo } from '../lib/db';
import { MAX_PIN_ATTEMPTS } from '../lib/pin';

interface Props {
  device: DeviceInfo;
  onUnlocked: (dataKey: CryptoKey) => void;
  onLockedOut: () => void;
  onForgot: () => void;
  /** Test mode: switched to another demo health worker */
  onDemoReady: (device: DeviceInfo, dataKey: CryptoKey) => void;
}

export function PinScreen({ device, onUnlocked, onLockedOut, onForgot, onDemoReady }: Props) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  async function verify(candidate: string) {
    setBusy(true);
    setError(null);
    try {
      const keys = await getKeys();
      if (!keys) throw new Error('Keys missing');
      const pinKey = await pinWrappingKey(candidate, keys.salt, keys.iterations);
      const dataKey = await unwrapDataKey(keys.wrappedByPin, pinKey, false);
      await saveLock({ failedAttempts: 0, lockedOut: false });
      onUnlocked(dataKey);
    } catch {
      const lock = await getLock();
      const failed = lock.failedAttempts + 1;
      const lockedOut = failed >= MAX_PIN_ATTEMPTS;
      await saveLock({ failedAttempts: failed, lockedOut });
      setPin('');
      setShakeKey((k) => k + 1);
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
    <Screen title={`Welcome back, ${device.fullName.split(' ')[0]}`} intro={device.phcName}>
      <p className="pad-label">Enter your PIN</p>
      <ErrorBox message={error} />
      <PinPad
        value={pin}
        onChange={(v) => {
          setPin(v);
          if (error && v.length > 0) setError(null);
        }}
        onComplete={(v) => void verify(v)}
        disabled={busy}
        shakeKey={shakeKey}
      />
      {busy && <Busy text="Unlocking…" />}
      <DemoPinHint />
      <button type="button" className="text-button" onClick={onForgot}>
        Forgot your PIN?
      </button>
      <DemoWorkerPicker onReady={onDemoReady} />
    </Screen>
  );
}