export type Role =
  | 'system_admin'
  | 'host_admin'
  | 'clinical_supervisor'
  | 'facility_head'
  | 'council_member'
  | 'safety_committee'
  | 'health_worker';

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  roles: Role[];
  phcId: string | null;
  phcName: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
}

interface SessionResponse {
  accessToken: string;
  user: SessionUser;
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) return false;
        accessToken = ((await res.json()) as SessionResponse).accessToken;
        return true;
      })
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

export async function api<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; headers?: Record<string, string> } = {},
  retry = true,
): Promise<T> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const res = await fetch(`/api${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    credentials: 'same-origin',
  });

  if (res.status === 401 && retry && !path.startsWith('/auth/login') && (await refreshSession())) {
    return api<T>(path, options, false);
  }
  if (res.status === 204) return undefined as T;

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, body.error ?? 'request_failed', body.message ?? 'Something went wrong');
  }
  return body as T;
}

export async function login(email: string, password: string): Promise<SessionUser> {
  const data = await api<SessionResponse>('/auth/login', { method: 'POST', body: { email, password } });
  accessToken = data.accessToken;
  return data.user;
}

/** Test mode only: sign in as a demo health worker without a password. */
export async function demoLogin(email: string): Promise<SessionUser> {
  const data = await api<SessionResponse>('/public/demo/login', { method: 'POST', body: { email } });
  accessToken = data.accessToken;
  return data.user;
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<SessionUser> {
  const data = await api<SessionResponse>('/auth/change-password', {
    method: 'POST',
    body: { currentPassword, newPassword },
  });
  accessToken = data.accessToken;
  return data.user;
}

export async function logout(): Promise<void> {
  try {
    await api<void>('/auth/logout', { method: 'POST' });
  } catch {
    // Signing out locally is enough when offline.
  }
  accessToken = null;
}

export function messageFrom(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return 'No connection. Check your internet and try again.';
}