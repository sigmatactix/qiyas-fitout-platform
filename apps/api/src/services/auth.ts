import crypto from 'node:crypto';
import { eq, and, gt } from 'drizzle-orm';
import { ROLE_DEFAULT_SCOPE, type AccessScope, type UserRole } from '@qiyas/shared';
import { config } from '../config.js';
import { schema, type AppDb } from '../db/index.js';

export const SESSION_COOKIE_NAME = 'qiyas_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export interface AuthUser {
  id: string;
  tenantId: string;
  email: string;
  fullName: string;
  role: UserRole;
  accessScope: AccessScope;
  assignedBranchIds: string[];
  assignedProjectIds: string[];
  walkthroughCompleted: boolean;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hashIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  return crypto
    .createHmac('sha256', config.cookieSecret)
    .update(ip)
    .digest('hex')
    .slice(0, 24);
}

export async function createSession(
  db: AppDb,
  userId: string,
  tenantId: string,
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(schema.sessions).values({
    userId,
    tenantId,
    tokenHash,
    expiresAt,
  });

  return { rawToken, expiresAt };
}

export async function resolveSession(db: AppDb, rawToken: string): Promise<AuthUser | null> {
  if (!rawToken || rawToken.length < 16) return null;
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: schema.sessions.id,
      userId: schema.users.id,
      tenantId: schema.users.tenantId,
      email: schema.users.email,
      fullName: schema.users.fullName,
      role: schema.users.role,
      accessScope: schema.users.accessScope,
      assignedBranchIds: schema.users.assignedBranchIds,
      assignedProjectIds: schema.users.assignedProjectIds,
      walkthroughCompleted: schema.users.walkthroughCompleted,
      isActive: schema.users.isActive,
    })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.sessions.userId, schema.users.id))
    .where(and(eq(schema.sessions.tokenHash, tokenHash), gt(schema.sessions.expiresAt, now)))
    .limit(1);

  const row = rows[0];
  if (!row || !row.isActive) return null;

  const role = row.role as UserRole;
  return {
    id: row.userId,
    tenantId: row.tenantId,
    email: row.email,
    fullName: row.fullName,
    role,
    accessScope: (row.accessScope as AccessScope) || ROLE_DEFAULT_SCOPE[role] || 'assigned_projects',
    assignedBranchIds: row.assignedBranchIds ?? [],
    assignedProjectIds: row.assignedProjectIds ?? [],
    walkthroughCompleted: Boolean(row.walkthroughCompleted),
  };
}

export async function revokeSession(db: AppDb, rawToken: string): Promise<void> {
  if (!rawToken) return;
  const tokenHash = sha256Hex(rawToken);
  await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, tokenHash));
}
