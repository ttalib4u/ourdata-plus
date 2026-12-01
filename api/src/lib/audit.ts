import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { pool } from '../db.js';

interface AuditEntry {
  action: string;
  entityType?: string;
  entityId?: string;
  actorUserId?: string | null;
  details?: Record<string, unknown>;
}

export async function audit(req: Request | null, entry: AuditEntry, client?: PoolClient): Promise<void> {
  const db = client ?? pool;
  const actor = entry.actorUserId !== undefined ? entry.actorUserId : (req?.user?.id ?? null);
  await db.query(
    `INSERT INTO core.audit_log (actor_user_id, action, entity_type, entity_id, ip_address, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [actor, entry.action, entry.entityType ?? null, entry.entityId ?? null, req?.ip ?? null, entry.details ?? {}],
  );
}