import { describe, expect, it } from 'vitest';
import {
  calculateBoqLine,
  calculateQuote,
  convertAreaToSqm,
  evaluateCostPerSqmBenchmark,
} from './calculations.js';
import { hasPermission } from './rbac.js';

describe('BOQ calculation engine', () => {
  it('computes net vs gross wastage quantity, composite unit rate, and 5% UAE VAT', () => {
    const line = calculateBoqLine(
      {
        id: 'line-1',
        netQty: 100,
        wastagePct: 7,
        executionMode: 'in_house',
        materialUnitCostAed: 80,
        laborUnitCostAed: 20,
        subcontractUnitCostAed: 0,
        equipmentUnitCostAed: 0,
        consumablesUnitCostAed: 0,
        markupPct: 25,
        vatTreatment: 'standard_5',
      },
      0,
      5,
    );

    expect(line.grossQty).toBe(107);
    expect(line.unitDirectCostAed).toBe(100);
    expect(line.lineDirectCostAed).toBe(10700);
    expect(line.unitRateExVatAed).toBe(133.75);
    expect(line.lineSubtotalExVatAed).toBe(13375);
    expect(line.lineVatAed).toBe(668.75);
    expect(line.lineTotalInclVatAed).toBe(14043.75);
    expect(line.lineGrossProfitAed).toBe(2675);
    expect(line.lineGrossMarginPct).toBe(20);
  });

  it('flags owner approval when estimator overrides unit rate below margin floor', () => {
    const result = calculateQuote(
      [
        {
          id: 'line-1',
          netQty: 50,
          wastagePct: 5,
          executionMode: 'in_house',
          materialUnitCostAed: 100,
          laborUnitCostAed: 50,
          subcontractUnitCostAed: 0,
          equipmentUnitCostAed: 0,
          consumablesUnitCostAed: 0,
          markupPct: 25,
          overrideUnitRateExVatAed: 170,
          vatTreatment: 'standard_5',
        },
      ],
      {
        emirateModifierPct: 0,
        mallNightWorkPremiumPct: 0,
        urgencyMultiplierPct: 0,
        overheadAllocationPct: 6,
        contingencyPct: 3,
        commissionReservePct: 3,
        discountAed: 0,
        preliminariesAed: 0,
        minGrossMarginFloorPct: 18,
        areaSqm: 50,
        assetClass: 'office',
        finishTier: 'mid',
      },
    );

    expect(result.totalDirectCostAed).toBe(7875);
    expect(result.taxableAmountExVatAed).toBe(8500);
    expect(result.grossProfitAed).toBe(625);
    expect(result.grossMarginPct).toBe(7.35);
    expect(result.requiresOwnerApproval).toBe(true);
    expect(result.approvalReason).toContain('18.0%');
  });

  it('handles exempt and zero-rated VAT lines cleanly', () => {
    const exempt = calculateBoqLine(
      {
        id: 'exempt-1',
        netQty: 1,
        wastagePct: 0,
        executionMode: 'subcontract',
        materialUnitCostAed: 0,
        laborUnitCostAed: 0,
        subcontractUnitCostAed: 5000,
        equipmentUnitCostAed: 0,
        consumablesUnitCostAed: 0,
        markupPct: 0,
        vatTreatment: 'exempt',
      },
      0,
      5,
    );

    expect(exempt.lineVatAed).toBe(0);
    expect(exempt.lineTotalInclVatAed).toBe(5000);
  });

  it('evaluates cost-per-sqm benchmarks and converts sqft to sqm', () => {
    expect(convertAreaToSqm(1000, 'sqft')).toBeCloseTo(92.903, 2);
    const below = evaluateCostPerSqmBenchmark(80_000, 100, 'office', 'mid');
    expect(below.status).toBe('below_band');
    const within = evaluateCostPerSqmBenchmark(250_000, 100, 'office', 'mid');
    expect(within.status).toBe('within_band');
  });

  it('keeps internal margin access restricted from site_engineer', () => {
    expect(hasPermission('owner', 'canApproveMargins')).toBe(true);
    expect(hasPermission('estimator', 'canViewInternalMargins')).toBe(true);
    expect(hasPermission('estimator', 'canApproveMargins')).toBe(false);
    expect(hasPermission('site_engineer', 'canViewInternalMargins')).toBe(false);
    expect(hasPermission('site_engineer', 'canEditSurvey')).toBe(true);
  });
});
