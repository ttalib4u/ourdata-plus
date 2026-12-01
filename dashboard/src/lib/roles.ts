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

export const ROLE_LABELS: Record<Role, string> = {
  system_admin: 'System administrator',
  host_admin: 'Host administrator',
  clinical_supervisor: 'Clinical supervisor',
  facility_head: 'Facility head',
  council_member: 'Council member',
  safety_committee: 'Safety committee member',
  health_worker: 'Health worker',
};

export const USER_ADMIN_ROLES: Role[] = ['system_admin', 'host_admin'];