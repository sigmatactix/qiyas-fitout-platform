import crypto from 'node:crypto';
import { eq, and, asc, isNull } from 'drizzle-orm';
import {
  EMIRATE_DEFAULT_MODIFIER_PCT,
  calculateQuote,
  hasPermission,
  type AssetClass,
  type Emirate,
  type ExecutionMode,
  type FinishTier,
  type UserRole,
  type VatTreatment,
} from '@qiyas/shared';
import { schema, type AppDb } from '../db/index.js';
import { createSignedFileUrl, readLocalFile } from './storage.js';
import type { ProposalPdfData, ProposalPdfPhoto } from './pdf.js';

export function computeDocumentHash(payload: {
  quoteNumber: string;
  revision: number;
  taxableAmountExVatAed: number;
  vatTotalAed: number;
  grandTotalInclVatAed: number;
  lines: Array<{ title: string; netQty: number; unitRateExVatAed: number }>;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex');
}

export async function recomputeAndPersistQuote(
  db: AppDb,
  tenantId: string,
  quoteId: string,
) {
  const [quote] = await db
    .select()
    .from(schema.quotes)
    .where(and(eq(schema.quotes.id, quoteId), eq(schema.quotes.tenantId, tenantId), isNull(schema.quotes.deletedAt)))
    .limit(1);

  if (!quote) throw new Error('Quote not found');

  const [tenant] = await db
    .select()
    .from(schema.tenants)
    .where(eq(schema.tenants.id, tenantId))
    .limit(1);

  const [project] = await db
    .select()
    .from(schema.projects)
    .where(eq(schema.projects.id, quote.projectId))
    .limit(1);

  if (!tenant || !project) throw new Error('Tenant or project not found');

  const lines = await db
    .select()
    .from(schema.quoteLines)
    .where(and(eq(schema.quoteLines.quoteId, quoteId), eq(schema.quoteLines.tenantId, tenantId)))
    .orderBy(asc(schema.quoteLines.sortOrder));

  const calc = calculateQuote(
    lines.map((l) => ({
      id: l.id,
      netQty: l.netQty,
      wastagePct: l.wastagePct,
      executionMode: l.executionMode as ExecutionMode,
      materialUnitCostAed: l.materialUnitCostAed,
      laborUnitCostAed: l.laborUnitCostAed,
      subcontractUnitCostAed: l.subcontractUnitCostAed,
      equipmentUnitCostAed: l.equipmentUnitCostAed,
      consumablesUnitCostAed: l.consumablesUnitCostAed,
      markupPct: l.markupPct,
      overrideUnitRateExVatAed: l.overrideUnitRateExVatAed,
      vatTreatment: l.vatTreatment as VatTreatment,
    })),
    {
      emirateModifierPct: quote.emirateModifierPct,
      mallNightWorkPremiumPct: quote.mallNightWorkPremiumPct,
      urgencyMultiplierPct: quote.urgencyMultiplierPct,
      overheadAllocationPct: quote.overheadAllocationPct,
      contingencyPct: quote.contingencyPct,
      commissionReservePct: quote.commissionReservePct,
      discountAed: quote.discountAed,
      preliminariesAed: quote.preliminariesAed,
      minGrossMarginFloorPct: tenant.minGrossMarginPct,
      vatRatePct: tenant.vatRatePct,
      areaSqm: project.areaSqm,
      assetClass: project.assetClass as AssetClass,
      finishTier: project.finishTier as FinishTier,
    },
  );

  for (const res of calc.lines) {
    await db
      .update(schema.quoteLines)
      .set({
        grossQty: res.grossQty,
        unitDirectCostAed: res.unitDirectCostAed,
        unitRateExVatAed: res.unitRateExVatAed,
        lineDirectCostAed: res.lineDirectCostAed,
        lineSubtotalExVatAed: res.lineSubtotalExVatAed,
        lineVatAed: res.lineVatAed,
        lineTotalInclVatAed: res.lineTotalInclVatAed,
        lineGrossProfitAed: res.lineGrossProfitAed,
        lineGrossMarginPct: res.lineGrossMarginPct,
      })
      .where(and(eq(schema.quoteLines.id, res.id), eq(schema.quoteLines.tenantId, tenantId)));
  }

  let nextStatus = quote.status;
  if (calc.requiresOwnerApproval && quote.status === 'approved') {
    nextStatus = 'pending_approval';
  } else if (calc.requiresOwnerApproval && quote.status === 'draft') {
    nextStatus = 'pending_approval';
  } else if (!calc.requiresOwnerApproval && quote.status === 'pending_approval') {
    nextStatus = 'draft';
  }

  const enteredPending = nextStatus === 'pending_approval' && quote.status !== 'pending_approval';
  let assignedToUserId = quote.assignedToUserId;
  let approvalDueAt = quote.approvalDueAt;
  let openedByAssigneeAt = quote.openedByAssigneeAt;
  if (enteredPending) {
    if (!assignedToUserId) {
      const [ownerRow] = await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(and(eq(schema.users.tenantId, tenantId), eq(schema.users.role, 'owner')))
        .limit(1);
      assignedToUserId = ownerRow?.id ?? null;
    }
    approvalDueAt = new Date(Date.now() + 24 * 3_600_000);
    openedByAssigneeAt = null;
  }

  const [updatedQuote] = await db
    .update(schema.quotes)
    .set({
      status: nextStatus,
      assignedToUserId,
      approvalDueAt,
      openedByAssigneeAt,
      subtotalExVatAed: calc.linesSubtotalExVatAed,
      taxableAmountExVatAed: calc.taxableAmountExVatAed,
      vatTotalAed: calc.vatTotalAed,
      grandTotalInclVatAed: calc.grandTotalInclVatAed,
      totalDirectCostAed: calc.totalDirectCostAed,
      grossProfitAed: calc.grossProfitAed,
      grossMarginPct: calc.grossMarginPct,
      projectedNetProfitAed: calc.projectedNetProfitAed,
      projectedNetMarginPct: calc.projectedNetMarginPct,
      requiresOwnerApproval: calc.requiresOwnerApproval,
      approvalReason: calc.approvalReason,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.quotes.id, quoteId), eq(schema.quotes.tenantId, tenantId)))
    .returning();

  if (enteredPending) {
    await db.insert(schema.approvalEvents).values({
      tenantId,
      quoteId,
      projectId: quote.projectId,
      eventType: 'assigned',
      actorUserId: quote.createdByUserId ?? null,
      targetUserId: assignedToUserId,
      note: `Approval automatically routed (24h SLA): ${calc.approvalReason ?? 'Margin floor exception'}`,
    });
  }

  return { quote: updatedQuote!, calculation: calc };
}

export function sanitizeQuoteForRole<T extends Record<string, unknown>>(
  quote: T,
  lines: Array<Record<string, unknown>>,
  role: UserRole | 'public',
) {
  const canSeeMargins = role !== 'public' && hasPermission(role, 'canViewInternalMargins');
  if (canSeeMargins) {
    return { quote, lines };
  }

  const {
    totalDirectCostAed: _tdc,
    grossProfitAed: _gp,
    grossMarginPct: _gm,
    projectedNetProfitAed: _pnp,
    projectedNetMarginPct: _pnm,
    overheadAllocationPct: _oh,
    contingencyPct: _ct,
    commissionReservePct: _cm,
    approvalReason: _ar,
    ...safeQuote
  } = quote;

  const safeLines = lines.map((line) => {
    const {
      materialUnitCostAed: _m,
      laborUnitCostAed: _l,
      subcontractUnitCostAed: _s,
      equipmentUnitCostAed: _e,
      consumablesUnitCostAed: _c,
      markupPct: _mk,
      overrideUnitRateExVatAed: _ov,
      unitDirectCostAed: _udc,
      lineDirectCostAed: _ldc,
      lineGrossProfitAed: _lgp,
      lineGrossMarginPct: _lgm,
      ...safeLine
    } = line;
    return safeLine;
  });

  return { quote: safeQuote, lines: safeLines };
}

export async function buildQuoteViewPayload(
  db: AppDb,
  tenantId: string,
  quoteId: string,
  role: UserRole | 'public',
) {
  const [quote] = await db
    .select()
    .from(schema.quotes)
    .where(and(eq(schema.quotes.id, quoteId), eq(schema.quotes.tenantId, tenantId), isNull(schema.quotes.deletedAt)))
    .limit(1);

  if (!quote) return null;

  const [tenant] = await db
    .select()
    .from(schema.tenants)
    .where(eq(schema.tenants.id, tenantId))
    .limit(1);

  const [project] = await db
    .select()
    .from(schema.projects)
    .where(and(eq(schema.projects.id, quote.projectId), eq(schema.projects.tenantId, tenantId)))
    .limit(1);

  if (!tenant || !project) return null;

  const lines = await db
    .select()
    .from(schema.quoteLines)
    .where(and(eq(schema.quoteLines.quoteId, quoteId), eq(schema.quoteLines.tenantId, tenantId)))
    .orderBy(asc(schema.quoteLines.sortOrder));

  const photos = await db
    .select()
    .from(schema.mediaAssets)
    .where(and(eq(schema.mediaAssets.projectId, project.id), eq(schema.mediaAssets.tenantId, tenantId), isNull(schema.mediaAssets.deletedAt)));

  const photosWithUrls = photos.map((p) => ({
    ...p,
    url: createSignedFileUrl(p.id, 3600),
  }));

  const calc = calculateQuote(
    lines.map((l) => ({
      id: l.id,
      netQty: l.netQty,
      wastagePct: l.wastagePct,
      executionMode: l.executionMode as ExecutionMode,
      materialUnitCostAed: l.materialUnitCostAed,
      laborUnitCostAed: l.laborUnitCostAed,
      subcontractUnitCostAed: l.subcontractUnitCostAed,
      equipmentUnitCostAed: l.equipmentUnitCostAed,
      consumablesUnitCostAed: l.consumablesUnitCostAed,
      markupPct: l.markupPct,
      overrideUnitRateExVatAed: l.overrideUnitRateExVatAed,
      vatTreatment: l.vatTreatment as VatTreatment,
    })),
    {
      emirateModifierPct: quote.emirateModifierPct,
      mallNightWorkPremiumPct: quote.mallNightWorkPremiumPct,
      urgencyMultiplierPct: quote.urgencyMultiplierPct,
      overheadAllocationPct: quote.overheadAllocationPct,
      contingencyPct: quote.contingencyPct,
      commissionReservePct: quote.commissionReservePct,
      discountAed: quote.discountAed,
      preliminariesAed: quote.preliminariesAed,
      minGrossMarginFloorPct: tenant.minGrossMarginPct,
      vatRatePct: tenant.vatRatePct,
      areaSqm: project.areaSqm,
      assetClass: project.assetClass as AssetClass,
      finishTier: project.finishTier as FinishTier,
    },
  );

  const sanitized = sanitizeQuoteForRole(
    quote as unknown as Record<string, unknown>,
    lines as unknown as Array<Record<string, unknown>>,
    role,
  );

  const canSeeMargins = role !== 'public' && hasPermission(role, 'canViewInternalMargins');

  return {
    tenant: {
      companyName: tenant.companyName,
      tradeLicenseNo: tenant.tradeLicenseNo,
      trn: tenant.trn,
      address: tenant.address,
      phone: tenant.phone,
      email: tenant.email,
      minGrossMarginPct: canSeeMargins ? tenant.minGrossMarginPct : undefined,
      vatRatePct: tenant.vatRatePct,
    },
    project,
    quote: sanitized.quote,
    lines: sanitized.lines,
    photos: photosWithUrls,
    benchmarkCheck: calc.benchmarkCheck,
    documentHash: computeDocumentHash({
      quoteNumber: quote.quoteNumber,
      revision: quote.revision,
      taxableAmountExVatAed: quote.taxableAmountExVatAed,
      vatTotalAed: quote.vatTotalAed,
      grandTotalInclVatAed: quote.grandTotalInclVatAed,
      lines: lines.map((l) => ({
        title: l.title,
        netQty: l.netQty,
        unitRateExVatAed: l.unitRateExVatAed,
      })),
    }),
  };
}

export async function buildProposalPdfData(
  db: AppDb,
  tenantId: string,
  quoteId: string,
  mode: 'layman' | 'technical',
): Promise<ProposalPdfData | null> {
  const payload = await buildQuoteViewPayload(db, tenantId, quoteId, 'public');
  if (!payload) return null;

  const photoMapByLine = new Map<string, ProposalPdfPhoto[]>();
  const unpaired: ProposalPdfPhoto[] = [];

  for (const ph of payload.photos) {
    if (!ph.mimeType.startsWith('image/')) continue;
    try {
      const bytes = await readLocalFile(ph.storageKey);
      const dataUrl = `data:${ph.mimeType};base64,${bytes.toString('base64')}`;
      const pdfPhoto: ProposalPdfPhoto = {
        dataUrl,
        role: ph.photoRole,
        caption: ph.caption,
        isConceptIllustrative: ph.isConceptIllustrative,
      };
      if (ph.quoteLineId) {
        const list = photoMapByLine.get(ph.quoteLineId) ?? [];
        list.push(pdfPhoto);
        photoMapByLine.set(ph.quoteLineId, list);
      } else {
        unpaired.push(pdfPhoto);
      }
    } catch {
      // Skip missing file gracefully
    }
  }

  const q = payload.quote as Record<string, unknown>;
  const lines = payload.lines.map((l) => ({
    id: String(l['id']),
    zoneName: String(l['zoneName'] ?? 'General'),
    trade: String(l['trade']),
    costCode: String(l['costCode'] ?? 'CC-0100'),
    title: String(l['title']),
    technicalSpec: String(l['technicalSpec'] ?? ''),
    laymanDescription: String(l['laymanDescription'] ?? ''),
    vendorRef: String(l['vendorRef'] ?? ''),
    unit: String(l['unit'] ?? 'nos'),
    netQty: Number(l['netQty'] ?? 0),
    unitRateExVatAed: Number(l['unitRateExVatAed'] ?? 0),
    lineSubtotalExVatAed: Number(l['lineSubtotalExVatAed'] ?? 0),
    lineVatAed: Number(l['lineVatAed'] ?? 0),
    lineTotalInclVatAed: Number(l['lineTotalInclVatAed'] ?? 0),
    vatTreatment: String(l['vatTreatment'] ?? 'standard_5'),
    optionTier: String(l['optionTier'] ?? 'base'),
    photos: photoMapByLine.get(String(l['id'])) ?? [],
  }));

  return {
    mode,
    tenant: {
      companyName: payload.tenant.companyName,
      tradeLicenseNo: payload.tenant.tradeLicenseNo,
      trn: payload.tenant.trn,
      address: payload.tenant.address,
      phone: payload.tenant.phone,
      email: payload.tenant.email,
    },
    project: {
      code: payload.project.code,
      title: payload.project.title,
      clientName: payload.project.clientName,
      clientContactName: payload.project.clientContactName,
      locationAddress: payload.project.locationAddress,
      emirate: payload.project.emirate,
      jurisdiction: payload.project.jurisdiction,
      assetClass: payload.project.assetClass,
      finishTier: payload.project.finishTier,
      baseBuild: payload.project.baseBuild,
      areaSqm: payload.project.areaSqm,
      permitTriggers: payload.project.permitTriggers,
    },
    quote: {
      quoteNumber: String(q['quoteNumber']),
      revision: Number(q['revision'] ?? 0),
      title: String(q['title']),
      status: String(q['status']),
      createdAt: String(q['createdAt']),
      validityDays: Number(q['validityDays'] ?? 30),
      preliminariesAed: Number(q['preliminariesAed'] ?? 0),
      discountAed: Number(q['discountAed'] ?? 0),
      taxableAmountExVatAed: Number(q['taxableAmountExVatAed'] ?? 0),
      vatTotalAed: Number(q['vatTotalAed'] ?? 0),
      grandTotalInclVatAed: Number(q['grandTotalInclVatAed'] ?? 0),
      laymanIntro: String(q['laymanIntro'] ?? ''),
      technicalNotes: String(q['technicalNotes'] ?? ''),
      exclusions: String(q['exclusions'] ?? ''),
      paymentTermsSummary: String(q['paymentTermsSummary'] ?? ''),
    },
    lines,
    unpairedPhotos: unpaired,
    documentHash: payload.documentHash,
  };
}

export function defaultModifierForEmirate(emirate: string): number {
  return EMIRATE_DEFAULT_MODIFIER_PCT[emirate as Emirate] ?? 0;
}
