import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { USER_ADMIN_ROLES } from '../lib/roles';

export function Layout() {
  const { user, logout } = useAuth();
  const isUserAdmin = !!user?.roles.some((r) => USER_ADMIN_ROLES.includes(r));

  return (
    <div>
      <header className="topbar">
        <div className="brand">
          OurData<span>+</span>
        </div>
        <nav className="nav">
          <NavLink to="/" end>
            Home
          </NavLink>
          {isUserAdmin && <NavLink to="/users">Users</NavLink>}
        </nav>
        <div className="account">
          <span className="muted">{user?.fullName}</span>
          <NavLink to="/change-password">Change password</NavLink>
          <button type="button" className="link-button" onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </div>
  );
}