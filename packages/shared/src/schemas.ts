import { z } from 'zod';
import { USER_ROLES } from './rbac.js';

export const emirateSchema = z.enum([
  'dubai',
  'abu_dhabi',
  'ajman',
  'sharjah',
  'ras_al_khaimah',
  'fujairah',
  'umm_al_quwain',
]);

export const assetClassSchema = z.enum([
  'office',
  'apartment',
  'villa',
  'retail',
  'fnb',
  'hospitality',
  'healthcare',
]);

export const finishTierSchema = z.enum(['economy', 'mid', 'high_spec', 'luxury']);

export const baseBuildSchema = z.enum([
  'shell_and_core',
  'cat_a',
  'cat_b_refresh',
  'fitted_renovation',
]);

export const jurisdictionSchema = z.enum([
  'dm',
  'dda',
  'trakhees',
  'difc',
  'dmcc',
  'dsoa',
  'dmt_abu_dhabi',
  'ajman_municipality',
  'sharjah_municipality',
  'other',
]);

export const tradeSchema = z.enum([
  'preliminaries',
  'demolition',
  'civil_masonry',
  'partitions_drywall',
  'ceilings',
  'flooring_stone',
  'wall_finishes_paint',
  'joinery_carpentry',
  'glass_aluminium',
  'metalwork',
  'electrical_lighting',
  'hvac_mechanical',
  'plumbing_sanitary',
  'fire_life_safety',
  'it_av_automation',
  'ffe_furniture',
  'authority_approvals',
]);

export const unitSchema = z.enum(['sqm', 'sqft', 'lm', 'nos', 'lot', 'set', 'm3', 'kg']);
export const vatTreatmentSchema = z.enum(['standard_5', 'zero_rated', 'exempt']);
export const executionModeSchema = z.enum(['in_house', 'subcontract']);

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6).max(128),
});

export const createProjectSchema = z.object({
  title: z.string().trim().min(2).max(160),
  clientName: z.string().trim().min(2).max(160),
  clientContactName: z.string().trim().max(120).optional().default(''),
  clientEmail: z.string().trim().email().optional().or(z.literal('')).default(''),
  clientPhone: z.string().trim().max(40).optional().default(''),
  locationAddress: z.string().trim().max(240).optional().default(''),
  emirate: emirateSchema.default('dubai'),
  jurisdiction: jurisdictionSchema.default('dm'),
  assetClass: assetClassSchema.default('office'),
  finishTier: finishTierSchema.default('mid'),
  baseBuild: baseBuildSchema.default('shell_and_core'),
  areaValue: z.number().finite().min(0).max(500_000).default(0),
  areaUnit: z.enum(['sqm', 'sqft']).default('sqm'),
  isMallUnit: z.boolean().default(false),
  referralSource: z.string().trim().max(120).optional().default(''),
  accountableUserId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(2000).optional().default(''),
});

export const updateProjectSchema = createProjectSchema.partial().extend({
  status: z.enum(['survey', 'quoting', 'sent', 'won', 'lost', 'archived']).optional(),
});

export const createSurveyZoneSchema = z.object({
  name: z.string().trim().min(1).max(120),
  floorLabel: z.string().trim().max(40).optional().default(''),
  ceilingHeightM: z.number().finite().min(0).max(30).nullable().optional(),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const createSurveyItemSchema = z.object({
  zoneId: z.string().uuid(),
  title: z.string().trim().min(2).max(200),
  trade: tradeSchema.optional(),
  description: z.string().trim().max(1500).optional().default(''),
  laymanSummary: z.string().trim().max(1000).optional().default(''),
  quantity: z.number().finite().min(0).max(1_000_000).default(1),
  unit: unitSchema.default('nos'),
  conditionFlag: z.enum(['good', 'fair', 'poor', 'replace', 'new_work']).default('new_work'),
  clientRefId: z.string().trim().max(80).optional(),
});

export const createRateItemSchema = z.object({
  code: z.string().trim().min(2).max(40),
  title: z.string().trim().min(2).max(200),
  trade: tradeSchema,
  unit: unitSchema.default('sqm'),
  defaultWastagePct: z.number().finite().min(0).max(100).default(5),
  executionMode: executionModeSchema.default('in_house'),
  materialUnitCostAed: z.number().finite().min(0).max(10_000_000).default(0),
  laborUnitCostAed: z.number().finite().min(0).max(10_000_000).default(0),
  subcontractUnitCostAed: z.number().finite().min(0).max(10_000_000).default(0),
  equipmentUnitCostAed: z.number().finite().min(0).max(10_000_000).default(0),
  consumablesUnitCostAed: z.number().finite().min(0).max(10_000_000).default(0),
  defaultMarkupPct: z.number().finite().min(0).max(300).default(25),
  specSummary: z.string().trim().max(1000).optional().default(''),
  laymanDescription: z.string().trim().max(600).optional().default(''),
  preferredVendor: z.string().trim().max(120).optional().default(''),
  vatTreatment: vatTreatmentSchema.default('standard_5'),
});

export const updateRateItemSchema = createRateItemSchema.partial();

export const upsertQuoteLineSchema = z.object({
  id: z.string().uuid().optional(),
  rateItemId: z.string().uuid().nullable().optional(),
  surveyItemId: z.string().uuid().nullable().optional(),
  zoneName: z.string().trim().max(120).default('General'),
  trade: tradeSchema,
  costCode: z.string().trim().max(30).optional(),
  title: z.string().trim().min(2).max(200),
  technicalSpec: z.string().trim().max(1500).optional().default(''),
  laymanDescription: z.string().trim().max(1000).optional().default(''),
  vendorRef: z.string().trim().max(120).optional().default(''),
  unit: unitSchema.default('nos'),
  netQty: z.number().finite().min(0).max(1_000_000).default(1),
  wastagePct: z.number().finite().min(0).max(100).default(5),
  executionMode: executionModeSchema.default('in_house'),
  materialUnitCostAed: z.number().finite().min(0).max(10_000_000).default(0),
  laborUnitCostAed: z.number().finite().min(0).max(10_000_000).default(0),
  subcontractUnitCostAed: z.number().finite().min(0).max(10_000_000).default(0),
  equipmentUnitCostAed: z.number().finite().min(0).max(10_000_000).default(0),
  consumablesUnitCostAed: z.number().finite().min(0).max(10_000_000).default(0),
  markupPct: z.number().finite().min(-50).max(300).default(25),
  overrideUnitRateExVatAed: z.number().finite().min(0).max(50_000_000).nullable().optional(),
  vatTreatment: vatTreatmentSchema.default('standard_5'),
  optionTier: z.enum(['base', 'optional_upgrade', 'value_engineered']).default('base'),
  sortOrder: z.number().int().min(0).max(10000).default(0),
});

export const updateQuoteSchema = z.object({
  title: z.string().trim().min(2).max(180).optional(),
  validityDays: z.number().int().min(1).max(365).optional(),
  emirateModifierPct: z.number().finite().min(-50).max(100).optional(),
  mallNightWorkPremiumPct: z.number().finite().min(0).max(100).optional(),
  urgencyMultiplierPct: z.number().finite().min(0).max(200).optional(),
  overheadAllocationPct: z.number().finite().min(0).max(60).optional(),
  contingencyPct: z.number().finite().min(0).max(40).optional(),
  commissionReservePct: z.number().finite().min(0).max(25).optional(),
  discountAed: z.number().finite().min(0).max(50_000_000).optional(),
  preliminariesAed: z.number().finite().min(0).max(50_000_000).optional(),
  laymanIntro: z.string().trim().max(2000).optional(),
  technicalNotes: z.string().trim().max(3000).optional(),
  exclusions: z.string().trim().max(3000).optional(),
  paymentTermsSummary: z.string().trim().max(2000).optional(),
  lines: z.array(upsertQuoteLineSchema).optional(),
});

export const approvalDecisionSchema = z.object({
  decision: z.enum(['approved', 'declined']),
  comment: z.string().trim().max(1000).optional().default(''),
});

export const createShareLinkSchema = z.object({
  viewMode: z.enum(['both', 'layman', 'technical']).default('both'),
  expiresInDays: z.number().int().min(1).max(90).default(14),
});

export const clientAcknowledgeSchema = z.object({
  signerName: z.string().trim().min(2).max(120),
  signerEmail: z.string().trim().email(),
  signerCompany: z.string().trim().max(160).optional().default(''),
  consentAccepted: z.literal(true),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const updateTenantSettingsSchema = z.object({
  companyName: z.string().trim().min(2).max(160).optional(),
  tradeLicenseNo: z.string().trim().max(80).optional(),
  trn: z.string().trim().max(32).optional(),
  defaultEmirate: emirateSchema.optional(),
  minGrossMarginPct: z.number().finite().min(0).max(80).optional(),
  defaultOverheadPct: z.number().finite().min(0).max(50).optional(),
  defaultContingencyPct: z.number().finite().min(0).max(30).optional(),
  defaultCommissionPct: z.number().finite().min(0).max(20).optional(),
  defaultValidityDays: z.number().int().min(1).max(365).optional(),
  defaultPaymentTerms: z.string().trim().max(2000).optional(),
  address: z.string().trim().max(300).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().email().optional().or(z.literal('')),
});

export const layaOverrideSchema = z.object({
  overrideValue: z.string().trim().min(1).max(120),
  reason: z.string().trim().max(500).optional().default(''),
});

export const createUserSchema = z.object({
  email: z.string().trim().email(),
  fullName: z.string().trim().min(2).max(120),
  role: z.enum(USER_ROLES as unknown as [string, ...string[]]),
  accessScope: z.enum(['all_branches', 'assigned_branches', 'assigned_projects', 'client_only']).optional(),
  assignedBranchIds: z.array(z.string().uuid()).optional().default([]),
  assignedProjectIds: z.array(z.string().uuid()).optional().default([]),
  password: z.string().min(8).max(128),
});

export const updateUserAccessSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  role: z.enum(USER_ROLES as unknown as [string, ...string[]]).optional(),
  accessScope: z.enum(['all_branches', 'assigned_branches', 'assigned_projects', 'client_only']).optional(),
  assignedBranchIds: z.array(z.string().uuid()).optional(),
  assignedProjectIds: z.array(z.string().uuid()).optional(),
  isActive: z.boolean().optional(),
});

export const createBranchSchema = z.object({
  name: z.string().trim().min(2).max(140),
  kind: z.enum(['hq', 'sales_office', 'design_studio', 'warehouse', 'fabrication_plant', 'site_office']),
  emirate: emirateSchema.default('dubai'),
  address: z.string().trim().max(260).optional().default(''),
  tradeLicenseNo: z.string().trim().max(80).optional().default(''),
  trn: z.string().trim().max(32).optional().default(''),
  defaultMarkupModifierPct: z.number().finite().min(-50).max(50).default(0),
});

export const upsertConnectorSchema = z.object({
  provider: z.string().trim().min(2).max(60),
  displayName: z.string().trim().min(2).max(120).optional(),
  enabled: z.boolean().default(false),
  config: z.record(z.string(), z.string().max(1000)).default({}),
});

export const provisionWorkspaceSchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  emirate: emirateSchema.default('dubai'),
  tradeLicenseNo: z.string().trim().max(80).optional().default(''),
  trn: z.string().trim().max(32).optional().default(''),
  taxStructure: z.enum(['single_trn', 'tax_group', 'multi_entity']).default('single_trn'),
  ownerName: z.string().trim().min(2).max(120),
  ownerEmail: z.string().trim().email(),
  ownerPassword: z.string().min(8).max(128),
  seedStarterRates: z.boolean().default(true),
});

export const updateOnboardingSchema = z.object({
  completedSteps: z.array(z.string()).optional(),
  walkthroughCompleted: z.boolean().optional(),
});

export const createChatMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  replyToMessageId: z.string().uuid().nullable().optional(),
  invokeAi: z.boolean().optional().default(false),
});

export const createChatChannelSchema = z.object({
  name: z.string().trim().min(2).max(80),
  kind: z.enum(['job_general', 'job_commercial', 'branch_ops', 'announcement']).default('job_general'),
  projectId: z.string().uuid().nullable().optional(),
  branchId: z.string().uuid().nullable().optional(),
  isConfidential: z.boolean().default(false),
});

export const pairPhotoSchema = z.object({
  quoteLineId: z.string().uuid().nullable().optional(),
  surveyItemId: z.string().uuid().nullable().optional(),
  photoRole: z.enum(['existing', 'proposed', 'reference', 'concept_render']).default('existing'),
  caption: z.string().trim().max(300).optional().default(''),
  isConceptIllustrative: z.boolean().default(false),
});
