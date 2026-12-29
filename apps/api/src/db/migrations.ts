export const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  company_name text NOT NULL,
  trade_license_no text NOT NULL DEFAULT '',
  trn text NOT NULL DEFAULT '',
  default_emirate text NOT NULL DEFAULT 'dubai',
  currency text NOT NULL DEFAULT 'AED',
  vat_rate_pct numeric(7,3) NOT NULL DEFAULT 5.000,
  min_gross_margin_pct numeric(7,3) NOT NULL DEFAULT 18.000,
  default_overhead_pct numeric(7,3) NOT NULL DEFAULT 6.000,
  default_contingency_pct numeric(7,3) NOT NULL DEFAULT 3.000,
  default_commission_pct numeric(7,3) NOT NULL DEFAULT 3.000,
  default_validity_days integer NOT NULL DEFAULT 30,
  default_payment_terms text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'fitout_contractor',
  emirate text NOT NULL DEFAULT 'dubai',
  trn text NOT NULL DEFAULT '',
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  role text NOT NULL,
  password_hash text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rate_library_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code text NOT NULL,
  title text NOT NULL,
  trade text NOT NULL,
  unit text NOT NULL DEFAULT 'sqm',
  default_wastage_pct numeric(7,3) NOT NULL DEFAULT 5.000,
  execution_mode text NOT NULL DEFAULT 'in_house',
  material_unit_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  labor_unit_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  subcontract_unit_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  equipment_unit_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  consumables_unit_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  default_markup_pct numeric(7,3) NOT NULL DEFAULT 25.000,
  spec_summary text NOT NULL DEFAULT '',
  layman_description text NOT NULL DEFAULT '',
  preferred_vendor text NOT NULL DEFAULT '',
  vat_treatment text NOT NULL DEFAULT 'standard_5',
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_id uuid REFERENCES entities(id) ON DELETE SET NULL,
  code text NOT NULL,
  title text NOT NULL,
  client_name text NOT NULL,
  client_contact_name text NOT NULL DEFAULT '',
  client_email text NOT NULL DEFAULT '',
  client_phone text NOT NULL DEFAULT '',
  location_address text NOT NULL DEFAULT '',
  emirate text NOT NULL DEFAULT 'dubai',
  jurisdiction text NOT NULL DEFAULT 'dm',
  asset_class text NOT NULL DEFAULT 'office',
  finish_tier text NOT NULL DEFAULT 'mid',
  base_build text NOT NULL DEFAULT 'shell_and_core',
  area_value numeric(14,3) NOT NULL DEFAULT 0.000,
  area_unit text NOT NULL DEFAULT 'sqm',
  area_sqm numeric(14,3) NOT NULL DEFAULT 0.000,
  is_mall_unit boolean NOT NULL DEFAULT false,
  referral_source text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'survey',
  notes text NOT NULL DEFAULT '',
  permit_triggers jsonb NOT NULL DEFAULT '[]'::jsonb,
  bid_score integer,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS survey_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  floor_label text NOT NULL DEFAULT '',
  ceiling_height_m numeric(14,3),
  notes text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS survey_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  zone_id uuid NOT NULL REFERENCES survey_zones(id) ON DELETE CASCADE,
  client_ref_id text,
  title text NOT NULL,
  trade text NOT NULL DEFAULT 'preliminaries',
  cost_code text NOT NULL DEFAULT 'CC-0100',
  description text NOT NULL DEFAULT '',
  layman_summary text NOT NULL DEFAULT '',
  quantity numeric(14,3) NOT NULL DEFAULT 1.000,
  unit text NOT NULL DEFAULT 'nos',
  condition_flag text NOT NULL DEFAULT 'new_work',
  permit_triggers jsonb NOT NULL DEFAULT '[]'::jsonb,
  laya_confidence numeric(7,3),
  laya_needs_review boolean NOT NULL DEFAULT false,
  laya_engine text,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  quote_number text NOT NULL,
  revision integer NOT NULL DEFAULT 0,
  parent_quote_id uuid,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  validity_days integer NOT NULL DEFAULT 30,
  emirate_modifier_pct numeric(7,3) NOT NULL DEFAULT 0.000,
  mall_night_work_premium_pct numeric(7,3) NOT NULL DEFAULT 0.000,
  urgency_multiplier_pct numeric(7,3) NOT NULL DEFAULT 0.000,
  overhead_allocation_pct numeric(7,3) NOT NULL DEFAULT 6.000,
  contingency_pct numeric(7,3) NOT NULL DEFAULT 3.000,
  commission_reserve_pct numeric(7,3) NOT NULL DEFAULT 3.000,
  discount_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  preliminaries_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  subtotal_ex_vat_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  taxable_amount_ex_vat_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  vat_total_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  grand_total_incl_vat_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  total_direct_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  gross_profit_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  gross_margin_pct numeric(7,3) NOT NULL DEFAULT 0.000,
  projected_net_profit_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  projected_net_margin_pct numeric(7,3) NOT NULL DEFAULT 0.000,
  layman_intro text NOT NULL DEFAULT '',
  technical_notes text NOT NULL DEFAULT '',
  exclusions text NOT NULL DEFAULT '',
  payment_terms_summary text NOT NULL DEFAULT '',
  requires_owner_approval boolean NOT NULL DEFAULT false,
  approval_reason text,
  approved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  approval_comment text,
  sent_at timestamptz,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS quote_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  quote_id uuid NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  rate_item_id uuid REFERENCES rate_library_items(id) ON DELETE SET NULL,
  survey_item_id uuid REFERENCES survey_items(id) ON DELETE SET NULL,
  zone_name text NOT NULL DEFAULT 'General',
  trade text NOT NULL,
  cost_code text NOT NULL DEFAULT 'CC-0100',
  title text NOT NULL,
  technical_spec text NOT NULL DEFAULT '',
  layman_description text NOT NULL DEFAULT '',
  vendor_ref text NOT NULL DEFAULT '',
  unit text NOT NULL DEFAULT 'nos',
  net_qty numeric(14,3) NOT NULL DEFAULT 1.000,
  wastage_pct numeric(7,3) NOT NULL DEFAULT 5.000,
  gross_qty numeric(14,3) NOT NULL DEFAULT 1.000,
  execution_mode text NOT NULL DEFAULT 'in_house',
  material_unit_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  labor_unit_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  subcontract_unit_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  equipment_unit_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  consumables_unit_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  markup_pct numeric(7,3) NOT NULL DEFAULT 25.000,
  override_unit_rate_ex_vat_aed numeric(14,2),
  unit_direct_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  unit_rate_ex_vat_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  line_direct_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  line_subtotal_ex_vat_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  line_vat_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  line_total_incl_vat_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  line_gross_profit_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  line_gross_margin_pct numeric(7,3) NOT NULL DEFAULT 0.000,
  vat_treatment text NOT NULL DEFAULT 'standard_5',
  option_tier text NOT NULL DEFAULT 'base',
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  survey_item_id uuid REFERENCES survey_items(id) ON DELETE SET NULL,
  quote_line_id uuid REFERENCES quote_lines(id) ON DELETE SET NULL,
  storage_key text NOT NULL,
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  sha256 text NOT NULL,
  photo_role text NOT NULL DEFAULT 'existing',
  caption text NOT NULL DEFAULT '',
  is_concept_illustrative boolean NOT NULL DEFAULT false,
  uploaded_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  quote_id uuid NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  view_mode text NOT NULL DEFAULT 'both',
  document_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  acknowledged_at timestamptz,
  signer_name text,
  signer_email text,
  signer_company text,
  signer_ip_hash text,
  signer_notes text,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS laya_decision_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  module text NOT NULL,
  subject_type text NOT NULL,
  subject_id text NOT NULL,
  engine text NOT NULL,
  model_version text NOT NULL,
  question_type text NOT NULL,
  question_id text NOT NULL,
  input_preview text NOT NULL,
  chosen_value text NOT NULL,
  confidence numeric(7,3) NOT NULL,
  abstained boolean NOT NULL DEFAULT false,
  probabilities jsonb NOT NULL DEFAULT '{}'::jsonb,
  latency_ms integer NOT NULL DEFAULT 0,
  human_override_value text,
  human_override_reason text,
  overridden_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  overridden_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_projects_tenant ON projects(tenant_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_survey_items_project ON survey_items(project_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_quotes_project ON quotes(project_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_quote_lines_quote ON quote_lines(quote_id);
CREATE INDEX IF NOT EXISTS idx_media_project ON media_assets(project_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_logs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_laya_tenant_created ON laya_decision_logs(tenant_id, created_at DESC);

-- v3.1 Additive migrations (idempotent for existing PGlite / Postgres DBs)
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS tax_structure text NOT NULL DEFAULT 'single_trn';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS onboarding_state jsonb NOT NULL DEFAULT '{"completedSteps":[],"walkthroughCompleted":false}'::jsonb;

ALTER TABLE users ADD COLUMN IF NOT EXISTS access_scope text NOT NULL DEFAULT 'all_branches';
ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_branch_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_project_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS walkthrough_completed boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'sales_office',
  emirate text NOT NULL DEFAULT 'dubai',
  address text NOT NULL DEFAULT '',
  trade_license_no text NOT NULL DEFAULT '',
  trn text NOT NULL DEFAULT '',
  default_markup_modifier_pct numeric(7,3) NOT NULL DEFAULT 0.000,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS connector_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider text NOT NULL,
  display_name text NOT NULL,
  status text NOT NULL DEFAULT 'configured',
  enabled boolean NOT NULL DEFAULT false,
  config_public jsonb NOT NULL DEFAULT '{}'::jsonb,
  secret_encrypted text,
  last_synced_at timestamptz,
  last_status_message text NOT NULL DEFAULT '',
  updated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id, provider)
);

CREATE TABLE IF NOT EXISTS connector_sync_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  connector_id uuid NOT NULL REFERENCES connector_configs(id) ON DELETE CASCADE,
  direction text NOT NULL DEFAULT 'check',
  status text NOT NULL,
  items_processed integer NOT NULL DEFAULT 0,
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES branches(id) ON DELETE SET NULL,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'job_general',
  is_confidential boolean NOT NULL DEFAULT false,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  sender_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  sender_label text NOT NULL,
  sender_role text NOT NULL,
  is_ai_agent boolean NOT NULL DEFAULT false,
  body text NOT NULL,
  reply_to_message_id uuid,
  ai_metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_branches_tenant ON branches(tenant_id);
CREATE INDEX IF NOT EXISTS idx_chat_channels_tenant ON chat_channels(tenant_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_channel ON chat_messages(channel_id, created_at ASC);

-- Slice 1 & 2 Additive migrations (idempotent)
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS width_m numeric(14,3) NOT NULL DEFAULT 6.000;
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS length_m numeric(14,3) NOT NULL DEFAULT 5.000;
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS door_count integer NOT NULL DEFAULT 1;
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS window_count integer NOT NULL DEFAULT 1;
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS glass_partition_m numeric(14,3) NOT NULL DEFAULT 0.000;
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS joinery_run_m numeric(14,3) NOT NULL DEFAULT 0.000;
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS floor_swatch_hex text NOT NULL DEFAULT '#D8CFC2';
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS wall_swatch_hex text NOT NULL DEFAULT '#EEF0ED';
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS floor_material_label text NOT NULL DEFAULT 'Large-format porcelain tile';
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS wall_material_label text NOT NULL DEFAULT 'Low-VOC acrylic emulsion';

CREATE TABLE IF NOT EXISTS raw_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES branches(id) ON DELETE SET NULL,
  sku text NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  thickness_spec text NOT NULL DEFAULT '',
  dimensions_mm text NOT NULL DEFAULT '',
  unit text NOT NULL DEFAULT 'sheet',
  on_hand_qty numeric(14,3) NOT NULL DEFAULT 0.000,
  reserved_qty numeric(14,3) NOT NULL DEFAULT 0.000,
  reorder_threshold numeric(14,3) NOT NULL DEFAULT 5.000,
  unit_cost_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  is_offcut boolean NOT NULL DEFAULT false,
  parent_sku text NOT NULL DEFAULT '',
  fire_rating text NOT NULL DEFAULT '',
  origin_country text NOT NULL DEFAULT '',
  swatch_hex text NOT NULL DEFAULT '#D9DEDF',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  material_id uuid NOT NULL REFERENCES raw_materials(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES branches(id) ON DELETE SET NULL,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  movement_type text NOT NULL,
  quantity numeric(14,3) NOT NULL,
  reason text NOT NULL DEFAULT '',
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS branch_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  transfer_number text NOT NULL,
  material_id uuid NOT NULL REFERENCES raw_materials(id) ON DELETE CASCADE,
  from_branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  to_branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  quantity numeric(14,3) NOT NULL,
  requires_inter_company_invoice boolean NOT NULL DEFAULT false,
  notes text NOT NULL DEFAULT '',
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  trade_focus text NOT NULL DEFAULT 'General supply',
  emirate text NOT NULL DEFAULT 'dubai',
  trn text NOT NULL DEFAULT '',
  contact_email text NOT NULL DEFAULT '',
  contact_phone text NOT NULL DEFAULT '',
  payment_terms text NOT NULL DEFAULT '30 days from GRN',
  relationship_tier text NOT NULL DEFAULT 'standard',
  reliability_score integer NOT NULL DEFAULT 75,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  po_number text NOT NULL,
  vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  deliver_to_branch_id uuid REFERENCES branches(id) ON DELETE SET NULL,
  inquiry_type text NOT NULL DEFAULT 'job_in_hand',
  cost_code text NOT NULL DEFAULT 'CC-0900',
  status text NOT NULL DEFAULT 'draft',
  subtotal_ex_vat_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  vat_total_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  grand_total_incl_vat_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  notes text NOT NULL DEFAULT '',
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS po_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  po_id uuid NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  material_id uuid REFERENCES raw_materials(id) ON DELETE SET NULL,
  description text NOT NULL,
  quantity numeric(14,3) NOT NULL,
  unit text NOT NULL DEFAULT 'nos',
  unit_price_ex_vat_aed numeric(14,2) NOT NULL,
  line_subtotal_ex_vat_aed numeric(14,2) NOT NULL,
  line_vat_aed numeric(14,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS goods_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  grn_number text NOT NULL,
  po_id uuid NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  delivery_note_ref text NOT NULL,
  supplier_invoice_ref text NOT NULL DEFAULT '',
  match_status text NOT NULL DEFAULT 'grn_recorded',
  notes text NOT NULL DEFAULT '',
  received_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS variation_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  vo_number text NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  amount_ex_vat_aed numeric(14,2) NOT NULL,
  vat_amount_aed numeric(14,2) NOT NULL,
  schedule_impact_days integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending_client',
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payment_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ipc_number text NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  sequence_no integer NOT NULL DEFAULT 1,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  original_contract_sum_ex_vat_aed numeric(14,2) NOT NULL,
  approved_variations_ex_vat_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  revised_contract_sum_ex_vat_aed numeric(14,2) NOT NULL,
  progress_pct numeric(7,3) NOT NULL,
  gross_certified_to_date_aed numeric(14,2) NOT NULL,
  less_previous_certified_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  current_gross_work_done_aed numeric(14,2) NOT NULL,
  advance_payment_total_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  advance_recovery_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  retention_pct numeric(7,3) NOT NULL DEFAULT 5.000,
  retention_withheld_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  contra_charges_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  net_taxable_certified_aed numeric(14,2) NOT NULL,
  vat_amount_aed numeric(14,2) NOT NULL,
  net_payable_incl_vat_aed numeric(14,2) NOT NULL,
  notes text NOT NULL DEFAULT '',
  certified_at timestamptz,
  certified_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  invoice_number text NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  ipc_id uuid REFERENCES payment_certificates(id) ON DELETE SET NULL,
  buyer_name text NOT NULL,
  buyer_trn text NOT NULL DEFAULT '',
  taxable_amount_ex_vat_aed numeric(14,2) NOT NULL,
  vat_amount_aed numeric(14,2) NOT NULL,
  total_incl_vat_aed numeric(14,2) NOT NULL,
  paid_amount_aed numeric(14,2) NOT NULL DEFAULT 0.00,
  status text NOT NULL DEFAULT 'issued',
  einvoice_status text NOT NULL DEFAULT 'draft_pint_ae_ready',
  due_date timestamptz NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now()
);

-- v3.2 Additive migrations: rich material brand/quality/textures + zone texture patterns
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS floor_texture_pattern text NOT NULL DEFAULT 'porcelain_matte';
ALTER TABLE survey_zones ADD COLUMN IF NOT EXISTS wall_texture_pattern text NOT NULL DEFAULT 'lime_plaster';
ALTER TABLE raw_materials ADD COLUMN IF NOT EXISTS brand text NOT NULL DEFAULT '';
ALTER TABLE raw_materials ADD COLUMN IF NOT EXISTS collection_code text NOT NULL DEFAULT '';
ALTER TABLE raw_materials ADD COLUMN IF NOT EXISTS quality_grade text NOT NULL DEFAULT 'commercial';
ALTER TABLE raw_materials ADD COLUMN IF NOT EXISTS finish_type text NOT NULL DEFAULT 'Matte';
ALTER TABLE raw_materials ADD COLUMN IF NOT EXISTS texture_pattern text NOT NULL DEFAULT 'porcelain_matte';
ALTER TABLE raw_materials ADD COLUMN IF NOT EXISTS warranty_years integer NOT NULL DEFAULT 5;
ALTER TABLE raw_materials ADD COLUMN IF NOT EXISTS acoustic_rating text NOT NULL DEFAULT '';
ALTER TABLE raw_materials ADD COLUMN IF NOT EXISTS lead_time_days integer NOT NULL DEFAULT 7;

-- v3.3 Additive migrations: accountability, read-receipts, timed reminders, QR mobile upload links
ALTER TABLE projects ADD COLUMN IF NOT EXISTS accountable_user_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS assigned_to_user_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS approval_due_at timestamptz;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS opened_by_assignee_at timestamptz;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS last_reminded_at timestamptz;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS reminder_count integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS approval_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  quote_id uuid NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  target_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS photo_upload_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  uploads_count integer NOT NULL DEFAULT 0,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_approval_events_tenant ON approval_events(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_photo_links_project ON photo_upload_links(project_id);
`;
