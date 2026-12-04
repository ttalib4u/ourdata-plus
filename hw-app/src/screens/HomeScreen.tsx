import { Brand } from '../components/ui';
import type { DeviceInfo } from '../lib/db';
import { useOnline } from '../lib/hooks';

interface Props {
  device: DeviceInfo;
  onLock: () => void;
}

export function HomeScreen({ device, onLock }: Props) {
  const online = useOnline();
  const setUp = new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(new Date(device.registeredAt));

  return (
    <div className="screen">
      <header className="app-bar">
        <Brand />
        <button type="button" className="secondary small" onClick={onLock}>
          Lock
        </button>
      </header>
      <main className="screen-body">
        <h1>Hello, {device.fullName.split(' ')[0]}</h1>
        <p className="intro">{device.phcName}</p>

        <section className="card">
          <h2>This phone</h2>
          <dl className="facts">
            <dt>Phone name</dt>
            <dd>{device.label}</dd>
            <dt>Assigned PHC</dt>
            <dd>{device.phcName}</dd>
            <dt>Set up</dt>
            <dd>{setUp}</dd>
            <dt>Connection</dt>
            <dd className={online ? 'good' : 'warn'}>{online ? 'Online' : 'Offline, still works'}</dd>
          </dl>
        </section>

        <section className="card">
          <h2>Coming next</h2>
          <p className="muted">Registering people, consent and screening will appear here in the next steps.</p>
        </section>
      </main>
    </div>
  );
}