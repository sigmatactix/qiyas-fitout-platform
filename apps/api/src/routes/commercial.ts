import { Hono } from 'hono';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import {
  branchTransferSchema,
  buildFloorPlanDxf,
  buildFloorPlanSvg,
  buildPintAeDraftXml,
  buildRcpSvg,
  buildRenderConstraintPrompt,
  buildSectionDrawingSvg,
  buildWallElevationSvg,
  calculateIpc,
  calculateSheetNesting,
  checkRoomHabitability,
  computeRoomTakeoff,
  createInvoiceFromIpcSchema,
  createIpcSchema,
  createPoSchema,
  createRawMaterialSchema,
  createVariationSchema,
  createVendorSchema,
  formatAed,
  formatDateDubai,
  formatNumber,
  hasPermission,
  receiveGrnSchema,
  recordPaymentSchema,
  roundMoney,
  roundQty,
  stockMovementSchema,
  updateZoneGeometrySchema,
  type RolePermissions,
  type RoomGeometry,
} from '@qiyas/shared';
import { schema, type AppDb } from '../db/index.js';
import { fail, ok } from '../http.js';
import { recordAudit } from '../services/audit.js';
import type { AuthUser } from '../services/auth.js';
import { renderDrawingsPackPdf, renderSimpleCommercialPdf } from '../services/commercial-pdf.js';

type AppVariables = { user: AuthUser };

function escHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeHex(value: string): string {
  return /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : '#CCCCCC';
}

export function mountCommercialRoutes(protectedApi: Hono<{ Variables: AppVariables }>, db: AppDb) {
  const can = <K extends keyof RolePermissions>(u: AuthUser, perm: K) => hasPermission(u.role, perm);

  // ---- RAW MATERIALS & WAREHOUSE STOCK ----
  protectedApi.get('/inventory/materials', async (c) => {
    const user = c.get('user');
    const rows = await db
      .select()
      .from(schema.rawMaterials)
      .where(eq(schema.rawMaterials.tenantId, user.tenantId))
      .orderBy(asc(schema.rawMaterials.category), asc(schema.rawMaterials.sku));

    const branchRows = await db.select().from(schema.branches).where(eq(schema.branches.tenantId, user.tenantId));
    const branchMap = new Map(branchRows.map((b) => [b.id, b.name]));
    const showCost = can(user, 'canViewInternalMargins') || can(user, 'canManagePOs') || can(user, 'canManageInventory');

    const materials = rows.map((m) => ({
      ...m,
      unitCostAed: showCost ? m.unitCostAed : undefined,
      availableQty: roundQty(Math.max(0, m.onHandQty - m.reservedQty)),
      lowStock: m.onHandQty - m.reservedQty <= m.reorderThreshold,
      branchName: m.branchId ? (branchMap.get(m.branchId) ?? 'Unassigned') : 'Unassigned',
    }));

    const movements = await db
      .select()
      .from(schema.stockMovements)
      .where(eq(schema.stockMovements.tenantId, user.tenantId))
      .orderBy(desc(schema.stockMovements.createdAt))
      .limit(40);

    const transfers = await db
      .select()
      .from(schema.branchTransfers)
      .where(eq(schema.branchTransfers.tenantId, user.tenantId))
      .orderBy(desc(schema.branchTransfers.createdAt))
      .limit(25);

    return ok(c, { materials, movements, transfers, branches: branchRows });
  });

  protectedApi.post('/inventory/materials', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageInventory')) return fail(c, 'FORBIDDEN', 'Warehouse / inventory permission required.', 403);
    const parsed = createRawMaterialSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Invalid raw material.', 422, parsed.error.flatten());
    const [created] = await db.insert(schema.rawMaterials).values({ tenantId: user.tenantId, ...parsed.data }).returning();
    return ok(c, created, undefined, 201);
  });

  protectedApi.post('/inventory/materials/:id/movements', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageInventory')) return fail(c, 'FORBIDDEN', 'Warehouse / inventory permission required.', 403);
    const id = c.req.param('id');
    const parsed = stockMovementSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Invalid stock movement.', 422, parsed.error.flatten());

    const [mat] = await db.select().from(schema.rawMaterials).where(and(eq(schema.rawMaterials.id, id), eq(schema.rawMaterials.tenantId, user.tenantId))).limit(1);
    if (!mat) return fail(c, 'NOT_FOUND', 'Material not found.', 404);

    let onHand = mat.onHandQty;
    let reserved = mat.reservedQty;
    switch (parsed.data.movementType) {
      case 'receipt':
      case 'offcut_return':
        onHand = roundQty(onHand + parsed.data.quantity);
        break;
      case 'reservation':
        reserved = roundQty(reserved + parsed.data.quantity);
        break;
      case 'issue_production':
      case 'breakage_wastage':
        onHand = roundQty(Math.max(0, onHand - parsed.data.quantity));
        reserved = roundQty(Math.max(0, reserved - Math.min(reserved, parsed.data.quantity)));
        break;
      case 'adjustment':
        onHand = roundQty(parsed.data.quantity);
        break;
    }

    await db.update(schema.rawMaterials).set({ onHandQty: onHand, reservedQty: reserved, updatedAt: new Date() }).where(eq(schema.rawMaterials.id, id));
    const [mov] = await db.insert(schema.stockMovements).values({
      tenantId: user.tenantId,
      materialId: id,
      branchId: mat.branchId,
      projectId: parsed.data.projectId ?? null,
      movementType: parsed.data.movementType,
      quantity: parsed.data.quantity,
      reason: parsed.data.reason,
      actorUserId: user.id,
    }).returning();

    return ok(c, { movement: mov, onHandQty: onHand, reservedQty: reserved }, undefined, 201);
  });

  protectedApi.post('/inventory/transfers', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageInventory')) return fail(c, 'FORBIDDEN', 'Warehouse / inventory permission required.', 403);
    const parsed = branchTransferSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Invalid branch transfer.', 422, parsed.error.flatten());
    if (parsed.data.fromBranchId === parsed.data.toBranchId) {
      return fail(c, 'VALIDATION_ERROR', 'Source and destination branches must differ.', 422);
    }

    const [mat] = await db.select().from(schema.rawMaterials).where(and(eq(schema.rawMaterials.id, parsed.data.materialId), eq(schema.rawMaterials.tenantId, user.tenantId))).limit(1);
    const [fromB] = await db.select().from(schema.branches).where(and(eq(schema.branches.id, parsed.data.fromBranchId), eq(schema.branches.tenantId, user.tenantId))).limit(1);
    const [toB] = await db.select().from(schema.branches).where(and(eq(schema.branches.id, parsed.data.toBranchId), eq(schema.branches.tenantId, user.tenantId))).limit(1);
    if (!mat || !fromB || !toB) return fail(c, 'NOT_FOUND', 'Material or branch not found.', 404);

    const requiresInterCompanyInvoice = Boolean(fromB.trn && toB.trn && fromB.trn !== toB.trn);
    const count = (await db.select({ id: schema.branchTransfers.id }).from(schema.branchTransfers).where(eq(schema.branchTransfers.tenantId, user.tenantId))).length;
    const transferNumber = `IBT-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

    const [created] = await db.insert(schema.branchTransfers).values({
      tenantId: user.tenantId,
      transferNumber,
      materialId: mat.id,
      fromBranchId: fromB.id,
      toBranchId: toB.id,
      projectId: parsed.data.projectId ?? null,
      quantity: parsed.data.quantity,
      requiresInterCompanyInvoice,
      notes: parsed.data.notes,
      createdByUserId: user.id,
    }).returning();

    await db.insert(schema.stockMovements).values({
      tenantId: user.tenantId,
      materialId: mat.id,
      branchId: toB.id,
      projectId: parsed.data.projectId ?? null,
      movementType: 'ibt_transfer',
      quantity: parsed.data.quantity,
      reason: `${transferNumber}: ${fromB.name} → ${toB.name}`,
      actorUserId: user.id,
    });

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'inventory.ibt_created',
      entityType: 'branch_transfer',
      entityId: created!.id,
      metadata: { transferNumber, requiresInterCompanyInvoice },
    });

    return ok(c, created, undefined, 201);
  });

  protectedApi.post('/inventory/nesting-calc', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return fail(c, 'VALIDATION_ERROR', 'Provide sheet and piece dimensions.', 422);
    const res = calculateSheetNesting({
      sheetWidthMm: Number(body['sheetWidthMm']) || 3210,
      sheetHeightMm: Number(body['sheetHeightMm']) || 2250,
      pieceWidthMm: Number(body['pieceWidthMm']) || 1100,
      pieceHeightMm: Number(body['pieceHeightMm']) || 2200,
      pieceCount: Number(body['pieceCount']) || 1,
      kerfMm: Number(body['kerfMm']) || 4,
    });
    return ok(c, res);
  });

  // ---- VENDORS, PO / LPO & GRN (3-WAY MATCH) ----
  protectedApi.get('/procurement/overview', async (c) => {
    const user = c.get('user');
    const vendorRows = await db.select().from(schema.vendors).where(eq(schema.vendors.tenantId, user.tenantId)).orderBy(desc(schema.vendors.reliabilityScore));
    const poRows = await db.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.tenantId, user.tenantId)).orderBy(desc(schema.purchaseOrders.createdAt));
    const grnRows = await db.select().from(schema.goodsReceipts).where(eq(schema.goodsReceipts.tenantId, user.tenantId)).orderBy(desc(schema.goodsReceipts.createdAt));
    const lines = await db.select().from(schema.poLines).where(eq(schema.poLines.tenantId, user.tenantId));
    const vendorMap = new Map(vendorRows.map((v) => [v.id, v.name]));

    return ok(c, {
      vendors: vendorRows,
      purchaseOrders: poRows.map((po) => ({
        ...po,
        vendorName: vendorMap.get(po.vendorId) ?? 'Vendor',
        lines: lines.filter((l) => l.poId === po.id),
        grns: grnRows.filter((g) => g.poId === po.id),
      })),
    });
  });

  protectedApi.post('/procurement/vendors', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManagePOs')) return fail(c, 'FORBIDDEN', 'Procurement permission required.', 403);
    const parsed = createVendorSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Invalid vendor details.', 422, parsed.error.flatten());
    const [created] = await db.insert(schema.vendors).values({ tenantId: user.tenantId, ...parsed.data }).returning();
    return ok(c, created, undefined, 201);
  });

  protectedApi.post('/procurement/purchase-orders', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManagePOs')) return fail(c, 'FORBIDDEN', 'Procurement permission required.', 403);
    const parsed = createPoSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Invalid PO payload.', 422, parsed.error.flatten());

    const stockWarnings: string[] = [];
    let subtotal = 0;
    const computedLines = [];
    for (const ln of parsed.data.lines) {
      if (ln.materialId) {
        const [mat] = await db.select().from(schema.rawMaterials).where(and(eq(schema.rawMaterials.id, ln.materialId), eq(schema.rawMaterials.tenantId, user.tenantId))).limit(1);
        if (mat && mat.onHandQty - mat.reservedQty >= ln.quantity) {
          stockWarnings.push(`${mat.sku} has ${mat.onHandQty - mat.reservedQty} ${mat.unit} available internally — consider an IBT before buying externally.`);
        }
      }
      const lineSub = roundMoney(ln.quantity * ln.unitPriceExVatAed);
      const lineVat = roundMoney(lineSub * 0.05);
      subtotal = roundMoney(subtotal + lineSub);
      computedLines.push({ ...ln, lineSubtotalExVatAed: lineSub, lineVatAed: lineVat });
    }

    const vatTotal = roundMoney(subtotal * 0.05);
    const grandTotal = roundMoney(subtotal + vatTotal);
    const count = (await db.select({ id: schema.purchaseOrders.id }).from(schema.purchaseOrders).where(eq(schema.purchaseOrders.tenantId, user.tenantId))).length;
    const poNumber = `PO-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

    const [po] = await db.insert(schema.purchaseOrders).values({
      tenantId: user.tenantId,
      poNumber,
      vendorId: parsed.data.vendorId,
      projectId: parsed.data.projectId ?? null,
      deliverToBranchId: parsed.data.deliverToBranchId ?? null,
      inquiryType: parsed.data.inquiryType,
      costCode: parsed.data.costCode,
      status: 'issued',
      subtotalExVatAed: subtotal,
      vatTotalAed: vatTotal,
      grandTotalInclVatAed: grandTotal,
      notes: parsed.data.notes,
      createdByUserId: user.id,
    }).returning();

    for (const ln of computedLines) {
      await db.insert(schema.poLines).values({
        tenantId: user.tenantId,
        poId: po!.id,
        materialId: ln.materialId ?? null,
        description: ln.description,
        quantity: ln.quantity,
        unit: ln.unit,
        unitPriceExVatAed: ln.unitPriceExVatAed,
        lineSubtotalExVatAed: ln.lineSubtotalExVatAed,
        lineVatAed: ln.lineVatAed,
      });
    }

    await recordAudit(db, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'po.created',
      entityType: 'purchase_order',
      entityId: po!.id,
      metadata: { poNumber, grandTotal, stockWarnings },
    });

    return ok(c, { po, stockWarnings }, undefined, 201);
  });

  protectedApi.post('/procurement/purchase-orders/:id/grn', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageInventory') && !can(user, 'canManagePOs')) {
      return fail(c, 'FORBIDDEN', 'Warehouse or procurement role required to record GRN.', 403);
    }
    const poId = c.req.param('id');
    const parsed = receiveGrnSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Provide delivery note reference.', 422, parsed.error.flatten());

    const [po] = await db.select().from(schema.purchaseOrders).where(and(eq(schema.purchaseOrders.id, poId), eq(schema.purchaseOrders.tenantId, user.tenantId))).limit(1);
    if (!po) return fail(c, 'NOT_FOUND', 'Purchase Order not found.', 404);

    const lines = await db.select().from(schema.poLines).where(and(eq(schema.poLines.poId, poId), eq(schema.poLines.tenantId, user.tenantId)));
    const count = (await db.select({ id: schema.goodsReceipts.id }).from(schema.goodsReceipts).where(eq(schema.goodsReceipts.tenantId, user.tenantId))).length;
    const grnNumber = `GRN-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;
    const matchStatus = parsed.data.supplierInvoiceRef ? 'three_way_matched' : 'grn_recorded';

    const [grn] = await db.insert(schema.goodsReceipts).values({
      tenantId: user.tenantId,
      grnNumber,
      poId,
      deliveryNoteRef: parsed.data.deliveryNoteRef,
      supplierInvoiceRef: parsed.data.supplierInvoiceRef,
      matchStatus,
      notes: parsed.data.notes,
      receivedByUserId: user.id,
    }).returning();

    // Increment raw-material stock automatically when linked to a SKU
    for (const ln of lines) {
      if (ln.materialId) {
        const [mat] = await db.select().from(schema.rawMaterials).where(eq(schema.rawMaterials.id, ln.materialId)).limit(1);
        if (mat) {
          await db.update(schema.rawMaterials).set({ onHandQty: roundQty(mat.onHandQty + ln.quantity), updatedAt: new Date() }).where(eq(schema.rawMaterials.id, mat.id));
          await db.insert(schema.stockMovements).values({
            tenantId: user.tenantId,
            materialId: mat.id,
            branchId: po.deliverToBranchId ?? mat.branchId,
            projectId: po.projectId,
            movementType: 'receipt',
            quantity: ln.quantity,
            reason: `${grnNumber} against ${po.poNumber} (DN: ${parsed.data.deliveryNoteRef})`,
            actorUserId: user.id,
          });
        }
      }
    }

    await db.update(schema.purchaseOrders).set({ status: 'received', updatedAt: new Date() }).where(eq(schema.purchaseOrders.id, poId));
    return ok(c, grn, undefined, 201);
  });

  protectedApi.get('/procurement/purchase-orders/:id/pdf', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const [po] = await db.select().from(schema.purchaseOrders).where(and(eq(schema.purchaseOrders.id, id), eq(schema.purchaseOrders.tenantId, user.tenantId))).limit(1);
    if (!po) return fail(c, 'NOT_FOUND', 'PO not found.', 404);
    const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, user.tenantId)).limit(1);
    const [vendor] = await db.select().from(schema.vendors).where(eq(schema.vendors.id, po.vendorId)).limit(1);
    const lines = await db.select().from(schema.poLines).where(eq(schema.poLines.poId, id));

    const tableHtml = `<table><thead><tr><th>Description</th><th class="num">Qty</th><th>Unit</th><th class="num">Unit Price</th><th class="num">Subtotal ex. VAT</th></tr></thead><tbody>${lines.map((l) => `<tr><td>${escHtml(l.description)}</td><td class="num">${formatNumber(l.quantity, 2)}</td><td>${escHtml(l.unit)}</td><td class="num">${formatAed(l.unitPriceExVatAed)}</td><td class="num">${formatAed(l.lineSubtotalExVatAed)}</td></tr>`).join('')}</tbody></table>`;
    const pdf = await renderSimpleCommercialPdf({
      docTitle: 'Purchase Order / LPO',
      docNumber: po.poNumber,
      companyName: tenant?.companyName ?? '',
      companyTrn: tenant?.trn ?? '',
      companyAddress: tenant?.address ?? '',
      counterpartyLabel: `Supplier (${po.inquiryType === 'tendering' ? 'Tendering' : 'Job in hand'} · Cost Code ${po.costCode})`,
      counterpartyName: vendor?.name ?? 'Vendor',
      counterpartyTrn: vendor?.trn,
      dateIso: po.createdAt.toISOString(),
      tableHtml,
      rows: [
        { label: 'Subtotal ex. VAT', value: formatAed(po.subtotalExVatAed) },
        { label: 'UAE VAT (5%)', value: formatAed(po.vatTotalAed) },
        { label: 'Total PO Value incl. VAT', value: formatAed(po.grandTotalInclVatAed), highlight: true },
      ],
      footerNote: `Payment terms: ${vendor?.paymentTerms ?? 'Per contract'}. Quote PO number on all delivery notes and supplier tax invoices.`,
    });
    return new Response(new Uint8Array(pdf), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${po.poNumber}.pdf"` },
    });
  });

  // ---- VARIATION ORDERS, PAYMENT CERTIFICATES (IPC) & INVOICES (PINT-AE READY) ----
  protectedApi.get('/billing/overview', async (c) => {
    const user = c.get('user');
    const canSeeBilling = can(user, 'canManageBilling') || can(user, 'canViewInternalMargins');
    if (!canSeeBilling) return fail(c, 'FORBIDDEN', 'Commercial billing access required.', 403);

    const projectRows = await db.select({ id: schema.projects.id, code: schema.projects.code, title: schema.projects.title, clientName: schema.projects.clientName }).from(schema.projects).where(and(eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt)));
    const projMap = new Map(projectRows.map((p) => [p.id, p]));
    const voRows = await db.select().from(schema.variationOrders).where(eq(schema.variationOrders.tenantId, user.tenantId)).orderBy(desc(schema.variationOrders.createdAt));
    const ipcRows = await db.select().from(schema.paymentCertificates).where(eq(schema.paymentCertificates.tenantId, user.tenantId)).orderBy(desc(schema.paymentCertificates.createdAt));
    const invRows = await db.select().from(schema.invoices).where(eq(schema.invoices.tenantId, user.tenantId)).orderBy(desc(schema.invoices.issuedAt));
    const poRows = await db.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.tenantId, user.tenantId));

    const totalCertifiedExVat = roundMoney(ipcRows.filter((i) => i.status === 'certified' || i.status === 'invoiced').reduce((s, i) => s + i.netTaxableCertifiedAed, 0));
    const totalInvoicedInclVat = roundMoney(invRows.reduce((s, i) => s + i.totalInclVatAed, 0));
    const totalCollected = roundMoney(invRows.reduce((s, i) => s + i.paidAmountAed, 0));
    const totalRetentionHeld = roundMoney(ipcRows.reduce((s, i) => s + i.retentionWithheldAed, 0));
    const totalCommittedPoExVat = roundMoney(poRows.reduce((s, p) => s + p.subtotalExVatAed, 0));

    return ok(c, {
      summary: { totalCertifiedExVat, totalInvoicedInclVat, totalCollected, outstandingReceivables: roundMoney(totalInvoicedInclVat - totalCollected), totalRetentionHeld, totalCommittedPoExVat },
      projects: projectRows,
      variations: voRows.map((v) => ({ ...v, projectTitle: projMap.get(v.projectId)?.title ?? 'Project' })),
      ipcs: ipcRows.map((i) => ({ ...i, projectTitle: projMap.get(i.projectId)?.title ?? 'Project' })),
      invoices: invRows.map((inv) => ({ ...inv, projectTitle: projMap.get(inv.projectId)?.title ?? 'Project', balanceDueAed: roundMoney(inv.totalInclVatAed - inv.paidAmountAed) })),
    });
  });

  protectedApi.post('/billing/variations', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageBilling') && !can(user, 'canEditQuotePricing')) return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    const parsed = createVariationSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Invalid variation order.', 422, parsed.error.flatten());
    const count = (await db.select({ id: schema.variationOrders.id }).from(schema.variationOrders).where(eq(schema.variationOrders.tenantId, user.tenantId))).length;
    const voNumber = `VO-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;
    const [created] = await db.insert(schema.variationOrders).values({
      tenantId: user.tenantId,
      voNumber,
      projectId: parsed.data.projectId,
      title: parsed.data.title,
      description: parsed.data.description,
      amountExVatAed: parsed.data.amountExVatAed,
      vatAmountAed: roundMoney(parsed.data.amountExVatAed * 0.05),
      scheduleImpactDays: parsed.data.scheduleImpactDays,
      status: 'pending_client',
      createdByUserId: user.id,
    }).returning();
    return ok(c, created, undefined, 201);
  });

  protectedApi.patch('/billing/variations/:id/status', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageBilling') && !can(user, 'canApproveMargins')) return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as { status?: string };
    if (!['approved', 'rejected'].includes(body.status ?? '')) return fail(c, 'VALIDATION_ERROR', 'Status must be approved or rejected.', 422);
    const [updated] = await db.update(schema.variationOrders).set({ status: body.status! }).where(and(eq(schema.variationOrders.id, id), eq(schema.variationOrders.tenantId, user.tenantId))).returning();
    if (!updated) return fail(c, 'NOT_FOUND', 'Variation order not found.', 404);
    return ok(c, updated);
  });

  protectedApi.post('/billing/ipcs', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageBilling') && !can(user, 'canEditQuotePricing')) return fail(c, 'FORBIDDEN', 'Billing or QS role required.', 403);
    const parsed = createIpcSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Invalid IPC payload.', 422, parsed.error.flatten());

    const approvedVos = await db.select().from(schema.variationOrders).where(and(eq(schema.variationOrders.tenantId, user.tenantId), eq(schema.variationOrders.projectId, parsed.data.projectId), eq(schema.variationOrders.status, 'approved')));
    const approvedVoTotal = roundMoney(approvedVos.reduce((s, v) => s + v.amountExVatAed, 0));

    const prevIpcs = await db.select().from(schema.paymentCertificates).where(and(eq(schema.paymentCertificates.tenantId, user.tenantId), eq(schema.paymentCertificates.projectId, parsed.data.projectId)));
    const lessPreviousCertifiedAed = roundMoney(prevIpcs.reduce((s, i) => s + i.currentGrossWorkDoneAed, 0));
    const seq = prevIpcs.length + 1;
    const totalCount = (await db.select({ id: schema.paymentCertificates.id }).from(schema.paymentCertificates).where(eq(schema.paymentCertificates.tenantId, user.tenantId))).length;
    const ipcNumber = `IPC-${new Date().getFullYear()}-${String(totalCount + 1).padStart(4, '0')}`;

    const calc = calculateIpc({
      originalContractSumExVatAed: parsed.data.originalContractSumExVatAed,
      approvedVariationsExVatAed: approvedVoTotal,
      progressPct: parsed.data.progressPct,
      lessPreviousCertifiedAed,
      advancePaymentTotalAed: parsed.data.advancePaymentTotalAed,
      retentionPct: parsed.data.retentionPct,
      retentionReleaseAed: parsed.data.retentionReleaseAed,
      contraChargesAed: parsed.data.contraChargesAed,
    });

    const [created] = await db.insert(schema.paymentCertificates).values({
      tenantId: user.tenantId,
      ipcNumber,
      projectId: parsed.data.projectId,
      sequenceNo: seq,
      title: parsed.data.title,
      status: 'certified',
      originalContractSumExVatAed: parsed.data.originalContractSumExVatAed,
      approvedVariationsExVatAed: approvedVoTotal,
      revisedContractSumExVatAed: calc.revisedContractSumExVatAed,
      progressPct: parsed.data.progressPct,
      grossCertifiedToDateAed: calc.grossCertifiedToDateAed,
      lessPreviousCertifiedAed,
      currentGrossWorkDoneAed: calc.currentGrossWorkDoneAed,
      advancePaymentTotalAed: parsed.data.advancePaymentTotalAed,
      advanceRecoveryAed: calc.advanceRecoveryAed,
      retentionPct: parsed.data.retentionPct,
      retentionWithheldAed: calc.retentionWithheldAed,
      contraChargesAed: parsed.data.contraChargesAed,
      netTaxableCertifiedAed: calc.netTaxableCertifiedAed,
      vatAmountAed: calc.vatAmountAed,
      netPayableInclVatAed: calc.netPayableInclVatAed,
      notes: parsed.data.notes,
      certifiedAt: new Date(),
      certifiedByUserId: user.id,
    }).returning();

    return ok(c, created, undefined, 201);
  });

  protectedApi.get('/billing/ipcs/:id/pdf', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageBilling') && !can(user, 'canViewInternalMargins')) return fail(c, 'FORBIDDEN', 'Commercial billing access required.', 403);
    const id = c.req.param('id');
    const [ipc] = await db.select().from(schema.paymentCertificates).where(and(eq(schema.paymentCertificates.id, id), eq(schema.paymentCertificates.tenantId, user.tenantId))).limit(1);
    if (!ipc) return fail(c, 'NOT_FOUND', 'IPC not found.', 404);
    const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, user.tenantId)).limit(1);
    const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, ipc.projectId)).limit(1);

    const pdf = await renderSimpleCommercialPdf({
      docTitle: 'Interim Payment Certificate (IPC)',
      docNumber: ipc.ipcNumber,
      companyName: tenant?.companyName ?? '',
      companyTrn: tenant?.trn ?? '',
      companyAddress: tenant?.address ?? '',
      counterpartyLabel: `Project / Client (${ipc.progressPct}% cumulative progress)`,
      counterpartyName: `${proj?.title ?? ''} — ${proj?.clientName ?? ''}`,
      dateIso: ipc.createdAt.toISOString(),
      rows: [
        { label: 'Original contract sum (ex. VAT)', value: formatAed(ipc.originalContractSumExVatAed) },
        { label: 'Approved variation orders (ex. VAT)', value: formatAed(ipc.approvedVariationsExVatAed) },
        { label: 'Revised contract sum (ex. VAT)', value: formatAed(ipc.revisedContractSumExVatAed) },
        { label: `Gross certified to date (${ipc.progressPct}%)`, value: formatAed(ipc.grossCertifiedToDateAed) },
        { label: 'Less: previously certified', value: `-${formatAed(ipc.lessPreviousCertifiedAed)}` },
        { label: 'Current gross work done', value: formatAed(ipc.currentGrossWorkDoneAed) },
        { label: 'Less: advance payment recovery', value: `-${formatAed(ipc.advanceRecoveryAed)}` },
        { label: `Less: retention (${ipc.retentionPct}%)`, value: `-${formatAed(ipc.retentionWithheldAed)}` },
        { label: 'Less: contra-charges / back-charges', value: `-${formatAed(ipc.contraChargesAed)}` },
        { label: 'Net taxable certified amount', value: formatAed(ipc.netTaxableCertifiedAed) },
        { label: 'UAE VAT (5%)', value: formatAed(ipc.vatAmountAed) },
        { label: 'Net payable (incl. VAT)', value: formatAed(ipc.netPayableInclVatAed), highlight: true },
      ],
      footerNote: 'Signed digitally under UAE Federal Decree-Law No. 46 of 2021 evidence trail. Pre-invoice certificate; tax invoice issued separately.',
    });
    return new Response(new Uint8Array(pdf), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${ipc.ipcNumber}.pdf"` } });
  });

  protectedApi.post('/billing/invoices', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageBilling')) return fail(c, 'FORBIDDEN', 'Accounts / billing permission required.', 403);
    const parsed = createInvoiceFromIpcSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Invalid invoice request.', 422, parsed.error.flatten());
    const [ipc] = await db.select().from(schema.paymentCertificates).where(and(eq(schema.paymentCertificates.id, parsed.data.ipcId), eq(schema.paymentCertificates.tenantId, user.tenantId))).limit(1);
    if (!ipc) return fail(c, 'NOT_FOUND', 'IPC not found.', 404);
    const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, ipc.projectId)).limit(1);
    const count = (await db.select({ id: schema.invoices.id }).from(schema.invoices).where(eq(schema.invoices.tenantId, user.tenantId))).length;
    const invoiceNumber = `INV-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

    const [created] = await db.insert(schema.invoices).values({
      tenantId: user.tenantId,
      invoiceNumber,
      projectId: ipc.projectId,
      ipcId: ipc.id,
      buyerName: proj?.clientName ?? 'Client',
      buyerTrn: parsed.data.buyerTrn,
      taxableAmountExVatAed: ipc.netTaxableCertifiedAed,
      vatAmountAed: ipc.vatAmountAed,
      totalInclVatAed: ipc.netPayableInclVatAed,
      paidAmountAed: 0,
      status: 'issued',
      einvoiceStatus: 'draft_pint_ae_ready',
      dueDate: new Date(Date.now() + parsed.data.dueDays * 86_400_000),
    }).returning();

    await db.update(schema.paymentCertificates).set({ status: 'invoiced' }).where(eq(schema.paymentCertificates.id, ipc.id));
    return ok(c, created, undefined, 201);
  });

  protectedApi.post('/billing/invoices/:id/payments', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageBilling')) return fail(c, 'FORBIDDEN', 'Accounts role required.', 403);
    const id = c.req.param('id');
    const parsed = recordPaymentSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Invalid payment amount.', 422);
    const [inv] = await db.select().from(schema.invoices).where(and(eq(schema.invoices.id, id), eq(schema.invoices.tenantId, user.tenantId))).limit(1);
    if (!inv) return fail(c, 'NOT_FOUND', 'Invoice not found.', 404);
    const nextPaid = roundMoney(Math.min(inv.totalInclVatAed, inv.paidAmountAed + parsed.data.amountAed));
    const status = nextPaid >= inv.totalInclVatAed ? 'paid' : 'partially_paid';
    const [updated] = await db.update(schema.invoices).set({ paidAmountAed: nextPaid, status }).where(eq(schema.invoices.id, id)).returning();
    await recordAudit(db, { tenantId: user.tenantId, actorUserId: user.id, action: 'invoice.payment_recorded', entityType: 'invoice', entityId: id, metadata: { amount: parsed.data.amountAed, reference: parsed.data.reference } });
    return ok(c, updated);
  });

  protectedApi.get('/billing/invoices/:id/pint-ae-xml', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageBilling') && !can(user, 'canViewInternalMargins')) return fail(c, 'FORBIDDEN', 'Commercial billing access required.', 403);
    const id = c.req.param('id');
    const [inv] = await db.select().from(schema.invoices).where(and(eq(schema.invoices.id, id), eq(schema.invoices.tenantId, user.tenantId))).limit(1);
    if (!inv) return fail(c, 'NOT_FOUND', 'Invoice not found.', 404);
    const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, user.tenantId)).limit(1);
    const xml = buildPintAeDraftXml({
      invoiceNumber: inv.invoiceNumber,
      issueDateIso: inv.issuedAt.toISOString(),
      dueDateIso: inv.dueDate.toISOString(),
      currency: 'AED',
      sellerName: tenant?.companyName ?? '',
      sellerTrn: tenant?.trn ?? '',
      sellerAddress: tenant?.address ?? '',
      buyerName: inv.buyerName,
      buyerTrn: inv.buyerTrn,
      taxableAmountAed: inv.taxableAmountExVatAed,
      vatAmountAed: inv.vatAmountAed,
      totalInclVatAed: inv.totalInclVatAed,
      lineDescription: `Fit-out certified works (${inv.invoiceNumber})`,
    });
    return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Content-Disposition': `attachment; filename="${inv.invoiceNumber}-pint-ae-draft.xml"` } });
  });

  protectedApi.get('/billing/invoices/:id/pdf', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canManageBilling') && !can(user, 'canViewInternalMargins')) return fail(c, 'FORBIDDEN', 'Commercial billing access required.', 403);
    const id = c.req.param('id');
    const [inv] = await db.select().from(schema.invoices).where(and(eq(schema.invoices.id, id), eq(schema.invoices.tenantId, user.tenantId))).limit(1);
    if (!inv) return fail(c, 'NOT_FOUND', 'Invoice not found.', 404);
    const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, user.tenantId)).limit(1);
    const pdf = await renderSimpleCommercialPdf({
      docTitle: 'Tax Invoice (Companion PDF)',
      docNumber: inv.invoiceNumber,
      companyName: tenant?.companyName ?? '',
      companyTrn: tenant?.trn ?? '',
      companyAddress: tenant?.address ?? '',
      counterpartyLabel: 'Bill To',
      counterpartyName: inv.buyerName,
      counterpartyTrn: inv.buyerTrn,
      dateIso: inv.issuedAt.toISOString(),
      rows: [
        { label: 'Taxable amount (ex. VAT)', value: formatAed(inv.taxableAmountExVatAed) },
        { label: 'UAE VAT (5%)', value: formatAed(inv.vatAmountAed) },
        { label: 'Total invoice amount (incl. VAT)', value: formatAed(inv.totalInclVatAed), highlight: true },
        { label: 'Paid to date', value: formatAed(inv.paidAmountAed) },
        { label: 'Balance due', value: formatAed(roundMoney(inv.totalInclVatAed - inv.paidAmountAed)) },
      ],
      footerNote: 'Peppol PINT-AE structured XML is available from the API. Statutory B2B filing requires an FTA-accredited ASP (Phase 1 ≥AED 50M: Jan 1, 2027; Phase 2 SMEs: Jul 1, 2027).',
    });
    return new Response(new Uint8Array(pdf), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${inv.invoiceNumber}.pdf"` } });
  });

  // ---- SLICE 2: ZONE GEOMETRY, 2D PLAN, RCP, SECTION DRAWINGS & MATERIALS ----
  protectedApi.patch('/zones/:id/geometry', async (c) => {
    const user = c.get('user');
    if (!can(user, 'canEditSurvey') && !can(user, 'canEditDrawings')) return fail(c, 'FORBIDDEN', 'Forbidden.', 403);
    const id = c.req.param('id');
    const parsed = updateZoneGeometrySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 'VALIDATION_ERROR', 'Invalid geometry values.', 422, parsed.error.flatten());
    const [updated] = await db.update(schema.surveyZones).set(parsed.data).where(and(eq(schema.surveyZones.id, id), eq(schema.surveyZones.tenantId, user.tenantId))).returning();
    if (!updated) return fail(c, 'NOT_FOUND', 'Zone not found.', 404);
    return ok(c, updated);
  });

  protectedApi.get('/projects/:id/drawings', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const [project] = await db.select().from(schema.projects).where(and(eq(schema.projects.id, id), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt))).limit(1);
    if (!project) return fail(c, 'NOT_FOUND', 'Project not found.', 404);
    const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, user.tenantId)).limit(1);
    const zoneRows = await db.select().from(schema.surveyZones).where(and(eq(schema.surveyZones.projectId, id), eq(schema.surveyZones.tenantId, user.tenantId), isNull(schema.surveyZones.deletedAt))).orderBy(asc(schema.surveyZones.sortOrder));
    const materials = await db.select().from(schema.rawMaterials).where(eq(schema.rawMaterials.tenantId, user.tenantId)).orderBy(asc(schema.rawMaterials.category));

    const rooms: RoomGeometry[] = zoneRows.length
      ? zoneRows.map((z) => ({
          id: z.id,
          name: z.name,
          floorLabel: z.floorLabel,
          widthM: z.widthM || 6,
          lengthM: z.lengthM || 5,
          ceilingHeightM: z.ceilingHeightM || 3.2,
          doorCount: z.doorCount,
          windowCount: z.windowCount,
          glassPartitionM: z.glassPartitionM,
          joineryRunM: z.joineryRunM,
          floorSwatchHex: z.floorSwatchHex,
          wallSwatchHex: z.wallSwatchHex,
          floorMaterialLabel: z.floorMaterialLabel,
          wallMaterialLabel: z.wallMaterialLabel,
          floorTexturePattern: z.floorTexturePattern,
          wallTexturePattern: z.wallTexturePattern,
        }))
      : [
          {
            id: 'default', name: 'Main space', floorLabel: 'GF', widthM: 8, lengthM: 6, ceilingHeightM: 3.4,
            doorCount: 1, windowCount: 2, glassPartitionM: 3, joineryRunM: 3,
            floorSwatchHex: '#D8CFC2', wallSwatchHex: '#EEF0ED',
            floorMaterialLabel: 'Porcelain tile', wallMaterialLabel: 'Low-VOC paint',
            floorTexturePattern: 'porcelain_matte', wallTexturePattern: 'lime_plaster',
          },
        ];

    const dateLabel = formatDateDubai(new Date());
    const baseMeta = {
      companyName: tenant?.companyName ?? 'Fit-Out Studio',
      projectCode: project.code,
      projectTitle: project.title,
      scaleLabel: 'NTS (A3)',
      revision: '0',
      stageStamp: 'PRELIMINARY — FOR PROPOSAL' as const,
      dateLabel,
    };

    const primaryRoom = rooms.find((r) => r.joineryRunM > 0) ?? rooms[0]!;
    return ok(c, {
      project,
      rooms,
      takeoffs: rooms.map(computeRoomTakeoff),
      habitabilityLint: checkRoomHabitability(rooms),
      renderPrompt: buildRenderConstraintPrompt(primaryRoom, project.title),
      svgs: {
        floorPlan: buildFloorPlanSvg(rooms, { ...baseMeta, drawingNo: 'A-101', sheetTitle: 'Scaled 2D Floor Plan' }),
        rcp: buildRcpSvg(rooms, { ...baseMeta, drawingNo: 'A-102', sheetTitle: 'Reflected Ceiling Plan (RCP)' }),
        section: buildSectionDrawingSvg(primaryRoom, { ...baseMeta, drawingNo: 'A-201', sheetTitle: 'Section A–A Assembly Buildup' }),
        elevations: {
          north: buildWallElevationSvg(primaryRoom, 'north', { ...baseMeta, drawingNo: 'A-301', sheetTitle: 'North Wall Elevation' }),
          east: buildWallElevationSvg(primaryRoom, 'east', { ...baseMeta, drawingNo: 'A-302', sheetTitle: 'East Wall Elevation' }),
          south: buildWallElevationSvg(primaryRoom, 'south', { ...baseMeta, drawingNo: 'A-303', sheetTitle: 'South Wall Elevation' }),
          west: buildWallElevationSvg(primaryRoom, 'west', { ...baseMeta, drawingNo: 'A-304', sheetTitle: 'West Wall Elevation' }),
        },
      },
      materials: materials.map((m) => ({
        id: m.id,
        sku: m.sku,
        name: m.name,
        category: m.category,
        brand: m.brand,
        collectionCode: m.collectionCode,
        qualityGrade: m.qualityGrade,
        finishType: m.finishType,
        texturePattern: m.texturePattern,
        warrantyYears: m.warrantyYears,
        acousticRating: m.acousticRating,
        leadTimeDays: m.leadTimeDays,
        thicknessSpec: m.thicknessSpec,
        dimensionsMm: m.dimensionsMm,
        fireRating: m.fireRating,
        originCountry: m.originCountry,
        swatchHex: m.swatchHex,
        availableQty: roundQty(Math.max(0, m.onHandQty - m.reservedQty)),
        unit: m.unit,
        lowStock: m.onHandQty - m.reservedQty <= m.reorderThreshold,
      })),
    });
  });

  protectedApi.get('/projects/:id/drawings/dxf', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const [project] = await db.select().from(schema.projects).where(and(eq(schema.projects.id, id), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt))).limit(1);
    if (!project) return fail(c, 'NOT_FOUND', 'Project not found.', 404);
    const zoneRows = await db.select().from(schema.surveyZones).where(and(eq(schema.surveyZones.projectId, id), eq(schema.surveyZones.tenantId, user.tenantId), isNull(schema.surveyZones.deletedAt))).orderBy(asc(schema.surveyZones.sortOrder));
    const rooms: RoomGeometry[] = zoneRows.length
      ? zoneRows.map((z) => ({
          id: z.id, name: z.name, floorLabel: z.floorLabel, widthM: z.widthM || 6, lengthM: z.lengthM || 5,
          ceilingHeightM: z.ceilingHeightM || 3.2, doorCount: z.doorCount, windowCount: z.windowCount,
          glassPartitionM: z.glassPartitionM, joineryRunM: z.joineryRunM,
          floorSwatchHex: z.floorSwatchHex, wallSwatchHex: z.wallSwatchHex,
          floorMaterialLabel: z.floorMaterialLabel, wallMaterialLabel: z.wallMaterialLabel,
        }))
      : [{
          id: 'default', name: 'Main space', floorLabel: 'GF', widthM: 8, lengthM: 6, ceilingHeightM: 3.4,
          doorCount: 1, windowCount: 2, glassPartitionM: 3, joineryRunM: 3,
          floorSwatchHex: '#D8CFC2', wallSwatchHex: '#EEF0ED',
          floorMaterialLabel: 'Porcelain tile', wallMaterialLabel: 'Low-VOC paint',
        }];
    const dxf = buildFloorPlanDxf(rooms, project.code);
    return new Response(dxf, {
      headers: {
        'Content-Type': 'application/dxf; charset=ascii',
        'Content-Disposition': `attachment; filename="${project.code}-floorplan-r12.dxf"`,
      },
    });
  });

  protectedApi.get('/projects/:id/drawings/pdf', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const [project] = await db.select().from(schema.projects).where(and(eq(schema.projects.id, id), eq(schema.projects.tenantId, user.tenantId), isNull(schema.projects.deletedAt))).limit(1);
    if (!project) return fail(c, 'NOT_FOUND', 'Project not found.', 404);
    const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, user.tenantId)).limit(1);
    const zoneRows = await db.select().from(schema.surveyZones).where(and(eq(schema.surveyZones.projectId, id), eq(schema.surveyZones.tenantId, user.tenantId), isNull(schema.surveyZones.deletedAt))).orderBy(asc(schema.surveyZones.sortOrder));
    const materials = await db.select().from(schema.rawMaterials).where(eq(schema.rawMaterials.tenantId, user.tenantId));

    const rooms: RoomGeometry[] = zoneRows.length
      ? zoneRows.map((z) => ({
          id: z.id, name: z.name, floorLabel: z.floorLabel, widthM: z.widthM || 6, lengthM: z.lengthM || 5,
          ceilingHeightM: z.ceilingHeightM || 3.2, doorCount: z.doorCount, windowCount: z.windowCount,
          glassPartitionM: z.glassPartitionM, joineryRunM: z.joineryRunM,
          floorSwatchHex: z.floorSwatchHex, wallSwatchHex: z.wallSwatchHex,
          floorMaterialLabel: z.floorMaterialLabel, wallMaterialLabel: z.wallMaterialLabel,
        }))
      : [
          {
            id: 'default', name: 'Main space', floorLabel: 'GF', widthM: 8, lengthM: 6, ceilingHeightM: 3.4,
            doorCount: 1, windowCount: 2, glassPartitionM: 3, joineryRunM: 3,
            floorSwatchHex: '#D8CFC2', wallSwatchHex: '#EEF0ED',
            floorMaterialLabel: 'Porcelain tile', wallMaterialLabel: 'Low-VOC paint',
          },
        ];
    const baseMeta = {
      companyName: tenant?.companyName ?? 'Fit-Out Studio',
      projectCode: project.code,
      projectTitle: project.title,
      scaleLabel: 'NTS (A3)',
      revision: '0',
      stageStamp: 'PRELIMINARY — FOR PROPOSAL' as const,
      dateLabel: formatDateDubai(new Date()),
    };

    const materialsHtmlRows = materials
      .map(
        (m) => `<tr>
          <td><span style="display:inline-block;width:20px;height:20px;border:1px solid #888;background:${safeHex(m.swatchHex)}"></span></td>
          <td><strong>${escHtml(m.sku)}</strong><br/><span style="color:#555;font-size:10px">${escHtml(m.brand || 'Standard')} ${escHtml(m.collectionCode)}</span></td>
          <td>${escHtml(m.name)} (${escHtml(m.thicknessSpec)})<br/><span style="color:#555;font-size:10px">${escHtml(m.finishType)} · Grade: ${escHtml(m.qualityGrade)} · ${m.warrantyYears} yr warranty</span></td>
          <td>${escHtml(m.dimensionsMm)}</td>
          <td>${escHtml(m.fireRating || 'Standard')} / ${escHtml(m.acousticRating || '—')} / ${escHtml(m.originCountry || 'UAE')}</td>
          <td>${m.onHandQty - m.reservedQty > m.reorderThreshold ? 'In stock' : 'Shortfall — PO required'} (${roundQty(Math.max(0, m.onHandQty - m.reservedQty))} ${escHtml(m.unit)}) · Lead ${m.leadTimeDays}d</td>
        </tr>`,
      )
      .join('');

    const pdf = await renderDrawingsPackPdf({
      companyName: baseMeta.companyName,
      projectCode: project.code,
      projectTitle: project.title,
      floorPlanSvg: buildFloorPlanSvg(rooms, { ...baseMeta, drawingNo: 'A-101', sheetTitle: 'Scaled 2D Floor Plan' }),
      rcpSvg: buildRcpSvg(rooms, { ...baseMeta, drawingNo: 'A-102', sheetTitle: 'Reflected Ceiling Plan (RCP)' }),
      sectionSvg: buildSectionDrawingSvg(rooms[0]!, { ...baseMeta, drawingNo: 'A-201', sheetTitle: 'Section A–A Assembly Buildup' }),
      materialsHtmlRows,
    });
    return new Response(new Uint8Array(pdf), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${project.code}-drawings-pack.pdf"` },
    });
  });
}
