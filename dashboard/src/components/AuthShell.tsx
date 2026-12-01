import type { ReactNode } from 'react';
import { Brand } from './Brand';

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="auth-shell">
      <aside className="auth-story">
        <Brand size="lg" inverted />
        <div>
          <h2>Every record is born governed.</h2>
          <p>
            People choose how their data is used. Their community decides every request. Everyone can see what comes
            back.
          </p>
        </div>
        <p className="auth-foot">Community mental health data commons, Kaduna State pilot</p>
      </aside>
      <main className="auth-main">
        <div className="auth-panel">{children}</div>
      </main>
    </div>
  );
}