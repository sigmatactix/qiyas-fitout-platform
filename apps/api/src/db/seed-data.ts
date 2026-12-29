import { eq } from 'drizzle-orm';
import {
  DEFAULT_WASTAGE_PCT_BY_TRADE,
  TRADE_COST_CODES,
  type FitOutTrade,
} from '@qiyas/shared';
import { schema, type AppDb } from './index.js';
import { hashPassword } from '../services/auth.js';
import { recomputeAndPersistQuote } from '../services/quote-service.js';
import { classifySurveyItem } from '../services/laya.js';

const RATE_SEED: Array<{
  code: string;
  title: string;
  trade: FitOutTrade;
  unit: string;
  executionMode: 'in_house' | 'subcontract';
  mat: number;
  lab: number;
  sub: number;
  eq: number;
  cons: number;
  markup: number;
  spec: string;
  layman: string;
  vendor: string;
  vat?: 'standard_5' | 'exempt';
}> = [
  {
    code: 'PRE-01',
    title: 'Site hoarding, protection & debris removal',
    trade: 'preliminaries',
    unit: 'lot',
    executionMode: 'in_house',
    mat: 4500,
    lab: 3500,
    sub: 0,
    eq: 1500,
    cons: 500,
    markup: 20,
    spec: 'Fire-rated hoarding, floor protection sheets, daily housekeeping and approved waste skip disposal.',
    layman: 'Protecting existing areas, keeping the site tidy, and safe disposal of waste materials.',
    vendor: 'In-house site logistics',
  },
  {
    code: 'DEM-01',
    title: 'Soft strip-out & non-structural demolition',
    trade: 'demolition',
    unit: 'sqm',
    executionMode: 'in_house',
    mat: 0,
    lab: 65,
    sub: 0,
    eq: 20,
    cons: 10,
    markup: 22,
    spec: 'Controlled dismantling of existing partitions, ceiling tiles, and floor finishes with cart-away.',
    layman: 'Safely removing old walls, ceilings, and flooring to prepare a clean shell.',
    vendor: 'In-house civil crew',
  },
  {
    code: 'CIV-01',
    title: 'Floor levelling screed & wet-area waterproofing',
    trade: 'civil_masonry',
    unit: 'sqm',
    executionMode: 'in_house',
    mat: 58,
    lab: 32,
    sub: 0,
    eq: 8,
    cons: 6,
    markup: 24,
    spec: 'Cementitious self-levelling screed 25mm avg thickness; elastomeric membrane with 24h flood test.',
    layman: 'Levelling the floor base and waterproofing wet zones to prevent leaks.',
    vendor: 'Approved civil supplier',
  },
  {
    code: 'DRY-01',
    title: 'Acoustic gypsum drywall partition (100mm)',
    trade: 'partitions_drywall',
    unit: 'sqm',
    executionMode: 'in_house',
    mat: 95,
    lab: 55,
    sub: 0,
    eq: 5,
    cons: 12,
    markup: 25,
    spec: 'Double-layer 12.5mm moisture/fire-rated gypsum board on 70mm GI studs with 50mm rockwool insulation.',
    layman: 'Sound-insulated interior walls finished smooth and ready for paint.',
    vendor: 'Approved gypsum distributor',
  },
  {
    code: 'CLG-01',
    title: 'Suspended gypsum ceiling with shadow gap & coves',
    trade: 'ceilings',
    unit: 'sqm',
    executionMode: 'in_house',
    mat: 82,
    lab: 48,
    sub: 0,
    eq: 6,
    cons: 10,
    markup: 26,
    spec: '12.5mm gypsum board ceiling on concealed GI framing incl. recessed LED cove pockets & access hatches.',
    layman: 'Clean modern false ceiling with recessed lighting pockets and maintenance hatches.',
    vendor: 'Approved ceiling system vendor',
  },
  {
    code: 'FLR-01',
    title: 'Large-format porcelain floor tiling (1200×600mm)',
    trade: 'flooring_stone',
    unit: 'sqm',
    executionMode: 'in_house',
    mat: 165,
    lab: 68,
    sub: 0,
    eq: 12,
    cons: 22,
    markup: 25,
    spec: 'Rectified R10 matte porcelain tiles laid on polymer adhesive with color-matched epoxy grout & skirting.',
    layman: 'Durable, stain-resistant porcelain tiles with crisp grout lines and matching skirting.',
    vendor: 'UAE ceramic gallery',
  },
  {
    code: 'PNT-01',
    title: 'Low-VOC acrylic emulsion wall painting (3 coats)',
    trade: 'wall_finishes_paint',
    unit: 'sqm',
    executionMode: 'in_house',
    mat: 18,
    lab: 22,
    sub: 0,
    eq: 2,
    cons: 4,
    markup: 28,
    spec: '1 primer + 2 putty skim coats + 2 finish coats matte washable low-VOC emulsion.',
    layman: 'Smoothly prepped walls finished in durable, easy-to-clean washable paint.',
    vendor: 'Approved regional paint brand',
  },
  {
    code: 'JON-01',
    title: 'Bespoke laminated MDF service counter / joinery',
    trade: 'joinery_carpentry',
    unit: 'lm',
    executionMode: 'subcontract',
    mat: 350,
    lab: 0,
    sub: 2600,
    eq: 100,
    cons: 80,
    markup: 26,
    spec: 'Marine-grade MR-MDF carcass, HPL/veneered fascia, engineered quartz top, soft-close hardware.',
    layman: 'Custom-built counter and storage crafted to fit the space with durable stone topping.',
    vendor: 'Specialist joinery workshop',
  },
  {
    code: 'GLS-01',
    title: 'Frameless 12mm tempered acoustic glass partition',
    trade: 'glass_aluminium',
    unit: 'sqm',
    executionMode: 'subcontract',
    mat: 0,
    lab: 0,
    sub: 640,
    eq: 45,
    cons: 25,
    markup: 24,
    spec: '12mm clear low-iron tempered safety glass in powder-coated slim aluminium channels, silicone sealed.',
    layman: 'Slim, modern clear glass walls that bring in daylight while softening noise.',
    vendor: 'Regional glass & aluminium fabricator',
  },
  {
    code: 'MTL-01',
    title: 'Brushed stainless / brass architectural feature trim',
    trade: 'metalwork',
    unit: 'lm',
    executionMode: 'subcontract',
    mat: 0,
    lab: 0,
    sub: 420,
    eq: 25,
    cons: 15,
    markup: 25,
    spec: 'SS304 PVD-coated decorative profiles and framing welded, ground, and concealed-fixed.',
    layman: 'Custom metal trim and accent framing for a refined architectural finish.',
    vendor: 'Specialist metal fabricator',
  },
  {
    code: 'ELC-01',
    title: 'LED architectural lighting, small power & DB wiring',
    trade: 'electrical_lighting',
    unit: 'sqm',
    executionMode: 'subcontract',
    mat: 90,
    lab: 0,
    sub: 195,
    eq: 15,
    cons: 12,
    markup: 24,
    spec: 'DEWA-compliant wiring, linear LED fixtures (CRI90), dimmable drivers, switches, floor/wall sockets.',
    layman: 'Complete energy-efficient lighting, wall outlets, and electrical board setup.',
    vendor: 'DEWA-approved electrical contractor',
  },
  {
    code: 'HVC-01',
    title: 'Chilled-water FCU modification, ducting & diffusers',
    trade: 'hvac_mechanical',
    unit: 'sqm',
    executionMode: 'subcontract',
    mat: 0,
    lab: 0,
    sub: 340,
    eq: 20,
    cons: 15,
    markup: 22,
    spec: 'GI insulated ducting, linear slot diffusers, thermostats, testing, adjusting & balancing (TAB).',
    layman: 'Upgraded air-conditioning distribution sized for even cooling across every zone.',
    vendor: 'MEP specialist partner',
  },
  {
    code: 'PLB-01',
    title: 'Pantry / kitchen plumbing points & grease trap tie-in',
    trade: 'plumbing_sanitary',
    unit: 'nos',
    executionMode: 'subcontract',
    mat: 650,
    lab: 0,
    sub: 1800,
    eq: 100,
    cons: 120,
    markup: 24,
    spec: 'PPR hot/cold supply, uPVC drainage, angle valves, trap assembly, pressure-tested.',
    layman: 'Water supply and drainage connections ready for sinks and café equipment.',
    vendor: 'MEP specialist partner',
  },
  {
    code: 'FLS-01',
    title: 'DCD sprinkler heads, smoke detectors & exit signage',
    trade: 'fire_life_safety',
    unit: 'sqm',
    executionMode: 'subcontract',
    mat: 0,
    lab: 0,
    sub: 135,
    eq: 10,
    cons: 8,
    markup: 20,
    spec: 'Relocation/addition of UL/FM sprinklers, addressable smoke detectors, strobes & Hassantuk interface.',
    layman: 'Updated fire-safety sprinklers, alarms, and illuminated exit signs for Civil Defence sign-off.',
    vendor: 'DCD-accredited fire contractor',
  },
  {
    code: 'ITA-01',
    title: 'Structured cabling, Wi-Fi AP drops & meeting room AV',
    trade: 'it_av_automation',
    unit: 'nos',
    executionMode: 'subcontract',
    mat: 380,
    lab: 0,
    sub: 620,
    eq: 30,
    cons: 40,
    markup: 25,
    spec: 'Cat6A certified drops terminated to patch panel with fluke test report.',
    layman: 'High-speed internet, Wi-Fi, and meeting room display wiring ready for move-in.',
    vendor: 'ELV systems integrator',
  },
  {
    code: 'FFE-01',
    title: 'Loose furniture allowance — dining / lounge seating',
    trade: 'ffe_furniture',
    unit: 'set',
    executionMode: 'subcontract',
    mat: 0,
    lab: 0,
    sub: 3800,
    eq: 0,
    cons: 0,
    markup: 20,
    spec: 'Contract-grade upholstered seating and solid table set with commercial abrasion rating.',
    layman: 'Ready-to-use commercial seating and tables matched to the interior palette.',
    vendor: 'Hospitality furniture supplier',
  },
  {
    code: 'AUT-01',
    title: 'Authority submission drawings & engineering coordination',
    trade: 'authority_approvals',
    unit: 'lot',
    executionMode: 'in_house',
    mat: 0,
    lab: 6500,
    sub: 2500,
    eq: 0,
    cons: 0,
    markup: 20,
    spec: 'Arch/MEP/FLS submission package coordination for DM/DDA/Trakhees and DCD (excl. statutory fees).',
    layman: 'Preparing and coordinating technical drawings needed for government and landlord approvals.',
    vendor: 'In-house approvals team',
    vat: 'standard_5',
  },
];

export async function seedDatabaseForTenant(db: AppDb, tenantId: string): Promise<void> {
  const existingRates = await db
    .select({ id: schema.rateLibraryItems.id })
    .from(schema.rateLibraryItems)
    .where(eq(schema.rateLibraryItems.tenantId, tenantId))
    .limit(1);
  if (existingRates.length > 0) return;

  await db.insert(schema.rateLibraryItems).values(
    RATE_SEED.map((r) => ({
      tenantId,
      code: r.code,
      title: r.title,
      trade: r.trade,
      unit: r.unit,
      defaultWastagePct: DEFAULT_WASTAGE_PCT_BY_TRADE[r.trade],
      executionMode: r.executionMode,
      materialUnitCostAed: r.mat,
      laborUnitCostAed: r.lab,
      subcontractUnitCostAed: r.sub,
      equipmentUnitCostAed: r.eq,
      consumablesUnitCostAed: r.cons,
      defaultMarkupPct: r.markup,
      specSummary: r.spec,
      laymanDescription: r.layman,
      preferredVendor: r.vendor,
      vatTreatment: r.vat ?? 'standard_5',
    })),
  );
}

export async function ensureV31DemoSeed(db: AppDb): Promise<void> {
  const [tenant] = await db.select().from(schema.tenants).limit(1);
  if (!tenant) return;
  const tenantId = tenant.id;

  const existingBranches = await db
    .select({ id: schema.branches.id })
    .from(schema.branches)
    .where(eq(schema.branches.tenantId, tenantId));

  if (existingBranches.length === 0) {
    await db.insert(schema.branches).values([
      {
        tenantId,
        name: 'Dubai HQ & Estimation Office',
        kind: 'hq',
        emirate: 'dubai',
        address: 'Business Bay, Dubai',
        tradeLicenseNo: tenant.tradeLicenseNo,
        trn: tenant.trn,
        defaultMarkupModifierPct: 0,
      },
      {
        tenantId,
        name: 'Central Raw-Material Warehouse',
        kind: 'warehouse',
        emirate: 'dubai',
        address: 'Al Quoz Industrial Area, Dubai',
        defaultMarkupModifierPct: 0,
      },
      {
        tenantId,
        name: 'Ajman Fabrication & Joinery Plant',
        kind: 'fabrication_plant',
        emirate: 'ajman',
        address: 'Ajman Industrial Zone',
        defaultMarkupModifierPct: -6,
      },
    ]);
  }

  const existingChannels = await db
    .select({ id: schema.chatChannels.id })
    .from(schema.chatChannels)
    .where(eq(schema.chatChannels.tenantId, tenantId));

  if (existingChannels.length === 0) {
    const [ann] = await db
      .insert(schema.chatChannels)
      .values({
        tenantId,
        name: 'company-announcements',
        kind: 'announcement',
        isConfidential: false,
      })
      .returning();

    if (ann) {
      await db.insert(schema.chatMessages).values({
        tenantId,
        channelId: ann.id,
        senderLabel: 'Qiyas AI Agent',
        senderRole: 'ai_agent',
        isAiAgent: true,
        body: 'Welcome to your internal workspace chat. Tag **@Qiyas** in any job channel for live scope summaries, permit flags, or (with authorized roles) confidential margin checks.',
        aiMetadata: { intent: 'general_help', engine: 'fallback-rules', confidence: 1, deniedDueToRbac: false, citations: ['workspace_init'], suggestedActions: [] },
      });
    }

    const projectRows = await db
      .select()
      .from(schema.projects)
      .where(eq(schema.projects.tenantId, tenantId));

    for (const p of projectRows) {
      const [gen] = await db
        .insert(schema.chatChannels)
        .values({
          tenantId,
          projectId: p.id,
          name: `${p.code.toLowerCase()}-general`,
          kind: 'job_general',
          isConfidential: false,
        })
        .returning();
      await db.insert(schema.chatChannels).values({
        tenantId,
        projectId: p.id,
        name: `${p.code.toLowerCase()}-commercial`,
        kind: 'job_commercial',
        isConfidential: true,
      });
      if (gen) {
        await db.insert(schema.chatMessages).values({
          tenantId,
          channelId: gen.id,
          senderLabel: 'Qiyas AI Agent',
          senderRole: 'ai_agent',
          isAiAgent: true,
          body: `Dedicated channel opened for **${p.title}** (${p.code}). Share site photos, drawing updates, or ask **@Qiyas** for status, BOQ summary, or flagged permits.`,
          aiMetadata: { intent: 'project_status', engine: 'fallback-rules', confidence: 1, deniedDueToRbac: false, citations: [`project:${p.code}`], suggestedActions: [] },
        });
      }
    }
  }

  // Seed Slice 1 & 2 demo data idempotently
  const existingMats = await db.select({ id: schema.rawMaterials.id }).from(schema.rawMaterials).where(eq(schema.rawMaterials.tenantId, tenantId));
  if (existingMats.length === 0) {
    const branchList = await db.select().from(schema.branches).where(eq(schema.branches.tenantId, tenantId));
    const warehouse = branchList.find((b) => b.kind === 'warehouse') ?? branchList[0];
    const plant = branchList.find((b) => b.kind === 'fabrication_plant') ?? branchList[0];

    const mats = await db.insert(schema.rawMaterials).values([
      {
        tenantId, branchId: warehouse?.id ?? null, sku: 'GLS-12-LI-JMB', name: '12mm Low-Iron Tempered Glass (Jumbo)',
        category: 'glass', thicknessSpec: '12mm', dimensionsMm: '3210 × 2250', unit: 'sheet',
        onHandQty: 18, reservedQty: 4, reorderThreshold: 8, unitCostAed: 1650,
        fireRating: 'BS EN 12150', originCountry: 'UAE', swatchHex: '#CFE5E7',
      },
      {
        tenantId, branchId: plant?.id ?? null, sku: 'GLS-06-CLR-OFF', name: '6mm Clear Glass Offcut Remnant',
        category: 'glass', thicknessSpec: '6mm', dimensionsMm: '1150 × 2200', unit: 'sheet',
        onHandQty: 6, reservedQty: 0, reorderThreshold: 2, unitCostAed: 280, isOffcut: true, parentSku: 'GLS-06-CLR-JMB',
        originCountry: 'UAE', swatchHex: '#DFEEEF',
      },
      {
        tenantId, branchId: warehouse?.id ?? null, sku: 'ALU-6M-BLK', name: 'Slim Acoustic Aluminium Partition Channel',
        category: 'aluminium', thicknessSpec: '2.2mm wall', dimensionsMm: '6000 mm length', unit: 'lm',
        onHandQty: 140, reservedQty: 30, reorderThreshold: 50, unitCostAed: 42,
        originCountry: 'UAE', swatchHex: '#353C40',
      },
      {
        tenantId, branchId: plant?.id ?? null, sku: 'MDF-MR-18', name: 'Moisture-Resistant MR-MDF Sheet',
        category: 'joinery_sheet', thicknessSpec: '18mm', dimensionsMm: '2440 × 1220', unit: 'sheet',
        onHandQty: 4, reservedQty: 2, reorderThreshold: 12, unitCostAed: 118,
        fireRating: 'Class B', originCountry: 'Spain', swatchHex: '#C7AE88',
      },
      {
        tenantId, branchId: warehouse?.id ?? null, sku: 'FLR-PRC-1200', name: 'Large-Format Porcelain Tile R10 Matte',
        category: 'tile_stone', thicknessSpec: '10mm', dimensionsMm: '1200 × 600', unit: 'sqm',
        onHandQty: 260, reservedQty: 130, reorderThreshold: 60, unitCostAed: 165,
        originCountry: 'Italy', swatchHex: '#D8CFC2',
      },
      {
        tenantId, branchId: warehouse?.id ?? null, sku: 'GYP-FR-125', name: 'Fire & Moisture-Rated Gypsum Board',
        category: 'gypsum', thicknessSpec: '12.5mm', dimensionsMm: '2400 × 1200', unit: 'sheet',
        onHandQty: 95, reservedQty: 20, reorderThreshold: 40, unitCostAed: 46,
        fireRating: '60 min FR', originCountry: 'UAE', swatchHex: '#ECEEEB',
      },
    ]).returning();

    const vendRows = await db.insert(schema.vendors).values([
      { tenantId, name: 'Gulf Architectural Glass LLC', tradeFocus: 'Glass & glazing', emirate: 'ajman', trn: '100000000010001', contactEmail: 'quotes@gulfglass.example', paymentTerms: '30 days from GRN', relationshipTier: 'preferred_tender', reliabilityScore: 92 },
      { tenantId, name: 'Emirates Timber & Joinery Supply', tradeFocus: 'Joinery sheets & hardware', emirate: 'sharjah', trn: '100000000020002', contactEmail: 'sales@emiratestimb.example', paymentTerms: '45 days CDC', relationshipTier: 'preferred_tender', reliabilityScore: 86 },
      { tenantId, name: 'Urban Surface Ceramics LLC', tradeFocus: 'Tiles, stone & adhesives', emirate: 'dubai', trn: '100000000030003', contactEmail: 'orders@urbanceramic.example', paymentTerms: '30 days from GRN', relationshipTier: 'standard', reliabilityScore: 79 },
    ]).returning();

    const projectsList = await db.select().from(schema.projects).where(eq(schema.projects.tenantId, tenantId));
    const cafeProj = projectsList.find((p) => p.code === 'PRJ-2026-0001') ?? projectsList[0];

    // Update survey zones with realistic architectural geometry for 2D/3D/Section drawings
    if (cafeProj) {
      const zRows = await db.select().from(schema.surveyZones).where(eq(schema.surveyZones.projectId, cafeProj.id));
      for (const z of zRows) {
        if (z.name.toLowerCase().includes('dining')) {
          await db.update(schema.surveyZones).set({
            widthM: 10.5, lengthM: 8.0, ceilingHeightM: 3.8, doorCount: 2, windowCount: 3,
            glassPartitionM: 4.5, joineryRunM: 0, floorSwatchHex: '#D8CFC2', wallSwatchHex: '#F0ECE4',
            floorMaterialLabel: 'Porcelain R10 matte 1200×600', wallMaterialLabel: 'Warm limestone low-VOC paint',
          }).where(eq(schema.surveyZones.id, z.id));
        } else if (z.name.toLowerCase().includes('counter') || z.name.toLowerCase().includes('bar')) {
          await db.update(schema.surveyZones).set({
            widthM: 6.5, lengthM: 4.8, ceilingHeightM: 3.4, doorCount: 1, windowCount: 1,
            glassPartitionM: 2.0, joineryRunM: 5.5, floorSwatchHex: '#CFC5B6', wallSwatchHex: '#E8E4DC',
            floorMaterialLabel: 'Terrazzo-look porcelain', wallMaterialLabel: 'Brushed brass + acoustic plaster',
          }).where(eq(schema.surveyZones.id, z.id));
        } else {
          await db.update(schema.surveyZones).set({
            widthM: 5.0, lengthM: 4.5, ceilingHeightM: 3.2, doorCount: 1, windowCount: 0,
            glassPartitionM: 0, joineryRunM: 2.5, floorSwatchHex: '#C7CDD0', wallSwatchHex: '#F3F5F5',
            floorMaterialLabel: 'Non-slip epoxy kitchen screed', wallMaterialLabel: 'Hygienic PVC cladding',
          }).where(eq(schema.surveyZones.id, z.id));
        }
      }

      // Seed 1 PO, 1 approved VO, 1 certified IPC, 1 Peppol-ready Invoice
      const mdf = mats.find((m) => m.sku === 'MDF-MR-18');
      const [po] = await db.insert(schema.purchaseOrders).values({
        tenantId, poNumber: 'PO-2026-0001', vendorId: vendRows[1]!.id, projectId: cafeProj.id,
        deliverToBranchId: plant?.id ?? null, inquiryType: 'job_in_hand', costCode: 'CC-0800',
        status: 'issued', subtotalExVatAed: 2360, vatTotalAed: 118, grandTotalInclVatAed: 2478,
        notes: 'Replenish MR-MDF shortfall for café service counter carcass.',
      }).returning();
      await db.insert(schema.poLines).values({
        tenantId, poId: po!.id, materialId: mdf?.id ?? null, description: '18mm MR-MDF Joinery Sheets (2440×1220)',
        quantity: 20, unit: 'sheet', unitPriceExVatAed: 118, lineSubtotalExVatAed: 2360, lineVatAed: 118,
      });

      await db.insert(schema.variationOrders).values({
        tenantId, voNumber: 'VO-2026-0001', projectId: cafeProj.id,
        title: 'Add acoustic fluted glass screen at VIP seating',
        description: 'Client-requested 3.2 lm fluted laminated glass divider with brushed brass channels.',
        amountExVatAed: 18500, vatAmountAed: 925, scheduleImpactDays: 4, status: 'approved',
      });

      const [ipc] = await db.insert(schema.paymentCertificates).values({
        tenantId, ipcNumber: 'IPC-2026-0001', projectId: cafeProj.id, sequenceNo: 1,
        title: 'Interim Payment Certificate #1 — Mobilization & 1st Fix',
        status: 'certified',
        originalContractSumExVatAed: 354636.13, approvedVariationsExVatAed: 18500,
        revisedContractSumExVatAed: 373136.13, progressPct: 35,
        grossCertifiedToDateAed: 130597.65, lessPreviousCertifiedAed: 0,
        currentGrossWorkDoneAed: 130597.65, advancePaymentTotalAed: 74627.23,
        advanceRecoveryAed: 26119.53, retentionPct: 5, retentionWithheldAed: 6529.88,
        contraChargesAed: 0, netTaxableCertifiedAed: 97948.24,
        vatAmountAed: 4897.41, netPayableInclVatAed: 102845.65,
        notes: 'Certified milestone after demolition, floor screed, and ceiling framing.',
        certifiedAt: new Date(),
      }).returning();

      await db.insert(schema.invoices).values({
        tenantId, invoiceNumber: 'INV-2026-0001', projectId: cafeProj.id, ipcId: ipc!.id,
        buyerName: cafeProj.clientName, buyerTrn: '100000000099999',
        taxableAmountExVatAed: 97948.24, vatAmountAed: 4897.41, totalInclVatAed: 102845.65,
        paidAmountAed: 50000, status: 'partially_paid', einvoiceStatus: 'draft_pint_ae_ready',
        dueDate: new Date(Date.now() + 30 * 86_400_000),
      });
    }
  }

  // Idempotently enrich raw_materials with brand, quality grade, texture, warranty, acoustic & lead time specs
  const enrichmentBySku: Record<string, {
    brand: string;
    collectionCode: string;
    qualityGrade: string;
    finishType: string;
    texturePattern: string;
    warrantyYears: number;
    acousticRating: string;
    leadTimeDays: number;
  }> = {
    'GLS-12-LI-JMB': { brand: 'Guardian Glass', collectionCode: 'Clarity-12', qualityGrade: 'premium', finishType: 'Ultra-clear tempered', texturePattern: 'tempered_glass', warrantyYears: 10, acousticRating: 'STC 37 dB', leadTimeDays: 5 },
    'GLS-06-CLR-OFF': { brand: 'Emirates Glass', collectionCode: 'Clear-Offcut', qualityGrade: 'commercial', finishType: 'Clear polished edge', texturePattern: 'tempered_glass', warrantyYears: 5, acousticRating: 'STC 30 dB', leadTimeDays: 1 },
    'ALU-6M-BLK': { brand: 'Gulf Extrusions', collectionCode: 'SlimLine-45', qualityGrade: 'premium', finishType: 'Anodized matte black', texturePattern: 'aluminium_anodized', warrantyYears: 10, acousticRating: 'Acoustic EPDM seal', leadTimeDays: 3 },
    'MDF-MR-18': { brand: 'Egger', collectionCode: 'MR-H1-Eurodekor', qualityGrade: 'premium', finishType: 'Moisture-resistant raw / HPL ready', texturePattern: 'oak_veneer', warrantyYears: 5, acousticRating: 'Class B', leadTimeDays: 4 },
    'FLR-PRC-1200': { brand: 'RAK Ceramics', collectionCode: 'StoneMood-R10', qualityGrade: 'commercial', finishType: 'Rectified R10 matte', texturePattern: 'porcelain_matte', warrantyYears: 15, acousticRating: 'Heavy footfall PEI-5', leadTimeDays: 7 },
    'GYP-FR-125': { brand: 'Knauf', collectionCode: 'FireShield-D', qualityGrade: 'commercial', finishType: 'Tapered edge paint-ready', texturePattern: 'gypsum_board', warrantyYears: 10, acousticRating: 'STC 52 dB (double)', leadTimeDays: 2 },
  };
  const allMats = await db.select().from(schema.rawMaterials).where(eq(schema.rawMaterials.tenantId, tenantId));
  for (const m of allMats) {
    const spec = enrichmentBySku[m.sku];
    if (spec && !m.brand) {
      await db.update(schema.rawMaterials).set(spec).where(eq(schema.rawMaterials.id, m.id));
    }
  }
  const allZones = await db.select().from(schema.surveyZones).where(eq(schema.surveyZones.tenantId, tenantId));
  for (const z of allZones) {
    if (z.floorMaterialLabel.toLowerCase().includes('terrazzo') && z.floorTexturePattern === 'porcelain_matte') {
      await db.update(schema.surveyZones).set({ floorTexturePattern: 'terrazzo' }).where(eq(schema.surveyZones.id, z.id));
    } else if (z.floorMaterialLabel.toLowerCase().includes('epoxy') && z.floorTexturePattern === 'porcelain_matte') {
      await db.update(schema.surveyZones).set({ floorTexturePattern: 'epoxy_screed' }).where(eq(schema.surveyZones.id, z.id));
    }
  }

  // Fix acoustic rating duplicate on MDF-MR-18 & backfill accountable owners + SLA dates on existing demo rows
  const mdfRow = allMats.find((m) => m.sku === 'MDF-MR-18');
  if (mdfRow && mdfRow.acousticRating === 'Class B') {
    await db.update(schema.rawMaterials).set({ acousticRating: 'Core density 720 kg/m³' }).where(eq(schema.rawMaterials.id, mdfRow.id));
  }

  const tenantUsers = await db.select().from(schema.users).where(eq(schema.users.tenantId, tenantId));
  const estimatorUser = tenantUsers.find((u) => u.role === 'estimator') ?? tenantUsers[0];
  const ownerUser = tenantUsers.find((u) => u.role === 'owner') ?? tenantUsers[0];
  const allProjs = await db.select().from(schema.projects).where(eq(schema.projects.tenantId, tenantId));
  for (const p of allProjs) {
    if (!p.accountableUserId && estimatorUser) {
      await db.update(schema.projects).set({ accountableUserId: estimatorUser.id }).where(eq(schema.projects.id, p.id));
    }
  }

  const allQuotes = await db.select().from(schema.quotes).where(eq(schema.quotes.tenantId, tenantId));
  const existingEvents = await db.select({ id: schema.approvalEvents.id }).from(schema.approvalEvents).where(eq(schema.approvalEvents.tenantId, tenantId));
  for (const q of allQuotes) {
    if (q.status === 'pending_approval' && !q.assignedToUserId && ownerUser) {
      await db.update(schema.quotes).set({
        assignedToUserId: ownerUser.id,
        approvalDueAt: new Date(Date.now() + 24 * 3_600_000),
      }).where(eq(schema.quotes.id, q.id));
      if (existingEvents.length === 0) {
        await db.insert(schema.approvalEvents).values({
          tenantId,
          quoteId: q.id,
          projectId: q.projectId,
          eventType: 'assigned',
          actorUserId: estimatorUser?.id ?? null,
          targetUserId: ownerUser.id,
          note: 'Auto-assigned to Owner / Partner due to margin floor exception.',
        });
      }
    }
  }
}

export async function seedDatabaseIfEmpty(db: AppDb): Promise<void> {
  const existingTenants = await db.select({ id: schema.tenants.id }).from(schema.tenants).limit(1);
  if (existingTenants.length > 0) {
    await ensureV31DemoSeed(db);
    return;
  }

  const [tenant] = await db
    .insert(schema.tenants)
    .values({
      slug: 'demo-fitout-studio',
      companyName: 'Horizon Fit-Out Studio LLC',
      tradeLicenseNo: 'CN-DEMO-2026',
      trn: '100000000000003',
      defaultEmirate: 'dubai',
      currency: 'AED',
      vatRatePct: 5,
      minGrossMarginPct: 18,
      defaultOverheadPct: 6,
      defaultContingencyPct: 3,
      defaultCommissionPct: 3,
      defaultValidityDays: 30,
      defaultPaymentTerms:
        '30% advance on signing; 40% mid-progress milestone; 20% pre-handover; 5% practical completion; 5% retention (2.5% handover / 2.5% post-12-month DLP).',
      address: 'Dubai, United Arab Emirates (Demo Workspace)',
      phone: '+971 4 000 0000',
      email: 'proposals@horizon-demo.local',
    })
    .returning();

  const tenantId = tenant!.id;

  const [entity] = await db
    .insert(schema.entities)
    .values({
      tenantId,
      name: 'Horizon Interior Fit-Out Division',
      kind: 'fitout_contractor',
      emirate: 'dubai',
      trn: '100000000000003',
      isDefault: true,
    })
    .returning();

  // Role-based anonymized demo users (zero personal names)
  const [ownerUser] = await db
    .insert(schema.users)
    .values([
      {
        tenantId,
        email: 'owner@demo.local',
        fullName: 'Managing Partner (Owner)',
        role: 'owner',
        passwordHash: hashPassword('OwnerPass!2026'),
      },
      {
        tenantId,
        email: 'estimator@demo.local',
        fullName: 'Senior Estimator (QS)',
        role: 'estimator',
        passwordHash: hashPassword('EstPass!2026'),
      },
      {
        tenantId,
        email: 'engineer@demo.local',
        fullName: 'Site Engineer',
        role: 'site_engineer',
        passwordHash: hashPassword('EngPass!2026'),
      },
      {
        tenantId,
        email: 'accounts@demo.local',
        fullName: 'Accounts Controller',
        role: 'accounts_viewer',
        passwordHash: hashPassword('AccPass!2026'),
      },
    ])
    .returning();

  const createdRates = await db
    .insert(schema.rateLibraryItems)
    .values(
      RATE_SEED.map((r) => ({
        tenantId,
        code: r.code,
        title: r.title,
        trade: r.trade,
        unit: r.unit,
        defaultWastagePct: DEFAULT_WASTAGE_PCT_BY_TRADE[r.trade],
        executionMode: r.executionMode,
        materialUnitCostAed: r.mat,
        laborUnitCostAed: r.lab,
        subcontractUnitCostAed: r.sub,
        equipmentUnitCostAed: r.eq,
        consumablesUnitCostAed: r.cons,
        defaultMarkupPct: r.markup,
        specSummary: r.spec,
        laymanDescription: r.layman,
        preferredVendor: r.vendor,
        vatTreatment: r.vat ?? 'standard_5',
      })),
    )
    .returning();

  const rateByCode = new Map(createdRates.map((r) => [r.code, r]));

  // Sample Project 1: Restaurant-to-Cafeteria Fit-Out (healthy margin, ready to showcase)
  const [p1] = await db
    .insert(schema.projects)
    .values({
      tenantId,
      entityId: entity!.id,
      code: 'PRJ-2026-0001',
      title: 'Al Barsha Shell-to-Café Fit-Out',
      clientName: 'Creekside Hospitality LLC',
      clientContactName: 'Project Representative',
      clientEmail: 'projects@creekside-example.ae',
      clientPhone: '+971 50 000 0001',
      locationAddress: 'Ground Floor Retail, Al Barsha, Dubai',
      emirate: 'dubai',
      jurisdiction: 'dm',
      assetClass: 'fnb',
      finishTier: 'mid',
      baseBuild: 'shell_and_core',
      areaValue: 185,
      areaUnit: 'sqm',
      areaSqm: 185,
      isMallUnit: false,
      referralSource: 'Independent design partner',
      status: 'quoting',
      notes: 'Convert existing empty shell retail unit into modern specialty café with dining zone and open brew bar.',
      permitTriggers: [
        'landlord_noc',
        'authority_fitout_permit',
        'dcd_fire_approval',
        'dewa_load_approval',
        'food_safety_approval',
      ],
      bidScore: 84,
      createdByUserId: ownerUser!.id,
    })
    .returning();

  const [z1, z2, z3] = await db
    .insert(schema.surveyZones)
    .values([
      { tenantId, projectId: p1!.id, name: 'Main dining area', floorLabel: 'GF', ceilingHeightM: 3.8, sortOrder: 0 },
      { tenantId, projectId: p1!.id, name: 'Service counter & brew bar', floorLabel: 'GF', ceilingHeightM: 3.4, sortOrder: 1 },
      { tenantId, projectId: p1!.id, name: 'Back-of-house kitchen', floorLabel: 'GF', ceilingHeightM: 3.2, sortOrder: 2 },
    ])
    .returning();

  const p1Items = [
    { zoneId: z1!.id, title: 'Large-format porcelain flooring', desc: 'Matte porcelain tile layout across dining hall with skirting', qty: 130, unit: 'sqm', rateCode: 'FLR-01' },
    { zoneId: z1!.id, title: 'Gypsum feature ceiling with LED coves', desc: 'Suspended ceiling with warm cove pockets and access hatches', qty: 130, unit: 'sqm', rateCode: 'CLG-01' },
    { zoneId: z1!.id, title: 'Low-VOC wall paint finishes', desc: 'Warm neutral washable emulsion finish on dining walls', qty: 210, unit: 'sqm', rateCode: 'PNT-01' },
    { zoneId: z2!.id, title: 'Custom café service counter & display joinery', desc: 'Curved MR-MDF counter with quartz top and concealed shelving', qty: 6.5, unit: 'lm', rateCode: 'JON-01' },
    { zoneId: z2!.id, title: 'Brushed brass architectural accent trim', desc: 'PVD brass framing above counter and menu rail', qty: 12, unit: 'lm', rateCode: 'MTL-01' },
    { zoneId: z3!.id, title: 'Wet-area waterproofing & screed', desc: 'Floor screed and elastomeric membrane for kitchen prep area', qty: 45, unit: 'sqm', rateCode: 'CIV-01' },
    { zoneId: z3!.id, title: 'Pantry / kitchen plumbing & grease trap tie-in', desc: 'Water supply, drainage and grease trap connection points', qty: 4, unit: 'nos', rateCode: 'PLB-01' },
    { zoneId: z1!.id, title: 'Complete LED lighting & power upgrade', desc: 'Track lighting, linear LED coves, DB panel & socket circuits', qty: 185, unit: 'sqm', rateCode: 'ELC-01' },
    { zoneId: z1!.id, title: 'HVAC ducting & linear diffusers', desc: 'FCU resizing, ducting and balanced airflow across dining/kitchen', qty: 185, unit: 'sqm', rateCode: 'HVC-01' },
    { zoneId: z1!.id, title: 'DCD sprinkler & smoke detector layout', desc: 'Fire-life-safety adjustments with Hassantuk readiness', qty: 185, unit: 'sqm', rateCode: 'FLS-01' },
    { zoneId: z1!.id, title: 'Authority drawing submissions (DM + DCD + Food)', desc: 'Coordination of municipal and Civil Defence approvals', qty: 1, unit: 'lot', rateCode: 'AUT-01' },
  ];

  const [q1] = await db
    .insert(schema.quotes)
    .values({
      tenantId,
      projectId: p1!.id,
      quoteNumber: 'Q-2026-0001',
      revision: 0,
      title: 'Al Barsha Shell-to-Café Turnkey Proposal',
      status: 'draft',
      validityDays: 30,
      emirateModifierPct: 0,
      mallNightWorkPremiumPct: 0,
      overheadAllocationPct: 6,
      contingencyPct: 3,
      commissionReservePct: 3,
      preliminariesAed: 12500,
      laymanIntro:
        'This proposal turns your bare ground-floor shell into a warm, bright specialty café. Every zone includes plain-language scope descriptions, transparent pricing, and flagged UAE authority approval milestones.',
      technicalNotes:
        'Includes full MEP coordination, DCD Stage 1/2 fire-safety adjustments, and Dubai Municipality submission pack. Statutory authority fees and landlord deposits are excluded unless itemized.',
      exclusions: 'Espresso/kitchen appliances, municipal statutory fees, landlord security deposit, signage permit.',
      paymentTermsSummary:
        '30% advance; 40% mid-progress milestone; 20% pre-handover; 5% practical completion; 5% retention (2.5% handover / 2.5% post-12-month DLP).',
      createdByUserId: ownerUser!.id,
    })
    .returning();

  for (let i = 0; i < p1Items.length; i++) {
    const row = p1Items[i]!;
    const rate = rateByCode.get(row.rateCode)!;
    const cls = await classifySurveyItem(db, {
      tenantId,
      subjectId: `seed-p1-${i}`,
      title: row.title,
      description: row.desc,
      explicitTrade: rate.trade as FitOutTrade,
      assetClass: 'fnb',
    });

    const [sv] = await db
      .insert(schema.surveyItems)
      .values({
        tenantId,
        projectId: p1!.id,
        zoneId: row.zoneId,
        title: row.title,
        trade: rate.trade,
        costCode: TRADE_COST_CODES[rate.trade as FitOutTrade],
        description: row.desc,
        laymanSummary: rate.laymanDescription,
        quantity: row.qty,
        unit: row.unit,
        conditionFlag: 'new_work',
        permitTriggers: cls.permitTriggers,
        layaConfidence: cls.confidence,
        layaNeedsReview: false,
        layaEngine: cls.engine,
      })
      .returning();

    const zoneLabel = row.zoneId === z1!.id ? z1!.name : row.zoneId === z2!.id ? z2!.name : z3!.name;
    await db.insert(schema.quoteLines).values({
      tenantId,
      quoteId: q1!.id,
      rateItemId: rate.id,
      surveyItemId: sv!.id,
      zoneName: zoneLabel,
      trade: rate.trade,
      costCode: TRADE_COST_CODES[rate.trade as FitOutTrade],
      title: row.title,
      technicalSpec: rate.specSummary,
      laymanDescription: rate.laymanDescription,
      vendorRef: rate.preferredVendor,
      unit: row.unit,
      netQty: row.qty,
      wastagePct: rate.defaultWastagePct,
      executionMode: rate.executionMode,
      materialUnitCostAed: rate.materialUnitCostAed,
      laborUnitCostAed: rate.laborUnitCostAed,
      subcontractUnitCostAed: rate.subcontractUnitCostAed,
      equipmentUnitCostAed: rate.equipmentUnitCostAed,
      consumablesUnitCostAed: rate.consumablesUnitCostAed,
      markupPct: rate.defaultMarkupPct,
      vatTreatment: rate.vatTreatment,
      sortOrder: i,
    });
  }
  await recomputeAndPersistQuote(db, tenantId, q1!.id);

  // Sample Project 2: Business Bay Office (margin pushed below floor -> triggers Owner approval!)
  const [p2] = await db
    .insert(schema.projects)
    .values({
      tenantId,
      entityId: entity!.id,
      code: 'PRJ-2026-0002',
      title: 'Business Bay Executive Office Cat B',
      clientName: 'Meridian Advisory Group',
      clientContactName: 'Facilities Lead',
      clientEmail: 'facilities@meridian-example.ae',
      clientPhone: '+971 50 000 0002',
      locationAddress: 'Level 18, Business Bay, Dubai',
      emirate: 'dubai',
      jurisdiction: 'dm',
      assetClass: 'office',
      finishTier: 'high_spec',
      baseBuild: 'cat_a',
      areaValue: 340,
      areaUnit: 'sqm',
      areaSqm: 340,
      isMallUnit: false,
      referralSource: 'Direct inbound',
      status: 'quoting',
      notes: 'Acoustic glass boardrooms, reception joinery, LED lighting, and structured data cabling.',
      permitTriggers: ['landlord_noc', 'authority_fitout_permit', 'dcd_fire_approval', 'dewa_load_approval'],
      bidScore: 76,
      createdByUserId: ownerUser!.id,
    })
    .returning();

  const [pz1, pz2] = await db
    .insert(schema.surveyZones)
    .values([
      { tenantId, projectId: p2!.id, name: 'Boardrooms & glazing', floorLabel: 'L18', ceilingHeightM: 3.1, sortOrder: 0 },
      { tenantId, projectId: p2!.id, name: 'Open workspace & IT', floorLabel: 'L18', ceilingHeightM: 3.0, sortOrder: 1 },
    ])
    .returning();

  const [q2] = await db
    .insert(schema.quotes)
    .values({
      tenantId,
      projectId: p2!.id,
      quoteNumber: 'Q-2026-0002',
      revision: 0,
      title: 'Business Bay Office — Competitive Revision',
      status: 'draft',
      validityDays: 21,
      emirateModifierPct: 0,
      overheadAllocationPct: 6,
      contingencyPct: 3,
      commissionReservePct: 2,
      discountAed: 28000,
      preliminariesAed: 8000,
      laymanIntro:
        'A clean, acoustically private executive workspace featuring low-iron glass partitions and full structured IT cabling.',
      technicalNotes: 'Competitive discount applied by estimator; pending owner margin-floor sign-off.',
      exclusions: 'IT switches/servers, authority statutory fees.',
      paymentTermsSummary:
        '30% advance; 40% mid-progress; 25% handover; 5% retention post-12-month DLP.',
      createdByUserId: ownerUser!.id,
    })
    .returning();

  const p2Lines = [
    { zoneId: pz1!.id, zoneName: pz1!.name, title: 'Frameless 12mm acoustic glass partitions', qty: 95, unit: 'sqm', rateCode: 'GLS-01', override: 780 },
    { zoneId: pz1!.id, zoneName: pz1!.name, title: 'Acoustic drywall meeting room walls', qty: 110, unit: 'sqm', rateCode: 'DRY-01', override: 195 },
    { zoneId: pz2!.id, zoneName: pz2!.name, title: 'Suspended ceiling & cove lighting', qty: 340, unit: 'sqm', rateCode: 'CLG-01', override: 175 },
    { zoneId: pz2!.id, zoneName: pz2!.name, title: 'LED lighting & small power distribution', qty: 340, unit: 'sqm', rateCode: 'ELC-01', override: 375 },
    { zoneId: pz2!.id, zoneName: pz2!.name, title: 'Cat6A structured data & Wi-Fi drops', qty: 42, unit: 'nos', rateCode: 'ITA-01', override: 1200 },
  ];

  for (let i = 0; i < p2Lines.length; i++) {
    const row = p2Lines[i]!;
    const rate = rateByCode.get(row.rateCode)!;
    const [sv] = await db
      .insert(schema.surveyItems)
      .values({
        tenantId,
        projectId: p2!.id,
        zoneId: row.zoneId,
        title: row.title,
        trade: rate.trade,
        costCode: TRADE_COST_CODES[rate.trade as FitOutTrade],
        description: rate.specSummary,
        laymanSummary: rate.laymanDescription,
        quantity: row.qty,
        unit: row.unit,
        conditionFlag: 'new_work',
        permitTriggers: ['landlord_noc', 'authority_fitout_permit'],
        layaConfidence: 0.86,
        layaNeedsReview: false,
        layaEngine: 'fallback-rules',
      })
      .returning();

    await db.insert(schema.quoteLines).values({
      tenantId,
      quoteId: q2!.id,
      rateItemId: rate.id,
      surveyItemId: sv!.id,
      zoneName: row.zoneName,
      trade: rate.trade,
      costCode: TRADE_COST_CODES[rate.trade as FitOutTrade],
      title: row.title,
      technicalSpec: rate.specSummary,
      laymanDescription: rate.laymanDescription,
      vendorRef: rate.preferredVendor,
      unit: row.unit,
      netQty: row.qty,
      wastagePct: rate.defaultWastagePct,
      executionMode: rate.executionMode,
      materialUnitCostAed: rate.materialUnitCostAed,
      laborUnitCostAed: rate.laborUnitCostAed,
      subcontractUnitCostAed: rate.subcontractUnitCostAed,
      equipmentUnitCostAed: rate.equipmentUnitCostAed,
      consumablesUnitCostAed: rate.consumablesUnitCostAed,
      markupPct: rate.defaultMarkupPct,
      overrideUnitRateExVatAed: row.override,
      vatTreatment: rate.vatTreatment,
      sortOrder: i,
    });
  }

  await recomputeAndPersistQuote(db, tenantId, q2!.id);
  await ensureV31DemoSeed(db);
  const existingUserCheck = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.tenantId, tenantId));
  console.log(`[seed] Seeded demo tenant "${tenant!.companyName}" with ${existingUserCheck.length} users, ${createdRates.length} rates, 2 projects, 2 quotes.`);
}
