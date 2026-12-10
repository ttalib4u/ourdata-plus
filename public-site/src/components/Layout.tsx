import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { Logo, Wordmark } from './Logo';

export function Layout() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="site">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="site-header">
        <Link to="/" className="brand-link" aria-label="OurData+ home">
          <Logo size={34} />
          <Wordmark />
        </Link>
        <nav className="site-nav" aria-label="Main">
          <NavLink to="/" end>
            How it works
          </NavLink>
          <NavLink to="/statistics">Statistics</NavLink>
          <NavLink to="/decisions">Decisions</NavLink>
          <NavLink to="/benefits">Benefits</NavLink>
          <NavLink to="/my-data">Your data</NavLink>
          <NavLink to="/track">Track a request</NavLink>
          <NavLink to="/request" className="nav-cta">
            Request data
          </NavLink>
        </nav>
      </header>

      <main id="main">
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <div>
            <Link to="/" className="brand-link">
              <Logo size={28} />
              <Wordmark />
            </Link>
            <p>A community-governed mental health data commons, piloted in primary health care in Kaduna State, Nigeria.</p>
          </div>
          <p className="footer-note">
            Open source. No personal data is ever published on this site. Questions about a request? Use your reference
            when you contact the team.
          </p>
        </div>
      </footer>
    </div>
  );
}