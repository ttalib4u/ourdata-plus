import { useEffect, useState } from 'react';
import { api } from './api';

export interface DemoWorker {
  email: string;
  name: string;
  phc: string | null;
}

export interface DemoInfo {
  enabled: boolean;
  pin?: string;
  healthWorkers?: DemoWorker[];
}

let cache: Promise<DemoInfo> | null = null;

/** Test mode: whether it is on, the demo PIN and the demo health workers. Off when offline or on a real deployment. */
export function loadDemo(): Promise<DemoInfo> {
  if (!navigator.onLine) return Promise.resolve({ enabled: false });
  cache ??= api<DemoInfo>('/public/demo').catch(() => {
    cache = null;
    return { enabled: false };
  });
  return cache;
}

export function useDemo(): DemoInfo {
  const [info, setInfo] = useState<DemoInfo>({ enabled: false });
  useEffect(() => {
    let live = true;
    void loadDemo().then((d) => live && setInfo(d));
    return () => {
      live = false;
    };
  }, []);
  return info;
}