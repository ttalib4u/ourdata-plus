import type { Role } from './roles.js';

export interface UserRow {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  password_hash: string;
  is_active: boolean;
  must_change_password: boolean;
  failed_login_attempts: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  roles: Role[];
}

export const USER_SELECT = `
  SELECT u.*,
         COALESCE(array_agg(r.role ORDER BY r.role) FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
    FROM core.users u
    LEFT JOIN core.user_roles r ON r.user_id = u.id`;

export function toPublicUser(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    phone: u.phone,
    roles: u.roles,
    isActive: u.is_active,
    mustChangePassword: u.must_change_password,
    lastLoginAt: u.last_login_at,
    createdAt: u.created_at,
  };
}