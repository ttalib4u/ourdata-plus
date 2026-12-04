import { useState, type FormEvent } from 'react';
import { ErrorBox, Field, Screen } from '../components/ui';
import { login, messageFrom, type SessionUser } from '../lib/api';

export function SignInScreen({ onSignedIn }: { onSignedIn: (user: SessionUser) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (!navigator.onLine) return setError('Connect to the internet to set up this phone.');
    setBusy(true);
    try {
      onSignedIn(await login(email, password));
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title="Sign in" intro="Use the account your administrator created for you. You need internet the first time.">
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <Field label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <button type="submit" className="block" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </Screen>
  );
}