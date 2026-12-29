import {
  boolean,
  customType,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

const numericNumber = (precision: number, scale: number) =>
  customType<{ data: number; driverData: string | number }>({
    dataType() {
      return `numeric(${precision}, ${scale})`;
    },
    toDriver(value: number): string {
      return (Number.isFinite(value) ? value : 0).toFixed(scale);
    },
    fromDriver(value: string | number): number {
      const n = typeof value === 'number' ? value : Number(value);
      return Number.isFinite(n) ? n : 0;
    },
  });

const money = (name: string) => numericNumber(14, 2)(name);
const qty = (name: string) => numericNumber(14, 3)(name);
const pct = (name: string) => numericNumber(7, 3)(name);

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  companyName: text('company_name').notNull(),
  tradeLicenseNo: text('trade_license_no').notNull().default(''),
  trn: text('trn').notNull().default(''),
  defaultEmirate: text('default_emirate').notNull().default('dubai'),
  currency: text('currency').notNull().default('AED'),
  vatRatePct: pct('vat_rate_pct').notNull().default(5),
  minGrossMarginPct: pct('min_gross_margin_pct').notNull().default(18),
  defaultOverheadPct: pct('default_overhead_pct').notNull().default(6),
  defaultContingencyPct: pct('default_contingency_pct').notNull().default(3),
  defaultCommissionPct: pct('default_commission_pct').notNull().default(3),
  defaultValidityDays: integer('default_validity_days').notNull().default(30),
  defaultPaymentTerms: text('default_payment_terms').notNull().default(''),
  address: text('address').notNull().default(''),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  taxStructure: text('tax_structure').notNull().default('single_trn'),
  onboardingState: jsonb('onboarding_state')
    .$type<{ completedSteps: string[]; walkthroughCompleted: boolean }>()
    .notNull()
    .default({ completedSteps: [], walkthroughCompleted: false }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const branches = pgTable('branches', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('sales_office'),
  emirate: text('emirate').notNull().default('dubai'),
  address: text('address').notNull().default(''),
  tradeLicenseNo: text('trade_license_no').notNull().default(''),
  trn: text('trn').notNull().default(''),
  defaultMarkupModifierPct: pct('default_markup_modifier_pct').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const entities = pgTable('entities', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('fitout_contractor'),
  emirate: text('emirate').notNull().default('dubai'),
  trn: text('trn').notNull().default(''),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  role: text('role').notNull(),
  accessScope: text('access_scope').notNull().default('all_branches'),
  assignedBranchIds: jsonb('assigned_branch_ids').$type<string[]>().notNull().default([]),
  assignedProjectIds: jsonb('assigned_project_ids').$type<string[]>().notNull().default([]),
  walkthroughCompleted: boolean('walkthrough_completed').notNull().default(false),
  passwordHash: text('password_hash').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const rateLibraryItems = pgTable('rate_library_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  title: text('title').notNull(),
  trade: text('trade').notNull(),
  unit: text('unit').notNull().default('sqm'),
  defaultWastagePct: pct('default_wastage_pct').notNull().default(5),
  executionMode: text('execution_mode').notNull().default('in_house'),
  materialUnitCostAed: money('material_unit_cost_aed').notNull().default(0),
  laborUnitCostAed: money('labor_unit_cost_aed').notNull().default(0),
  subcontractUnitCostAed: money('subcontract_unit_cost_aed').notNull().default(0),
  equipmentUnitCostAed: money('equipment_unit_cost_aed').notNull().default(0),
  consumablesUnitCostAed: money('consumables_unit_cost_aed').notNull().default(0),
  defaultMarkupPct: pct('default_markup_pct').notNull().default(25),
  specSummary: text('spec_summary').notNull().default(''),
  laymanDescription: text('layman_description').notNull().default(''),
  preferredVendor: text('preferred_vendor').notNull().default(''),
  vatTreatment: text('vat_treatment').notNull().default('standard_5'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  entityId: uuid('entity_id').references(() => entities.id, { onDelete: 'set null' }),
  code: text('code').notNull(),
  title: text('title').notNull(),
  clientName: text('client_name').notNull(),
  clientContactName: text('client_contact_name').notNull().default(''),
  clientEmail: text('client_email').notNull().default(''),
  clientPhone: text('client_phone').notNull().default(''),
  locationAddress: text('location_address').notNull().default(''),
  emirate: text('emirate').notNull().default('dubai'),
  jurisdiction: text('jurisdiction').notNull().default('dm'),
  assetClass: text('asset_class').notNull().default('office'),
  finishTier: text('finish_tier').notNull().default('mid'),
  baseBuild: text('base_build').notNull().default('shell_and_core'),
  areaValue: qty('area_value').notNull().default(0),
  areaUnit: text('area_unit').notNull().default('sqm'),
  areaSqm: qty('area_sqm').notNull().default(0),
  isMallUnit: boolean('is_mall_unit').notNull().default(false),
  referralSource: text('referral_source').notNull().default(''),
  status: text('status').notNull().default('survey'),
  notes: text('notes').notNull().default(''),
  permitTriggers: jsonb('permit_triggers').$type<string[]>().notNull().default([]),
  bidScore: integer('bid_score'),
  accountableUserId: uuid('accountable_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const surveyZones = pgTable('survey_zones', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  floorLabel: text('floor_label').notNull().default(''),
  widthM: qty('width_m').notNull().default(6),
  lengthM: qty('length_m').notNull().default(5),
  ceilingHeightM: qty('ceiling_height_m'),
  doorCount: integer('door_count').notNull().default(1),
  windowCount: integer('window_count').notNull().default(1),
  glassPartitionM: qty('glass_partition_m').notNull().default(0),
  joineryRunM: qty('joinery_run_m').notNull().default(0),
  floorSwatchHex: text('floor_swatch_hex').notNull().default('#D8CFC2'),
  wallSwatchHex: text('wall_swatch_hex').notNull().default('#EEF0ED'),
  floorMaterialLabel: text('floor_material_label').notNull().default('Large-format porcelain tile'),
  wallMaterialLabel: text('wall_material_label').notNull().default('Low-VOC acrylic emulsion'),
  floorTexturePattern: text('floor_texture_pattern').notNull().default('porcelain_matte'),
  wallTexturePattern: text('wall_texture_pattern').notNull().default('lime_plaster'),
  notes: text('notes').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const surveyItems = pgTable('survey_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  zoneId: uuid('zone_id')
    .notNull()
    .references(() => surveyZones.id, { onDelete: 'cascade' }),
  clientRefId: text('client_ref_id'),
  title: text('title').notNull(),
  trade: text('trade').notNull().default('preliminaries'),
  costCode: text('cost_code').notNull().default('CC-0100'),
  description: text('description').notNull().default(''),
  laymanSummary: text('layman_summary').notNull().default(''),
  quantity: qty('quantity').notNull().default(1),
  unit: text('unit').notNull().default('nos'),
  conditionFlag: text('condition_flag').notNull().default('new_work'),
  permitTriggers: jsonb('permit_triggers').$type<string[]>().notNull().default([]),
  layaConfidence: pct('laya_confidence'),
  layaNeedsReview: boolean('laya_needs_review').notNull().default(false),
  layaEngine: text('laya_engine'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const quotes = pgTable('quotes', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  quoteNumber: text('quote_number').notNull(),
  revision: integer('revision').notNull().default(0),
  parentQuoteId: uuid('parent_quote_id'),
  title: text('title').notNull(),
  status: text('status').notNull().default('draft'),
  validityDays: integer('validity_days').notNull().default(30),
  emirateModifierPct: pct('emirate_modifier_pct').notNull().default(0),
  mallNightWorkPremiumPct: pct('mall_night_work_premium_pct').notNull().default(0),
  urgencyMultiplierPct: pct('urgency_multiplier_pct').notNull().default(0),
  overheadAllocationPct: pct('overhead_allocation_pct').notNull().default(6),
  contingencyPct: pct('contingency_pct').notNull().default(3),
  commissionReservePct: pct('commission_reserve_pct').notNull().default(3),
  discountAed: money('discount_aed').notNull().default(0),
  preliminariesAed: money('preliminaries_aed').notNull().default(0),
  subtotalExVatAed: money('subtotal_ex_vat_aed').notNull().default(0),
  taxableAmountExVatAed: money('taxable_amount_ex_vat_aed').notNull().default(0),
  vatTotalAed: money('vat_total_aed').notNull().default(0),
  grandTotalInclVatAed: money('grand_total_incl_vat_aed').notNull().default(0),
  totalDirectCostAed: money('total_direct_cost_aed').notNull().default(0),
  grossProfitAed: money('gross_profit_aed').notNull().default(0),
  grossMarginPct: pct('gross_margin_pct').notNull().default(0),
  projectedNetProfitAed: money('projected_net_profit_aed').notNull().default(0),
  projectedNetMarginPct: pct('projected_net_margin_pct').notNull().default(0),
  laymanIntro: text('layman_intro').notNull().default(''),
  technicalNotes: text('technical_notes').notNull().default(''),
  exclusions: text('exclusions').notNull().default(''),
  paymentTermsSummary: text('payment_terms_summary').notNull().default(''),
  requiresOwnerApproval: boolean('requires_owner_approval').notNull().default(false),
  approvalReason: text('approval_reason'),
  assignedToUserId: uuid('assigned_to_user_id').references(() => users.id, { onDelete: 'set null' }),
  approvalDueAt: timestamp('approval_due_at', { withTimezone: true }),
  openedByAssigneeAt: timestamp('opened_by_assignee_at', { withTimezone: true }),
  lastRemindedAt: timestamp('last_reminded_at', { withTimezone: true }),
  reminderCount: integer('reminder_count').notNull().default(0),
  approvedByUserId: uuid('approved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  approvalComment: text('approval_comment'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const quoteLines = pgTable('quote_lines', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  quoteId: uuid('quote_id')
    .notNull()
    .references(() => quotes.id, { onDelete: 'cascade' }),
  rateItemId: uuid('rate_item_id').references(() => rateLibraryItems.id, { onDelete: 'set null' }),
  surveyItemId: uuid('survey_item_id').references(() => surveyItems.id, { onDelete: 'set null' }),
  zoneName: text('zone_name').notNull().default('General'),
  trade: text('trade').notNull(),
  costCode: text('cost_code').notNull().default('CC-0100'),
  title: text('title').notNull(),
  technicalSpec: text('technical_spec').notNull().default(''),
  laymanDescription: text('layman_description').notNull().default(''),
  vendorRef: text('vendor_ref').notNull().default(''),
  unit: text('unit').notNull().default('nos'),
  netQty: qty('net_qty').notNull().default(1),
  wastagePct: pct('wastage_pct').notNull().default(5),
  grossQty: qty('gross_qty').notNull().default(1),
  executionMode: text('execution_mode').notNull().default('in_house'),
  materialUnitCostAed: money('material_unit_cost_aed').notNull().default(0),
  laborUnitCostAed: money('labor_unit_cost_aed').notNull().default(0),
  subcontractUnitCostAed: money('subcontract_unit_cost_aed').notNull().default(0),
  equipmentUnitCostAed: money('equipment_unit_cost_aed').notNull().default(0),
  consumablesUnitCostAed: money('consumables_unit_cost_aed').notNull().default(0),
  markupPct: pct('markup_pct').notNull().default(25),
  overrideUnitRateExVatAed: money('override_unit_rate_ex_vat_aed'),
  unitDirectCostAed: money('unit_direct_cost_aed').notNull().default(0),
  unitRateExVatAed: money('unit_rate_ex_vat_aed').notNull().default(0),
  lineDirectCostAed: money('line_direct_cost_aed').notNull().default(0),
  lineSubtotalExVatAed: money('line_subtotal_ex_vat_aed').notNull().default(0),
  lineVatAed: money('line_vat_aed').notNull().default(0),
  lineTotalInclVatAed: money('line_total_incl_vat_aed').notNull().default(0),
  lineGrossProfitAed: money('line_gross_profit_aed').notNull().default(0),
  lineGrossMarginPct: pct('line_gross_margin_pct').notNull().default(0),
  vatTreatment: text('vat_treatment').notNull().default('standard_5'),
  optionTier: text('option_tier').notNull().default('base'),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const mediaAssets = pgTable('media_assets', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  surveyItemId: uuid('survey_item_id').references(() => surveyItems.id, { onDelete: 'set null' }),
  quoteLineId: uuid('quote_line_id').references(() => quoteLines.id, { onDelete: 'set null' }),
  storageKey: text('storage_key').notNull(),
  originalFilename: text('original_filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  photoRole: text('photo_role').notNull().default('existing'),
  caption: text('caption').notNull().default(''),
  isConceptIllustrative: boolean('is_concept_illustrative').notNull().default(false),
  uploadedByUserId: uuid('uploaded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const shareLinks = pgTable('share_links', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  quoteId: uuid('quote_id')
    .notNull()
    .references(() => quotes.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  viewMode: text('view_mode').notNull().default('both'),
  documentHash: text('document_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  signerName: text('signer_name'),
  signerEmail: text('signer_email'),
  signerCompany: text('signer_company'),
  signerIpHash: text('signer_ip_hash'),
  signerNotes: text('signer_notes'),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const layaDecisionLogs = pgTable('laya_decision_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  module: text('module').notNull(),
  subjectType: text('subject_type').notNull(),
  subjectId: text('subject_id').notNull(),
  engine: text('engine').notNull(),
  modelVersion: text('model_version').notNull(),
  questionType: text('question_type').notNull(),
  questionId: text('question_id').notNull(),
  inputPreview: text('input_preview').notNull(),
  chosenValue: text('chosen_value').notNull(),
  confidence: pct('confidence').notNull(),
  abstained: boolean('abstained').notNull().default(false),
  probabilities: jsonb('probabilities').$type<Record<string, number>>().notNull().default({}),
  latencyMs: integer('latency_ms').notNull().default(0),
  humanOverrideValue: text('human_override_value'),
  humanOverrideReason: text('human_override_reason'),
  overriddenByUserId: uuid('overridden_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  overriddenAt: timestamp('overridden_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const connectorConfigs = pgTable('connector_configs', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  displayName: text('display_name').notNull(),
  status: text('status').notNull().default('configured'),
  enabled: boolean('enabled').notNull().default(false),
  configPublic: jsonb('config_public').$type<Record<string, string>>().notNull().default({}),
  secretEncrypted: text('secret_encrypted'),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  lastStatusMessage: text('last_status_message').notNull().default(''),
  updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const connectorSyncLogs = pgTable('connector_sync_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id')
    .notNull()
    .references(() => connectorConfigs.id, { onDelete: 'cascade' }),
  direction: text('direction').notNull().default('check'),
  status: text('status').notNull(),
  itemsProcessed: integer('items_processed').notNull().default(0),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const chatChannels = pgTable('chat_channels', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('job_general'),
  isConfidential: boolean('is_confidential').notNull().default(false),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const chatMessages = pgTable('chat_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  channelId: uuid('channel_id')
    .notNull()
    .references(() => chatChannels.id, { onDelete: 'cascade' }),
  senderUserId: uuid('sender_user_id').references(() => users.id, { onDelete: 'set null' }),
  senderLabel: text('sender_label').notNull(),
  senderRole: text('sender_role').notNull(),
  isAiAgent: boolean('is_ai_agent').notNull().default(false),
  body: text('body').notNull(),
  replyToMessageId: uuid('reply_to_message_id'),
  aiMetadata: jsonb('ai_metadata').$type<Record<string, unknown> | null>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const rawMaterials = pgTable('raw_materials', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
  sku: text('sku').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  brand: text('brand').notNull().default(''),
  collectionCode: text('collection_code').notNull().default(''),
  qualityGrade: text('quality_grade').notNull().default('commercial'),
  finishType: text('finish_type').notNull().default('Matte'),
  texturePattern: text('texture_pattern').notNull().default('porcelain_matte'),
  warrantyYears: integer('warranty_years').notNull().default(5),
  acousticRating: text('acoustic_rating').notNull().default(''),
  leadTimeDays: integer('lead_time_days').notNull().default(7),
  thicknessSpec: text('thickness_spec').notNull().default(''),
  dimensionsMm: text('dimensions_mm').notNull().default(''),
  unit: text('unit').notNull().default('sheet'),
  onHandQty: qty('on_hand_qty').notNull().default(0),
  reservedQty: qty('reserved_qty').notNull().default(0),
  reorderThreshold: qty('reorder_threshold').notNull().default(5),
  unitCostAed: money('unit_cost_aed').notNull().default(0),
  isOffcut: boolean('is_offcut').notNull().default(false),
  parentSku: text('parent_sku').notNull().default(''),
  fireRating: text('fire_rating').notNull().default(''),
  originCountry: text('origin_country').notNull().default(''),
  swatchHex: text('swatch_hex').notNull().default('#D9DEDF'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const stockMovements = pgTable('stock_movements', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  materialId: uuid('material_id').notNull().references(() => rawMaterials.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  movementType: text('movement_type').notNull(),
  quantity: qty('quantity').notNull(),
  reason: text('reason').notNull().default(''),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const branchTransfers = pgTable('branch_transfers', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  transferNumber: text('transfer_number').notNull(),
  materialId: uuid('material_id').notNull().references(() => rawMaterials.id, { onDelete: 'cascade' }),
  fromBranchId: uuid('from_branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
  toBranchId: uuid('to_branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  quantity: qty('quantity').notNull(),
  requiresInterCompanyInvoice: boolean('requires_inter_company_invoice').notNull().default(false),
  notes: text('notes').notNull().default(''),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const vendors = pgTable('vendors', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  tradeFocus: text('trade_focus').notNull().default('General supply'),
  emirate: text('emirate').notNull().default('dubai'),
  trn: text('trn').notNull().default(''),
  contactEmail: text('contact_email').notNull().default(''),
  contactPhone: text('contact_phone').notNull().default(''),
  paymentTerms: text('payment_terms').notNull().default('30 days from GRN'),
  relationshipTier: text('relationship_tier').notNull().default('standard'),
  reliabilityScore: integer('reliability_score').notNull().default(75),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const purchaseOrders = pgTable('purchase_orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  poNumber: text('po_number').notNull(),
  vendorId: uuid('vendor_id').notNull().references(() => vendors.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  deliverToBranchId: uuid('deliver_to_branch_id').references(() => branches.id, { onDelete: 'set null' }),
  inquiryType: text('inquiry_type').notNull().default('job_in_hand'),
  costCode: text('cost_code').notNull().default('CC-0900'),
  status: text('status').notNull().default('draft'),
  subtotalExVatAed: money('subtotal_ex_vat_aed').notNull().default(0),
  vatTotalAed: money('vat_total_aed').notNull().default(0),
  grandTotalInclVatAed: money('grand_total_incl_vat_aed').notNull().default(0),
  notes: text('notes').notNull().default(''),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const poLines = pgTable('po_lines', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  poId: uuid('po_id').notNull().references(() => purchaseOrders.id, { onDelete: 'cascade' }),
  materialId: uuid('material_id').references(() => rawMaterials.id, { onDelete: 'set null' }),
  description: text('description').notNull(),
  quantity: qty('quantity').notNull(),
  unit: text('unit').notNull().default('nos'),
  unitPriceExVatAed: money('unit_price_ex_vat_aed').notNull(),
  lineSubtotalExVatAed: money('line_subtotal_ex_vat_aed').notNull(),
  lineVatAed: money('line_vat_aed').notNull(),
});

export const goodsReceipts = pgTable('goods_receipts', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  grnNumber: text('grn_number').notNull(),
  poId: uuid('po_id').notNull().references(() => purchaseOrders.id, { onDelete: 'cascade' }),
  deliveryNoteRef: text('delivery_note_ref').notNull(),
  supplierInvoiceRef: text('supplier_invoice_ref').notNull().default(''),
  matchStatus: text('match_status').notNull().default('grn_recorded'),
  notes: text('notes').notNull().default(''),
  receivedByUserId: uuid('received_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const variationOrders = pgTable('variation_orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  voNumber: text('vo_number').notNull(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  amountExVatAed: money('amount_ex_vat_aed').notNull(),
  vatAmountAed: money('vat_amount_aed').notNull(),
  scheduleImpactDays: integer('schedule_impact_days').notNull().default(0),
  status: text('status').notNull().default('pending_client'),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const paymentCertificates = pgTable('payment_certificates', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  ipcNumber: text('ipc_number').notNull(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  sequenceNo: integer('sequence_no').notNull().default(1),
  title: text('title').notNull(),
  status: text('status').notNull().default('draft'),
  originalContractSumExVatAed: money('original_contract_sum_ex_vat_aed').notNull(),
  approvedVariationsExVatAed: money('approved_variations_ex_vat_aed').notNull().default(0),
  revisedContractSumExVatAed: money('revised_contract_sum_ex_vat_aed').notNull(),
  progressPct: pct('progress_pct').notNull(),
  grossCertifiedToDateAed: money('gross_certified_to_date_aed').notNull(),
  lessPreviousCertifiedAed: money('less_previous_certified_aed').notNull().default(0),
  currentGrossWorkDoneAed: money('current_gross_work_done_aed').notNull(),
  advancePaymentTotalAed: money('advance_payment_total_aed').notNull().default(0),
  advanceRecoveryAed: money('advance_recovery_aed').notNull().default(0),
  retentionPct: pct('retention_pct').notNull().default(5),
  retentionWithheldAed: money('retention_withheld_aed').notNull().default(0),
  contraChargesAed: money('contra_charges_aed').notNull().default(0),
  netTaxableCertifiedAed: money('net_taxable_certified_aed').notNull(),
  vatAmountAed: money('vat_amount_aed').notNull(),
  netPayableInclVatAed: money('net_payable_incl_vat_aed').notNull(),
  notes: text('notes').notNull().default(''),
  certifiedAt: timestamp('certified_at', { withTimezone: true }),
  certifiedByUserId: uuid('certified_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const invoices = pgTable('invoices', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  invoiceNumber: text('invoice_number').notNull(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  ipcId: uuid('ipc_id').references(() => paymentCertificates.id, { onDelete: 'set null' }),
  buyerName: text('buyer_name').notNull(),
  buyerTrn: text('buyer_trn').notNull().default(''),
  taxableAmountExVatAed: money('taxable_amount_ex_vat_aed').notNull(),
  vatAmountAed: money('vat_amount_aed').notNull(),
  totalInclVatAed: money('total_incl_vat_aed').notNull(),
  paidAmountAed: money('paid_amount_aed').notNull().default(0),
  status: text('status').notNull().default('issued'),
  einvoiceStatus: text('einvoice_status').notNull().default('draft_pint_ae_ready'),
  dueDate: timestamp('due_date', { withTimezone: true }).notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
});

export const approvalEvents = pgTable('approval_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  quoteId: uuid('quote_id').notNull().references(() => quotes.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  eventType: text('event_type').notNull(),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  targetUserId: uuid('target_user_id').references(() => users.id, { onDelete: 'set null' }),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const photoUploadLinks = pgTable('photo_upload_links', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  uploadsCount: integer('uploads_count').notNull().default(0),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  ipHash: text('ip_hash'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
