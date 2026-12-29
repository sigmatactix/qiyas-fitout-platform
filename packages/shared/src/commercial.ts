import { z } from 'zod';
import { roundMoney, roundQty } from './calculations.js';

export interface IpcCalculationInput {
  originalContractSumExVatAed: number;
  approvedVariationsExVatAed: number;
  progressPct: number;
  lessPreviousCertifiedAed: number;
  advancePaymentTotalAed: number;
  advanceRecoveryPct?: number;
  /** Optional explicit override for advance recovery on this certificate. */
  overrideAdvanceRecoveryAed?: number | null;
  retentionPct: number;
  /** Optional release of retention (positive number reduces retention withheld on final IPC). */
  retentionReleaseAed?: number;
  contraChargesAed: number;
  vatRatePct?: number;
}

export interface IpcCalculationResult {
  revisedContractSumExVatAed: number;
  grossCertifiedToDateAed: number;
  currentGrossWorkDoneAed: number;
  advanceRecoveryAed: number;
  retentionWithheldAed: number;
  netTaxableCertifiedAed: number;
  vatAmountAed: number;
  netPayableInclVatAed: number;
}

export function calculateIpc(input: IpcCalculationInput): IpcCalculationResult {
  const vatRate = input.vatRatePct ?? 5;
  const revisedContractSumExVatAed = roundMoney(
    Math.max(0, input.originalContractSumExVatAed) + Math.max(0, input.approvedVariationsExVatAed),
  );
  const clampedPct = Math.max(0, Math.min(100, input.progressPct));
  const grossCertifiedToDateAed = roundMoney(revisedContractSumExVatAed * (clampedPct / 100));
  const prev = roundMoney(Math.max(0, input.lessPreviousCertifiedAed));
  const currentGrossWorkDoneAed = roundMoney(Math.max(0, grossCertifiedToDateAed - prev));

  const advRate =
    input.advanceRecoveryPct ??
    (revisedContractSumExVatAed > 0
      ? (Math.max(0, input.advancePaymentTotalAed) / revisedContractSumExVatAed) * 100
      : 0);
  const computedAdvRecovery = roundMoney(currentGrossWorkDoneAed * (Math.max(0, advRate) / 100));
  const advanceRecoveryAed =
    typeof input.overrideAdvanceRecoveryAed === 'number' && Number.isFinite(input.overrideAdvanceRecoveryAed)
      ? roundMoney(Math.max(0, input.overrideAdvanceRecoveryAed))
      : Math.min(currentGrossWorkDoneAed, computedAdvRecovery);

  const rawRetention = roundMoney(
    currentGrossWorkDoneAed * (Math.max(0, Math.min(20, input.retentionPct)) / 100),
  );
  const retentionRelease = roundMoney(Math.max(0, input.retentionReleaseAed ?? 0));
  const retentionWithheldAed = roundMoney(rawRetention - retentionRelease);
  const contra = roundMoney(Math.max(0, input.contraChargesAed));

  const netTaxableCertifiedAed = roundMoney(
    Math.max(0, currentGrossWorkDoneAed - advanceRecoveryAed - retentionWithheldAed - contra),
  );
  const vatAmountAed = roundMoney(netTaxableCertifiedAed * (vatRate / 100));
  const netPayableInclVatAed = roundMoney(netTaxableCertifiedAed + vatAmountAed);

  return {
    revisedContractSumExVatAed,
    grossCertifiedToDateAed,
    currentGrossWorkDoneAed,
    advanceRecoveryAed,
    retentionWithheldAed,
    netTaxableCertifiedAed,
    vatAmountAed,
    netPayableInclVatAed,
  };
}

export interface SheetCutRequest {
  sheetWidthMm: number;
  sheetHeightMm: number;
  pieceWidthMm: number;
  pieceHeightMm: number;
  pieceCount: number;
  kerfMm?: number;
}

export interface SheetCutResult {
  piecesPerSheet: number;
  sheetsRequired: number;
  orientation: 'normal' | 'rotated';
  totalPieceAreaSqm: number;
  totalSheetAreaSqm: number;
  utilizationPct: number;
  wastagePct: number;
}

export function calculateSheetNesting(req: SheetCutRequest): SheetCutResult {
  const kerf = Math.max(0, req.kerfMm ?? 4);
  const sw = Math.max(1, req.sheetWidthMm);
  const sh = Math.max(1, req.sheetHeightMm);
  const pw = Math.max(1, req.pieceWidthMm);
  const ph = Math.max(1, req.pieceHeightMm);
  const count = Math.max(0, Math.floor(req.pieceCount));

  const colsN = Math.floor((sw + kerf) / (pw + kerf));
  const rowsN = Math.floor((sh + kerf) / (ph + kerf));
  const normalFit = Math.max(0, colsN * rowsN);

  const colsR = Math.floor((sw + kerf) / (ph + kerf));
  const rowsR = Math.floor((sh + kerf) / (pw + kerf));
  const rotatedFit = Math.max(0, colsR * rowsR);

  const orientation: 'normal' | 'rotated' = rotatedFit > normalFit ? 'rotated' : 'normal';
  const piecesPerSheet = Math.max(normalFit, rotatedFit);
  if (piecesPerSheet === 0 || count === 0) {
    return {
      piecesPerSheet: 0,
      sheetsRequired: 0,
      orientation,
      totalPieceAreaSqm: 0,
      totalSheetAreaSqm: 0,
      utilizationPct: 0,
      wastagePct: 100,
    };
  }

  const sheetsRequired = Math.ceil(count / piecesPerSheet);
  const totalPieceAreaSqm = roundQty((pw * ph * count) / 1_000_000);
  const totalSheetAreaSqm = roundQty((sw * sh * sheetsRequired) / 1_000_000);
  const utilizationPct =
    totalSheetAreaSqm > 0 ? roundMoney((totalPieceAreaSqm / totalSheetAreaSqm) * 100) : 0;
  const wastagePct = roundMoney(Math.max(0, 100 - utilizationPct));

  return {
    piecesPerSheet,
    sheetsRequired,
    orientation,
    totalPieceAreaSqm,
    totalSheetAreaSqm,
    utilizationPct,
    wastagePct,
  };
}

function xmlEsc(v: string | number | null | undefined): string {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export interface PintAeInvoiceXmlInput {
  invoiceNumber: string;
  issueDateIso: string;
  dueDateIso: string;
  currency: string;
  sellerName: string;
  sellerTrn: string;
  sellerAddress: string;
  buyerName: string;
  buyerTrn: string;
  taxableAmountAed: number;
  vatAmountAed: number;
  totalInclVatAed: number;
  lineDescription: string;
  referenceDoc?: string;
}

/**
 * Generates a UBL 2.1 / Peppol PINT-AE-structured draft XML invoice payload
 * ready for accredited ASP submission (not a filed tax invoice until cleared by an ASP).
 */
export function buildPintAeDraftXml(inv: PintAeInvoiceXmlInput): string {
  const issueDate = inv.issueDateIso.slice(0, 10);
  const dueDate = inv.dueDateIso.slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- DRAFT Peppol PINT-AE payload generated by Qiyas — Submit via FTA-accredited ASP for statutory validity -->
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1</cbc:CustomizationID>
  <cbc:ProfileID>urn:peppol:bis:billing</cbc:ProfileID>
  <cbc:ID>${xmlEsc(inv.invoiceNumber)}</cbc:ID>
  <cbc:IssueDate>${xmlEsc(issueDate)}</cbc:IssueDate>
  <cbc:DueDate>${xmlEsc(dueDate)}</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>${xmlEsc(inv.currency)}</cbc:DocumentCurrencyCode>
  ${inv.referenceDoc ? `<cac:OrderReference><cbc:ID>${xmlEsc(inv.referenceDoc)}</cbc:ID></cac:OrderReference>` : ''}
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyName><cbc:Name>${xmlEsc(inv.sellerName)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress><cbc:StreetName>${xmlEsc(inv.sellerAddress)}</cbc:StreetName><cac:Country><cbc:IdentificationCode>AE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
      <cac:PartyTaxScheme><cbc:CompanyID>${xmlEsc(inv.sellerTrn || 'PENDING-TRN')}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyName><cbc:Name>${xmlEsc(inv.buyerName)}</cbc:Name></cac:PartyName>
      <cac:PartyTaxScheme><cbc:CompanyID>${xmlEsc(inv.buyerTrn || 'UNREGISTERED')}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${xmlEsc(inv.currency)}">${inv.vatAmountAed.toFixed(2)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${xmlEsc(inv.currency)}">${inv.taxableAmountAed.toFixed(2)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${xmlEsc(inv.currency)}">${inv.vatAmountAed.toFixed(2)}</cbc:TaxAmount>
      <cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>5.00</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${xmlEsc(inv.currency)}">${inv.taxableAmountAed.toFixed(2)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${xmlEsc(inv.currency)}">${inv.taxableAmountAed.toFixed(2)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${xmlEsc(inv.currency)}">${inv.totalInclVatAed.toFixed(2)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${xmlEsc(inv.currency)}">${inv.totalInclVatAed.toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="EA">1</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="${xmlEsc(inv.currency)}">${inv.taxableAmountAed.toFixed(2)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${xmlEsc(inv.lineDescription)}</cbc:Name>
      <cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>5.00</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="${xmlEsc(inv.currency)}">${inv.taxableAmountAed.toFixed(2)}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</Invoice>`;
}

// Zod schemas for Slice 1 commercial entities
export const materialCategorySchema = z.enum([
  'glass',
  'aluminium',
  'joinery_sheet',
  'tile_stone',
  'gypsum',
  'hardware',
  'mep',
  'paint',
  'other',
]);

export const texturePatternSchema = z.enum([
  'porcelain_matte',
  'terrazzo',
  'oak_veneer',
  'brushed_brass',
  'tempered_glass',
  'epoxy_screed',
  'gypsum_board',
  'lime_plaster',
  'aluminium_anodized',
]);
export type TexturePattern = z.infer<typeof texturePatternSchema>;

export const qualityGradeSchema = z.enum([
  'economy',
  'commercial',
  'premium',
  'luxury',
]);
export type QualityGrade = z.infer<typeof qualityGradeSchema>;

export const TEXTURE_PATTERN_LABELS: Record<TexturePattern, string> = {
  porcelain_matte: 'Porcelain tile (matte)',
  terrazzo: 'Terrazzo speckle',
  oak_veneer: 'Oak timber veneer',
  brushed_brass: 'Brushed brass PVD',
  tempered_glass: 'Tempered acoustic glass',
  epoxy_screed: 'Non-slip epoxy screed',
  gypsum_board: 'Gypsum board',
  lime_plaster: 'Warm lime plaster',
  aluminium_anodized: 'Anodized aluminium',
};

export const QUALITY_GRADE_LABELS: Record<QualityGrade, string> = {
  economy: 'Economy',
  commercial: 'Commercial grade',
  premium: 'Premium',
  luxury: 'Luxury architectural',
};

export const createRawMaterialSchema = z.object({
  sku: z.string().trim().min(2).max(48),
  name: z.string().trim().min(2).max(160),
  category: materialCategorySchema,
  brand: z.string().trim().max(120).optional().default(''),
  collectionCode: z.string().trim().max(80).optional().default(''),
  qualityGrade: qualityGradeSchema.optional().default('commercial'),
  finishType: z.string().trim().max(80).optional().default('Matte'),
  texturePattern: texturePatternSchema.optional().default('porcelain_matte'),
  warrantyYears: z.number().int().min(0).max(50).optional().default(5),
  acousticRating: z.string().trim().max(60).optional().default(''),
  leadTimeDays: z.number().int().min(0).max(365).optional().default(7),
  thicknessSpec: z.string().trim().max(80).optional().default(''),
  dimensionsMm: z.string().trim().max(80).optional().default(''),
  unit: z.enum(['sheet', 'lm', 'sqm', 'nos', 'kg', 'ltr', 'box', 'set']).default('sheet'),
  branchId: z.string().uuid().nullable().optional(),
  onHandQty: z.number().finite().min(0).default(0),
  reservedQty: z.number().finite().min(0).default(0),
  reorderThreshold: z.number().finite().min(0).default(5),
  unitCostAed: z.number().finite().min(0).default(0),
  isOffcut: z.boolean().default(false),
  parentSku: z.string().trim().max(48).optional().default(''),
  fireRating: z.string().trim().max(60).optional().default(''),
  originCountry: z.string().trim().max(60).optional().default(''),
  swatchHex: z.string().trim().max(20).optional().default('#D9DEDF'),
});

export const stockMovementSchema = z.object({
  movementType: z.enum(['receipt', 'reservation', 'issue_production', 'breakage_wastage', 'offcut_return', 'adjustment']),
  quantity: z.number().finite().positive(),
  projectId: z.string().uuid().nullable().optional(),
  reason: z.string().trim().max(300).optional().default(''),
});

export const branchTransferSchema = z.object({
  materialId: z.string().uuid(),
  fromBranchId: z.string().uuid(),
  toBranchId: z.string().uuid(),
  quantity: z.number().finite().positive(),
  projectId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(400).optional().default(''),
});

export const createVendorSchema = z.object({
  name: z.string().trim().min(2).max(160),
  tradeFocus: z.string().trim().max(120).default('General supply'),
  emirate: z.string().trim().max(40).default('dubai'),
  trn: z.string().trim().max(32).optional().default(''),
  contactEmail: z.string().trim().email().optional().or(z.literal('')).default(''),
  contactPhone: z.string().trim().max(40).optional().default(''),
  paymentTerms: z.string().trim().max(160).optional().default('30 days from GRN'),
  relationshipTier: z.enum(['preferred_tender', 'standard', 'new_unverified']).default('standard'),
  reliabilityScore: z.number().int().min(0).max(100).default(75),
});

export const createPoSchema = z.object({
  vendorId: z.string().uuid(),
  projectId: z.string().uuid().nullable().optional(),
  deliverToBranchId: z.string().uuid().nullable().optional(),
  inquiryType: z.enum(['job_in_hand', 'tendering']).default('job_in_hand'),
  costCode: z.string().trim().max(30).default('CC-0900'),
  notes: z.string().trim().max(1000).optional().default(''),
  lines: z.array(
    z.object({
      materialId: z.string().uuid().nullable().optional(),
      description: z.string().trim().min(2).max(200),
      quantity: z.number().finite().positive(),
      unit: z.string().trim().max(20).default('nos'),
      unitPriceExVatAed: z.number().finite().min(0),
    }),
  ).min(1),
});

export const receiveGrnSchema = z.object({
  deliveryNoteRef: z.string().trim().min(1).max(80),
  notes: z.string().trim().max(400).optional().default(''),
  supplierInvoiceRef: z.string().trim().max(80).optional().default(''),
});

export const createVariationSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(1500).optional().default(''),
  amountExVatAed: z.number().finite(),
  scheduleImpactDays: z.number().int().min(-30).max(365).default(0),
});

export const createIpcSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  originalContractSumExVatAed: z.number().finite().min(0),
  progressPct: z.number().finite().min(0).max(100),
  advancePaymentTotalAed: z.number().finite().min(0).default(0),
  retentionPct: z.number().finite().min(0).max(20).default(5),
  retentionReleaseAed: z.number().finite().min(0).default(0),
  contraChargesAed: z.number().finite().min(0).default(0),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const createInvoiceFromIpcSchema = z.object({
  ipcId: z.string().uuid(),
  dueDays: z.number().int().min(1).max(180).default(30),
  buyerTrn: z.string().trim().max(32).optional().default(''),
});

export const recordPaymentSchema = z.object({
  amountAed: z.number().finite().positive(),
  reference: z.string().trim().max(120).optional().default(''),
});

export const updateZoneGeometrySchema = z.object({
  widthM: z.number().finite().min(1).max(100),
  lengthM: z.number().finite().min(1).max(100),
  ceilingHeightM: z.number().finite().min(2).max(15).default(3.2),
  doorCount: z.number().int().min(0).max(20).default(1),
  windowCount: z.number().int().min(0).max(20).default(1),
  glassPartitionM: z.number().finite().min(0).max(100).default(0),
  joineryRunM: z.number().finite().min(0).max(100).default(0),
  floorSwatchHex: z.string().trim().max(20).default('#D8CFC2'),
  wallSwatchHex: z.string().trim().max(20).default('#EEF0ED'),
  floorMaterialLabel: z.string().trim().max(120).default('Large-format porcelain tile'),
  wallMaterialLabel: z.string().trim().max(120).default('Low-VOC acrylic emulsion'),
  floorTexturePattern: texturePatternSchema.optional().default('porcelain_matte'),
  wallTexturePattern: texturePatternSchema.optional().default('lime_plaster'),
});
