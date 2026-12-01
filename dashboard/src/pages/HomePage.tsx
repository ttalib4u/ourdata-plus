import { CheckCircle2, Circle } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '../lib/roles';

const SETUP_STAGES = [
  { title: 'Sign-in and user accounts', detail: 'Roles, password rules and the audit log', ready: true },
  { title: 'Locations', detail: 'States, LGAs, wards, communities and PHCs', ready: false },
  { title: 'Screening tools', detail: 'PHQ-9 and GAD-7, versioned and approved by the safety team', ready: false },
  { title: 'Health worker app', detail: 'Offline consent, screening and referrals', ready: false },
  { title: 'Data requests and council decisions', detail: 'Review, voting and the access log', ready: false },
  { title: 'Benefit ledger', detail: 'What comes back to the two communities', ready: false },
];

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function HomePage() {
  const { user } = useAuth();
  const firstName = user?.fullName.split(' ')[0] ?? '';

  return (
    <>
      <div className="page-header">
        <div>
          <h1>
            {greeting()}, {firstName}
          </h1>
          <p className="muted">Here’s what you can do in OurData+ and what’s being set up for the pilot.</p>
        </div>
      </div>

      <div className="overview-grid">
        <section className="panel">
          <h2>Your access</h2>
          <ul className="role-list">
            {user?.roles.map((role) => (
              <li key={role}>
                <strong>{ROLE_LABELS[role]}</strong>
                <span className="muted">{ROLE_DESCRIPTIONS[role]}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <h2>Pilot setup</h2>
          <p className="muted">Each part switches on here once it’s finished and tested.</p>
          <ol className="stage-list">
            {SETUP_STAGES.map((stage) => (
              <li key={stage.title} className={stage.ready ? 'ready' : undefined}>
                {stage.ready ? <CheckCircle2 size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}
                <div>
                  <strong>{stage.title}</strong>
                  <span className="muted">{stage.detail}</span>
                </div>
                <span className={stage.ready ? 'status status-on' : 'status status-off'}>
                  {stage.ready ? 'Ready' : 'Not yet'}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}