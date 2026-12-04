import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, messageFrom } from './api';
import { downloadReference, getReference, type ReferenceData } from './reference';

const STALE_MS = 60 * 60 * 1000;
const DONE_MESSAGE_MS = 4000;

export type SyncState =
  | { status: 'idle' }
  | { status: 'updating' }
  | { status: 'done'; changed: boolean }
  | { status: 'needsSignIn' }
  | { status: 'error'; message: string };

/** A short summary of what matters, to tell whether an update brought anything new. */
function fingerprint(reference: ReferenceData | null | undefined): string {
  if (!reference) return '';
  return JSON.stringify({
    phc: reference.phc,
    tools: reference.tools.map((t) => t.versionId),
    consent: reference.consent?.id ?? null,
  });
}

/**
 * Loads the saved reference data, and refreshes it when stale, when back online, or on demand.
 * Background refreshes are silent; a manual refresh reports the result.
 */
export function useReference(deviceId: string, onRevoked: () => void) {
  const [reference, setReference] = useState<ReferenceData | null | undefined>(undefined);
  const [sync, setSync] = useState<SyncState>({ status: 'idle' });

  const revokedRef = useRef(onRevoked);
  const referenceRef = useRef(reference);
  useEffect(() => {
    revokedRef.current = onRevoked;
    referenceRef.current = reference;
  });

  const update = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const silent = options.silent ?? false;
      if (!navigator.onLine) {
        if (!silent) setSync({ status: 'error', message: 'You’re offline. Connect to the internet to update.' });
        return;
      }
      setSync({ status: 'updating' });
      try {
        const before = fingerprint(referenceRef.current);
        const fresh = await downloadReference(deviceId);
        setReference(fresh);
        setSync(silent ? { status: 'idle' } : { status: 'done', changed: fingerprint(fresh) !== before });
      } catch (err) {
        if (err instanceof ApiError && err.status === 410) return revokedRef.current();
        if (err instanceof ApiError && err.status === 401) return setSync({ status: 'needsSignIn' });
        setSync(silent ? { status: 'idle' } : { status: 'error', message: messageFrom(err) });
      }
    },
    [deviceId],
  );

  // Clear the success message after a few seconds
  useEffect(() => {
    if (sync.status !== 'done') return;
    const timer = window.setTimeout(() => setSync({ status: 'idle' }), DONE_MESSAGE_MS);
    return () => window.clearTimeout(timer);
  }, [sync]);

  useEffect(() => {
    let cancelled = false;
    void getReference().then((saved) => {
      if (cancelled) return;
      setReference(saved ?? null);
      const stale = !saved || Date.now() - Date.parse(saved.downloadedAt) > STALE_MS;
      if (stale && navigator.onLine) void update({ silent: true });
    });

    const onOnline = () => void update({ silent: true });
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
    };
  }, [update]);

  return { reference, sync, update };
}