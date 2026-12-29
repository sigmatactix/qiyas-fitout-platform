export type Emirate =
  | 'dubai'
  | 'abu_dhabi'
  | 'ajman'
  | 'sharjah'
  | 'ras_al_khaimah'
  | 'fujairah'
  | 'umm_al_quwain';

export const EMIRATE_LABELS: Record<Emirate, string> = {
  dubai: 'Dubai',
  abu_dhabi: 'Abu Dhabi',
  ajman: 'Ajman',
  sharjah: 'Sharjah',
  ras_al_khaimah: 'Ras Al Khaimah',
  fujairah: 'Fujairah',
  umm_al_quwain: 'Umm Al Quwain',
};

export const EMIRATE_DEFAULT_MODIFIER_PCT: Record<Emirate, number> = {
  dubai: 0,
  abu_dhabi: 5,
  ajman: -6,
  sharjah: -4,
  ras_al_khaimah: -3,
  fujairah: -2,
  umm_al_quwain: -5,
};

export type AssetClass =
  | 'office'
  | 'apartment'
  | 'villa'
  | 'retail'
  | 'fnb'
  | 'hospitality'
  | 'healthcare';

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  office: 'Commercial office',
  apartment: 'Residential apartment',
  villa: 'Villa / residence',
  retail: 'Retail unit',
  fnb: 'Restaurant / cafeteria (F&B)',
  hospitality: 'Hospitality',
  healthcare: 'Clinic / healthcare',
};

export type FinishTier = 'economy' | 'mid' | 'high_spec' | 'luxury';

export const FINISH_TIER_LABELS: Record<FinishTier, string> = {
  economy: 'Economy',
  mid: 'Mid-range',
  high_spec: 'High-spec',
  luxury: 'Luxury',
};

export type BaseBuildCondition = 'shell_and_core' | 'cat_a' | 'cat_b_refresh' | 'fitted_renovation';

export const BASE_BUILD_LABELS: Record<BaseBuildCondition, string> = {
  shell_and_core: 'Shell and core',
  cat_a: 'Category A',
  cat_b_refresh: 'Category B refresh',
  fitted_renovation: 'Existing fit-out renovation',
};

export type AuthorityJurisdiction =
  | 'dm'
  | 'dda'
  | 'trakhees'
  | 'difc'
  | 'dmcc'
  | 'dsoa'
  | 'dmt_abu_dhabi'
  | 'ajman_municipality'
  | 'sharjah_municipality'
  | 'other';

export const JURISDICTION_LABELS: Record<AuthorityJurisdiction, string> = {
  dm: 'Dubai Municipality (BPS)',
  dda: 'Dubai Development Authority (DDA)',
  trakhees: 'Trakhees (PCFC)',
  difc: 'DIFC',
  dmcc: 'DMCC (JLT)',
  dsoa: 'DSOA (Silicon Oasis)',
  dmt_abu_dhabi: 'Abu Dhabi DMT',
  ajman_municipality: 'Ajman Municipality',
  sharjah_municipality: 'Sharjah Municipality',
  other: 'Other authority',
};

export type FitOutTrade =
  | 'preliminaries'
  | 'demolition'
  | 'civil_masonry'
  | 'partitions_drywall'
  | 'ceilings'
  | 'flooring_stone'
  | 'wall_finishes_paint'
  | 'joinery_carpentry'
  | 'glass_aluminium'
  | 'metalwork'
  | 'electrical_lighting'
  | 'hvac_mechanical'
  | 'plumbing_sanitary'
  | 'fire_life_safety'
  | 'it_av_automation'
  | 'ffe_furniture'
  | 'authority_approvals';

export const TRADE_LABELS: Record<FitOutTrade, string> = {
  preliminaries: 'Preliminaries & site logistics',
  demolition: 'Demolition & strip-out',
  civil_masonry: 'Civil, blockwork & screeding',
  partitions_drywall: 'Partitions & drywall',
  ceilings: 'Ceilings',
  flooring_stone: 'Flooring, tiling & stone',
  wall_finishes_paint: 'Wall finishes & painting',
  joinery_carpentry: 'Bespoke joinery & carpentry',
  glass_aluminium: 'Glass & aluminium',
  metalwork: 'Metalwork & fabrication',
  electrical_lighting: 'Electrical & lighting',
  hvac_mechanical: 'HVAC & mechanical',
  plumbing_sanitary: 'Plumbing & sanitary',
  fire_life_safety: 'Fire fighting & alarm (DCD)',
  it_av_automation: 'IT, AV & smart automation',
  ffe_furniture: 'FF&E & loose furniture',
  authority_approvals: 'Authority approvals & NOCs',
};

export const TRADE_COST_CODES: Record<FitOutTrade, string> = {
  preliminaries: 'CC-0100',
  demolition: 'CC-0200',
  civil_masonry: 'CC-0300',
  partitions_drywall: 'CC-0400',
  ceilings: 'CC-0500',
  flooring_stone: 'CC-0600',
  wall_finishes_paint: 'CC-0700',
  joinery_carpentry: 'CC-0800',
  glass_aluminium: 'CC-0900',
  metalwork: 'CC-1000',
  electrical_lighting: 'CC-1100',
  hvac_mechanical: 'CC-1200',
  plumbing_sanitary: 'CC-1300',
  fire_life_safety: 'CC-1400',
  it_av_automation: 'CC-1500',
  ffe_furniture: 'CC-1600',
  authority_approvals: 'CC-1700',
};

export const DEFAULT_WASTAGE_PCT_BY_TRADE: Record<FitOutTrade, number> = {
  preliminaries: 0,
  demolition: 0,
  civil_masonry: 5,
  partitions_drywall: 6,
  ceilings: 7,
  flooring_stone: 5,
  wall_finishes_paint: 5,
  joinery_carpentry: 8,
  glass_aluminium: 7,
  metalwork: 5,
  electrical_lighting: 3,
  hvac_mechanical: 3,
  plumbing_sanitary: 3,
  fire_life_safety: 2,
  it_av_automation: 2,
  ffe_furniture: 0,
  authority_approvals: 0,
};

export interface CostPerSqmBand {
  lowAedPerSqm: number;
  highAedPerSqm: number;
  source: string;
}

/**
 * Sourced UAE 2025-2026 interior fit-out cost-per-sqm sanity-check bands (AED / sqm).
 * Treated strictly as configurable guardrails, never fixed pricing quotes.
 */
export const UAE_COST_PER_SQM_BENCHMARKS: Partial<
  Record<AssetClass, Partial<Record<FinishTier, CostPerSqmBand>>>
> = {
  office: {
    economy: { lowAedPerSqm: 1075, highAedPerSqm: 1600, source: 'UAE market range (2025–2026)' },
    mid: { lowAedPerSqm: 1600, highAedPerSqm: 5900, source: 'UAE market range (T&T turnkey shell & core up to AED 11,077)' },
    high_spec: { lowAedPerSqm: 4000, highAedPerSqm: 13950, source: 'UAE / Turner & Townsend high-spec' },
    luxury: { lowAedPerSqm: 8000, highAedPerSqm: 16000, source: 'UAE luxury corporate' },
  },
  apartment: {
    economy: { lowAedPerSqm: 1300, highAedPerSqm: 1940, source: 'UAE residential benchmark' },
    mid: { lowAedPerSqm: 1940, highAedPerSqm: 3000, source: 'UAE residential benchmark' },
    high_spec: { lowAedPerSqm: 3000, highAedPerSqm: 4840, source: 'UAE residential benchmark' },
    luxury: { lowAedPerSqm: 4840, highAedPerSqm: 9500, source: 'UAE penthouse / luxury' },
  },
  villa: {
    economy: { lowAedPerSqm: 1600, highAedPerSqm: 2370, source: 'UAE villa benchmark' },
    mid: { lowAedPerSqm: 2370, highAedPerSqm: 3760, source: 'UAE villa benchmark' },
    high_spec: { lowAedPerSqm: 3760, highAedPerSqm: 8500, source: 'UAE villa benchmark' },
    luxury: { lowAedPerSqm: 8500, highAedPerSqm: 15000, source: 'UAE ultra-luxury villa' },
  },
  retail: {
    economy: { lowAedPerSqm: 3760, highAedPerSqm: 6450, source: 'UAE community retail' },
    mid: { lowAedPerSqm: 6450, highAedPerSqm: 10760, source: 'UAE branded retail' },
    high_spec: { lowAedPerSqm: 10760, highAedPerSqm: 15060, source: 'UAE flagship retail' },
    luxury: { lowAedPerSqm: 15060, highAedPerSqm: 19370, source: 'UAE luxury mall boutique' },
  },
  fnb: {
    economy: { lowAedPerSqm: 2500, highAedPerSqm: 4500, source: 'UAE café / casual F&B estimate' },
    mid: { lowAedPerSqm: 4500, highAedPerSqm: 8500, source: 'UAE mid-tier restaurant estimate' },
    high_spec: { lowAedPerSqm: 8500, highAedPerSqm: 14000, source: 'UAE licensed restaurant / F&B' },
    luxury: { lowAedPerSqm: 14000, highAedPerSqm: 22000, source: 'UAE fine dining estimate' },
  },
};

export const UAE_BENCHMARK_SUMMARY = {
  grossMarginHealthyPct: { min: 15, max: 25 },
  netMarginHealthyPct: { min: 3, max: 8 },
  standardVatPct: 5,
  corporateTaxPct: 9,
  corporateTaxThresholdAed: 375_000,
  typicalAdvancePct: { min: 20, max: 30 },
  typicalRetentionPct: 5,
  typicalDlpMonths: 12,
  typicalReferralCommissionPct: { min: 3, max: 5 },
  standardQuoteTurnaroundDays: { min: 5, max: 10 },
  selectiveTenderWinRatePct: { min: 35, max: 50 },
  superRegionalMallPremiumPct: { min: 15, max: 25 },
} as const;

export const PERMIT_TRIGGER_LABELS: Record<string, string> = {
  landlord_noc: 'Landlord / developer NOC (3–10 working days)',
  authority_fitout_permit: 'Authority fit-out permit — DM / DDA / Trakhees / DIFC (3–10 working days)',
  dcd_fire_approval: 'Dubai Civil Defence & Hassantuk Stage 1/2 (3–7 working days)',
  dewa_load_approval: 'DEWA electrical load / SLD review (1–3 working days)',
  mall_night_work: 'Mall hoarding & night-shift work permit',
  structural_modification: 'Structural modification & engineering calculation review',
  food_safety_approval: 'Food safety / grease-trap & kitchen exhaust review',
};

export interface BidScoreRule {
  code: string;
  label: string;
  condition: string;
  points: number;
  rationale: string;
}

export const BID_SCORE_RULES: BidScoreRule[] = [
  { code: 'BASE', label: 'Base baseline', condition: 'Every qualified inquiry starts at 52 pts', points: 52, rationale: 'Neutral starting midpoint before size, contact, referral, and site complexity checks.' },
  { code: 'AREA_SWEET_SPOT', label: 'Target project area', condition: 'Floor area between 100 and 2,500 sqm', points: 16, rationale: 'Matches typical SMB fit-out delivery sweet spot with healthy mobilization efficiency.' },
  { code: 'AREA_OTHER', label: 'Non-zero area captured', condition: 'Area > 0 sqm (outside 100–2,500 sqm band)', points: 8, rationale: 'Partial credit for quantified scope below 100 sqm or very large tenders above 2,500 sqm.' },
  { code: 'EMAIL', label: 'Client email verified', condition: 'Decision-maker or project email recorded', points: 8, rationale: 'Supports formal proposal delivery, share-link tracking, and e-signature trail.' },
  { code: 'PHONE', label: 'Client phone captured', condition: 'Direct phone number recorded', points: 6, rationale: 'Enables fast site survey confirmation and TDRA-compliant follow-up.' },
  { code: 'REFERRAL', label: 'Referral / partner channel', condition: 'Broker, consultant, or repeat referral source listed', points: 12, rationale: 'Warm referred opportunities close at higher win rates (35%–50% selective benchmark).' },
  { code: 'MALL_PENALTY', label: 'Mall night-work complexity', condition: 'Unit located inside a shopping mall', points: -5, rationale: 'Night-shift labor premiums, hoarding deposits, and tighter landlord NOCs raise execution risk.' },
];

export interface BidScoreFactor {
  code: string;
  label: string;
  points: number;
  applied: boolean;
  reason: string;
}

export interface BidScoreBreakdown {
  score: number;
  band: 'high_priority' | 'qualified' | 'needs_discovery';
  bandLabel: string;
  minPossible: number;
  maxPossible: number;
  factors: BidScoreFactor[];
}

export function computeBidScoreBreakdown(params: {
  areaSqm: number;
  hasEmail: boolean;
  hasPhone: boolean;
  isMallUnit: boolean;
  referralSource: string;
}): BidScoreBreakdown {
  const areaSweet = params.areaSqm >= 100 && params.areaSqm <= 2500;
  const areaOther = !areaSweet && params.areaSqm > 0;
  const hasReferral = params.referralSource.trim().length > 0;

  const factors: BidScoreFactor[] = [
    { code: 'BASE', label: 'Baseline', points: 52, applied: true, reason: 'Starting inquiry score' },
    {
      code: 'AREA_SWEET_SPOT',
      label: areaSweet ? 'Target area (100–2,500 sqm)' : areaOther ? 'Area outside target band' : 'Area not entered',
      points: areaSweet ? 16 : areaOther ? 8 : 0,
      applied: areaSweet || areaOther,
      reason: areaSweet
        ? `${params.areaSqm} sqm sits inside the core fit-out sweet spot`
        : areaOther
          ? `${params.areaSqm} sqm recorded (outside 100–2,500 sqm)`
          : 'Add floor area to earn up to +16 pts',
    },
    {
      code: 'EMAIL',
      label: 'Client email',
      points: params.hasEmail ? 8 : 0,
      applied: params.hasEmail,
      reason: params.hasEmail ? 'Email present for formal proposal & share link' : 'Missing client email',
    },
    {
      code: 'PHONE',
      label: 'Client phone',
      points: params.hasPhone ? 6 : 0,
      applied: params.hasPhone,
      reason: params.hasPhone ? 'Direct phone present for survey scheduling' : 'Missing client phone',
    },
    {
      code: 'REFERRAL',
      label: 'Referral / partner source',
      points: hasReferral ? 12 : 0,
      applied: hasReferral,
      reason: hasReferral ? `Referred via: ${params.referralSource.trim()}` : 'Direct/unattributed inquiry',
    },
    {
      code: 'MALL_PENALTY',
      label: 'Mall unit restriction',
      points: params.isMallUnit ? -5 : 0,
      applied: params.isMallUnit,
      reason: params.isMallUnit ? 'Night-shift/hoarding complexity deduction applied' : 'Non-mall unit (no deduction)',
    },
  ];

  const raw = factors.reduce((sum, f) => sum + f.points, 0);
  const score = Math.max(10, Math.min(98, raw));
  const band: BidScoreBreakdown['band'] =
    score >= 80 ? 'high_priority' : score >= 60 ? 'qualified' : 'needs_discovery';
  const bandLabel =
    band === 'high_priority'
      ? 'High priority — pursue'
      : band === 'qualified'
        ? 'Qualified — standard bid'
        : 'Needs discovery — verify scope';

  return {
    score,
    band,
    bandLabel,
    minPossible: 10,
    maxPossible: 98,
    factors,
  };
}

