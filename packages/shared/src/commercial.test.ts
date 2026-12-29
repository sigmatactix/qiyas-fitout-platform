import { describe, expect, it } from 'vitest';
import {
  buildPintAeDraftXml,
  calculateIpc,
  calculateSheetNesting,
} from './commercial.js';
import {
  buildFloorPlanDxf,
  buildFloorPlanSvg,
  buildRcpSvg,
  buildRenderConstraintPrompt,
  buildSectionDrawingSvg,
  buildWallElevationSvg,
  checkRoomHabitability,
  computeRoomTakeoff,
} from './drawings.js';

describe('Commercial engines (IPC, nesting, PINT-AE)', () => {
  it('calculates cumulative Interim Payment Certificate with VO, advance recovery, retention, contra-charges, and 5% VAT', () => {
    const ipc = calculateIpc({
      originalContractSumExVatAed: 200_000,
      approvedVariationsExVatAed: 50_000,
      progressPct: 60,
      lessPreviousCertifiedAed: 50_000,
      advancePaymentTotalAed: 50_000, // 20% of revised 250,000
      retentionPct: 5,
      contraChargesAed: 2_000,
      vatRatePct: 5,
    });

    expect(ipc.revisedContractSumExVatAed).toBe(250_000);
    expect(ipc.grossCertifiedToDateAed).toBe(150_000);
    expect(ipc.currentGrossWorkDoneAed).toBe(100_000);
    expect(ipc.advanceRecoveryAed).toBe(20_000);
    expect(ipc.retentionWithheldAed).toBe(5_000);
    expect(ipc.netTaxableCertifiedAed).toBe(73_000);
    expect(ipc.vatAmountAed).toBe(3_650);
    expect(ipc.netPayableInclVatAed).toBe(76_650);
  });

  it('optimizes glass sheet nesting across normal vs rotated orientations', () => {
    const res = calculateSheetNesting({
      sheetWidthMm: 3210,
      sheetHeightMm: 2250,
      pieceWidthMm: 1100,
      pieceHeightMm: 2200,
      pieceCount: 6,
      kerfMm: 4,
    });
    expect(res.piecesPerSheet).toBe(2);
    expect(res.sheetsRequired).toBe(3);
    expect(res.utilizationPct).toBeGreaterThan(60);
    expect(res.wastagePct).toBeLessThan(40);
  });

  it('generates Peppol PINT-AE draft XML containing TRNs, tax subtotal, and customization ID', () => {
    const xml = buildPintAeDraftXml({
      invoiceNumber: 'INV-2026-0001',
      issueDateIso: '2026-12-29T10:00:00Z',
      dueDateIso: '2027-01-28T10:00:00Z',
      currency: 'AED',
      sellerName: 'Horizon Fit-Out LLC',
      sellerTrn: '100000000000003',
      sellerAddress: 'Dubai, UAE',
      buyerName: 'Client LLC',
      buyerTrn: '100000000000099',
      taxableAmountAed: 73_000,
      vatAmountAed: 3_650,
      totalInclVatAed: 76_650,
      lineDescription: 'IPC #2 Certified Fit-Out Works',
      referenceDoc: 'IPC-2026-0002',
    });
    expect(xml).toContain('urn:peppol:pint:billing-1@ae-1');
    expect(xml).toContain('100000000000003');
    expect(xml).toContain('76650.00');
  });

  it('computes room takeoff and generates scaled 2D plan, RCP, and section SVGs', () => {
    const room = {
      id: 'z-1',
      name: 'Main dining area',
      floorLabel: 'GF',
      widthM: 8,
      lengthM: 6,
      ceilingHeightM: 3.8,
      doorCount: 1,
      windowCount: 2,
      glassPartitionM: 3,
      joineryRunM: 4,
      floorSwatchHex: '#D8CFC2',
      wallSwatchHex: '#EEF0ED',
      floorMaterialLabel: 'Porcelain tile',
      wallMaterialLabel: 'Low-VOC paint',
    };
    const takeoff = computeRoomTakeoff(room);
    expect(takeoff.floorAreaSqm).toBe(48);
    expect(takeoff.perimeterLm).toBe(28);
    expect(takeoff.ergonomicsAlerts.length).toBe(0);

    const meta = {
      companyName: 'Horizon',
      projectCode: 'PRJ-2026-0001',
      projectTitle: 'Al Barsha Café',
      drawingNo: 'A-101',
      sheetTitle: 'Floor Plan',
      scaleLabel: 'NTS',
      revision: '0',
      stageStamp: 'PRELIMINARY — FOR PROPOSAL' as const,
      dateLabel: '29 Dec 2026',
    };
    expect(buildFloorPlanSvg([room], meta)).toContain('<svg');
    expect(buildRcpSvg([room], meta)).toContain('REFLECTED CEILING PLAN');
    expect(buildSectionDrawingSvg(room, meta)).toContain('SECTION A–A');
    expect(buildWallElevationSvg(room, 'north', meta)).toContain('Joinery run');
    expect(buildRenderConstraintPrompt(room, 'Al Barsha Café')).toContain('OPENING INVENTORY');

    const dxf = buildFloorPlanDxf([room], 'PRJ-2026-0001');
    expect(dxf).toContain('AC1009');
    expect(dxf).toContain('WALLS');
    expect(dxf).toContain('EOF');

    const issues = checkRoomHabitability([{ ...room, widthM: 10, lengthM: 8, doorCount: 1, ceilingHeightM: 2.5 }]);
    expect(issues.some((i) => i.code === 'EGRESS_DOORS')).toBe(true);
    expect(issues.some((i) => i.code === 'PLENUM_HEIGHT')).toBe(true);
  });
});
