import {
  UAE_COST_PER_SQM_BENCHMARKS,
  type AssetClass,
  type FinishTier,
} from './benchmarks.js';

export type MeasurementUnit = 'sqm' | 'sqft' | 'lm' | 'nos' | 'lot' | 'set' | 'm3' | 'kg';
export type VatTreatment = 'standard_5' | 'zero_rated' | 'exempt';
export type ExecutionMode = 'in_house' | 'subcontract';

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function convertAreaToSqm(value: number, unit: 'sqm' | 'sqft'): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return unit === 'sqft' ? roundQty(value * 0.092903) : roundQty(value);
}

export function convertAreaFromSqm(sqm: number, targetUnit: 'sqm' | 'sqft'): number {
  if (!Number.isFinite(sqm) || sqm < 0) return 0;
  return targetUnit === 'sqft' ? roundQty(sqm / 0.092903) : roundQty(sqm);
}

export interface BoqLineCalculationInput {
  id: string;
  netQty: number;
  wastagePct: number;
  executionMode: ExecutionMode;
  materialUnitCostAed: number;
  laborUnitCostAed: number;
  subcontractUnitCostAed: number;
  equipmentUnitCostAed: number;
  consumablesUnitCostAed: number;
  markupPct: number;
  /** Optional estimator override; if null/undefined, derived from cost + wastage + effective markup. */
  overrideUnitRateExVatAed?: number | null;
  vatTreatment: VatTreatment;
}

export interface BoqLineCalculationResult {
  id: string;
  netQty: number;
  wastagePct: number;
  grossQty: number;
  unitDirectCostAed: number;
  lineDirectCostAed: number;
  effectiveMarkupPct: number;
  unitRateExVatAed: number;
  lineSubtotalExVatAed: number;
  lineVatAed: number;
  lineTotalInclVatAed: number;
  lineGrossProfitAed: number;
  lineGrossMarginPct: number;
}

export interface QuoteModifierInput {
  emirateModifierPct: number;
  mallNightWorkPremiumPct: number;
  urgencyMultiplierPct: number;
  overheadAllocationPct: number;
  contingencyPct: number;
  commissionReservePct: number;
  discountAed: number;
  preliminariesAed: number;
  minGrossMarginFloorPct: number;
  vatRatePct?: number;
  areaSqm: number;
  assetClass: AssetClass;
  finishTier: FinishTier;
}

export interface BenchmarkCheckResult {
  status: 'within_band' | 'below_band' | 'above_band' | 'no_benchmark';
  ratePerSqmAed: number;
  bandLowAed: number | null;
  bandHighAed: number | null;
  source: string | null;
  message: string;
}

export interface QuoteCalculationResult {
  lines: BoqLineCalculationResult[];
  linesSubtotalExVatAed: number;
  preliminariesAed: number;
  discountAed: number;
  taxableAmountExVatAed: number;
  vatTotalAed: number;
  grandTotalInclVatAed: number;
  totalDirectCostAed: number;
  grossProfitAed: number;
  grossMarginPct: number;
  allocatedOverheadAed: number;
  contingencyAed: number;
  commissionReserveAed: number;
  projectedNetProfitAed: number;
  projectedNetMarginPct: number;
  requiresOwnerApproval: boolean;
  approvalReason: string | null;
  benchmarkCheck: BenchmarkCheckResult;
}

export function computeUnitDirectCost(input: Pick<
  BoqLineCalculationInput,
  | 'executionMode'
  | 'materialUnitCostAed'
  | 'laborUnitCostAed'
  | 'subcontractUnitCostAed'
  | 'equipmentUnitCostAed'
  | 'consumablesUnitCostAed'
>): number {
  const mat = Math.max(0, input.materialUnitCostAed);
  const lab = Math.max(0, input.laborUnitCostAed);
  const sub = Math.max(0, input.subcontractUnitCostAed);
  const eq = Math.max(0, input.equipmentUnitCostAed);
  const cons = Math.max(0, input.consumablesUnitCostAed);

  if (input.executionMode === 'subcontract') {
    return roundMoney(sub > 0 ? sub + mat + eq + cons : mat + lab + eq + cons);
  }
  return roundMoney(mat + lab + eq + cons);
}

export function calculateBoqLine(
  input: BoqLineCalculationInput,
  combinedModifierPct: number,
  vatRatePct: number = 5,
): BoqLineCalculationResult {
  const netQty = roundQty(Math.max(0, input.netQty));
  const wastagePct = Math.max(0, Math.min(100, input.wastagePct));
  const grossQty = roundQty(netQty * (1 + wastagePct / 100));
  const unitDirectCostAed = computeUnitDirectCost(input);
  const lineDirectCostAed = roundMoney(grossQty * unitDirectCostAed);
  const effectiveMarkupPct = roundMoney(input.markupPct + combinedModifierPct);

  const wastageMultiplier = 1 + wastagePct / 100;
  const computedUnitRate = roundMoney(
    unitDirectCostAed * wastageMultiplier * (1 + effectiveMarkupPct / 100),
  );
  const hasOverride =
    typeof input.overrideUnitRateExVatAed === 'number' &&
    Number.isFinite(input.overrideUnitRateExVatAed) &&
    input.overrideUnitRateExVatAed >= 0;
  const unitRateExVatAed = hasOverride
    ? roundMoney(input.overrideUnitRateExVatAed as number)
    : Math.max(0, computedUnitRate);

  const lineSubtotalExVatAed = roundMoney(netQty * unitRateExVatAed);
  const lineVatAed =
    input.vatTreatment === 'standard_5'
      ? roundMoney(lineSubtotalExVatAed * (vatRatePct / 100))
      : 0;
  const lineTotalInclVatAed = roundMoney(lineSubtotalExVatAed + lineVatAed);
  const lineGrossProfitAed = roundMoney(lineSubtotalExVatAed - lineDirectCostAed);
  const lineGrossMarginPct =
    lineSubtotalExVatAed > 0
      ? roundMoney((lineGrossProfitAed / lineSubtotalExVatAed) * 100)
      : 0;

  return {
    id: input.id,
    netQty,
    wastagePct,
    grossQty,
    unitDirectCostAed,
    lineDirectCostAed,
    effectiveMarkupPct,
    unitRateExVatAed,
    lineSubtotalExVatAed,
    lineVatAed,
    lineTotalInclVatAed,
    lineGrossProfitAed,
    lineGrossMarginPct,
  };
}

export function evaluateCostPerSqmBenchmark(
  taxableAmountExVatAed: number,
  areaSqm: number,
  assetClass: AssetClass,
  finishTier: FinishTier,
): BenchmarkCheckResult {
  if (!Number.isFinite(areaSqm) || areaSqm <= 0) {
    return {
      status: 'no_benchmark',
      ratePerSqmAed: 0,
      bandLowAed: null,
      bandHighAed: null,
      source: null,
      message: 'Add project area (sqm) to check UAE cost-per-sqm benchmarks.',
    };
  }

  const ratePerSqmAed = roundMoney(taxableAmountExVatAed / areaSqm);
  const band = UAE_COST_PER_SQM_BENCHMARKS[assetClass]?.[finishTier];
  if (!band) {
    return {
      status: 'no_benchmark',
      ratePerSqmAed,
      bandLowAed: null,
      bandHighAed: null,
      source: null,
      message: 'No benchmark band configured for this asset class and tier.',
    };
  }

  if (ratePerSqmAed < band.lowAedPerSqm) {
    return {
      status: 'below_band',
      ratePerSqmAed,
      bandLowAed: band.lowAedPerSqm,
      bandHighAed: band.highAedPerSqm,
      source: band.source,
      message: `Below typical range (${band.lowAedPerSqm.toLocaleString('en-AE')}–${band.highAedPerSqm.toLocaleString('en-AE')} AED/sqm). Verify scope exclusions and rates.`,
    };
  }

  if (ratePerSqmAed > band.highAedPerSqm) {
    return {
      status: 'above_band',
      ratePerSqmAed,
      bandLowAed: band.lowAedPerSqm,
      bandHighAed: band.highAedPerSqm,
      source: band.source,
      message: `Above typical range (${band.lowAedPerSqm.toLocaleString('en-AE')}–${band.highAedPerSqm.toLocaleString('en-AE')} AED/sqm). Confirm specialist items or finish tier.`,
    };
  }

  return {
    status: 'within_band',
    ratePerSqmAed,
    bandLowAed: band.lowAedPerSqm,
    bandHighAed: band.highAedPerSqm,
    source: band.source,
    message: `Within typical UAE range (${band.lowAedPerSqm.toLocaleString('en-AE')}–${band.highAedPerSqm.toLocaleString('en-AE')} AED/sqm).`,
  };
}

export function calculateQuote(
  rawLines: BoqLineCalculationInput[],
  modifiers: QuoteModifierInput,
): QuoteCalculationResult {
  const vatRatePct = modifiers.vatRatePct ?? 5;
  const combinedModifierPct = roundMoney(
    modifiers.emirateModifierPct +
      modifiers.mallNightWorkPremiumPct +
      modifiers.urgencyMultiplierPct,
  );

  const lines = rawLines.map((line) => calculateBoqLine(line, combinedModifierPct, vatRatePct));
  const linesSubtotalExVatAed = roundMoney(
    lines.reduce((acc, item) => acc + item.lineSubtotalExVatAed, 0),
  );
  const rawLineVatAed = roundMoney(lines.reduce((acc, item) => acc + item.lineVatAed, 0));
  const preliminariesAed = roundMoney(Math.max(0, modifiers.preliminariesAed));
  const maxDiscount = roundMoney(linesSubtotalExVatAed + preliminariesAed);
  const discountAed = roundMoney(Math.max(0, Math.min(maxDiscount, modifiers.discountAed)));

  const taxableAmountExVatAed = roundMoney(
    Math.max(0, linesSubtotalExVatAed + preliminariesAed - discountAed),
  );

  // Proportionally adjust VAT for quote-level preliminaries and discount while preserving exempt/zero-rated lines
  const linesShareVatRatio =
    linesSubtotalExVatAed > 0 ? rawLineVatAed / linesSubtotalExVatAed : vatRatePct / 100;
  const preliminariesVatAed = roundMoney(preliminariesAed * (vatRatePct / 100));
  const discountVatReduction = roundMoney(discountAed * Math.min(linesShareVatRatio, vatRatePct / 100));
  const vatTotalAed = roundMoney(Math.max(0, rawLineVatAed + preliminariesVatAed - discountVatReduction));
  const grandTotalInclVatAed = roundMoney(taxableAmountExVatAed + vatTotalAed);

  const totalDirectCostAed = roundMoney(
    lines.reduce((acc, item) => acc + item.lineDirectCostAed, 0),
  );
  const grossProfitAed = roundMoney(taxableAmountExVatAed - totalDirectCostAed);
  const grossMarginPct =
    taxableAmountExVatAed > 0
      ? roundMoney((grossProfitAed / taxableAmountExVatAed) * 100)
      : 0;

  const allocatedOverheadAed = roundMoney(
    taxableAmountExVatAed * (Math.max(0, modifiers.overheadAllocationPct) / 100),
  );
  const contingencyAed = roundMoney(
    totalDirectCostAed * (Math.max(0, modifiers.contingencyPct) / 100),
  );
  const commissionReserveAed = roundMoney(
    taxableAmountExVatAed * (Math.max(0, modifiers.commissionReservePct) / 100),
  );
  const projectedNetProfitAed = roundMoney(
    grossProfitAed - allocatedOverheadAed - contingencyAed - commissionReserveAed,
  );
  const projectedNetMarginPct =
    taxableAmountExVatAed > 0
      ? roundMoney((projectedNetProfitAed / taxableAmountExVatAed) * 100)
      : 0;

  const requiresOwnerApproval =
    taxableAmountExVatAed > 0 && grossMarginPct < modifiers.minGrossMarginFloorPct;
  const approvalReason = requiresOwnerApproval
    ? `Gross margin ${grossMarginPct.toFixed(1)}% is below the ${modifiers.minGrossMarginFloorPct.toFixed(1)}% tenant margin floor.`
    : null;

  const benchmarkCheck = evaluateCostPerSqmBenchmark(
    taxableAmountExVatAed,
    modifiers.areaSqm,
    modifiers.assetClass,
    modifiers.finishTier,
  );

  return {
    lines,
    linesSubtotalExVatAed,
    preliminariesAed,
    discountAed,
    taxableAmountExVatAed,
    vatTotalAed,
    grandTotalInclVatAed,
    totalDirectCostAed,
    grossProfitAed,
    grossMarginPct,
    allocatedOverheadAed,
    contingencyAed,
    commissionReserveAed,
    projectedNetProfitAed,
    projectedNetMarginPct,
    requiresOwnerApproval,
    approvalReason,
    benchmarkCheck,
  };
}
