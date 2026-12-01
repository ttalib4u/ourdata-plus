export const ROLES = [
  'system_admin',
  'host_admin',
  'clinical_supervisor',
  'facility_head',
  'council_member',
  'safety_committee',
  'health_worker',
] as const;

export type Role = (typeof ROLES)[number];

export const USER_ADMIN_ROLES: Role[] = ['system_admin', 'host_admin'];