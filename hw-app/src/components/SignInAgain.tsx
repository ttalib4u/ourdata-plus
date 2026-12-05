import { useState, type FormEvent } from 'react';
import { login, messageFrom } from '../lib/api';
import type { DeviceInfo } from '../lib/db';
import { ChangePasswordForm } from './ChangePasswordForm';
import { ErrorBox, Field } from './ui';

interface Props {
  device: DeviceInfo;
  onDone: () => void;
  hint?: string;
}

export function SignInAgain({
  device,
  onDone,
  hint = 'Your online session has ended. Enter your password to continue. Nothing on this phone is lost.',
}: Props) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mustChange, setMustChange] = useState(false);

  if (mustChange) {
    return (
      <div className="inline-panel">
        <p className="hint">Your administrator reset your password. Choose a new one to continue.</p>
        <ChangePasswordForm onDone={() => onDone()} />
      </div>
    );
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user = await login(device.email, password);
      if (user.id !== device.userId) return setError('This phone belongs to a different account.');
      if (user.mustChangePassword) return setMustChange(true);
      onDone();
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inline-panel" onSubmit={submit}>
      <p className="hint">{hint}</p>
      <ErrorBox message={error} />
      <Field
        label="Password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
      />
      <button type="submit" className="block" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}