import { useEffect, useState } from 'react';

const IDLE_MS = 5 * 60 * 1000;
const HIDDEN_MS = 60 * 1000;

export function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** Locks after 5 minutes without a touch, or after a minute in the background. */
export function useAutoLock(active: boolean, onLock: () => void): void {
  useEffect(() => {
    if (!active) return;
    let timer = window.setTimeout(onLock, IDLE_MS);
    let hiddenAt: number | null = null;

    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(onLock, IDLE_MS);
    };
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
      } else if (hiddenAt !== null && Date.now() - hiddenAt > HIDDEN_MS) {
        onLock();
      } else {
        hiddenAt = null;
        reset();
      }
    };

    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'scroll'];
    events.forEach((name) => window.addEventListener(name, reset, { passive: true }));
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, reset));
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, onLock]);
}