import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { useDemoUsers, type DemoUser } from '../lib/demo';
import { ROLE_LABELS } from '../lib/roles';

function describe(u: DemoUser) {
  const roles = u.roles.map((r) => ROLE_LABELS[r]).join(', ');
  return `${u.name} (${roles}${u.phc ? `, ${u.phc}` : ''})`;
}

/**
 * Test mode only: pick any demo account and be signed in as it, with no password.
 * Renders nothing unless the server says test mode is on.
 */
export function DemoSwitcher({ compact = false, onSwitched }: { compact?: boolean; onSwitched?: () => void }) {
  const users = useDemoUsers();
  const { user, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (users.length === 0) return null;

  async function switchTo(target: string) {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await demoLogin(target);
      setEmail('');
      onSwitched?.();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not switch account.');
    } finally {
      setBusy(false);
    }
  }

  const options = users.filter((u) => u.email !== user?.email);

  return (
    <div className={compact ? 'demo-switcher compact' : 'demo-switcher'}>
      <label htmlFor="demo-account">
        <strong>Test mode.</strong> {compact ? 'Switch to another demo account:' : 'Sign in as a demo account, no password needed:'}
      </label>
      <select
        id="demo-account"
        value={email}
        disabled={busy}
        onChange={(e) => {
          setEmail(e.target.value);
          if (compact) void switchTo(e.target.value);
        }}
      >
        <option value="">Choose a demo account…</option>
        {options.map((u) => (
          <option key={u.email} value={u.email}>
            {describe(u)}
          </option>
        ))}
      </select>
      {!compact && (
        <button type="button" className="block" disabled={busy || !email} onClick={() => void switchTo(email)}>
          {busy ? 'Signing in…' : 'Sign in as this account'}
        </button>
      )}
      {error && <p className="demo-error">{error}</p>}
    </div>
  );
}