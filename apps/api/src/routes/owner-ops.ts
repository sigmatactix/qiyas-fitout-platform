import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import {
  ASSET_CLASS_LABELS,
  EMIRATE_LABELS,
  computeBidScoreBreakdown,
  hasPermission,
  roundMoney,
  type AssetClass,
  type Emirate,
  type RolePermissions,
} from '@qiyas/shared';
import { schema, type AppDb } from '../db/index.js';
import { checkRateLimit, fail, ok } from '../http.js';
import { recordAudit } from '../services/audit.js';
import { sha256Hex, type AuthUser } from '../services/auth.js';
import { isAllowedMimeType, saveLocalFile } from '../services/storage.js';

type AppVariables = { user: AuthUser };

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function mountPublicPhotoUploadRoutes(app: Hono<{ Variables: AppVariables }>, db: AppDb) {
  app.get('/api/v1/photo-upload/:token', async (c) => {
    const token = c.req.param('token');
    const tokenHash = sha256Hex(token);
    const [link] = await db
      .select()
      .from(schema.photoUploadLinks)
      .where(eq(schema.photoUploadLinks.tokenHash, tokenHash))
      .limit(1);

    if (!link || link.revokedAt) {
      return fail(c, 'NOT_FOUND', 'Upload link is invalid or revoked.', 404);
    }
    if (link.expiresAt.getTime() < Date.now()) {
      return fail(c, 'LINK_EXPIRED', 'This mobile upload link has expired. Generate a fresh QR code from the survey page.', 404);
    }

    const [project] = await db
      .select({
        id: schema.projects.id,
        code: schema.projects.code,
        title: schema.projects.title,
        clientName: schema.projects.clientName,
      })
      .from(schema.projects)
      .where(and(eq(schema.projects.id, link.projectId), eq(schema.projects.tenantId, link.tenantId), isNull(schema.projects.deletedAt)))
      .limit(1);
    if (!project) return fail(c, 'NOT_FOUND', 'Project not found.', 404);

    const zones = await db
      .select({ id: schema.surveyZones.id, name: schema.surveyZones.name, floorLabel: schema.surveyZones.floorLabel })
      .from(schema.surveyZones)
      .where(and(eq(schema.surveyZones.projectId, link.projectId), eq(schema.surveyZones.tenantId, link.tenantId), isNull(schema.surveyZones.deletedAt)))
      .orderBy(asc(schema.surveyZones.sortOrder));

    const items = await db
      .select({ id: schema.surveyItems.id, title: schema.surveyItems.title, zoneId: schema.surveyItems.zoneId })
      .from(schema.surveyItems)
      .where(and(eq(schema.surveyItems.projectId, link.projectId), eq(schema.surveyItems.tenantId, link.tenantId), isNull(schema.surveyItems.deletedAt)))
      .orderBy(asc(schema.surveyItems.createdAt));

    return ok(c, {
      project,
      zones,
      items,
      expiresAt: link.expiresAt.toISOString(),
      uploadsCount: link.uploadsCount,
    });
  });

  app.post('/api/v1/photo-upload/:token', async (c) => {
    const ip = c.req.header('x-forwarded-for') ?? 'local';
    if (!checkRateLimit(`mobup:${ip}`, 40, 60_000)) {
      return fail(c, 'RATE_LIMITED', 'Too many uploads. Wait a moment and retry.', 429);
    }

    const token = c.req.param('token');
    const tokenHash = sha256Hex(token);
    const [link] = await db
      .select()
      .from(schema.photoUploadLinks)
      .where(eq(schema.photoUploadLinks.tokenHash, tokenHash))
      .limit(1);

    if (!link || link.revokedAt || link.expiresAt.getTime() < Date.now()) {
      return fail(c, 'LINK_EXPIRED', 'Upload link is invalid or expired.', 404);
    }

    const form = await c.req.formData().catch(() => null);
    if (!form) return fail(c, 'VALIDATION_ERROR', 'Expected multipart/form-data upload.', 400);

    const file = form.get('file');
    if (!(file instanceof File)) {
      return fail(c, 'VALIDATION_ERROR', 'Attach an image under field "file".', 422);
    }
    if (!isAllowedMimeType(file.type) || !file.type.startsWith('image/')) {
      return fail(c, 'UNSUPPORTED_TYPE', 'Only JPEG, PNG, WebP, or GIF site photos are accepted.', 422);
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return fail(c, 'FILE_TOO_LARGE', 'Photo exceeds the 10 MB limit.', 413);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const stored = await saveLocalFile(link.tenantId, file.type, buffer);
    const surveyItemIdRaw = String(form.get('surveyItemId') ?? '').trim();
    const photoRoleRaw = String(form.get('photoRole') ?? 'existing');
    const photoRole = ['existing', 'proposed', 'reference', 'concept_render'].includes(photoRoleRaw) ? photoRoleRaw : 'existing';
    const caption = String(form.get('caption') ?? '').slice(0, 300);

    const [asset] = await db
      .insert(schema.mediaAssets)
      .values({
        tenantId: link.tenantId,
        projectId: link.projectId,
        surveyItemId: surveyItemIdRaw || null,
        storageKey: stored.storageKey,
        originalFilename: file.name.slice(0, 200),
        mimeType: file.type,
        sizeBytes: stored.sizeBytes,
        sha256: stored.sha256,
        photoRole,
        caption: caption || 'Uploaded via mobile QR',
        isConceptIllustrative: false,
        uploadedByUserId: link.createdByUserId,
      })
      .returning();

    await db
      .update(schema.photoUploadLinks)
      .set({ uploadsCount: link.uploadsCount + 1 })
      .where(eq(schema.photoUploadLinks.id, link.id));

    await recordAudit(db, {
      tenantId: link.tenantId,
      actorUserId: link.createdByUserId,
      action: 'photo.mobile_qr_uploaded',
      entityType: 'project',
      entityId: link.projectId,
      metadata: { filename: asset?.originalFilename, photoRole, sizeBytes: stored.sizeBytes },
      ip,
    });

    return ok(c, { id: asset!.id, uploadsCount: link.uploadsCount + 1, filename: asset!.originalFilename }, undefined, 201);
  });
}

export function mountOwnerOpsRoutes(protectedApi: Hono<{ Variables: AppVariables }>, db: AppDb) {
  const can = <K extends keyof RolePermissions>(u: AuthUser, perm: K) => hasPermission(u.role, perm);

  // Safe directory for accountable owner / reviewer pickers (no password hashes or sensitive fields)
  protectedApi.get('/team/directory', async (c) => {
    const user = c.get('user');
    const rows = await db
      .select({
        id: schema.users.id,
        fullName: schema.users.fullName,
        role: schema.users.role,
        isActive: schema.users.isActive,
      })
      .from(schema.users)
      .where(eq(schema.users.tenantId, user.tenantId))
      .orderBy(asc(schema.users.fullName));
    return ok(c, rows.filter((r) => r.isActive));
  });

  // Generate QR-scannable 24-hour mobile upload token link for a project
  protectedApi.post('/projects/:id/photo-upload-link', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canEditSurvey')) {
      return fail(c, 'FORBIDDEN', 'Survey edit permission required to generate upload links.', 403);
    }
    const projectId = c.req.param('id');
    const [project] = await db
      .select({ id: schema.projects.id, code: schema.projects.code })
      .from(schema.projects)
      .where(and(eq(schema.projects.id, projectId), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)))
      .limit(1);
    if (!project) return fail(c, 'NOT_FOUND', 'Project not found.', 404);

    const body = (await c.req.json().catch(() => ({}))) as { expiresInHours?: number };
    const hours = Math.max(1, Math.min(72, Number(body.expiresInHours) || 24));
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + hours * 3_600_000);

    const [created] = await db
      .insert(schema.photoUploadLinks)
      .values({
        tenantId: user.tenantId,
        projectId,
        tokenHash: sha256Hex(rawToken),
        expiresAt,
        createdByUserId: user.id,
      })
      .returning();

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'photo.qr_link_created',
      entityType: 'project',
      entityId: projectId,
      metadata: { expiresAt: expiresAt.toISOString(), linkId: created!.id },
    });

    return ok(
      c,
      {
        id: created!.id,
        token: rawToken,
        uploadPath: `/upload/${rawToken}`,
        expiresAt: expiresAt.toISOString(),
      },
      undefined,
      201,
    );
  });

  // Tracked approvals with accountability, read-receipts, SLA timers & event history
  protectedApi.get('/approvals/tracked', async (c) => {
    const user = c.get('user');
    const canSeeMargins = can(user, 'canViewInternalMargins');

    const userRows = await db
      .select({ id: schema.users.id, fullName: schema.users.fullName, role: schema.users.role })
      .from(schema.users)
      .where(eq(schema.users.tenantId, user.tenantId));
    const userMap = new Map(userRows.map((u) => [u.id, u]));

    const quoteRows = await db
      .select({
        id: schema.quotes.id,
        projectId: schema.quotes.projectId,
        projectCode: schema.projects.code,
        projectTitle: schema.projects.title,
        projectAccountableUserId: schema.projects.accountableUserId,
        clientName: schema.projects.clientName,
        quoteNumber: schema.quotes.quoteNumber,
        revision: schema.quotes.revision,
        title: schema.quotes.title,
        status: schema.quotes.status,
        taxableAmountExVatAed: schema.quotes.taxableAmountExVatAed,
        grossMarginPct: schema.quotes.grossMarginPct,
        projectedNetMarginPct: schema.quotes.projectedNetMarginPct,
        approvalReason: schema.quotes.approvalReason,
        assignedToUserId: schema.quotes.assignedToUserId,
        approvalDueAt: schema.quotes.approvalDueAt,
        openedByAssigneeAt: schema.quotes.openedByAssigneeAt,
        lastRemindedAt: schema.quotes.lastRemindedAt,
        reminderCount: schema.quotes.reminderCount,
        approvedAt: schema.quotes.approvedAt,
        approvedByUserId: schema.quotes.approvedByUserId,
        approvalComment: schema.quotes.approvalComment,
        updatedAt: schema.quotes.updatedAt,
      })
      .from(schema.quotes)
      .innerJoin(schema.projects, eq(schema.quotes.projectId, schema.projects.id))
      .where(and(eq(schema.quotes.tenantId, user.tenantId), isNull(schema.quotes.deletedAt)))
      .orderBy(desc(schema.quotes.updatedAt));

    const eventRows = await db
      .select()
      .from(schema.approvalEvents)
      .where(eq(schema.approvalEvents.tenantId, user.tenantId))
      .orderBy(desc(schema.approvalEvents.createdAt))
      .limit(50);

    const now = Date.now();
    const decorate = (r: (typeof quoteRows)[number]) => {
      const assignee = r.assignedToUserId ? userMap.get(r.assignedToUserId) : null;
      const projOwner = r.projectAccountableUserId ? userMap.get(r.projectAccountableUserId) : null;
      const approver = r.approvedByUserId ? userMap.get(r.approvedByUserId) : null;
      const dueMs = r.approvalDueAt ? r.approvalDueAt.getTime() : null;
      const isOverdue = r.status === 'pending_approval' && dueMs !== null && dueMs < now;
      return {
        ...r,
        grossMarginPct: canSeeMargins ? r.grossMarginPct : null,
        projectedNetMarginPct: canSeeMargins ? r.projectedNetMarginPct : null,
        approvalReason: canSeeMargins ? r.approvalReason : null,
        assignedToName: assignee?.fullName ?? 'Unassigned',
        assignedToRole: assignee?.role ?? '',
        projectAccountableName: projOwner?.fullName ?? 'Unassigned',
        approvedByName: approver?.fullName ?? null,
        isOverdue,
      };
    };

    return ok(c, {
      pending: quoteRows.filter((r) => r.status === 'pending_approval').map(decorate),
      history: quoteRows.filter((r) => r.status === 'approved' || r.status === 'declined').map(decorate),
      events: eventRows.map((e) => ({
        ...e,
        actorName: e.actorUserId ? (userMap.get(e.actorUserId)?.fullName ?? 'System') : 'System',
        targetName: e.targetUserId ? (userMap.get(e.targetUserId)?.fullName ?? 'Unassigned') : null,
      })),
      directory: userRows,
    });
  });

  protectedApi.post('/approvals/:quoteId/mark-opened', async (c) => {
    const user = c.get('user');
    const quoteId = c.req.param('quoteId');
    const [q] = await db
      .select()
      .from(schema.quotes)
      .where(and(eq(schema.quotes.id, quoteId), eq(schema.quotes.tenantId, user.tenantId), isNull(schema.quotes.deletedAt)))
      .limit(1);
    if (!q) return fail(c, 'NOT_FOUND', 'Quote not found.', 404);

    if (!q.openedByAssigneeAt) {
      const now = new Date();
      await db.update(schema.quotes).set({ openedByAssigneeAt: now }).where(eq(schema.quotes.id, q.id));
      await db.insert(schema.approvalEvents).values({
        tenantId: user.tenantId,
        quoteId: q.id,
        projectId: q.projectId,
        eventType: 'opened',
        actorUserId: user.id,
        targetUserId: q.assignedToUserId ?? user.id,
        note: `Opened and viewed by ${user.fullName}`,
      });
    }
    return ok(c, { opened: true });
  });

  protectedApi.post('/approvals/:quoteId/assign', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canApproveMargins') && !can(user, 'canManageTenant')) {
      return fail(c, 'FORBIDDEN', 'Only owners/managers can assign approval accountability.', 403);
    }
    const quoteId = c.req.param('quoteId');
    const body = (await c.req.json().catch(() => ({}))) as { assignedToUserId?: string; slaHours?: number };
    if (!body.assignedToUserId) return fail(c, 'VALIDATION_ERROR', 'Choose an accountable user.', 422);

    const [assignee] = await db
      .select({ id: schema.users.id, fullName: schema.users.fullName })
      .from(schema.users)
      .where(and(eq(schema.users.id, body.assignedToUserId), eq(schema.users.tenantId, user.tenantId)))
      .limit(1);
    if (!assignee) return fail(c, 'NOT_FOUND', 'Assignee not found.', 404);

    const slaHours = Math.max(1, Math.min(168, Number(body.slaHours) || 24));
    const dueAt = new Date(Date.now() + slaHours * 3_600_000);

    const [updated] = await db
      .update(schema.quotes)
      .set({
        assignedToUserId: assignee.id,
        approvalDueAt: dueAt,
        openedByAssigneeAt: null,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.quotes.id, quoteId), eq(schema.quotes.tenantId, user.tenantId)))
      .returning();
    if (!updated) return fail(c, 'NOT_FOUND', 'Quote not found.', 404);

    await db.insert(schema.approvalEvents).values({
      tenantId: user.tenantId,
      quoteId: updated.id,
      projectId: updated.projectId,
      eventType: 'assigned',
      actorUserId: user.id,
      targetUserId: assignee.id,
      note: `Assigned to ${assignee.fullName} (SLA: ${slaHours}h)`,
    });

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'approval.assigned',
      entityType: 'quote',
      entityId: updated.id,
      metadata: { assigneeName: assignee.fullName, slaHours },
    });

    return ok(c, updated);
  });

  protectedApi.post('/approvals/:quoteId/remind', async (c) => {
    const user = c.get('user');
    const quoteId = c.req.param('quoteId');
    const [q] = await db
      .select()
      .from(schema.quotes)
      .where(and(eq(schema.quotes.id, quoteId), eq(schema.quotes.tenantId, user.tenantId), isNull(schema.quotes.deletedAt)))
      .limit(1);
    if (!q) return fail(c, 'NOT_FOUND', 'Quote not found.', 404);

    const body = (await c.req.json().catch(() => ({}))) as { note?: string };
    const now = new Date();
    const nextCount = q.reminderCount + 1;

    await db
      .update(schema.quotes)
      .set({ lastRemindedAt: now, reminderCount: nextCount, updatedAt: now })
      .where(eq(schema.quotes.id, q.id));

    await db.insert(schema.approvalEvents).values({
      tenantId: user.tenantId,
      quoteId: q.id,
      projectId: q.projectId,
      eventType: 'reminded',
      actorUserId: user.id,
      targetUserId: q.assignedToUserId ?? null,
      note: body.note?.trim() || `Timed nudge #${nextCount} sent by ${user.fullName}`,
    });

    // Also drop a live alert message into the project's general chat channel
    const [channel] = await db
      .select({ id: schema.chatChannels.id })
      .from(schema.chatChannels)
      .where(and(eq(schema.chatChannels.tenantId, user.tenantId), eq(schema.chatChannels.projectId, q.projectId)))
      .limit(1);

    if (channel) {
      await db.insert(schema.chatMessages).values({
        tenantId: user.tenantId,
        channelId: channel.id,
        senderUserId: user.id,
        senderLabel: user.fullName,
        senderRole: user.role,
        isAiAgent: false,
        body: `Reminder #${nextCount}: Approval action needed on **${q.quoteNumber} Rev ${q.revision}** (${q.title}). Status: ${q.openedByAssigneeAt ? 'opened, awaiting decision' : 'not opened yet'}.`,
        aiMetadata: null,
      });
    }

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'approval.reminded',
      entityType: 'quote',
      entityId: q.id,
      metadata: { reminderCount: nextCount },
    });

    return ok(c, { remindedAt: now.toISOString(), reminderCount: nextCount });
  });

  // Comprehensive CEO / Owner Executive Overview Dashboard Report with filters & dimensions
  protectedApi.get('/dashboard/executive', async (c) => {
    const user = c.get('user');
    const canSeeMargins = can(user, 'canViewInternalMargins');

    const dateRange = c.req.query('dateRange') ?? 'all';
    const emirateFilter = c.req.query('emirate') ?? 'all';
    const assetFilter = c.req.query('assetClass') ?? 'all';
    const statusFilter = c.req.query('status') ?? 'all';
    const projectFilter = c.req.query('projectId') ?? 'all';

    const cutoffMs =
      dateRange === '7d'
        ? Date.now() - 7 * 86_400_000
        : dateRange === '30d'
          ? Date.now() - 30 * 86_400_000
          : dateRange === '90d'
            ? Date.now() - 90 * 86_400_000
            : 0;

    const [
      allUsers,
      allProjects,
      allQuotes,
      allMaterials,
      allPos,
      allIpcs,
      allInvoices,
      allVos,
      allAudit,
      allApprovalEvents,
      allLaya,
    ] = await Promise.all([
      db.select({ id: schema.users.id, fullName: schema.users.fullName, role: schema.users.role }).from(schema.users).where(eq(schema.users.tenantId, user.tenantId)),
      db.select().from(schema.projects).where(and(eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt))).orderBy(desc(schema.projects.updatedAt)),
      db.select().from(schema.quotes).where(and(eq(schema.quotes.tenantId, user.tenantId), isNull(schema.quotes.deletedAt))).orderBy(desc(schema.quotes.updatedAt)),
      db.select().from(schema.rawMaterials).where(eq(schema.rawMaterials.tenantId, user.tenantId)),
      db.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.tenantId, user.tenantId)),
      db.select().from(schema.paymentCertificates).where(eq(schema.paymentCertificates.tenantId, user.tenantId)),
      db.select().from(schema.invoices).where(eq(schema.invoices.tenantId, user.tenantId)),
      db.select().from(schema.variationOrders).where(eq(schema.variationOrders.tenantId, user.tenantId)),
      db.select().from(schema.auditLogs).where(eq(schema.auditLogs.tenantId, user.tenantId)).orderBy(desc(schema.auditLogs.createdAt)).limit(40),
      db.select().from(schema.approvalEvents).where(eq(schema.approvalEvents.tenantId, user.tenantId)).orderBy(desc(schema.approvalEvents.createdAt)).limit(30),
      db.select().from(schema.layaDecisionLogs).where(eq(schema.layaDecisionLogs.tenantId, user.tenantId)).orderBy(desc(schema.layaDecisionLogs.createdAt)).limit(20),
    ]);

    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const filteredProjects = allProjects.filter((p) => {
      if (projectFilter !== 'all' && p.id !== projectFilter) return false;
      if (emirateFilter !== 'all' && p.emirate !== emirateFilter) return false;
      if (assetFilter !== 'all' && p.assetClass !== assetFilter) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (cutoffMs > 0 && p.updatedAt.getTime() < cutoffMs) return false;
      return true;
    });
    const projectIds = new Set(filteredProjects.map((p) => p.id));

    const filteredQuotes = allQuotes.filter((q) => projectIds.has(q.projectId));
    const filteredPos = allPos.filter((p) => !p.projectId || projectIds.has(p.projectId));
    const filteredIpcs = allIpcs.filter((i) => projectIds.has(i.projectId));
    const filteredInvoices = allInvoices.filter((i) => projectIds.has(i.projectId));
    const filteredVos = allVos.filter((v) => projectIds.has(v.projectId));

    const pipelineExVat = roundMoney(filteredQuotes.filter((q) => q.status !== 'declined').reduce((s, q) => s + q.taxableAmountExVatAed, 0));
    const avgGrossMarginPct = canSeeMargins && filteredQuotes.length > 0
      ? Number((filteredQuotes.reduce((s, q) => s + q.grossMarginPct, 0) / filteredQuotes.length).toFixed(1))
      : null;

    const certifiedExVat = roundMoney(filteredIpcs.reduce((s, i) => s + i.netTaxableCertifiedAed, 0));
    const invoicedInclVat = roundMoney(filteredInvoices.reduce((s, i) => s + i.totalInclVatAed, 0));
    const collectedAed = roundMoney(filteredInvoices.reduce((s, i) => s + i.paidAmountAed, 0));
    const receivablesAed = roundMoney(Math.max(0, invoicedInclVat - collectedAed));
    const committedPoExVat = roundMoney(filteredPos.reduce((s, p) => s + p.subtotalExVatAed, 0));

    // Turnaround
    const projCreated = new Map(filteredProjects.map((p) => [p.id, p.createdAt.getTime()]));
    const diffs = filteredQuotes
      .map((q) => {
        const pt = projCreated.get(q.projectId);
        return pt ? Math.max(0.1, (q.createdAt.getTime() - pt) / 3_600_000) : null;
      })
      .filter((v): v is number => v !== null);
    const avgTurnaroundHours = diffs.length ? Number((diffs.reduce((a, b) => a + b, 0) / diffs.length).toFixed(1)) : 0;

    // Pending approvals & read-receipt tracking
    const now = Date.now();
    const pendingQuotes = filteredQuotes.filter((q) => q.status === 'pending_approval');
    const unopenedCount = pendingQuotes.filter((q) => !q.openedByAssigneeAt).length;
    const overdueCount = pendingQuotes.filter((q) => q.approvalDueAt && q.approvalDueAt.getTime() < now).length;
    const lowStockMats = allMaterials.filter((m) => m.onHandQty - m.reservedQty <= m.reorderThreshold);
    const pendingVos = filteredVos.filter((v) => v.status === 'pending_client');

    // Attention items prioritized for busy Owner/CEO
    const attention: Array<{ id: string; severity: 'danger' | 'warn' | 'info'; title: string; detail: string; to: string; actionLabel: string }> = [];
    for (const q of pendingQuotes) {
      const assignee = q.assignedToUserId ? (userMap.get(q.assignedToUserId)?.fullName ?? 'Unassigned') : 'Unassigned';
      const isOverdue = q.approvalDueAt && q.approvalDueAt.getTime() < now;
      attention.push({
        id: `appr-${q.id}`,
        severity: isOverdue ? 'danger' : !q.openedByAssigneeAt ? 'warn' : 'info',
        title: `${q.quoteNumber} Rev ${q.revision} waiting on ${assignee}`,
        detail: `${q.openedByAssigneeAt ? 'Opened, awaiting decision' : 'NOT OPENED YET'}${isOverdue ? ' · SLA OVERDUE' : ''} · ${q.reminderCount} nudge(s) sent`,
        to: '/approvals',
        actionLabel: 'Track / remind',
      });
    }
    for (const m of lowStockMats.slice(0, 3)) {
      attention.push({
        id: `stk-${m.id}`,
        severity: 'warn',
        title: `Low raw material: ${m.sku}`,
        detail: `${Math.max(0, m.onHandQty - m.reservedQty)} ${m.unit} available (threshold ${m.reorderThreshold})`,
        to: '/inventory',
        actionLabel: 'Check stock',
      });
    }
    for (const vo of pendingVos.slice(0, 3)) {
      attention.push({
        id: `vo-${vo.id}`,
        severity: 'info',
        title: `${vo.voNumber} awaiting client approval`,
        detail: `${vo.title} · +${vo.scheduleImpactDays}d EOT impact`,
        to: '/billing',
        actionLabel: 'Open billing',
      });
    }

    // Job-by-job live accountability table
    const jobs = filteredProjects.map((p) => {
      const pQuotes = filteredQuotes.filter((q) => q.projectId === p.id);
      const latestQ = pQuotes[0] ?? null;
      const acctUser = p.accountableUserId ? userMap.get(p.accountableUserId) : null;
      const assigneeUser = latestQ?.assignedToUserId ? userMap.get(latestQ.assignedToUserId) : null;
      const scoreBreakdown = computeBidScoreBreakdown({
        areaSqm: p.areaSqm,
        hasEmail: Boolean(p.clientEmail),
        hasPhone: Boolean(p.clientPhone),
        isMallUnit: p.isMallUnit,
        referralSource: p.referralSource,
      });

      return {
        id: p.id,
        code: p.code,
        title: p.title,
        clientName: p.clientName,
        emirate: p.emirate,
        assetClass: p.assetClass,
        status: p.status,
        areaSqm: p.areaSqm,
        accountableName: acctUser?.fullName ?? 'Unassigned',
        accountableRole: acctUser?.role ?? '',
        bidScore: scoreBreakdown.score,
        bidBand: scoreBreakdown.bandLabel,
        bidBreakdown: scoreBreakdown,
        latestQuote: latestQ
          ? {
              id: latestQ.id,
              quoteNumber: latestQ.quoteNumber,
              revision: latestQ.revision,
              status: latestQ.status,
              valueExVatAed: latestQ.taxableAmountExVatAed,
              grossMarginPct: canSeeMargins ? latestQ.grossMarginPct : null,
              assignedToName: assigneeUser?.fullName ?? 'Unassigned',
              openedByAssigneeAt: latestQ.openedByAssigneeAt?.toISOString() ?? null,
              approvalDueAt: latestQ.approvalDueAt?.toISOString() ?? null,
              reminderCount: latestQ.reminderCount,
              isOverdue: Boolean(latestQ.status === 'pending_approval' && latestQ.approvalDueAt && latestQ.approvalDueAt.getTime() < now),
            }
          : null,
        updatedAt: p.updatedAt.toISOString(),
      };
    });

    // Dimension breakdowns (SVG bar charts)
    const sumBy = (keyFn: (p: (typeof filteredProjects)[number]) => string, labelMap: Record<string, string>) => {
      const buckets = new Map<string, number>();
      for (const p of filteredProjects) {
        const key = keyFn(p);
        const val = filteredQuotes.filter((q) => q.projectId === p.id && q.status !== 'declined').reduce((s, q) => s + q.taxableAmountExVatAed, 0);
        buckets.set(key, roundMoney((buckets.get(key) ?? 0) + val));
      }
      return Array.from(buckets.entries())
        .map(([key, valueAed]) => ({ key, label: labelMap[key] ?? key, valueAed }))
        .sort((a, b) => b.valueAed - a.valueAed);
    };

    const byEmirate = sumBy((p) => p.emirate, EMIRATE_LABELS as Record<string, string>);
    const byAssetClass = sumBy((p) => p.assetClass, ASSET_CLASS_LABELS as Record<string, string>);

    const statusBuckets = new Map<string, number>();
    for (const p of filteredProjects) statusBuckets.set(p.status, (statusBuckets.get(p.status) ?? 0) + 1);
    const byStatus = Array.from(statusBuckets.entries()).map(([key, count]) => ({ key, count }));

    // Unified real-time timeline (audit + approval events + Laya decisions)
    const timeline: Array<{ id: string; kind: 'approval' | 'audit' | 'ai'; title: string; detail: string; actor: string; at: string }> = [];
    for (const ev of allApprovalEvents) {
      if (projectFilter !== 'all' && ev.projectId !== projectFilter) continue;
      timeline.push({
        id: `ev-${ev.id}`,
        kind: 'approval',
        title: `Approval ${ev.eventType}`,
        detail: ev.note,
        actor: ev.actorUserId ? (userMap.get(ev.actorUserId)?.fullName ?? 'System') : 'System',
        at: ev.createdAt.toISOString(),
      });
    }
    for (const a of allAudit) {
      if (projectFilter !== 'all' && a.entityId !== projectFilter && a.entityType === 'project') continue;
      timeline.push({
        id: `aud-${a.id}`,
        kind: 'audit',
        title: a.action.replaceAll('.', ' · '),
        detail: `${a.entityType}`,
        actor: a.actorUserId ? (userMap.get(a.actorUserId)?.fullName ?? 'System') : 'System',
        at: a.createdAt.toISOString(),
      });
    }
    for (const l of allLaya.slice(0, 8)) {
      timeline.push({
        id: `ai-${l.id}`,
        kind: 'ai',
        title: `${l.engine === 'laya-serve' ? 'Laya live' : 'Rule engine'}: ${l.questionId.replaceAll('_', ' ')}`,
        detail: `${l.inputPreview} → ${l.chosenValue} (${Math.round(l.confidence * 100)}%)`,
        actor: 'AI Engine',
        at: l.createdAt.toISOString(),
      });
    }
    timeline.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

    return ok(c, {
      generatedAtUtc: new Date().toISOString(),
      metrics: {
        activeProjects: filteredProjects.length,
        totalQuotes: filteredQuotes.length,
        pipelineExVat,
        avgGrossMarginPct,
        certifiedExVat,
        collectedAed,
        receivablesAed,
        committedPoExVat,
        avgTurnaroundHours,
        pendingApprovalCount: pendingQuotes.length,
        unopenedCount,
        overdueCount,
        lowStockCount: lowStockMats.length,
      },
      attention,
      jobs,
      dimensions: {
        byEmirate,
        byAssetClass,
        byStatus,
      },
      timeline: timeline.slice(0, 30),
      filterOptions: {
        projects: allProjects.map((p) => ({ id: p.id, code: p.code, title: p.title })),
      },
      recentLaya: allLaya.slice(0, 8),
    });
  });
}
