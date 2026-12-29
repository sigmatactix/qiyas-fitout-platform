import { Hono } from 'hono';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import {
  CONNECTOR_CATALOG,
  ROLE_DEFAULT_SCOPE,
  createBranchSchema,
  createChatChannelSchema,
  createChatMessageSchema,
  createUserSchema,
  hasPermission,
  provisionWorkspaceSchema,
  updateOnboardingSchema,
  updateUserAccessSchema,
  upsertConnectorSchema,
  type RolePermissions,
  type UserRole,
} from '@qiyas/shared';
import { schema, type AppDb } from '../db/index.js';
import { seedDatabaseForTenant } from '../db/seed-data.js';
import { fail, ok } from '../http.js';
import { runJobAiAgent } from '../services/ai-agent.js';
import { recordAudit } from '../services/audit.js';
import {
  SESSION_COOKIE_NAME,
  createSession,
  hashPassword,
  type AuthUser,
} from '../services/auth.js';
import { encryptSecret } from '../services/crypto-vault.js';
import { setCookie } from 'hono/cookie';
import { config } from '../config.js';

type AppVariables = { user: AuthUser };

export function mountPublicWorkspaceRoutes(app: Hono<{ Variables: AppVariables }>, db: AppDb) {
  // Public multi-tenant workspace provisioning (new interior/fit-out company signup wizard)
  app.post('/api/v1/workspaces/provision', async (c) => {
    const parsed = provisionWorkspaceSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Complete all required company and owner details.', 422, parsed.error.flatten());
    }

    const email = parsed.data.ownerEmail.toLowerCase();
    const [existingUser] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.email, email))
      .limit(1);
    if (existingUser) {
      return fail(c, 'CONFLICT', 'An account with this email already exists. Please sign in.', 409);
    }

    const slugBase = parsed.data.companyName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'workspace';
    const slug = `${slugBase}-${Math.random().toString(36).slice(2, 6)}`;

    const [tenant] = await db
      .insert(schema.tenants)
      .values({
        slug,
        companyName: parsed.data.companyName,
        tradeLicenseNo: parsed.data.tradeLicenseNo,
        trn: parsed.data.trn,
        defaultEmirate: parsed.data.emirate,
        taxStructure: parsed.data.taxStructure,
        defaultPaymentTerms:
          '30% advance on signing; 40% mid-progress; 20% pre-handover; 5% practical completion; 5% retention (2.5% handover / 2.5% post-12-month DLP).',
        onboardingState: {
          completedSteps: ['company'],
          walkthroughCompleted: false,
        },
      })
      .returning();

    const [hqBranch] = await db
      .insert(schema.branches)
      .values({
        tenantId: tenant!.id,
        name: `${parsed.data.companyName} — Head Office`,
        kind: 'hq',
        emirate: parsed.data.emirate,
        tradeLicenseNo: parsed.data.tradeLicenseNo,
        trn: parsed.data.trn,
      })
      .returning();

    await db.insert(schema.entities).values({
      tenantId: tenant!.id,
      name: parsed.data.companyName,
      kind: 'fitout_contractor',
      emirate: parsed.data.emirate,
      trn: parsed.data.trn,
      isDefault: true,
    });

    const [owner] = await db
      .insert(schema.users)
      .values({
        tenantId: tenant!.id,
        email,
        fullName: parsed.data.ownerName,
        role: 'owner',
        accessScope: 'all_branches',
        assignedBranchIds: [hqBranch!.id],
        passwordHash: hashPassword(parsed.data.ownerPassword),
      })
      .returning();

    await db.insert(schema.chatChannels).values({
      tenantId: tenant!.id,
      name: 'company-announcements',
      kind: 'announcement',
      isConfidential: false,
      createdByUserId: owner!.id,
    });

    if (parsed.data.seedStarterRates) {
      await seedDatabaseForTenant(db, tenant!.id);
    }

    const session = await createSession(db, owner!.id, tenant!.id);
    setCookie(c, SESSION_COOKIE_NAME, session.rawToken, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: config.isProd,
      path: '/',
      expires: session.expiresAt,
    });

    await recordAudit(db, {
      tenantId: tenant!.id,
      actorUserId: owner!.id,
      action: 'workspace.provisioned',
      entityType: 'tenant',
      entityId: tenant!.id,
      metadata: { companyName: tenant!.companyName, taxStructure: parsed.data.taxStructure },
    });

    return ok(
      c,
      {
        tenant,
        hqBranch,
        user: {
          id: owner!.id,
          email: owner!.email,
          fullName: owner!.fullName,
          role: owner!.role,
        },
      },
      undefined,
      201,
    );
  });
}

export function mountProtectedExtensionRoutes(protectedApi: Hono<{ Variables: AppVariables }>, db: AppDb) {
  const can = <K extends keyof RolePermissions>(u: AuthUser, perm: K) => hasPermission(u.role, perm);

  // Onboarding state & walkthrough persistence
  protectedApi.get('/onboarding', async (c) => {
    const user = c.get('user');
    const [tenant] = await db
      .select({
        id: schema.tenants.id,
        companyName: schema.tenants.companyName,
        taxStructure: schema.tenants.taxStructure,
        onboardingState: schema.tenants.onboardingState,
      })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, user.tenantId))
      .limit(1);

    const branchRows = await db.select({ id: schema.branches.id }).from(schema.branches).where(eq(schema.branches.tenantId, user.tenantId));
    const userRows = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.tenantId, user.tenantId));
    const rateRows = await db.select({ id: schema.rateLibraryItems.id }).from(schema.rateLibraryItems).where(and(eq(schema.rateLibraryItems.tenantId, user.tenantId), isNull(schema.rateLibraryItems.deletedAt)));
    const connectorRows = await db.select({ id: schema.connectorConfigs.id }).from(schema.connectorConfigs).where(and(eq(schema.connectorConfigs.tenantId, user.tenantId), eq(schema.connectorConfigs.enabled, true)));
    const projectRows = await db.select({ id: schema.projects.id }).from(schema.projects).where(and(eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)));

    return ok(c, {
      tenant,
      walkthroughCompleted: user.walkthroughCompleted,
      counts: {
        branches: branchRows.length,
        users: userRows.length,
        rates: rateRows.length,
        connectors: connectorRows.length,
        projects: projectRows.length,
      },
    });
  });

  protectedApi.patch('/onboarding', async (c) => {
    const user = c.get('user');
    const parsed = updateOnboardingSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Invalid onboarding payload.', 422);

    if (parsed.data.walkthroughCompleted !== undefined) {
      await db
        .update(schema.users)
        .set({ walkthroughCompleted: parsed.data.walkthroughCompleted, updatedAt: new Date() })
        .where(and(eq(schema.users.id, user.id), eq(schema.users.tenantId, user.tenantId)));
    }

    if (parsed.data.completedSteps !== undefined && can(user, 'canManageTenant')) {
      const [tenant] = await db
        .select({ onboardingState: schema.tenants.onboardingState })
        .from(schema.tenants)
        .where(eq(schema.tenants.id, user.tenantId))
        .limit(1);
      await db
        .update(schema.tenants)
        .set({
          onboardingState: {
            completedSteps: parsed.data.completedSteps,
            walkthroughCompleted:
              parsed.data.walkthroughCompleted ?? tenant?.onboardingState?.walkthroughCompleted ?? false,
          },
          updatedAt: new Date(),
        })
        .where(eq(schema.tenants.id, user.tenantId));
    }

    return ok(c, { updated: true });
  });

  // Branches / Offices / Warehouses / Plants
  protectedApi.get('/branches', async (c) => {
    const user = c.get('user');
    const rows = await db
      .select()
      .from(schema.branches)
      .where(eq(schema.branches.tenantId, user.tenantId))
      .orderBy(asc(schema.branches.createdAt));
    return ok(c, rows);
  });

  protectedApi.post('/branches', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageBranches')) {
      return fail(c, 'FORBIDDEN', 'Only owners or managing directors can add offices, warehouses, or plants.', 403);
    }
    const parsed = createBranchSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid branch details.', 422, parsed.error.flatten());
    }
    const [created] = await db
      .insert(schema.branches)
      .values({ tenantId: user.tenantId, ...parsed.data })
      .returning();
    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'branch.created',
      entityType: 'branch',
      entityId: created!.id,
      metadata: { name: created!.name, kind: created!.kind, emirate: created!.emirate },
    });
    return ok(c, created, undefined, 201);
  });

  // Team & Expanded RBAC Access Management
  protectedApi.get('/team', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageTenant') && user.role !== 'managing_director') {
      return fail(c, 'FORBIDDEN', 'Team & access management requires owner, MD, or HR admin role.', 403);
    }
    const rows = await db
      .select({
        id: schema.users.id,
        email: schema.users.email,
        fullName: schema.users.fullName,
        role: schema.users.role,
        accessScope: schema.users.accessScope,
        assignedBranchIds: schema.users.assignedBranchIds,
        assignedProjectIds: schema.users.assignedProjectIds,
        isActive: schema.users.isActive,
        createdAt: schema.users.createdAt,
      })
      .from(schema.users)
      .where(eq(schema.users.tenantId, user.tenantId))
      .orderBy(asc(schema.users.createdAt));
    return ok(c, rows);
  });

  protectedApi.post('/team', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageTenant')) {
      return fail(c, 'FORBIDDEN', 'Only owners or HR admins can invite team members.', 403);
    }
    const parsed = createUserSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid employee details.', 422, parsed.error.flatten());
    }
    const email = parsed.data.email.toLowerCase();
    const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
    if (existing) return fail(c, 'CONFLICT', 'Email is already registered.', 409);

    const role = parsed.data.role as UserRole;
    const [created] = await db
      .insert(schema.users)
      .values({
        tenantId: user.tenantId,
        email,
        fullName: parsed.data.fullName,
        role,
        accessScope: parsed.data.accessScope ?? ROLE_DEFAULT_SCOPE[role],
        assignedBranchIds: parsed.data.assignedBranchIds,
        assignedProjectIds: parsed.data.assignedProjectIds,
        passwordHash: hashPassword(parsed.data.password),
      })
      .returning({
        id: schema.users.id,
        email: schema.users.email,
        fullName: schema.users.fullName,
        role: schema.users.role,
        accessScope: schema.users.accessScope,
        assignedBranchIds: schema.users.assignedBranchIds,
        assignedProjectIds: schema.users.assignedProjectIds,
        isActive: schema.users.isActive,
      });

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'team.member_invited',
      entityType: 'user',
      entityId: created!.id,
      metadata: { email, role, accessScope: created!.accessScope },
    });
    return ok(c, created, undefined, 201);
  });

  protectedApi.patch('/team/:id', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageTenant')) {
      return fail(c, 'FORBIDDEN', 'Only owners or HR admins can update access levels.', 403);
    }
    const id = c.req.param('id');
    const parsed = updateUserAccessSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid access update.', 422, parsed.error.flatten());
    }

    const [updated] = await db
      .update(schema.users)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(schema.users.id, id), eq(schema.users.tenantId, user.tenantId)))
      .returning({
        id: schema.users.id,
        email: schema.users.email,
        fullName: schema.users.fullName,
        role: schema.users.role,
        accessScope: schema.users.accessScope,
        assignedBranchIds: schema.users.assignedBranchIds,
        assignedProjectIds: schema.users.assignedProjectIds,
        isActive: schema.users.isActive,
      });
    if (!updated) return fail(c, 'NOT_FOUND', 'Employee not found.', 404);

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'team.access_updated',
      entityType: 'user',
      entityId: id,
      metadata: parsed.data as Record<string, unknown>,
    });
    return ok(c, updated);
  });

  // Channel Connectors Hub
  protectedApi.get('/connectors', async (c) => {
    const user = c.get('user');
    const saved = await db
      .select({
        id: schema.connectorConfigs.id,
        provider: schema.connectorConfigs.provider,
        displayName: schema.connectorConfigs.displayName,
        status: schema.connectorConfigs.status,
        enabled: schema.connectorConfigs.enabled,
        configPublic: schema.connectorConfigs.configPublic,
        hasSecret: schema.connectorConfigs.secretEncrypted,
        lastSyncedAt: schema.connectorConfigs.lastSyncedAt,
        lastStatusMessage: schema.connectorConfigs.lastStatusMessage,
        updatedAt: schema.connectorConfigs.updatedAt,
      })
      .from(schema.connectorConfigs)
      .where(eq(schema.connectorConfigs.tenantId, user.tenantId));

    const logs = await db
      .select()
      .from(schema.connectorSyncLogs)
      .where(eq(schema.connectorSyncLogs.tenantId, user.tenantId))
      .orderBy(desc(schema.connectorSyncLogs.createdAt))
      .limit(25);

    const savedByProvider = new Map(saved.map((s) => [s.provider, s]));

    const catalog = CONNECTOR_CATALOG.map((item) => {
      const row = savedByProvider.get(item.provider);
      return {
        ...item,
        saved: row
          ? {
              id: row.id,
              status: row.status,
              enabled: row.enabled,
              configPublic: row.configPublic,
              hasSecret: Boolean(row.hasSecret),
              lastSyncedAt: row.lastSyncedAt,
              lastStatusMessage: row.lastStatusMessage,
            }
          : null,
      };
    });

    return ok(c, { catalog, logs });
  });

  protectedApi.put('/connectors/:provider', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageConnectors')) {
      return fail(c, 'FORBIDDEN', 'Only owners or managing directors can configure connectors.', 403);
    }
    const provider = c.req.param('provider');
    const meta = CONNECTOR_CATALOG.find((item) => item.provider === provider);
    if (!meta) return fail(c, 'NOT_FOUND', 'Unknown connector provider.', 404);

    const parsed = upsertConnectorSchema.safeParse({
      ...(await c.req.json().catch(() => ({}))),
      provider,
    });
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid connector configuration.', 422, parsed.error.flatten());
    }

    const secretKeys = new Set(meta.configFields.filter((f) => f.secret).map((f) => f.key));
    const configPublic: Record<string, string> = {};
    const secretsToEncrypt: Record<string, string> = {};

    for (const [k, v] of Object.entries(parsed.data.config)) {
      if (secretKeys.has(k)) {
        if (v.trim().length > 0) secretsToEncrypt[k] = v;
      } else {
        configPublic[k] = v;
      }
    }

    const encrypted = Object.keys(secretsToEncrypt).length > 0
      ? encryptSecret(JSON.stringify(secretsToEncrypt))
      : undefined;

    const [existing] = await db
      .select()
      .from(schema.connectorConfigs)
      .where(and(eq(schema.connectorConfigs.tenantId, user.tenantId), eq(schema.connectorConfigs.provider, provider)))
      .limit(1);

    let savedId: string;
    if (existing) {
      const [updated] = await db
        .update(schema.connectorConfigs)
        .set({
          displayName: parsed.data.displayName ?? meta.name,
          enabled: parsed.data.enabled,
          status: parsed.data.enabled ? 'configured_sandbox' : 'disabled',
          configPublic,
          ...(encrypted !== undefined ? { secretEncrypted: encrypted } : {}),
          lastStatusMessage: parsed.data.enabled
            ? 'Configuration saved (credentials encrypted at rest). Ready for OAuth/live token verification.'
            : 'Connector disabled.',
          updatedByUserId: user.id,
          updatedAt: new Date(),
        })
        .where(eq(schema.connectorConfigs.id, existing.id))
        .returning({ id: schema.connectorConfigs.id });
      savedId = updated!.id;
    } else {
      const [created] = await db
        .insert(schema.connectorConfigs)
        .values({
          tenantId: user.tenantId,
          provider,
          displayName: parsed.data.displayName ?? meta.name,
          enabled: parsed.data.enabled,
          status: parsed.data.enabled ? 'configured_sandbox' : 'disabled',
          configPublic,
          secretEncrypted: encrypted ?? null,
          lastStatusMessage: parsed.data.enabled
            ? 'Configuration saved (credentials encrypted at rest). Ready for OAuth/live token verification.'
            : 'Connector saved as disabled.',
          updatedByUserId: user.id,
        })
        .returning({ id: schema.connectorConfigs.id });
      savedId = created!.id;
    }

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'connector.updated',
      entityType: 'connector',
      entityId: savedId,
      metadata: { provider, enabled: parsed.data.enabled, secretUpdated: Boolean(encrypted) },
    });

    return ok(c, { id: savedId, provider, enabled: parsed.data.enabled });
  });

  protectedApi.post('/connectors/:provider/test', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageConnectors')) {
      return fail(c, 'FORBIDDEN', 'Only owners or managing directors can run connector checks.', 403);
    }
    const provider = c.req.param('provider');
    const [conn] = await db
      .select()
      .from(schema.connectorConfigs)
      .where(and(eq(schema.connectorConfigs.tenantId, user.tenantId), eq(schema.connectorConfigs.provider, provider)))
      .limit(1);
    if (!conn) return fail(c, 'NOT_FOUND', 'Save connector configuration before testing.', 404);

    const hasRequiredFields = Object.values(conn.configPublic).some((v) => v.trim().length > 0) || Boolean(conn.secretEncrypted);
    const status = hasRequiredFields ? 'dry_run_ok' : 'missing_config';
    const summary = hasRequiredFields
      ? `Dry-run validation passed for ${conn.displayName}. OAuth handshake / live API ping runs once external production credentials are provisioned.`
      : `Add required settings before running ${conn.displayName}.`;

    await db.insert(schema.connectorSyncLogs).values({
      tenantId: user.tenantId,
      connectorId: conn.id,
      direction: 'check',
      status,
      itemsProcessed: 0,
      summary,
    });

    await db
      .update(schema.connectorConfigs)
      .set({ lastSyncedAt: new Date(), lastStatusMessage: summary, updatedAt: new Date() })
      .where(eq(schema.connectorConfigs.id, conn.id));

    return ok(c, { status, summary });
  });

  // Job-Dedicated Internal Chat & AI Agent
  protectedApi.get('/chat/channels', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canChatInternal')) {
      return fail(c, 'FORBIDDEN', 'Internal chat is not enabled for your role.', 403);
    }
    const projectId = c.req.query('projectId');
    const allChannels = await db
      .select()
      .from(schema.chatChannels)
      .where(
        and(
          eq(schema.chatChannels.tenantId, user.tenantId),
          ...(projectId ? [eq(schema.chatChannels.projectId, projectId)] : []),
        ),
      )
      .orderBy(asc(schema.chatChannels.createdAt));

    // Strictly hide confidential commercial channels from unauthorized roles
    const canSeeConf = can(user, 'canChatConfidential');
    const visible = allChannels.filter((ch) => !ch.isConfidential || canSeeConf);
    return ok(c, visible);
  });

  protectedApi.post('/chat/channels', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canChatInternal')) {
      return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    }
    const parsed = createChatChannelSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid channel details.', 422, parsed.error.flatten());
    }
    if (parsed.data.isConfidential && !can(user, 'canChatConfidential')) {
      return fail(c, 'FORBIDDEN', 'Your role cannot create confidential commercial channels.', 403);
    }

    const [created] = await db
      .insert(schema.chatChannels)
      .values({
        tenantId: user.tenantId,
        name: parsed.data.name,
        kind: parsed.data.kind,
        projectId: parsed.data.projectId ?? null,
        branchId: parsed.data.branchId ?? null,
        isConfidential: parsed.data.isConfidential || parsed.data.kind === 'job_commercial',
        createdByUserId: user.id,
      })
      .returning();
    return ok(c, created, undefined, 201);
  });

  protectedApi.post('/projects/:id/chat/ensure', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canChatInternal')) {
      return fail(c, 'FORBIDDEN', 'Internal chat is not enabled for your role.', 403);
    }
    const projectId = c.req.param('id');
    const [project] = await db
      .select()
      .from(schema.projects)
      .where(and(eq(schema.projects.id, projectId), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)))
      .limit(1);
    if (!project) return fail(c, 'NOT_FOUND', 'Project not found.', 404);

    const existing = await db
      .select()
      .from(schema.chatChannels)
      .where(and(eq(schema.chatChannels.tenantId, user.tenantId), eq(schema.chatChannels.projectId, projectId)));

    if (!existing.some((ch) => ch.kind === 'job_general')) {
      await db.insert(schema.chatChannels).values({
        tenantId: user.tenantId,
        projectId,
        name: `${project.code.toLowerCase()}-general`,
        kind: 'job_general',
        isConfidential: false,
        createdByUserId: user.id,
      });
    }
    if (!existing.some((ch) => ch.kind === 'job_commercial')) {
      await db.insert(schema.chatChannels).values({
        tenantId: user.tenantId,
        projectId,
        name: `${project.code.toLowerCase()}-commercial`,
        kind: 'job_commercial',
        isConfidential: true,
        createdByUserId: user.id,
      });
    }

    const updated = await db
      .select()
      .from(schema.chatChannels)
      .where(and(eq(schema.chatChannels.tenantId, user.tenantId), eq(schema.chatChannels.projectId, projectId)))
      .orderBy(asc(schema.chatChannels.createdAt));
    const canSeeConf = can(user, 'canChatConfidential');
    return ok(c, updated.filter((ch) => !ch.isConfidential || canSeeConf));
  });

  protectedApi.get('/chat/channels/:id/messages', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canChatInternal')) return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    const channelId = c.req.param('id');
    const [ch] = await db
      .select()
      .from(schema.chatChannels)
      .where(and(eq(schema.chatChannels.id, channelId), eq(schema.chatChannels.tenantId, user.tenantId)))
      .limit(1);
    if (!ch) return fail(c, 'NOT_FOUND', 'Channel not found.', 404);
    if (ch.isConfidential && !can(user, 'canChatConfidential')) {
      return fail(c, 'FORBIDDEN', 'Confidential commercial channel requires Owner, MD, Estimator, or Accounts access.', 403);
    }

    const messages = await db
      .select()
      .from(schema.chatMessages)
      .where(and(eq(schema.chatMessages.channelId, channelId), eq(schema.chatMessages.tenantId, user.tenantId)))
      .orderBy(asc(schema.chatMessages.createdAt));
    return ok(c, messages);
  });

  protectedApi.post('/chat/channels/:id/messages', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canChatInternal')) return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    const channelId = c.req.param('id');
    const [ch] = await db
      .select()
      .from(schema.chatChannels)
      .where(and(eq(schema.chatChannels.id, channelId), eq(schema.chatChannels.tenantId, user.tenantId)))
      .limit(1);
    if (!ch) return fail(c, 'NOT_FOUND', 'Channel not found.', 404);
    if (ch.isConfidential && !can(user, 'canChatConfidential')) {
      return fail(c, 'FORBIDDEN', 'Confidential commercial channel access denied.', 403);
    }

    const parsed = createChatMessageSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Message cannot be empty.', 422, parsed.error.flatten());
    }

    const [userMsg] = await db
      .insert(schema.chatMessages)
      .values({
        tenantId: user.tenantId,
        channelId,
        senderUserId: user.id,
        senderLabel: user.fullName,
        senderRole: user.role,
        isAiAgent: false,
        body: parsed.data.body,
        replyToMessageId: parsed.data.replyToMessageId ?? null,
      })
      .returning();

    const shouldInvokeAi =
      parsed.data.invokeAi || /(^|\s)@(qiyas|ai)\b/i.test(parsed.data.body);

    let aiMsg = null;
    if (shouldInvokeAi && can(user, 'canUseAiAgent')) {
      const reply = await runJobAiAgent(db, {
        user,
        channelId,
        projectId: ch.projectId,
        question: parsed.data.body.replace(/@(qiyas|ai)\b/gi, '').trim() || parsed.data.body,
      });

      const [insertedAi] = await db
        .insert(schema.chatMessages)
        .values({
          tenantId: user.tenantId,
          channelId,
          senderUserId: null,
          senderLabel: 'Qiyas AI Agent',
          senderRole: 'ai_agent',
          isAiAgent: true,
          body: reply.body,
          replyToMessageId: userMsg!.id,
          aiMetadata: {
            intent: reply.intent,
            engine: reply.engine,
            confidence: reply.confidence,
            deniedDueToRbac: reply.deniedDueToRbac,
            citations: reply.citations,
            suggestedActions: reply.suggestedActions,
          },
        })
        .returning();
      aiMsg = insertedAi;
    }

    return ok(c, { message: userMsg, aiReply: aiMsg }, undefined, 201);
  });
}
