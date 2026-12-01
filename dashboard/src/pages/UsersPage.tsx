import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type SessionUser } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { ROLES, ROLE_LABELS, type Role } from '../lib/roles';

type AdminUser = SessionUser;

function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    const issue = err.issues[0];
    return issue ? `${issue.path}: ${issue.message}` : err.message;
  }
  return 'Could not reach the server. Check your connection.';
}

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString() : 'Never';
}

interface RolePickerProps {
  value: Role[];
  onChange: (roles: Role[]) => void;
  allowSystemAdmin: boolean;
}

function RolePicker({ value, onChange, allowSystemAdmin }: RolePickerProps) {
  const options = ROLES.filter((r) => allowSystemAdmin || r !== 'system_admin');
  return (
    <div className="role-picker">
      {options.map((role) => (
        <label key={role} className="checkbox">
          <input
            type="checkbox"
            checked={value.includes(role)}
            onChange={(e) => onChange(e.target.checked ? [...value, role] : value.filter((r) => r !== role))}
          />
          {ROLE_LABELS[role]}
        </label>
      ))}
    </div>
  );
}

interface NoticeProps {
  email: string;
  password: string;
  onClose: () => void;
}

function TempPasswordNotice({ email, password, onClose }: NoticeProps) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="alert success" role="status">
      <div>
        <strong>Temporary password for {email}</strong>
        <p>Share it privately. It is shown only once, and they must change it at first sign-in.</p>
        <code className="secret">{password}</code>
      </div>
      <div className="actions">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(password).then(() => setCopied(true));
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className="secondary" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}

interface CreateUserFormProps {
  allowSystemAdmin: boolean;
  onCreated: (email: string, password: string) => void;
}

function CreateUserForm({ allowSystemAdmin, onCreated }: CreateUserFormProps) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [roles, setRoles] = useState<Role[]>([]);

  const mutation = useMutation({
    mutationFn: () =>
      api<{ user: AdminUser; temporaryPassword: string }>('/users', {
        method: 'POST',
        body: { email, fullName, phone: phone.trim() || null, roles },
      }),
    onSuccess: (data) => {
      onCreated(data.user.email, data.temporaryPassword);
      setEmail('');
      setFullName('');
      setPhone('');
      setRoles([]);
      setOpen(false);
    },
  });

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    mutation.mutate();
  }

  if (!open) {
    return (
      <div className="toolbar">
        <button type="button" onClick={() => setOpen(true)}>
          Add user
        </button>
      </div>
    );
  }

  return (
    <form className="card" onSubmit={handleSubmit}>
      <h2>Add user</h2>
      {mutation.isError && <div className="alert error">{errorMessage(mutation.error)}</div>}

      <div className="grid-2">
        <label>
          Full name
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2} />
        </label>
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Phone (optional)
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
      </div>

      <fieldset>
        <legend>Roles</legend>
        <RolePicker value={roles} onChange={setRoles} allowSystemAdmin={allowSystemAdmin} />
      </fieldset>

      <div className="actions">
        <button type="submit" disabled={mutation.isPending || roles.length === 0}>
          {mutation.isPending ? 'Creating…' : 'Create user'}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            mutation.reset();
            setOpen(false);
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

interface UserRowProps {
  user: AdminUser;
  isSelf: boolean;
  allowSystemAdmin: boolean;
  onChanged: () => void;
  onPasswordReset: (password: string) => void;
}

function UserRowView({ user, isSelf, allowSystemAdmin, onChanged, onPasswordReset }: UserRowProps) {
  const [editing, setEditing] = useState(false);
  const [roles, setRoles] = useState<Role[]>(user.roles);
  const isProtected = user.roles.includes('system_admin') && !allowSystemAdmin;

  const update = useMutation({
    mutationFn: (body: { roles?: Role[]; isActive?: boolean }) =>
      api(`/users/${user.id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      setEditing(false);
      onChanged();
    },
  });

  const reset = useMutation({
    mutationFn: () => api<{ temporaryPassword: string }>(`/users/${user.id}/reset-password`, { method: 'POST' }),
    onSuccess: (data) => {
      onPasswordReset(data.temporaryPassword);
      onChanged();
    },
  });

  const error = update.error ?? reset.error;
  const status = !user.isActive ? 'Deactivated' : user.mustChangePassword ? 'Awaiting first sign-in' : 'Active';

  return (
    <tr className={user.isActive ? '' : 'inactive'}>
      <td>
        {user.fullName}
        {isSelf && <span className="muted"> (you)</span>}
      </td>
      <td>{user.email}</td>
      <td>
        {editing ? (
          <RolePicker value={roles} onChange={setRoles} allowSystemAdmin={allowSystemAdmin} />
        ) : (
          <ul className="tags">
            {user.roles.map((role) => (
              <li key={role} className="tag">
                {ROLE_LABELS[role]}
              </li>
            ))}
          </ul>
        )}
        {error && <div className="alert error small">{errorMessage(error)}</div>}
      </td>
      <td>{status}</td>
      <td>{formatDate(user.lastLoginAt)}</td>
      <td>
        <div className="row-actions">
          {isProtected ? (
            <span className="muted">Protected</span>
          ) : editing ? (
            <>
              <button
                type="button"
                onClick={() => update.mutate({ roles })}
                disabled={update.isPending || roles.length === 0}
              >
                Save
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setRoles(user.roles);
                  setEditing(false);
                }}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setRoles(user.roles);
                  setEditing(true);
                }}
              >
                Edit roles
              </button>
              {!isSelf && (
                <button
                  type="button"
                  className="secondary"
                  disabled={reset.isPending}
                  onClick={() => {
                    if (window.confirm(`Reset the password for ${user.fullName}?`)) reset.mutate();
                  }}
                >
                  Reset password
                </button>
              )}
              {!isSelf && (
                <button
                  type="button"
                  className={user.isActive ? 'danger' : 'secondary'}
                  disabled={update.isPending}
                  onClick={() => update.mutate({ isActive: !user.isActive })}
                >
                  {user.isActive ? 'Deactivate' : 'Activate'}
                </button>
              )}
            </>
          )}
        </div>
      </td>
    </tr>
  );
}

export function UsersPage() {
  const { user: me } = useAuth();
  const isSystemAdmin = !!me?.roles.includes('system_admin');
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<{ email: string; password: string } | null>(null);

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: () => api<{ users: AdminUser[] }>('/users'),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
  };

  return (
    <>
      <div className="page-header">
        <h1>Users</h1>
        <p className="muted">People who can sign in to the dashboard or the health worker app.</p>
      </div>

      {notice && (
        <TempPasswordNotice
          key={notice.password}
          email={notice.email}
          password={notice.password}
          onClose={() => setNotice(null)}
        />
      )}

      <CreateUserForm
        allowSystemAdmin={isSystemAdmin}
        onCreated={(email, password) => {
          setNotice({ email, password });
          refresh();
        }}
      />

      <section className="card">
        <h2>All users</h2>
        {usersQuery.isPending && <p className="muted">Loading…</p>}
        {usersQuery.isError && <div className="alert error">{errorMessage(usersQuery.error)}</div>}
        {usersQuery.data && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Roles</th>
                  <th>Status</th>
                  <th>Last sign-in</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {usersQuery.data.users.map((u) => (
                  <UserRowView
                    key={u.id}
                    user={u}
                    isSelf={u.id === me?.id}
                    allowSystemAdmin={isSystemAdmin}
                    onChanged={refresh}
                    onPasswordReset={(password) => setNotice({ email: u.email, password })}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}