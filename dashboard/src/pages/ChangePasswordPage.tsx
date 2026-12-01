import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { AuthShell } from '../components/AuthShell';
import { PasswordField } from '../components/fields';

export function ChangePasswordPage() {
  const { user, changePassword } = useAuth();
  const navigate = useNavigate();
  const forced = !!user?.mustChangePassword;

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 12) {
      setError('Your new password needs at least 12 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The two new passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) setError(err.issues[0]?.message ?? err.message);
      else setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <h1>Change password</h1>
      <p className="muted lead">
        {forced
          ? 'Choose your own password before continuing. Your temporary one stops working once you save.'
          : 'You will stay signed in on this device after saving.'}
      </p>

      <form onSubmit={handleSubmit}>
        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}
        <PasswordField
          label={forced ? 'Temporary password' : 'Current password'}
          autoComplete="current-password"
          value={currentPassword}
          onChange={setCurrentPassword}
        />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          value={newPassword}
          onChange={setNewPassword}
          hint="At least 12 characters. A short sentence is easy to remember."
        />
        <PasswordField
          label="Confirm new password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={setConfirmPassword}
        />
        <button type="submit" className="block" disabled={busy}>
          {busy ? 'Saving…' : 'Save new password'}
        </button>
      </form>

      {!forced && (
        <Link to="/" className="back">
          Back to overview
        </Link>
      )}
    </AuthShell>
  );
}