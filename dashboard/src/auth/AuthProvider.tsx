import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  api,
  refreshSession,
  setAccessToken,
  setSessionExpiredHandler,
  type SessionResponse,
  type SessionUser,
} from '../api/client';
import { AuthContext, type AuthStatus, type AuthValue } from './context';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);

  const applySession = useCallback((data: SessionResponse) => {
    setAccessToken(data.accessToken);
    setUser(data.user);
    setStatus('signedIn');
  }, []);

  const signOutLocally = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setStatus('signedOut');
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(signOutLocally);
    let cancelled = false;
    refreshSession().then((data) => {
      if (cancelled) return;
      if (data) applySession(data);
      else signOutLocally();
    });
    return () => {
      cancelled = true;
      setSessionExpiredHandler(null);
    };
  }, [applySession, signOutLocally]);

  const value = useMemo<AuthValue>(
    () => ({
      status,
      user,
      login: async (email, password) => {
        const data = await api<SessionResponse>('/auth/login', {
          method: 'POST',
          body: { email, password },
        });
        applySession(data);
      },
      demoLogin: async (email) => {
        const data = await api<SessionResponse>('/public/demo/login', { method: 'POST', body: { email } });
        applySession(data);
      },
      logout: async () => {
        try {
          await api<void>('/auth/logout', { method: 'POST' });
        } finally {
          signOutLocally();
        }
      },
      changePassword: async (currentPassword, newPassword) => {
        const data = await api<SessionResponse>('/auth/change-password', {
          method: 'POST',
          body: { currentPassword, newPassword },
        });
        applySession(data);
      },
    }),
    [status, user, applySession, signOutLocally],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}