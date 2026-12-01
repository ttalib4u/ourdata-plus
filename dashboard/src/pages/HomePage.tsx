import { useAuth } from '../auth/useAuth';
import { ROLE_LABELS } from '../lib/roles';

export function HomePage() {
  const { user } = useAuth();
  const firstName = user?.fullName.split(' ')[0] ?? '';

  return (
    <>
      <div className="page-header">
        <h1>Welcome, {firstName}</h1>
        <p className="muted">Signed in as {user?.email}</p>
      </div>

      <section className="card">
        <h2>Your roles</h2>
        <ul className="tags">
          {user?.roles.map((role) => (
            <li key={role} className="tag">
              {ROLE_LABELS[role]}
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Coming next</h2>
        <p className="muted">
          Locations (state, LGA, ward, community and PHC) and the screening tool builder will appear here as they are
          built.
        </p>
      </section>
    </>
  );
}