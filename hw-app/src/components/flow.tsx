import type { ReactNode } from 'react';
import { X } from 'lucide-react';

interface FrameProps {
  title: string;
  progress?: [number, number];
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

export function Frame({ title, progress, onClose, children, footer }: FrameProps) {
  return (
    <div className="flow">
      <header className="flow-bar">
        <button type="button" className="icon-button" aria-label="Leave this visit" onClick={onClose}>
          <X size={22} />
        </button>
        {progress ? (
          <>
            <div
              className="flow-progress"
              role="progressbar"
              aria-label="Progress"
              aria-valuemin={1}
              aria-valuemax={progress[1]}
              aria-valuenow={progress[0]}
            >
              <span style={{ width: `${(progress[0] / progress[1]) * 100}%` }} />
            </div>
            <span className="flow-count">
              {progress[0]} of {progress[1]}
            </span>
          </>
        ) : (
          <span className="flow-spacer" />
        )}
      </header>
      <main className="flow-body">
        <h1>{title}</h1>
        {children}
      </main>
      {footer && <footer className="flow-footer">{footer}</footer>}
    </div>
  );
}

export function YesNo({ onYes, onNo, disabled }: { onYes: () => void; onNo: () => void; disabled: boolean }) {
  return (
    <div className="yes-no">
      <button type="button" className="secondary" disabled={disabled} onClick={onNo}>
        No
      </button>
      <button type="button" disabled={disabled} onClick={onYes}>
        Yes, I agree
      </button>
    </div>
  );
}