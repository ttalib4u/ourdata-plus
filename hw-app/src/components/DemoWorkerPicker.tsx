import { useState } from 'react';
import { Busy, ErrorBox } from './ui';
import { demoLogin, logout, messageFrom } from '../lib/api';
import { eraseAll, getAllRecords, getDevice, type DeviceInfo } from '../lib/db';
import { useDemo } from '../lib/demo';
import { registerThisPhone } from '../lib/setup';

interface Props {
  onReady: (device: DeviceInfo, dataKey: CryptoKey) => void;
}

/**
 * Test mode only: pick a demo health worker and the phone is set up for them straight away, with the demo PIN.
 * Renders nothing unless the server says test mode is on.
 */
export function DemoWorkerPicker({ onReady }: Props) {
  const demo = useDemo();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!demo.enabled || !demo.healthWorkers?.length || !demo.pin) return null;
  const pin = demo.pin;

  async function use() {
    const worker = demo.healthWorkers?.find((w) => w.email === email);
    if (!worker) return;
    setError(null);
    try {
      const current = await getDevice();
      if (current) {
        const waiting = (await getAllRecords()).length;
        const warning = waiting
          ? `${waiting} ${waiting === 1 ? 'visit' : 'visits'} on this phone not uploaded yet will be erased. Switch anyway?`
          : `This phone is set up for ${current.fullName}. Switch to ${worker.name}?`;
        if (!window.confirm(warning)) return;
        setBusy('Clearing this phone…');
        await logout();
        await eraseAll();
      }
      setBusy('Signing in…');
      const user = await demoLogin(worker.email);
      const { device, dataKey } = await registerThisPhone(user, 'Demo phone', pin, setBusy);
      onReady(device, dataKey);
    } catch (err) {
      setError(messageFrom(err));
      setBusy(null);
    }
  }

  return (
    <section className="demo-picker">
      <p>
        <strong>Test mode.</strong> Pick a demo health worker: the app signs in and sets up this phone with PIN{' '}
        <strong>{pin}</strong>.
      </p>
      <ErrorBox message={error} />
      <div className="field">
        <label htmlFor="demo-worker">Demo health worker</label>
        <select id="demo-worker" value={email} disabled={!!busy} onChange={(e) => setEmail(e.target.value)}>
          <option value="">Choose…</option>
          {demo.healthWorkers.map((w) => (
            <option key={w.email} value={w.email}>
              {w.name}, {w.phc}
            </option>
          ))}
        </select>
      </div>
      {busy ? (
        <Busy text={busy} />
      ) : (
        <button type="button" className="block secondary" disabled={!email} onClick={() => void use()}>
          Use this health worker
        </button>
      )}
    </section>
  );
}

/** A reminder of the demo PIN on the lock screen, in test mode only. */
export function DemoPinHint() {
  const demo = useDemo();
  if (!demo.enabled || !demo.pin) return null;
  return (
    <p className="demo-pin">
      Test mode: the PIN is <strong>{demo.pin}</strong>
    </p>
  );
}