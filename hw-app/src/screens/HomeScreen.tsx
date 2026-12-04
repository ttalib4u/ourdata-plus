import { ChevronRight, Lock, ShieldCheck, UserPlus, Wifi, WifiOff } from 'lucide-react';
import { Logo } from '../components/ui';
import type { DeviceInfo } from '../lib/db';
import { useOnline } from '../lib/hooks';

interface Props {
  device: DeviceInfo;
  onLock: () => void;
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function HomeScreen({ device, onLock }: Props) {
  const online = useOnline();
  const firstName = device.fullName.split(' ')[0];
  const setUp = new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(new Date(device.registeredAt));

  return (
    <div className="home">
      <header className="app-bar">
        <Logo size={36} />
        <div className="app-bar-text">
          <strong>{device.fullName}</strong>
          <span>{device.phcName}</span>
        </div>
        <button type="button" className="icon-button" aria-label="Lock the app" onClick={onLock}>
          <Lock size={22} />
        </button>
      </header>

      <main className="home-body">
        <section className="hero-card weave">
          <h1>
            {greeting()}, {firstName}
          </h1>
          <p>Ready for today’s visits at {device.phcName}.</p>
          <span className="chip">
            {online ? <Wifi size={16} aria-hidden="true" /> : <WifiOff size={16} aria-hidden="true" />}
            {online ? 'Online' : 'Offline, still works'}
          </span>
        </section>

        <button type="button" className="action-card" disabled>
          <span className="action-icon" aria-hidden="true">
            <UserPlus size={24} />
          </span>
          <span className="action-text">
            <strong>Start a visit</strong>
            <span>Register a person, take consent and screen.</span>
          </span>
          <span className="soon">Coming soon</span>
          <ChevronRight size={20} aria-hidden="true" className="action-arrow" />
        </button>

        <section className="card">
          <h2>This phone</h2>
          <dl className="facts">
            <dt>Phone name</dt>
            <dd>{device.label}</dd>
            <dt>Assigned PHC</dt>
            <dd>{device.phcName}</dd>
            <dt>Set up</dt>
            <dd>{setUp}</dd>
          </dl>
        </section>

        <p className="footnote">
          <ShieldCheck size={18} aria-hidden="true" />
          Records on this phone are encrypted, and they leave the phone once synced.
        </p>
      </main>
    </div>
  );
}