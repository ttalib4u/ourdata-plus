import { useEffect, useState } from 'react';
import { api } from './api';

export interface DemoParticipant {
  code: string;
  dateOfBirth: string;
  name: string;
  phc: string;
  choices: string;
}

export interface DemoRequest {
  reference: string;
  trackingKey: string;
  title: string;
  label: string;
  status: string;
}

interface DemoInfo {
  enabled: boolean;
  participants?: DemoParticipant[];
  requests?: DemoRequest[];
}

let cache: Promise<DemoInfo> | null = null;

/** Test mode: made-up participants and requests testers can pick. Nothing on a real deployment. */
export function useDemo(): DemoInfo {
  const [info, setInfo] = useState<DemoInfo>({ enabled: false });
  useEffect(() => {
    let live = true;
    cache ??= api<DemoInfo>('/demo').catch(() => {
      cache = null;
      return { enabled: false };
    });
    void cache.then((d) => live && setInfo(d));
    return () => {
      live = false;
    };
  }, []);
  return info;
}