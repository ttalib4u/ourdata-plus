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

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  system_admin: 'Manages accounts, settings and technical setup.',
  host_admin: 'Manages users, locations and reports for Slum & Rural Health Initiative.',
  clinical_supervisor: 'Follows up risk alerts and referrals from screenings.',
  facility_head: 'Facilitates council meetings and oversees care at their PHC.',
  council_member: 'Reviews data requests and votes on how community data is used.',
  safety_committee: 'Checks requests and screening tools for legal and clinical safety.',
  health_worker: 'Records consent and runs screenings in the health worker app.',
};

export const USER_ADMIN_ROLES: Role[] = ['system_admin', 'host_admin'];

export const TOOL_ROLES: Role[] = ['system_admin', 'host_admin', 'safety_committee'];

export const REPORT_ROLES: Role[] = ['system_admin', 'host_admin', 'clinical_supervisor', 'facility_head'];

export const REFERRAL_ROLES: Role[] = ['clinical_supervisor', 'facility_head'];

export const FOLLOW_UP_ROLES: Role[] = ['clinical_supervisor', 'facility_head'];

export const REQUEST_ROLES: Role[] = ['system_admin', 'host_admin', 'safety_committee'];

export const COUNCIL_ROLES: Role[] = ['council_member', 'facility_head', 'host_admin', 'system_admin'];

export const SEAT_ADMIN_ROLES: Role[] = ['host_admin', 'system_admin'];

export const BENEFIT_ROLES: Role[] = ['council_member', 'facility_head', 'host_admin', 'system_admin'];

export const BENEFIT_ADMIN_ROLES: Role[] = ['host_admin', 'system_admin'];

export const ACCESS_ROLES: Role[] = ['system_admin', 'host_admin', 'safety_committee'];

export const KADCHMA_ROLES: Role[] = ['host_admin'];



