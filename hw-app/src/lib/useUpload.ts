import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, messageFrom } from './api';
import type { DeviceInfo } from './db';
import { uploadCompletedVisits, type RejectedVisit } from './sync';

const DONE_MESSAGE_MS = 6000;

export type UploadState =
  | { status: 'idle' }
  | { status: 'uploading' }
  | { status: 'done'; uploaded: number; rejected: RejectedVisit[] }
  | { status: 'needsSignIn' }
  | { status: 'error'; message: string };

/** Uploads completed visits when the app opens online, when the phone comes back online, and on demand. */
export function useUpload(device: DeviceInfo, dataKey: CryptoKey, onRevoked: () => void, onChanged: () => void) {
  const [state, setState] = useState<UploadState>({ status: 'idle' });

  const revokedRef = useRef(onRevoked);
  const changedRef = useRef(onChanged);
  useEffect(() => {
    revokedRef.current = onRevoked;
    changedRef.current = onChanged;
  });

  const upload = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const silent = options.silent ?? false;
      if (!navigator.onLine) {
        if (!silent) {
          setState({ status: 'error', message: 'You’re offline. Visits stay safely on this phone until you’re online.' });
        }
        return;
      }
      setState({ status: 'uploading' });
      try {
        const outcome = await uploadCompletedVisits(device, dataKey);
        changedRef.current();
        const nothingHappened = outcome.uploaded === 0 && outcome.rejected.length === 0;
        setState(silent && nothingHappened ? { status: 'idle' } : { status: 'done', ...outcome });
      } catch (err) {
        if (err instanceof ApiError && err.status === 410) return revokedRef.current();
        if (err instanceof ApiError && err.status === 401) return setState({ status: 'needsSignIn' });
        setState(silent ? { status: 'idle' } : { status: 'error', message: messageFrom(err) });
      }
    },
    [device, dataKey],
  );

  useEffect(() => {
    if (state.status !== 'done' || state.rejected.length > 0) return;
    const timer = window.setTimeout(() => setState({ status: 'idle' }), DONE_MESSAGE_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  useEffect(() => {
    void upload({ silent: true });
    const onOnline = () => void upload({ silent: true });
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [upload]);

  return { state, upload };
}