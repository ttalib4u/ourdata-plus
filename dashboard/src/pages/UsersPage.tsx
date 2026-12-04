import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, UserPlus } from 'lucide-react';
import { api, type SessionUser } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { TextField } from '../components/fields';
import { Modal } from '../components/Modal';
import { PhcSelect } from '../components/PhcSelect';
import { errorMessage } from '../lib/errors';
import { formatDateTime, initialsOf } from '../lib/format';
import { ROLES, ROLE_LABELS, type Role } from '../lib/roles';
import { DevicesSection } from '../components/DevicesSection';

type AdminUser = SessionUser;

const PHC_ROLES: Role[] = ['health_worker', 'facility_head'];

function phcRules(roles: Role[]) {
  return {
    show: roles.some((r) => PHC_ROLES.includes(r)),
    required: roles.includes('health_worker'),
  };
}

function StatusBadge({ user }: { user: AdminUser }) {
  if (!user.isActive) return <span className="status status-off">Deactivated</span>;
  if (user.mustChangePassword) return <span className="status status-pending">Awaiting first sign-in</span>;
  return <span className="status status-on">Active</span>;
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
        <label key={role} className="role-option">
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
        <p>Share it privately. It’s shown only once, and they’ll choose their own at first sign-in.</p>
        <code className="secret">{password}</code>
      </div>
      <div className="actions">
        <button
          type="button"
          className="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(password).then(() => setCopied(true));
          }}
        >
          {copied ? 'Copied' : 'Copy password'}
        </button>
        <button type="button" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}

interface CreateUserDialogProps {
  allowSystemAdmin: boolean;
  onClose: () => void;
  onCreated: (email: string, password: string) => void;
}

function CreateUserDialog({ allowSystemAdmin, onClose, onCreated }: CreateUserDialogProps) {
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [roles, setRoles] = useState<Role[]>([]);
  const [phcId, setPhcId] = useState<string | null>(null);
  const phc = phcRules(roles);

  const mutation = useMutation({
    mutationFn: () =>
      api<{ user: AdminUser; temporaryPassword: string }>('/users', {
        method: 'POST',
        body: { email, fullName, phone: phone.trim() || null, roles, phcId: phc.show ? phcId : null },
      }),
    onSuccess: (data) => {
      onCreated(data.user.email, data.temporaryPassword);
      onClose();
    },
  });

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    mutation.mutate();
  }

  return (
    <Modal
      title="Add user"
      description="They’ll get a temporary password and choose their own at first sign-in."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit}>
        {mutation.isError && <div className="alert error">{errorMessage(mutation.error)}</div>}
        <div className="form-grid">
          <TextField label="Full name" value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2} />
          <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <TextField label="Phone (optional)" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <fieldset>
          <legend>Roles</legend>
          <RolePicker value={roles} onChange={setRoles} allowSystemAdmin={allowSystemAdmin} />
        </fieldset>
        {phc.show && <PhcSelect value={phcId} onChange={setPhcId} required={phc.required} />}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={mutation.isPending || roles.length === 0}>
            {mutation.isPending ? 'Creating…' : 'Create user'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface ManageUserDialogProps {
  user: AdminUser;
  isSelf: boolean;
  allowSystemAdmin: boolean;
  onClose: () => void;
  onChanged: () => void;
  onPasswordReset: (password: string) => void;
}

function ManageUserDialog({ user, isSelf, allowSystemAdmin, onClose, onChanged, onPasswordReset }: ManageUserDialogProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [roles, setRoles] = useState<Role[]>(user.roles);
  const [phcId, setPhcId] = useState<string | null>(user.phcId);
  const isProtected = user.roles.includes('system_admin') && !allowSystemAdmin;
  const phc = phcRules(roles);

  const save = useMutation({
    mutationFn: () =>
      api(`/users/${user.id}`, {
        method: 'PATCH',
        body: { fullName, phone: phone.trim() || null, roles, phcId: phc.show ? phcId : null },
      }),
    onSuccess: () => {
      onChanged();
      onClose();
    },
  });

  const toggleActive = useMutation({
    mutationFn: () => api(`/users/${user.id}`, { method: 'PATCH', body: { isActive: !user.isActive } }),
    onSuccess: () => {
      onChanged();
      onClose();
    },
  });

  const resetPassword = useMutation({
    mutationFn: () => api<{ temporaryPassword: string }>(`/users/${user.id}/reset-password`, { method: 'POST' }),
    onSuccess: (data) => {
      onPasswordReset(data.temporaryPassword);
      onChanged();
      onClose();
    },
  });

  const error = save.error ?? toggleActive.error ?? resetPassword.error;

  if (isProtected) {
    return (
      <Modal title={user.fullName} description={user.email} onClose={onClose}>
        <div className="alert info">Only a system administrator can change this account.</div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </Modal>
    );
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <Modal title={user.fullName} description={user.email} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        {error && <div className="alert error">{errorMessage(error)}</div>}
        <div className="form-grid">
          <TextField label="Full name" value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2} />
          <TextField label="Phone (optional)" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <fieldset>
          <legend>Roles</legend>
          <RolePicker value={roles} onChange={setRoles} allowSystemAdmin={allowSystemAdmin} />
        </fieldset>
        {phc.show && <PhcSelect value={phcId} onChange={setPhcId} required={phc.required} />}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={save.isPending || roles.length === 0}>
            {save.isPending ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>

      {user.roles.includes('health_worker') && <DevicesSection userId={user.id} />}

      {!isSelf && (
        <section className="access-zone" aria-label="Account access">
          <div className="access-row">
            <div>
              <h3>Reset password</h3>
              <p className="muted">Signs them out everywhere and creates a new temporary password.</p>
            </div>
            <button
              type="button"
              className="secondary small"
              disabled={resetPassword.isPending}
              onClick={() => {
                if (window.confirm(`Reset the password for ${user.fullName}?`)) resetPassword.mutate();
              }}
            >
              Reset password
            </button>
          </div>
          <div className="access-row">
            <div>
              <h3>{user.isActive ? 'Deactivate account' : 'Activate account'}</h3>
              <p className="muted">
                {user.isActive
                  ? 'They can no longer sign in. Their actions stay in the audit log.'
                  : 'They can sign in again with their existing password.'}
              </p>
            </div>
            <button
              type="button"
              className={user.isActive ? 'danger small' : 'secondary small'}
              disabled={toggleActive.isPending}
              onClick={() => toggleActive.mutate()}
            >
              {user.isActive ? 'Deactivate' : 'Activate'}
            </button>
          </div>
        </section>
      )}
    </Modal>
  );
}

export function UsersPage() {
  const { user: me } = useAuth();
  const isSystemAdmin = !!me?.roles.includes('system_admin');
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [notice, setNotice] = useState<{ email: string; password: string } | null>(null);

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: () => api<{ users: AdminUser[] }>('/users'),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
  };

  const allUsers = usersQuery.data?.users;
  const users = useMemo(() => {
    const list = allUsers ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (u) =>
        u.fullName.toLowerCase().includes(term) ||
        u.email.toLowerCase().includes(term) ||
        (u.phcName ?? '').toLowerCase().includes(term) ||
        u.roles.some((r) => ROLE_LABELS[r].toLowerCase().includes(term)),
    );
  }, [allUsers, search]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Users</h1>
          <p className="muted">People who can sign in to the dashboard or the health worker app.</p>
        </div>
        <button type="button" onClick={() => setCreating(true)}>
          <UserPlus size={18} aria-hidden="true" />
          Add user
        </button>
      </div>

      {notice && (
        <TempPasswordNotice
          key={notice.password}
          email={notice.email}
          password={notice.password}
          onClose={() => setNotice(null)}
        />
      )}

      <section className="panel">
        <div className="panel-toolbar">
          <label className="search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              placeholder="Search by name, email, role or PHC"
              aria-label="Search users"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {allUsers && (
            <span className="muted small">
              {users.length} of {allUsers.length} {allUsers.length === 1 ? 'user' : 'users'}
            </span>
          )}
        </div>

        {usersQuery.isPending && <p className="muted">Loading users…</p>}
        {usersQuery.isError && <div className="alert error">{errorMessage(usersQuery.error)}</div>}

        {allUsers && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Roles</th>
                  <th>PHC</th>
                  <th>Status</th>
                  <th>Last sign-in</th>
                  <th className="right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.length === 0 && (
                  <tr>
                    <td colSpan={6} className="empty">
                      No users match “{search}”. Try a name, email, role or PHC.
                    </td>
                  </tr>
                )}
                {users.map((u) => (
                  <tr key={u.id} className={u.isActive ? undefined : 'inactive'}>
                    <td>
                      <div className="person">
                        <span className="avatar" aria-hidden="true">
                          {initialsOf(u.fullName)}
                        </span>
                        <div className="person-text">
                          <strong>
                            {u.fullName}
                            {u.id === me?.id && <span className="muted"> (you)</span>}
                          </strong>
                          <span>{u.email}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <ul className="tags">
                        {u.roles.map((role) => (
                          <li key={role} className="tag">
                            {ROLE_LABELS[role]}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className={u.phcName ? undefined : 'muted'}>{u.phcName ?? '—'}</td>
                    <td>
                      <StatusBadge user={u} />
                    </td>
                    <td className="date">{formatDateTime(u.lastLoginAt)}</td>
                    <td className="right">
                      <button type="button" className="secondary small" onClick={() => setSelected(u)}>
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {creating && (
        <CreateUserDialog
          allowSystemAdmin={isSystemAdmin}
          onClose={() => setCreating(false)}
          onCreated={(email, password) => {
            setNotice({ email, password });
            refresh();
          }}
        />
      )}

      {selected && (
        <ManageUserDialog
          key={selected.id}
          user={selected}
          isSelf={selected.id === me?.id}
          allowSystemAdmin={isSystemAdmin}
          onClose={() => setSelected(null)}
          onChanged={refresh}
          onPasswordReset={(password) => setNotice({ email: selected.email, password })}
        />
      )}
    </>
  );
}