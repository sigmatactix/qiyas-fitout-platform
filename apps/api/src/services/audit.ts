import { schema, type AppDb } from '../db/index.js';
import { hashIp } from './auth.js';

export interface AuditInput {
  tenantId: string;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}

export async function recordAudit(db: AppDb, input: AuditInput): Promise<void> {
  await db.insert(schema.auditLogs).values({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    metadata: input.metadata ?? {},
    ipHash: hashIp(input.ip),
  });
}
