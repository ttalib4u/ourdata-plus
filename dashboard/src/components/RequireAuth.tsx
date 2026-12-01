import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import type { Role } from '../lib/roles';

interface Props {
  children: ReactNode;
  roles?: Role[];
}

export function RequireAuth({ children, roles }: Props) {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <div className="center-screen muted">Loading…</div>;
  }

  if (status === 'signedOut' || !user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (user.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }

  if (roles && !user.roles.some((r) => roles.includes(r))) {
    return (
      <div className="page">
        <h1>Not available</h1>
        <p className="muted">Your role does not give access to this page.</p>
      </div>
    );
  }

  return <>{children}</>;
}