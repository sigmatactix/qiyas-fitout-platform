import crypto from 'node:crypto';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { and, asc, desc, eq, isNull, ne } from 'drizzle-orm';
import {
  EMIRATE_DEFAULT_MODIFIER_PCT,
  TRADE_COST_CODES,
  approvalDecisionSchema,
  clientAcknowledgeSchema,
  computeBidScoreBreakdown,
  convertAreaToSqm,
  createProjectSchema,
  createRateItemSchema,
  createShareLinkSchema,
  createSurveyItemSchema,
  createSurveyZoneSchema,
  createUserSchema,
  hasPermission,
  layaOverrideSchema,
  loginSchema,
  pairPhotoSchema,
  updateProjectSchema,
  updateQuoteSchema,
  updateRateItemSchema,
  updateTenantSettingsSchema,
  type AssetClass,
  type Emirate,
  type FitOutTrade,
  type RolePermissions,
  type UserRole,
} from '@qiyas/shared';
import { config } from './config.js';
import { schema, type AppDb } from './db/index.js';
import { checkRateLimit, fail, ok } from './http.js';
import { recordAudit } from './services/audit.js';
import {
  SESSION_COOKIE_NAME,
  createSession,
  hashIp,
  hashPassword,
  resolveSession,
  revokeSession,
  sha256Hex,
  verifyPassword,
  type AuthUser,
} from './services/auth.js';
import { checkLayaHealth, classifySurveyItem, scoreProjectBid } from './services/laya.js';
import { renderProposalPdf } from './services/pdf.js';
import {
  mountProtectedExtensionRoutes,
  mountPublicWorkspaceRoutes,
} from './routes/extensions.js';
import { mountCommercialRoutes } from './routes/commercial.js';
import { mountSystemRoutes } from './routes/system.js';
import { mountOwnerOpsRoutes, mountPublicPhotoUploadRoutes } from './routes/owner-ops.js';
import {
  buildProposalPdfData,
  buildQuoteViewPayload,
  defaultModifierForEmirate,
  recomputeAndPersistQuote,
} from './services/quote-service.js';
import {
  createSignedFileUrl,
  isAllowedMimeType,
  readLocalFile,
  saveLocalFile,
  verifySignedFileParams,
} from './services/storage.js';

type AppVariables = {
  user: AuthUser;
};

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export function createApp(db: AppDb) {
  const app = new Hono<{ Variables: AppVariables }>();

  app.use('*', secureHeaders({ crossOriginResourcePolicy: 'cross-origin' }));
  app.use(
    '/api/*',
    cors({
      origin: (origin) => {
        if (!origin) return config.WEB_ORIGIN;
        if (origin === config.WEB_ORIGIN) return origin;
        if (!config.isProd && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) {
          return origin;
        }
        return config.WEB_ORIGIN;
      },
      credentials: true,
      allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  app.onError((err, c) => {
    console.error('[api error]', err);
    return fail(c, 'INTERNAL_ERROR', config.isProd ? 'Unexpected server error.' : err.message, 500);
  });

  app.get('/api/v1/health', async (c) => {
    const laya = await checkLayaHealth();
    return ok(c, { status: 'ok', timeUtc: new Date().toISOString(), laya });
  });

  // Public signed file download endpoint (no session needed, HMAC-verified & expiring)
  app.get('/api/v1/files/:id', async (c) => {
    const id = c.req.param('id');
    const exp = c.req.query('exp') ?? '';
    const sig = c.req.query('sig') ?? '';
    if (!verifySignedFileParams(id, exp, sig)) {
      return fail(c, 'FORBIDDEN', 'Signed file URL is invalid or expired.', 403);
    }

    const [asset] = await db
      .select()
      .from(schema.mediaAssets)
      .where(and(eq(schema.mediaAssets.id, id), isNull(schema.mediaAssets.deletedAt)))
      .limit(1);

    if (!asset) return fail(c, 'NOT_FOUND', 'File not found.', 404);

    try {
      const bytes = await readLocalFile(asset.storageKey);
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          'Content-Type': asset.mimeType,
          'Content-Length': String(bytes.byteLength),
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return fail(c, 'NOT_FOUND', 'Stored object missing.', 404);
    }
  });

  // Public expiring client proposal link
  app.get('/api/v1/share/:token', async (c) => {
    const token = c.req.param('token');
    const tokenHash = sha256Hex(token);
    const [link] = await db
      .select()
      .from(schema.shareLinks)
      .where(eq(schema.shareLinks.tokenHash, tokenHash))
      .limit(1);

    if (!link || link.revokedAt) {
      return fail(c, 'NOT_FOUND', 'Proposal link is invalid or revoked.', 404);
    }
    if (link.expiresAt.getTime() < Date.now()) {
      return fail(c, 'LINK_EXPIRED', 'This proposal link has expired. Request an updated link.', 404);
    }

    const payload = await buildQuoteViewPayload(db, link.tenantId, link.quoteId, 'public');
    if (!payload) return fail(c, 'NOT_FOUND', 'Proposal not found.', 404);

    return ok(c, {
      ...payload,
      share: {
        viewMode: link.viewMode,
        expiresAt: link.expiresAt.toISOString(),
        acknowledgedAt: link.acknowledgedAt?.toISOString() ?? null,
        signerName: link.signerName,
        signerCompany: link.signerCompany,
        documentHash: link.documentHash,
      },
    });
  });

  app.post('/api/v1/share/:token/acknowledge', async (c) => {
    const ip = c.req.header('x-forwarded-for') ?? 'local';
    if (!checkRateLimit(`ack:${ip}`, 20, 60_000)) {
      return fail(c, 'RATE_LIMITED', 'Too many requests. Try again shortly.', 429);
    }

    const token = c.req.param('token');
    const parsed = clientAcknowledgeSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Please complete all required acknowledgement fields.', 422, parsed.error.flatten());
    }

    const tokenHash = sha256Hex(token);
    const [link] = await db
      .select()
      .from(schema.shareLinks)
      .where(eq(schema.shareLinks.tokenHash, tokenHash))
      .limit(1);

    if (!link || link.revokedAt || link.expiresAt.getTime() < Date.now()) {
      return fail(c, 'LINK_EXPIRED', 'This proposal link is invalid or expired.', 404);
    }
    if (link.acknowledgedAt) {
      return fail(c, 'ALREADY_ACKNOWLEDGED', 'This proposal has already been acknowledged.', 409);
    }

    const now = new Date();
    const [updated] = await db
      .update(schema.shareLinks)
      .set({
        acknowledgedAt: now,
        signerName: parsed.data.signerName,
        signerEmail: parsed.data.signerEmail,
        signerCompany: parsed.data.signerCompany,
        signerNotes: parsed.data.notes,
        signerIpHash: hashIp(ip),
      })
      .where(eq(schema.shareLinks.id, link.id))
      .returning();

    await recordAudit(db, {
      tenantId: link.tenantId,
      action: 'proposal.client_acknowledged',
      entityType: 'quote',
      entityId: link.quoteId,
      metadata: {
        signerName: parsed.data.signerName,
        signerEmail: parsed.data.signerEmail,
        documentHash: link.documentHash,
      },
      ip,
    });

    return ok(c, {
      acknowledgedAt: updated?.acknowledgedAt?.toISOString(),
      documentHash: link.documentHash,
      signerName: updated?.signerName,
    });
  });

  // Auth routes
  app.post('/api/v1/auth/login', async (c) => {
    const ip = c.req.header('x-forwarded-for') ?? 'local';
    if (!checkRateLimit(`login:${ip}`, 25, 60_000)) {
      return fail(c, 'RATE_LIMITED', 'Too many login attempts. Wait a minute and retry.', 429);
    }

    const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Enter a valid email and password.', 422, parsed.error.flatten());
    }

    const email = parsed.data.email.toLowerCase();
    const [user] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, email))
      .limit(1);

    if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return fail(c, 'INVALID_CREDENTIALS', 'Email or password is incorrect.', 401);
    }

    const session = await createSession(db, user.id, user.tenantId);
    setCookie(c, SESSION_COOKIE_NAME, session.rawToken, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: config.isProd,
      path: '/',
      expires: session.expiresAt,
    });

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
      ip,
    });

    return ok(c, {
      user: {
        id: user.id,
        tenantId: user.tenantId,
        email: user.email,
        fullName: user.fullName,
        role: user.role as UserRole,
      },
    });
  });

  app.post('/api/v1/auth/logout', async (c) => {
    const raw = getCookie(c, SESSION_COOKIE_NAME);
    if (raw) await revokeSession(db, raw);
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
    return ok(c, { loggedOut: true });
  });

  mountPublicWorkspaceRoutes(app, db);
  mountPublicPhotoUploadRoutes(app, db);

  app.get('/api/v1/auth/me', async (c) => {
    const raw = getCookie(c, SESSION_COOKIE_NAME);
    const laya = await checkLayaHealth();
    if (!raw) return ok(c, { user: null, tenant: null, laya });
    const user = await resolveSession(db, raw);
    if (!user) return ok(c, { user: null, tenant: null, laya });
    const [tenant] = await db
      .select({
        id: schema.tenants.id,
        companyName: schema.tenants.companyName,
        defaultEmirate: schema.tenants.defaultEmirate,
        currency: schema.tenants.currency,
        vatRatePct: schema.tenants.vatRatePct,
        minGrossMarginPct: schema.tenants.minGrossMarginPct,
      })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, user.tenantId))
      .limit(1);
    return ok(c, { user, tenant, laya });
  });

  // Require auth for all remaining /api/v1/* endpoints
  const protectedApi = new Hono<{ Variables: AppVariables }>();

  protectedApi.use('*', async (c, next) => {
    const raw = getCookie(c, SESSION_COOKIE_NAME);
    if (!raw) return fail(c, 'UNAUTHORIZED', 'Sign in required.', 401);
    const user = await resolveSession(db, raw);
    if (!user) return fail(c, 'UNAUTHORIZED', 'Session expired. Please sign in again.', 401);
    c.set('user', user);
    await next();
  });

  const requirePerm = <K extends keyof RolePermissions>(user: AuthUser, perm: K) =>
    hasPermission(user.role, perm);

  // Dashboard overview
  protectedApi.get('/dashboard/overview', async (c) => {
    const user = c.get('user');
    const allProjects = await db
      .select()
      .from(schema.projects)
      .where(and(eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)))
      .orderBy(desc(schema.projects.updatedAt));

    const allQuotes = await db
      .select()
      .from(schema.quotes)
      .where(and(eq(schema.quotes.tenantId, user.tenantId), isNull(schema.quotes.deletedAt)))
      .orderBy(desc(schema.quotes.updatedAt));

    const recentLaya = await db
      .select()
      .from(schema.layaDecisionLogs)
      .where(eq(schema.layaDecisionLogs.tenantId, user.tenantId))
      .orderBy(desc(schema.layaDecisionLogs.createdAt))
      .limit(8);

    const pendingApprovals = allQuotes.filter((q) => q.status === 'pending_approval');
    const pipelineValueExVatAed = allQuotes
      .filter((q) => q.status !== 'declined')
      .reduce((acc, q) => acc + q.taxableAmountExVatAed, 0);

    const canSeeMargins = requirePerm(user, 'canViewInternalMargins');
    const avgGrossMarginPct = canSeeMargins && allQuotes.length > 0
      ? Number((allQuotes.reduce((acc, q) => acc + q.grossMarginPct, 0) / allQuotes.length).toFixed(1))
      : null;

    // Average survey-to-quote turnaround in hours
    const projectCreatedMap = new Map(allProjects.map((p) => [p.id, p.createdAt.getTime()]));
    const turnaroundHours: number[] = [];
    for (const q of allQuotes) {
      const pTime = projectCreatedMap.get(q.projectId);
      if (pTime) {
        const diffHrs = Math.max(0.1, (q.createdAt.getTime() - pTime) / (1000 * 60 * 60));
        turnaroundHours.push(diffHrs);
      }
    }
    const avgTurnaroundHours = turnaroundHours.length
      ? Number((turnaroundHours.reduce((a, b) => a + b, 0) / turnaroundHours.length).toFixed(1))
      : 0;

    const laya = await checkLayaHealth();

    return ok(c, {
      metrics: {
        activeProjects: allProjects.length,
        totalQuotes: allQuotes.length,
        pendingApprovalCount: pendingApprovals.length,
        pipelineValueExVatAed: Number(pipelineValueExVatAed.toFixed(2)),
        avgGrossMarginPct,
        avgTurnaroundHours,
      },
      recentProjects: allProjects.slice(0, 5),
      pendingApprovals: pendingApprovals.slice(0, 5).map((q) => ({
        id: q.id,
        quoteNumber: q.quoteNumber,
        revision: q.revision,
        title: q.title,
        taxableAmountExVatAed: q.taxableAmountExVatAed,
        grossMarginPct: canSeeMargins ? q.grossMarginPct : null,
        approvalReason: canSeeMargins ? q.approvalReason : null,
        updatedAt: q.updatedAt,
      })),
      recentLaya,
      laya,
    });
  });

  // Tenant settings & team
  protectedApi.get('/tenant', async (c) => {
    const user = c.get('user');
    const [tenant] = await db
      .select()
      .from(schema.tenants)
      .where(eq(schema.tenants.id, user.tenantId))
      .limit(1);
    if (!tenant) return fail(c, 'NOT_FOUND', 'Tenant not found.', 404);
    return ok(c, tenant);
  });

  protectedApi.patch('/tenant', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canManageTenant')) {
      return fail(c, 'FORBIDDEN', 'Only owners can update company settings.', 403);
    }
    const parsed = updateTenantSettingsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid settings values.', 422, parsed.error.flatten());
    }

    const [updated] = await db
      .update(schema.tenants)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(schema.tenants.id, user.tenantId))
      .returning();

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'tenant.settings_updated',
      entityType: 'tenant',
      entityId: user.tenantId,
      metadata: parsed.data as Record<string, unknown>,
      ip: c.req.header('x-forwarded-for'),
    });

    return ok(c, updated);
  });

  protectedApi.get('/users', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canManageTenant')) {
      return fail(c, 'FORBIDDEN', 'Only owners can view team management.', 403);
    }
    const rows = await db
      .select({
        id: schema.users.id,
        email: schema.users.email,
        fullName: schema.users.fullName,
        role: schema.users.role,
        isActive: schema.users.isActive,
        createdAt: schema.users.createdAt,
      })
      .from(schema.users)
      .where(eq(schema.users.tenantId, user.tenantId))
      .orderBy(asc(schema.users.createdAt));
    return ok(c, rows);
  });

  protectedApi.post('/users', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canManageTenant')) {
      return fail(c, 'FORBIDDEN', 'Only owners can add team members.', 403);
    }
    const parsed = createUserSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid user details.', 422, parsed.error.flatten());
    }
    const email = parsed.data.email.toLowerCase();
    const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
    if (existing) return fail(c, 'CONFLICT', 'A user with this email already exists.', 409);

    const [created] = await db
      .insert(schema.users)
      .values({
        tenantId: user.tenantId,
        email,
        fullName: parsed.data.fullName,
        role: parsed.data.role,
        passwordHash: hashPassword(parsed.data.password),
      })
      .returning({
        id: schema.users.id,
        email: schema.users.email,
        fullName: schema.users.fullName,
        role: schema.users.role,
        isActive: schema.users.isActive,
        createdAt: schema.users.createdAt,
      });

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'user.created',
      entityType: 'user',
      entityId: created!.id,
      metadata: { email, role: parsed.data.role },
    });

    return ok(c, created, undefined, 201);
  });

  protectedApi.get('/audit-logs', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canViewAuditLogs')) {
      return fail(c, 'FORBIDDEN', 'Audit logs require owner or accounts role.', 403);
    }
    const logs = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.tenantId, user.tenantId))
      .orderBy(desc(schema.auditLogs.createdAt))
      .limit(100);
    return ok(c, logs);
  });

  // Laya decision engine routes
  protectedApi.get('/laya/status', async (c) => {
    const force = c.req.query('refresh') === '1';
    return ok(c, await checkLayaHealth(force));
  });

  protectedApi.get('/laya/logs', async (c) => {
    const user = c.get('user');
    const logs = await db
      .select()
      .from(schema.layaDecisionLogs)
      .where(eq(schema.layaDecisionLogs.tenantId, user.tenantId))
      .orderBy(desc(schema.layaDecisionLogs.createdAt))
      .limit(60);
    return ok(c, logs);
  });

  protectedApi.post('/laya/test-classify', async (c) => {
    const user = c.get('user');
    const body = (await c.req.json().catch(() => ({}))) as { text?: string; isMallUnit?: boolean; assetClass?: AssetClass };
    if (!body.text || body.text.trim().length < 3) {
      return fail(c, 'VALIDATION_ERROR', 'Provide at least 3 characters of survey note text.', 422);
    }
    const result = await classifySurveyItem(db, {
      tenantId: user.tenantId,
      subjectId: 'interactive-test',
      title: body.text.trim(),
      description: '',
      isMallUnit: Boolean(body.isMallUnit),
      assetClass: body.assetClass,
    });
    return ok(c, result);
  });

  protectedApi.post('/laya/logs/:id/override', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const parsed = layaOverrideSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid override payload.', 422, parsed.error.flatten());
    }

    const [updated] = await db
      .update(schema.layaDecisionLogs)
      .set({
        humanOverrideValue: parsed.data.overrideValue,
        humanOverrideReason: parsed.data.reason,
        overriddenByUserId: user.id,
        overriddenAt: new Date(),
      })
      .where(and(eq(schema.layaDecisionLogs.id, id), eq(schema.layaDecisionLogs.tenantId, user.tenantId)))
      .returning();

    if (!updated) return fail(c, 'NOT_FOUND', 'Decision log not found.', 404);
    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'laya.decision_overridden',
      entityType: 'laya_decision_log',
      entityId: id,
      metadata: { from: updated.chosenValue, to: parsed.data.overrideValue, reason: parsed.data.reason },
    });
    return ok(c, updated);
  });

  // Rate library CRUD
  protectedApi.get('/rates', async (c) => {
    const user = c.get('user');
    const trade = c.req.query('trade');
    const search = (c.req.query('q') ?? '').trim().toLowerCase();

    const conditions = [eq(schema.rateLibraryItems.tenantId, user.tenantId), isNull(schema.rateLibraryItems.deletedAt)];
    if (trade) conditions.push(eq(schema.rateLibraryItems.trade, trade));

    const rows = await db
      .select()
      .from(schema.rateLibraryItems)
      .where(and(...conditions))
      .orderBy(asc(schema.rateLibraryItems.trade), asc(schema.rateLibraryItems.code));

    const filtered = search
      ? rows.filter((r) => `${r.code} ${r.title} ${r.specSummary}`.toLowerCase().includes(search))
      : rows;

    const canSeeMargins = requirePerm(user, 'canViewInternalMargins');
    const data = canSeeMargins
      ? filtered
      : filtered.map(({ materialUnitCostAed: _m, laborUnitCostAed: _l, subcontractUnitCostAed: _s, equipmentUnitCostAed: _e, consumablesUnitCostAed: _c, defaultMarkupPct: _mk, ...safe }) => safe);

    return ok(c, data, { total: data.length });
  });

  protectedApi.post('/rates', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canManageRates')) {
      return fail(c, 'FORBIDDEN', 'You do not have permission to edit the rate library.', 403);
    }
    const parsed = createRateItemSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid rate item.', 422, parsed.error.flatten());
    }

    const [created] = await db
      .insert(schema.rateLibraryItems)
      .values({ tenantId: user.tenantId, ...parsed.data })
      .returning();

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'rate.created',
      entityType: 'rate_library_item',
      entityId: created!.id,
      metadata: { code: created!.code, title: created!.title },
    });

    return ok(c, created, undefined, 201);
  });

  protectedApi.patch('/rates/:id', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canManageRates')) {
      return fail(c, 'FORBIDDEN', 'You do not have permission to edit the rate library.', 403);
    }
    const id = c.req.param('id');
    const parsed = updateRateItemSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid rate item update.', 422, parsed.error.flatten());
    }

    const [updated] = await db
      .update(schema.rateLibraryItems)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(schema.rateLibraryItems.id, id), eq(schema.rateLibraryItems.tenantId, user.tenantId), isNull(schema.rateLibraryItems.deletedAt)))
      .returning();

    if (!updated) return fail(c, 'NOT_FOUND', 'Rate item not found.', 404);
    return ok(c, updated);
  });

  protectedApi.delete('/rates/:id', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canManageRates')) {
      return fail(c, 'FORBIDDEN', 'You do not have permission to delete rate items.', 403);
    }
    const id = c.req.param('id');
    const [updated] = await db
      .update(schema.rateLibraryItems)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(schema.rateLibraryItems.id, id), eq(schema.rateLibraryItems.tenantId, user.tenantId), isNull(schema.rateLibraryItems.deletedAt)))
      .returning({ id: schema.rateLibraryItems.id });
    if (!updated) return fail(c, 'NOT_FOUND', 'Rate item not found.', 404);
    return ok(c, { deleted: true, id: updated.id });
  });

  // Projects CRUD
  protectedApi.get('/projects', async (c) => {
    const user = c.get('user');
    const rows = await db
      .select()
      .from(schema.projects)
      .where(and(eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)))
      .orderBy(desc(schema.projects.updatedAt));
    const userRows = await db
      .select({ id: schema.users.id, fullName: schema.users.fullName })
      .from(schema.users)
      .where(eq(schema.users.tenantId, user.tenantId));
    const userMap = new Map(userRows.map((u) => [u.id, u.fullName]));
    return ok(
      c,
      rows.map((p) => ({
        ...p,
        accountableName: p.accountableUserId ? (userMap.get(p.accountableUserId) ?? 'Unassigned') : 'Unassigned',
        bidScoreBreakdown: computeBidScoreBreakdown({
          areaSqm: p.areaSqm,
          hasEmail: Boolean(p.clientEmail),
          hasPhone: Boolean(p.clientPhone),
          isMallUnit: p.isMallUnit,
          referralSource: p.referralSource,
        }),
      })),
      { total: rows.length },
    );
  });

  protectedApi.post('/projects', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canCreateProject')) {
      return fail(c, 'FORBIDDEN', 'You do not have permission to create projects.', 403);
    }
    const parsed = createProjectSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid project details.', 422, parsed.error.flatten());
    }

    const existing = await db
      .select({ id: schema.projects.id })
      .from(schema.projects)
      .where(eq(schema.projects.tenantId, user.tenantId));
    const code = `PRJ-${new Date().getFullYear()}-${String(existing.length + 1).padStart(4, '0')}`;
    const areaSqm = convertAreaToSqm(parsed.data.areaValue, parsed.data.areaUnit);
    const [defaultEntity] = await db
      .select({ id: schema.entities.id })
      .from(schema.entities)
      .where(and(eq(schema.entities.tenantId, user.tenantId), eq(schema.entities.isDefault, true)))
      .limit(1);

    const permitSet = new Set<string>(['landlord_noc', 'authority_fitout_permit']);
    if (parsed.data.isMallUnit) permitSet.add('mall_night_work');
    if (parsed.data.assetClass === 'fnb') permitSet.add('food_safety_approval');

    const [created] = await db
      .insert(schema.projects)
      .values({
        tenantId: user.tenantId,
        entityId: defaultEntity?.id ?? null,
        code,
        title: parsed.data.title,
        clientName: parsed.data.clientName,
        clientContactName: parsed.data.clientContactName,
        clientEmail: parsed.data.clientEmail,
        clientPhone: parsed.data.clientPhone,
        locationAddress: parsed.data.locationAddress,
        emirate: parsed.data.emirate,
        jurisdiction: parsed.data.jurisdiction,
        assetClass: parsed.data.assetClass,
        finishTier: parsed.data.finishTier,
        baseBuild: parsed.data.baseBuild,
        areaValue: parsed.data.areaValue,
        areaUnit: parsed.data.areaUnit,
        areaSqm,
        isMallUnit: parsed.data.isMallUnit,
        referralSource: parsed.data.referralSource,
        notes: parsed.data.notes,
        permitTriggers: Array.from(permitSet),
        createdByUserId: user.id,
      })
      .returning();

    const bid = await scoreProjectBid(db, {
      tenantId: user.tenantId,
      projectId: created!.id,
      title: created!.title,
      areaSqm,
      hasEmail: Boolean(created!.clientEmail),
      hasPhone: Boolean(created!.clientPhone),
      isMallUnit: created!.isMallUnit,
      referralSource: created!.referralSource,
    });

    await db.update(schema.projects).set({ bidScore: bid.score }).where(eq(schema.projects.id, created!.id));

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'project.created',
      entityType: 'project',
      entityId: created!.id,
      metadata: { code, title: created!.title },
    });

    return ok(c, { ...created!, bidScore: bid.score }, undefined, 201);
  });

  protectedApi.get('/projects/:id', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const [project] = await db
      .select()
      .from(schema.projects)
      .where(and(eq(schema.projects.id, id), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)))
      .limit(1);
    if (!project) return fail(c, 'NOT_FOUND', 'Project not found.', 404);

    const zones = await db
      .select()
      .from(schema.surveyZones)
      .where(and(eq(schema.surveyZones.projectId, id), eq(schema.surveyZones.tenantId, user.tenantId), isNull(schema.surveyZones.deletedAt)))
      .orderBy(asc(schema.surveyZones.sortOrder), asc(schema.surveyZones.createdAt));

    const items = await db
      .select()
      .from(schema.surveyItems)
      .where(and(eq(schema.surveyItems.projectId, id), eq(schema.surveyItems.tenantId, user.tenantId), isNull(schema.surveyItems.deletedAt)))
      .orderBy(asc(schema.surveyItems.createdAt));

    const photos = await db
      .select()
      .from(schema.mediaAssets)
      .where(and(eq(schema.mediaAssets.projectId, id), eq(schema.mediaAssets.tenantId, user.tenantId), isNull(schema.mediaAssets.deletedAt)))
      .orderBy(desc(schema.mediaAssets.createdAt));

    const quotes = await db
      .select({
        id: schema.quotes.id,
        quoteNumber: schema.quotes.quoteNumber,
        revision: schema.quotes.revision,
        title: schema.quotes.title,
        status: schema.quotes.status,
        taxableAmountExVatAed: schema.quotes.taxableAmountExVatAed,
        grandTotalInclVatAed: schema.quotes.grandTotalInclVatAed,
        updatedAt: schema.quotes.updatedAt,
      })
      .from(schema.quotes)
      .where(and(eq(schema.quotes.projectId, id), eq(schema.quotes.tenantId, user.tenantId), isNull(schema.quotes.deletedAt)))
      .orderBy(desc(schema.quotes.updatedAt));

    return ok(c, {
      project,
      zones,
      items,
      photos: photos.map((p) => ({ ...p, url: createSignedFileUrl(p.id, 3600) })),
      quotes,
      bidScoreBreakdown: computeBidScoreBreakdown({
        areaSqm: project.areaSqm,
        hasEmail: Boolean(project.clientEmail),
        hasPhone: Boolean(project.clientPhone),
        isMallUnit: project.isMallUnit,
        referralSource: project.referralSource,
      }),
    });
  });

  protectedApi.patch('/projects/:id', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canCreateProject') && !requirePerm(user, 'canEditSurvey')) {
      return fail(c, 'FORBIDDEN', 'Insufficient permission to update project.', 403);
    }
    const id = c.req.param('id');
    const parsed = updateProjectSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid project update.', 422, parsed.error.flatten());
    }
    const [existing] = await db
      .select()
      .from(schema.projects)
      .where(and(eq(schema.projects.id, id), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)))
      .limit(1);
    if (!existing) return fail(c, 'NOT_FOUND', 'Project not found.', 404);

    const nextAreaValue = parsed.data.areaValue ?? existing.areaValue;
    const nextAreaUnit = (parsed.data.areaUnit ?? existing.areaUnit) as 'sqm' | 'sqft';
    const nextAreaSqm = convertAreaToSqm(nextAreaValue, nextAreaUnit);
    const nextEmail = parsed.data.clientEmail ?? existing.clientEmail;
    const nextPhone = parsed.data.clientPhone ?? existing.clientPhone;
    const nextMall = parsed.data.isMallUnit ?? existing.isMallUnit;
    const nextReferral = parsed.data.referralSource ?? existing.referralSource;
    const nextAsset = parsed.data.assetClass ?? existing.assetClass;

    const permitSet = new Set<string>(existing.permitTriggers);
    if (nextMall) permitSet.add('mall_night_work');
    if (nextAsset === 'fnb') permitSet.add('food_safety_approval');

    const bidBreakdown = computeBidScoreBreakdown({
      areaSqm: nextAreaSqm,
      hasEmail: Boolean(nextEmail),
      hasPhone: Boolean(nextPhone),
      isMallUnit: nextMall,
      referralSource: nextReferral,
    });

    const [updated] = await db
      .update(schema.projects)
      .set({
        ...parsed.data,
        areaSqm: nextAreaSqm,
        bidScore: bidBreakdown.score,
        permitTriggers: Array.from(permitSet),
        updatedAt: new Date(),
      })
      .where(and(eq(schema.projects.id, id), eq(schema.projects.tenantId, user.tenantId)))
      .returning();

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'project.updated',
      entityType: 'project',
      entityId: id,
      metadata: { title: updated?.title, status: updated?.status, bidScore: bidBreakdown.score },
    });

    return ok(c, { ...updated, bidScoreBreakdown: bidBreakdown });
  });

  protectedApi.delete('/projects/:id', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canManageTenant') && user.role !== 'estimator') {
      return fail(c, 'FORBIDDEN', 'Only owners or estimators can archive projects.', 403);
    }
    const id = c.req.param('id');
    const [updated] = await db
      .update(schema.projects)
      .set({ deletedAt: new Date(), status: 'archived', updatedAt: new Date() })
      .where(and(eq(schema.projects.id, id), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)))
      .returning({ id: schema.projects.id });
    if (!updated) return fail(c, 'NOT_FOUND', 'Project not found.', 404);
    return ok(c, { deleted: true, id: updated.id });
  });

  // Survey zones & items
  protectedApi.post('/projects/:id/zones', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canEditSurvey')) {
      return fail(c, 'FORBIDDEN', 'You do not have permission to edit site surveys.', 403);
    }
    const projectId = c.req.param('id');
    const parsed = createSurveyZoneSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid zone details.', 422, parsed.error.flatten());
    }
    const [project] = await db
      .select({ id: schema.projects.id })
      .from(schema.projects)
      .where(and(eq(schema.projects.id, projectId), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)))
      .limit(1);
    if (!project) return fail(c, 'NOT_FOUND', 'Project not found.', 404);

    const countRows = await db
      .select({ id: schema.surveyZones.id })
      .from(schema.surveyZones)
      .where(and(eq(schema.surveyZones.projectId, projectId), isNull(schema.surveyZones.deletedAt)));

    const [zone] = await db
      .insert(schema.surveyZones)
      .values({
        tenantId: user.tenantId,
        projectId,
        name: parsed.data.name,
        floorLabel: parsed.data.floorLabel,
        ceilingHeightM: parsed.data.ceilingHeightM ?? null,
        notes: parsed.data.notes,
        sortOrder: countRows.length,
      })
      .returning();

    return ok(c, zone, undefined, 201);
  });

  protectedApi.delete('/zones/:id', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canEditSurvey')) return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    const id = c.req.param('id');
    const [updated] = await db
      .update(schema.surveyZones)
      .set({ deletedAt: new Date() })
      .where(and(eq(schema.surveyZones.id, id), eq(schema.surveyZones.tenantId, user.tenantId)))
      .returning({ id: schema.surveyZones.id });
    if (!updated) return fail(c, 'NOT_FOUND', 'Zone not found.', 404);
    return ok(c, { deleted: true });
  });

  protectedApi.post('/projects/:id/survey-items', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canEditSurvey')) {
      return fail(c, 'FORBIDDEN', 'You do not have permission to edit site surveys.', 403);
    }
    const projectId = c.req.param('id');
    const parsed = createSurveyItemSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid survey item.', 422, parsed.error.flatten());
    }

    const [project] = await db
      .select()
      .from(schema.projects)
      .where(and(eq(schema.projects.id, projectId), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)))
      .limit(1);
    if (!project) return fail(c, 'NOT_FOUND', 'Project not found.', 404);

    // Offline idempotency support via clientRefId
    if (parsed.data.clientRefId) {
      const [dup] = await db
        .select()
        .from(schema.surveyItems)
        .where(
          and(
            eq(schema.surveyItems.tenantId, user.tenantId),
            eq(schema.surveyItems.projectId, projectId),
            eq(schema.surveyItems.clientRefId, parsed.data.clientRefId),
          ),
        )
        .limit(1);
      if (dup) return ok(c, dup);
    }

    const subjectId = crypto.randomUUID();
    const classification = await classifySurveyItem(db, {
      tenantId: user.tenantId,
      subjectId,
      title: parsed.data.title,
      description: parsed.data.description,
      explicitTrade: parsed.data.trade,
      isMallUnit: project.isMallUnit,
      assetClass: project.assetClass as AssetClass,
    });

    const [created] = await db
      .insert(schema.surveyItems)
      .values({
        id: subjectId,
        tenantId: user.tenantId,
        projectId,
        zoneId: parsed.data.zoneId,
        clientRefId: parsed.data.clientRefId ?? null,
        title: parsed.data.title,
        trade: classification.trade,
        costCode: classification.costCode,
        description: parsed.data.description,
        laymanSummary: parsed.data.laymanSummary,
        quantity: parsed.data.quantity,
        unit: parsed.data.unit,
        conditionFlag: parsed.data.conditionFlag,
        permitTriggers: classification.permitTriggers,
        layaConfidence: classification.confidence,
        layaNeedsReview: classification.needsReview,
        layaEngine: classification.engine,
      })
      .returning();

    // Roll up newly discovered permit triggers to the project
    const mergedTriggers = Array.from(new Set([...project.permitTriggers, ...classification.permitTriggers]));
    if (mergedTriggers.length !== project.permitTriggers.length) {
      await db
        .update(schema.projects)
        .set({ permitTriggers: mergedTriggers, updatedAt: new Date() })
        .where(eq(schema.projects.id, projectId));
    }

    return ok(c, created, undefined, 201);
  });

  protectedApi.delete('/survey-items/:id', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canEditSurvey')) return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    const id = c.req.param('id');
    const [updated] = await db
      .update(schema.surveyItems)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(schema.surveyItems.id, id), eq(schema.surveyItems.tenantId, user.tenantId)))
      .returning({ id: schema.surveyItems.id });
    if (!updated) return fail(c, 'NOT_FOUND', 'Survey item not found.', 404);
    return ok(c, { deleted: true });
  });

  // Photo uploads & pairing
  protectedApi.post('/projects/:id/photos', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canEditSurvey')) {
      return fail(c, 'FORBIDDEN', 'You do not have permission to upload site photos.', 403);
    }
    const projectId = c.req.param('id');
    const [project] = await db
      .select({ id: schema.projects.id })
      .from(schema.projects)
      .where(and(eq(schema.projects.id, projectId), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)))
      .limit(1);
    if (!project) return fail(c, 'NOT_FOUND', 'Project not found.', 404);

    const form = await c.req.formData().catch(() => null);
    if (!form) return fail(c, 'VALIDATION_ERROR', 'Expected multipart/form-data upload.', 400);

    const file = form.get('file');
    if (!(file instanceof File)) {
      return fail(c, 'VALIDATION_ERROR', 'Attach an image or PDF file under field "file".', 422);
    }
    if (!isAllowedMimeType(file.type)) {
      return fail(c, 'UNSUPPORTED_TYPE', 'Only JPEG, PNG, WebP, GIF, or PDF files are allowed.', 422);
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return fail(c, 'FILE_TOO_LARGE', 'File exceeds the 10 MB upload limit.', 413);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const stored = await saveLocalFile(user.tenantId, file.type, buffer);
    const surveyItemIdRaw = String(form.get('surveyItemId') ?? '').trim();
    const quoteLineIdRaw = String(form.get('quoteLineId') ?? '').trim();
    const photoRole = String(form.get('photoRole') ?? 'existing');
    const caption = String(form.get('caption') ?? '').slice(0, 300);
    const isConceptIllustrative = String(form.get('isConceptIllustrative') ?? 'false') === 'true';

    const [asset] = await db
      .insert(schema.mediaAssets)
      .values({
        tenantId: user.tenantId,
        projectId,
        surveyItemId: surveyItemIdRaw || null,
        quoteLineId: quoteLineIdRaw || null,
        storageKey: stored.storageKey,
        originalFilename: file.name.slice(0, 200),
        mimeType: file.type,
        sizeBytes: stored.sizeBytes,
        sha256: stored.sha256,
        photoRole: ['existing', 'proposed', 'reference', 'concept_render'].includes(photoRole) ? photoRole : 'existing',
        caption,
        isConceptIllustrative,
        uploadedByUserId: user.id,
      })
      .returning();

    return ok(c, { ...asset!, url: createSignedFileUrl(asset!.id, 3600) }, undefined, 201);
  });

  protectedApi.patch('/photos/:id', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canEditSurvey')) return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    const id = c.req.param('id');
    const parsed = pairPhotoSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid photo pairing details.', 422, parsed.error.flatten());
    }
    const [updated] = await db
      .update(schema.mediaAssets)
      .set(parsed.data)
      .where(and(eq(schema.mediaAssets.id, id), eq(schema.mediaAssets.tenantId, user.tenantId), isNull(schema.mediaAssets.deletedAt)))
      .returning();
    if (!updated) return fail(c, 'NOT_FOUND', 'Photo not found.', 404);
    return ok(c, { ...updated, url: createSignedFileUrl(updated.id, 3600) });
  });

  protectedApi.delete('/photos/:id', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canEditSurvey')) return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    const id = c.req.param('id');
    const [updated] = await db
      .update(schema.mediaAssets)
      .set({ deletedAt: new Date() })
      .where(and(eq(schema.mediaAssets.id, id), eq(schema.mediaAssets.tenantId, user.tenantId)))
      .returning({ id: schema.mediaAssets.id });
    if (!updated) return fail(c, 'NOT_FOUND', 'Photo not found.', 404);
    return ok(c, { deleted: true });
  });

  // Quotes & proposals
  protectedApi.get('/quotes', async (c) => {
    const user = c.get('user');
    const rows = await db
      .select({
        id: schema.quotes.id,
        projectId: schema.quotes.projectId,
        projectTitle: schema.projects.title,
        clientName: schema.projects.clientName,
        emirate: schema.projects.emirate,
        quoteNumber: schema.quotes.quoteNumber,
        revision: schema.quotes.revision,
        title: schema.quotes.title,
        status: schema.quotes.status,
        taxableAmountExVatAed: schema.quotes.taxableAmountExVatAed,
        vatTotalAed: schema.quotes.vatTotalAed,
        grandTotalInclVatAed: schema.quotes.grandTotalInclVatAed,
        grossMarginPct: schema.quotes.grossMarginPct,
        requiresOwnerApproval: schema.quotes.requiresOwnerApproval,
        updatedAt: schema.quotes.updatedAt,
      })
      .from(schema.quotes)
      .innerJoin(schema.projects, eq(schema.quotes.projectId, schema.projects.id))
      .where(and(eq(schema.quotes.tenantId, user.tenantId), isNull(schema.quotes.deletedAt)))
      .orderBy(desc(schema.quotes.updatedAt));

    const canSeeMargins = requirePerm(user, 'canViewInternalMargins');
    const data = canSeeMargins
      ? rows
      : rows.map(({ grossMarginPct: _gm, ...safe }) => safe);

    return ok(c, data, { total: data.length });
  });

  protectedApi.post('/projects/:id/quotes', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canEditQuotePricing')) {
      return fail(c, 'FORBIDDEN', 'Only owners or estimators can create quotations.', 403);
    }
    const projectId = c.req.param('id');
    const [project] = await db
      .select()
      .from(schema.projects)
      .where(and(eq(schema.projects.id, projectId), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)))
      .limit(1);
    if (!project) return fail(c, 'NOT_FOUND', 'Project not found.', 404);

    const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, user.tenantId)).limit(1);
    if (!tenant) return fail(c, 'NOT_FOUND', 'Tenant not found.', 404);

    const existingQuotes = await db
      .select({ id: schema.quotes.id })
      .from(schema.quotes)
      .where(eq(schema.quotes.tenantId, user.tenantId));
    const quoteNumber = `Q-${new Date().getFullYear()}-${String(existingQuotes.length + 1).padStart(4, '0')}`;

    const zones = await db
      .select()
      .from(schema.surveyZones)
      .where(and(eq(schema.surveyZones.projectId, projectId), isNull(schema.surveyZones.deletedAt)));
    const zoneNameMap = new Map(zones.map((z) => [z.id, z.name]));

    const items = await db
      .select()
      .from(schema.surveyItems)
      .where(and(eq(schema.surveyItems.projectId, projectId), isNull(schema.surveyItems.deletedAt)))
      .orderBy(asc(schema.surveyItems.createdAt));

    const rates = await db
      .select()
      .from(schema.rateLibraryItems)
      .where(and(eq(schema.rateLibraryItems.tenantId, user.tenantId), isNull(schema.rateLibraryItems.deletedAt)));

    const [quote] = await db
      .insert(schema.quotes)
      .values({
        tenantId: user.tenantId,
        projectId,
        quoteNumber,
        revision: 0,
        title: `${project.title} — Fit-Out Proposal`,
        status: 'draft',
        validityDays: tenant.defaultValidityDays,
        emirateModifierPct: defaultModifierForEmirate(project.emirate),
        mallNightWorkPremiumPct: project.isMallUnit ? 15 : 0,
        overheadAllocationPct: tenant.defaultOverheadPct,
        contingencyPct: tenant.defaultContingencyPct,
        commissionReservePct: tenant.defaultCommissionPct,
        laymanIntro: `Thank you for inviting ${tenant.companyName} to survey ${project.title}. This proposal presents our recommended scope, transparent investment summary, and visual references organized by area.`,
        technicalNotes: 'All works shall comply with applicable UAE authority regulations, approved IFC drawings, and submitted material samples.',
        exclusions: 'Statutory authority fees, landlord refundable deposits, and loose IT hardware unless explicitly itemized in the BOQ.',
        paymentTermsSummary: tenant.defaultPaymentTerms,
        createdByUserId: user.id,
      })
      .returning();

    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const matchedRate = rates.find((r) => r.trade === item.trade);
      const [line] = await db
        .insert(schema.quoteLines)
        .values({
          tenantId: user.tenantId,
          quoteId: quote!.id,
          rateItemId: matchedRate?.id ?? null,
          surveyItemId: item.id,
          zoneName: zoneNameMap.get(item.zoneId) ?? 'General',
          trade: item.trade,
          costCode: item.costCode || TRADE_COST_CODES[item.trade as FitOutTrade] || 'CC-0100',
          title: item.title,
          technicalSpec: matchedRate?.specSummary || item.description,
          laymanDescription: item.laymanSummary || matchedRate?.laymanDescription || item.description,
          vendorRef: matchedRate?.preferredVendor ?? '',
          unit: item.unit,
          netQty: item.quantity,
          wastagePct: matchedRate?.defaultWastagePct ?? 5,
          executionMode: matchedRate?.executionMode ?? 'in_house',
          materialUnitCostAed: matchedRate?.materialUnitCostAed ?? 0,
          laborUnitCostAed: matchedRate?.laborUnitCostAed ?? 0,
          subcontractUnitCostAed: matchedRate?.subcontractUnitCostAed ?? 0,
          equipmentUnitCostAed: matchedRate?.equipmentUnitCostAed ?? 0,
          consumablesUnitCostAed: matchedRate?.consumablesUnitCostAed ?? 0,
          markupPct: matchedRate?.defaultMarkupPct ?? 25,
          vatTreatment: matchedRate?.vatTreatment ?? 'standard_5',
          sortOrder: i,
        })
        .returning();

      // Auto-link any survey photos already attached to this survey item
      if (line) {
        await db
          .update(schema.mediaAssets)
          .set({ quoteLineId: line.id })
          .where(and(eq(schema.mediaAssets.surveyItemId, item.id), eq(schema.mediaAssets.tenantId, user.tenantId)));
      }
    }

    await recomputeAndPersistQuote(db, user.tenantId, quote!.id);
    await db
      .update(schema.projects)
      .set({ status: 'quoting', updatedAt: new Date() })
      .where(eq(schema.projects.id, projectId));

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'quote.created_from_survey',
      entityType: 'quote',
      entityId: quote!.id,
      metadata: { quoteNumber, lineCount: items.length },
    });

    const payload = await buildQuoteViewPayload(db, user.tenantId, quote!.id, user.role);
    return ok(c, payload, undefined, 201);
  });

  protectedApi.get('/quotes/:id', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const payload = await buildQuoteViewPayload(db, user.tenantId, id, user.role);
    if (!payload) return fail(c, 'NOT_FOUND', 'Quote not found.', 404);

    // Automatic read-receipt when the assigned reviewer (or owner) opens a pending approval quote
    const [qRow] = await db
      .select({
        id: schema.quotes.id,
        projectId: schema.quotes.projectId,
        status: schema.quotes.status,
        assignedToUserId: schema.quotes.assignedToUserId,
        openedByAssigneeAt: schema.quotes.openedByAssigneeAt,
      })
      .from(schema.quotes)
      .where(and(eq(schema.quotes.id, id), eq(schema.quotes.tenantId, user.tenantId)))
      .limit(1);
    if (
      qRow &&
      qRow.status === 'pending_approval' &&
      !qRow.openedByAssigneeAt &&
      (qRow.assignedToUserId === user.id || (!qRow.assignedToUserId && user.role === 'owner'))
    ) {
      await db.update(schema.quotes).set({ openedByAssigneeAt: new Date() }).where(eq(schema.quotes.id, qRow.id));
      await db.insert(schema.approvalEvents).values({
        tenantId: user.tenantId,
        quoteId: qRow.id,
        projectId: qRow.projectId,
        eventType: 'opened',
        actorUserId: user.id,
        targetUserId: qRow.assignedToUserId ?? user.id,
        note: `Opened quote workbench by ${user.fullName}`,
      });
    }

    return ok(c, payload);
  });

  protectedApi.patch('/quotes/:id', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canEditQuotePricing')) {
      return fail(c, 'FORBIDDEN', 'Only owners or estimators can edit quote pricing.', 403);
    }
    const id = c.req.param('id');
    const parsed = updateQuoteSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid quote update.', 422, parsed.error.flatten());
    }

    const [existing] = await db
      .select()
      .from(schema.quotes)
      .where(and(eq(schema.quotes.id, id), eq(schema.quotes.tenantId, user.tenantId), isNull(schema.quotes.deletedAt)))
      .limit(1);
    if (!existing) return fail(c, 'NOT_FOUND', 'Quote not found.', 404);

    const { lines: incomingLines, ...headerFields } = parsed.data;
    if (Object.keys(headerFields).length > 0) {
      await db
        .update(schema.quotes)
        .set({ ...headerFields, updatedAt: new Date() })
        .where(and(eq(schema.quotes.id, id), eq(schema.quotes.tenantId, user.tenantId)));
    }

    if (incomingLines) {
      const existingLines = await db
        .select({ id: schema.quoteLines.id })
        .from(schema.quoteLines)
        .where(and(eq(schema.quoteLines.quoteId, id), eq(schema.quoteLines.tenantId, user.tenantId)));
      const keepIds = new Set<string>();

      for (let i = 0; i < incomingLines.length; i++) {
        const ln = incomingLines[i]!;
        const costCode = ln.costCode || TRADE_COST_CODES[ln.trade];
        if (ln.id) {
          keepIds.add(ln.id);
          await db
            .update(schema.quoteLines)
            .set({
              rateItemId: ln.rateItemId ?? null,
              surveyItemId: ln.surveyItemId ?? null,
              zoneName: ln.zoneName,
              trade: ln.trade,
              costCode,
              title: ln.title,
              technicalSpec: ln.technicalSpec,
              laymanDescription: ln.laymanDescription,
              vendorRef: ln.vendorRef,
              unit: ln.unit,
              netQty: ln.netQty,
              wastagePct: ln.wastagePct,
              executionMode: ln.executionMode,
              materialUnitCostAed: ln.materialUnitCostAed,
              laborUnitCostAed: ln.laborUnitCostAed,
              subcontractUnitCostAed: ln.subcontractUnitCostAed,
              equipmentUnitCostAed: ln.equipmentUnitCostAed,
              consumablesUnitCostAed: ln.consumablesUnitCostAed,
              markupPct: ln.markupPct,
              overrideUnitRateExVatAed: ln.overrideUnitRateExVatAed ?? null,
              vatTreatment: ln.vatTreatment,
              optionTier: ln.optionTier,
              sortOrder: i,
            })
            .where(and(eq(schema.quoteLines.id, ln.id), eq(schema.quoteLines.quoteId, id), eq(schema.quoteLines.tenantId, user.tenantId)));
        } else {
          const [inserted] = await db
            .insert(schema.quoteLines)
            .values({
              tenantId: user.tenantId,
              quoteId: id,
              rateItemId: ln.rateItemId ?? null,
              surveyItemId: ln.surveyItemId ?? null,
              zoneName: ln.zoneName,
              trade: ln.trade,
              costCode,
              title: ln.title,
              technicalSpec: ln.technicalSpec,
              laymanDescription: ln.laymanDescription,
              vendorRef: ln.vendorRef,
              unit: ln.unit,
              netQty: ln.netQty,
              wastagePct: ln.wastagePct,
              executionMode: ln.executionMode,
              materialUnitCostAed: ln.materialUnitCostAed,
              laborUnitCostAed: ln.laborUnitCostAed,
              subcontractUnitCostAed: ln.subcontractUnitCostAed,
              equipmentUnitCostAed: ln.equipmentUnitCostAed,
              consumablesUnitCostAed: ln.consumablesUnitCostAed,
              markupPct: ln.markupPct,
              overrideUnitRateExVatAed: ln.overrideUnitRateExVatAed ?? null,
              vatTreatment: ln.vatTreatment,
              optionTier: ln.optionTier,
              sortOrder: i,
            })
            .returning({ id: schema.quoteLines.id });
          if (inserted) keepIds.add(inserted.id);
        }
      }

      for (const old of existingLines) {
        if (!keepIds.has(old.id)) {
          await db.delete(schema.quoteLines).where(and(eq(schema.quoteLines.id, old.id), eq(schema.quoteLines.tenantId, user.tenantId)));
        }
      }
    }

    await recomputeAndPersistQuote(db, user.tenantId, id);
    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'quote.updated',
      entityType: 'quote',
      entityId: id,
      metadata: { linesUpdated: incomingLines?.length },
    });

    const payload = await buildQuoteViewPayload(db, user.tenantId, id, user.role);
    return ok(c, payload);
  });

  protectedApi.post('/quotes/:id/revisions', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canEditQuotePricing')) {
      return fail(c, 'FORBIDDEN', 'Only owners or estimators can create revisions.', 403);
    }
    const id = c.req.param('id');
    const [source] = await db
      .select()
      .from(schema.quotes)
      .where(and(eq(schema.quotes.id, id), eq(schema.quotes.tenantId, user.tenantId), isNull(schema.quotes.deletedAt)))
      .limit(1);
    if (!source) return fail(c, 'NOT_FOUND', 'Quote not found.', 404);

    const siblings = await db
      .select({ revision: schema.quotes.revision })
      .from(schema.quotes)
      .where(and(eq(schema.quotes.quoteNumber, source.quoteNumber), eq(schema.quotes.tenantId, user.tenantId)));
    const nextRev = Math.max(...siblings.map((s) => s.revision), source.revision) + 1;

    const [cloned] = await db
      .insert(schema.quotes)
      .values({
        tenantId: user.tenantId,
        projectId: source.projectId,
        quoteNumber: source.quoteNumber,
        revision: nextRev,
        parentQuoteId: source.id,
        title: source.title,
        status: 'draft',
        validityDays: source.validityDays,
        emirateModifierPct: source.emirateModifierPct,
        mallNightWorkPremiumPct: source.mallNightWorkPremiumPct,
        urgencyMultiplierPct: source.urgencyMultiplierPct,
        overheadAllocationPct: source.overheadAllocationPct,
        contingencyPct: source.contingencyPct,
        commissionReservePct: source.commissionReservePct,
        discountAed: source.discountAed,
        preliminariesAed: source.preliminariesAed,
        laymanIntro: source.laymanIntro,
        technicalNotes: source.technicalNotes,
        exclusions: source.exclusions,
        paymentTermsSummary: source.paymentTermsSummary,
        createdByUserId: user.id,
      })
      .returning();

    const lines = await db
      .select()
      .from(schema.quoteLines)
      .where(and(eq(schema.quoteLines.quoteId, id), eq(schema.quoteLines.tenantId, user.tenantId)))
      .orderBy(asc(schema.quoteLines.sortOrder));

    for (const ln of lines) {
      await db.insert(schema.quoteLines).values({
        tenantId: user.tenantId,
        quoteId: cloned!.id,
        rateItemId: ln.rateItemId,
        surveyItemId: ln.surveyItemId,
        zoneName: ln.zoneName,
        trade: ln.trade,
        costCode: ln.costCode,
        title: ln.title,
        technicalSpec: ln.technicalSpec,
        laymanDescription: ln.laymanDescription,
        vendorRef: ln.vendorRef,
        unit: ln.unit,
        netQty: ln.netQty,
        wastagePct: ln.wastagePct,
        executionMode: ln.executionMode,
        materialUnitCostAed: ln.materialUnitCostAed,
        laborUnitCostAed: ln.laborUnitCostAed,
        subcontractUnitCostAed: ln.subcontractUnitCostAed,
        equipmentUnitCostAed: ln.equipmentUnitCostAed,
        consumablesUnitCostAed: ln.consumablesUnitCostAed,
        markupPct: ln.markupPct,
        overrideUnitRateExVatAed: ln.overrideUnitRateExVatAed,
        vatTreatment: ln.vatTreatment,
        optionTier: ln.optionTier,
        sortOrder: ln.sortOrder,
      });
    }

    await recomputeAndPersistQuote(db, user.tenantId, cloned!.id);
    const payload = await buildQuoteViewPayload(db, user.tenantId, cloned!.id, user.role);
    return ok(c, payload, undefined, 201);
  });

  protectedApi.delete('/quotes/:id', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canEditQuotePricing')) return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    const id = c.req.param('id');
    const [updated] = await db
      .update(schema.quotes)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(schema.quotes.id, id), eq(schema.quotes.tenantId, user.tenantId)))
      .returning({ id: schema.quotes.id });
    if (!updated) return fail(c, 'NOT_FOUND', 'Quote not found.', 404);
    return ok(c, { deleted: true });
  });

  // Margin-floor approval queue
  protectedApi.get('/approvals', async (c) => {
    const user = c.get('user');
    const canSeeMargins = requirePerm(user, 'canViewInternalMargins');
    const pending = await db
      .select({
        id: schema.quotes.id,
        projectId: schema.quotes.projectId,
        projectTitle: schema.projects.title,
        clientName: schema.projects.clientName,
        quoteNumber: schema.quotes.quoteNumber,
        revision: schema.quotes.revision,
        title: schema.quotes.title,
        status: schema.quotes.status,
        taxableAmountExVatAed: schema.quotes.taxableAmountExVatAed,
        grossMarginPct: schema.quotes.grossMarginPct,
        projectedNetMarginPct: schema.quotes.projectedNetMarginPct,
        approvalReason: schema.quotes.approvalReason,
        approvedAt: schema.quotes.approvedAt,
        approvalComment: schema.quotes.approvalComment,
        updatedAt: schema.quotes.updatedAt,
      })
      .from(schema.quotes)
      .innerJoin(schema.projects, eq(schema.quotes.projectId, schema.projects.id))
      .where(and(eq(schema.quotes.tenantId, user.tenantId), isNull(schema.quotes.deletedAt), ne(schema.quotes.status, 'draft')))
      .orderBy(desc(schema.quotes.updatedAt));

    const sanitize = (row: (typeof pending)[number]) =>
      canSeeMargins
        ? row
        : { ...row, grossMarginPct: null, projectedNetMarginPct: null, approvalReason: null };

    return ok(c, {
      pending: pending.filter((r) => r.status === 'pending_approval').map(sanitize),
      history: pending.filter((r) => r.status === 'approved' || r.status === 'declined').map(sanitize),
    });
  });

  protectedApi.post('/quotes/:id/approval', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canApproveMargins')) {
      return fail(c, 'FORBIDDEN', 'Only an Owner / Partner can approve margin-floor exceptions.', 403);
    }
    const id = c.req.param('id');
    const parsed = approvalDecisionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid approval decision.', 422, parsed.error.flatten());
    }

    const [updated] = await db
      .update(schema.quotes)
      .set({
        status: parsed.data.decision,
        approvedByUserId: user.id,
        approvedAt: new Date(),
        approvalComment: parsed.data.comment,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.quotes.id, id), eq(schema.quotes.tenantId, user.tenantId), isNull(schema.quotes.deletedAt)))
      .returning();

    if (!updated) return fail(c, 'NOT_FOUND', 'Quote not found.', 404);

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: `quote.${parsed.data.decision}`,
      entityType: 'quote',
      entityId: id,
      metadata: { grossMarginPct: updated.grossMarginPct, comment: parsed.data.comment },
    });

    await db.insert(schema.approvalEvents).values({
      tenantId: user.tenantId,
      quoteId: id,
      projectId: updated.projectId,
      eventType: parsed.data.decision,
      actorUserId: user.id,
      targetUserId: updated.assignedToUserId ?? null,
      note: parsed.data.comment || `Quote ${parsed.data.decision} by ${user.fullName}`,
    });

    return ok(c, updated);
  });

  // PDF Export
  protectedApi.get('/quotes/:id/pdf', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const mode = c.req.query('mode') === 'technical' ? 'technical' : 'layman';
    const pdfData = await buildProposalPdfData(db, user.tenantId, id, mode);
    if (!pdfData) return fail(c, 'NOT_FOUND', 'Quote not found.', 404);

    try {
      const pdfBytes = await renderProposalPdf(pdfData);
      await recordAudit(db, {
        tenantId: user.tenantId,
        actorUserId: user.id,
        action: 'quote.pdf_exported',
        entityType: 'quote',
        entityId: id,
        metadata: { mode, sizeBytes: pdfBytes.byteLength },
      });
      const filename = `${pdfData.quote.quoteNumber}-Rev${pdfData.quote.revision}-${mode}.pdf`;
      return new Response(new Uint8Array(pdfBytes), {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': String(pdfBytes.byteLength),
        },
      });
    } catch (err) {
      return fail(c, 'PDF_ERROR', err instanceof Error ? err.message : 'PDF rendering failed.', 500);
    }
  });

  // Share links management
  protectedApi.get('/quotes/:id/share-links', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const rows = await db
      .select({
        id: schema.shareLinks.id,
        viewMode: schema.shareLinks.viewMode,
        documentHash: schema.shareLinks.documentHash,
        expiresAt: schema.shareLinks.expiresAt,
        revokedAt: schema.shareLinks.revokedAt,
        acknowledgedAt: schema.shareLinks.acknowledgedAt,
        signerName: schema.shareLinks.signerName,
        signerEmail: schema.shareLinks.signerEmail,
        signerCompany: schema.shareLinks.signerCompany,
        createdAt: schema.shareLinks.createdAt,
      })
      .from(schema.shareLinks)
      .where(and(eq(schema.shareLinks.quoteId, id), eq(schema.shareLinks.tenantId, user.tenantId)))
      .orderBy(desc(schema.shareLinks.createdAt));
    return ok(c, rows);
  });

  protectedApi.post('/quotes/:id/share-links', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canShareProposal')) {
      return fail(c, 'FORBIDDEN', 'Only owners or estimators can share proposals.', 403);
    }
    const id = c.req.param('id');
    const parsed = createShareLinkSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return fail(c, 'VALIDATION_ERROR', 'Invalid share link options.', 422, parsed.error.flatten());
    }

    const payload = await buildQuoteViewPayload(db, user.tenantId, id, 'public');
    if (!payload) return fail(c, 'NOT_FOUND', 'Quote not found.', 404);

    const quoteStatus = String((payload.quote as Record<string, unknown>)['status'] ?? '');
    if (quoteStatus === 'pending_approval') {
      return fail(
        c,
        'APPROVAL_REQUIRED',
        'Owner margin-floor approval is required before sharing this proposal externally.',
        409,
      );
    }

    const rawToken = crypto.randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000);

    const [created] = await db
      .insert(schema.shareLinks)
      .values({
        tenantId: user.tenantId,
        quoteId: id,
        tokenHash: sha256Hex(rawToken),
        viewMode: parsed.data.viewMode,
        documentHash: payload.documentHash,
        expiresAt,
        createdByUserId: user.id,
      })
      .returning();

    await db
      .update(schema.quotes)
      .set({ status: quoteStatus === 'approved' ? 'approved' : 'sent', sentAt: new Date(), updatedAt: new Date() })
      .where(and(eq(schema.quotes.id, id), eq(schema.quotes.tenantId, user.tenantId)));

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'quote.share_link_created',
      entityType: 'quote',
      entityId: id,
      metadata: { viewMode: parsed.data.viewMode, expiresAt: expiresAt.toISOString(), documentHash: payload.documentHash },
    });

    return ok(
      c,
      {
        id: created!.id,
        shareUrl: `/share/${rawToken}`,
        token: rawToken,
        viewMode: created!.viewMode,
        expiresAt: created!.expiresAt.toISOString(),
        documentHash: created!.documentHash,
      },
      undefined,
      201,
    );
  });

  protectedApi.delete('/share-links/:id', async (c) => {
    const user = c.get('user');
    if (!requirePerm(user, 'canShareProposal')) return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    const id = c.req.param('id');
    const [updated] = await db
      .update(schema.shareLinks)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.shareLinks.id, id), eq(schema.shareLinks.tenantId, user.tenantId)))
      .returning({ id: schema.shareLinks.id });
    if (!updated) return fail(c, 'NOT_FOUND', 'Share link not found.', 404);
    return ok(c, { revoked: true });
  });

  // Expose benchmark modifiers helper for frontend dropdown defaults
  protectedApi.get('/meta/modifiers', (c) => ok(c, { emirateDefaults: EMIRATE_DEFAULT_MODIFIER_PCT }));

  mountProtectedExtensionRoutes(protectedApi, db);
  mountCommercialRoutes(protectedApi, db);
  mountSystemRoutes(protectedApi, db);
  mountOwnerOpsRoutes(protectedApi, db);

  app.route('/api/v1', protectedApi);
  return app;
}
