import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { Role } from './roles';

export interface DemoUser {
  email: string;
  name: string;
  roles: Role[];
  phc: string | null;
}

interface DemoInfo {
  enabled: boolean;
  dashboardUsers?: DemoUser[];
}

/** Test mode: the demo accounts a tester can switch to. Empty on a real deployment. */
export function useDemoUsers(): DemoUser[] {
  const query = useQuery({
    queryKey: ['demo'],
    queryFn: () => api<DemoInfo>('/public/demo').catch(() => ({ enabled: false }) as DemoInfo),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  return query.data?.enabled ? (query.data.dashboardUsers ?? []) : [];
}