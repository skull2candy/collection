-- Building Billing & Collections - Initial PostgreSQL Schema
-- Fixed-precision monetary values stored in integer paise (1 INR = 100 paise).
-- All dates/timestamps aligned with Asia/Kolkata business rules.
-- Uses built-in gen_random_uuid() (PostgreSQL 13+).

-- Enums
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('admin', 'billing_staff', 'collector');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE unit_type AS ENUM ('flat', 'shop', 'combined');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE billing_mode AS ENUM ('combined', 'maintenance_only', 'electricity_only', 'waived');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE contact_role AS ENUM ('owner', 'tenant');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE bill_kind AS ENUM ('regular', 'supplementary', 'reissue');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE bill_status AS ENUM ('draft', 'issued', 'partially_paid', 'paid', 'void', 'needs_review');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE review_status AS ENUM ('ok', 'needs_review', 'resolved');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE payment_mode AS ENUM ('cash', 'upi', 'bank_transfer', 'cheque');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE collection_status AS ENUM ('posted', 'reversed');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE charge_head AS ENUM ('maintenance', 'electricity', 'adjustment', 'prior_dues');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE verification_status AS ENUM ('unverified', 'verified', 'disputed');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE import_batch_status AS ENUM ('preview', 'confirmed', 'partially_resolved');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE import_layout AS ENUM ('row_register', 'invoice_block');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE import_resolution_status AS ENUM ('ready', 'needs_review', 'resolved', 'skipped');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Sequences for human-readable invoice and receipt numbering
CREATE SEQUENCE IF NOT EXISTS bill_number_seq START 1001;
CREATE SEQUENCE IF NOT EXISTS receipt_number_seq START 1001;

-- Profiles (mirrors auth.users)
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL,
  role user_role NOT NULL DEFAULT 'collector',
  phone text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Buildings
CREATE TABLE IF NOT EXISTS buildings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  address text,
  default_electricity_rate_paise bigint NOT NULL DEFAULT 1000,
  default_maintenance_rate_paise bigint NOT NULL DEFAULT 200000,
  default_shop_maintenance_rate_paise bigint NOT NULL DEFAULT 100000,
  default_due_day integer NOT NULL DEFAULT 7,
  late_penalty_per_day_paise bigint NOT NULL DEFAULT 20000,
  payment_instructions text NOT NULL DEFAULT 'Pay via UPI / Bank Transfer to Building Maintenance Account. Mention Building & Unit Number in remarks.',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Units (Flats, Shops, Approved Combined Units)
CREATE TABLE IF NOT EXISTS units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  building_id uuid NOT NULL REFERENCES buildings(id) ON DELETE RESTRICT,
  unit_number text NOT NULL,
  unit_type unit_type NOT NULL DEFAULT 'flat',
  floor_label text,
  is_vacant boolean NOT NULL DEFAULT false,
  meter_number text,
  meter_note text,
  last_approved_reading integer,
  last_reading_date date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uniq_unit_per_building UNIQUE (building_id, unit_number)
);

-- Record 1: Ongoing Billing Setup (kept separate from monthly bill snapshots)
CREATE TABLE IF NOT EXISTS unit_billing_setups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id uuid NOT NULL UNIQUE REFERENCES units(id) ON DELETE CASCADE,
  billing_mode billing_mode NOT NULL DEFAULT 'combined',
  maintenance_eligible boolean NOT NULL DEFAULT true,
  maintenance_rate_paise bigint NOT NULL DEFAULT 200000 CHECK (maintenance_rate_paise >= 0),
  electricity_eligible boolean NOT NULL DEFAULT true,
  electricity_rate_paise bigint NOT NULL DEFAULT 1000 CHECK (electricity_rate_paise >= 0),
  due_day integer,
  late_penalty_per_day_paise bigint NOT NULL DEFAULT 20000 CHECK (late_penalty_per_day_paise >= 0),
  notes text,
  updated_by uuid REFERENCES profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Separate Owner and Tenant Contact Profiles
CREATE TABLE IF NOT EXISTS contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  whatsapp_number text,
  email text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Occupancy History & Current Bill Recipient Selection
CREATE TABLE IF NOT EXISTS unit_occupancies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT,
  role contact_role NOT NULL,
  is_current boolean NOT NULL DEFAULT true,
  is_bill_recipient boolean NOT NULL DEFAULT false,
  start_date date,
  end_date date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_current_role_per_unit
  ON unit_occupancies (unit_id, role)
  WHERE is_current = true;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_current_recipient_per_unit
  ON unit_occupancies (unit_id)
  WHERE is_current = true AND is_bill_recipient = true;

-- Excel Import Batches & Source Entries
CREATE TABLE IF NOT EXISTS import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_key text NOT NULL UNIQUE,
  billing_period text NOT NULL,
  status import_batch_status NOT NULL DEFAULT 'preview',
  uploaded_by uuid REFERENCES profiles(id),
  confirmed_by uuid REFERENCES profiles(id),
  confirmed_at timestamptz,
  summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS import_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  building_id uuid NOT NULL REFERENCES buildings(id) ON DELETE RESTRICT,
  source_key text NOT NULL UNIQUE,
  source_file_name text NOT NULL,
  sheet_name text NOT NULL,
  layout_type import_layout NOT NULL,
  raw_unit_label text,
  normalized_unit_number text,
  resolved_unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  classification billing_mode NOT NULL,
  is_vacant_hint boolean NOT NULL DEFAULT false,
  occupant_name_hint text,
  meter_note text,
  past_reading integer,
  present_reading integer,
  printed_units integer,
  computed_units integer,
  rate_paise bigint,
  electricity_amount_paise bigint NOT NULL DEFAULT 0,
  maintenance_amount_paise bigint NOT NULL DEFAULT 0,
  prior_dues_paise bigint NOT NULL DEFAULT 0,
  printed_total_paise bigint NOT NULL DEFAULT 0,
  due_date date,
  late_penalty_per_day_paise bigint,
  received_raw text,
  cell_refs_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  validation_messages_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  has_arithmetic_mismatch boolean NOT NULL DEFAULT false,
  resolution_status import_resolution_status NOT NULL DEFAULT 'ready',
  resolution_action text,
  resolved_by uuid REFERENCES profiles(id),
  resolved_at timestamptz,
  raw_payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Opening Balances (prior-period dues & unverified imported balances, deduplicated per unit + source_period + charge_head)
CREATE TABLE IF NOT EXISTS opening_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  building_id uuid NOT NULL REFERENCES buildings(id) ON DELETE RESTRICT,
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  source_period text NOT NULL,
  charge_head charge_head NOT NULL DEFAULT 'prior_dues',
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  paid_paise bigint NOT NULL DEFAULT 0 CHECK (paid_paise >= 0),
  verification_status verification_status NOT NULL DEFAULT 'unverified',
  source_import_entry_id uuid REFERENCES import_entries(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uniq_opening_balance_per_period UNIQUE (unit_id, source_period, charge_head)
);

-- Record 2: Monthly Bills (immutable snapshots of rates/readings at issuance)
CREATE TABLE IF NOT EXISTS bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_number text NOT NULL UNIQUE,
  building_id uuid NOT NULL REFERENCES buildings(id) ON DELETE RESTRICT,
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  billing_period text NOT NULL,
  bill_kind bill_kind NOT NULL DEFAULT 'regular',
  classification billing_mode NOT NULL,
  status bill_status NOT NULL DEFAULT 'issued',
  past_reading integer,
  current_reading integer,
  units_consumed integer,
  electricity_rate_paise bigint NOT NULL DEFAULT 0,
  electricity_amount_paise bigint NOT NULL DEFAULT 0 CHECK (electricity_amount_paise >= 0),
  maintenance_amount_paise bigint NOT NULL DEFAULT 0 CHECK (maintenance_amount_paise >= 0),
  adjustment_amount_paise bigint NOT NULL DEFAULT 0,
  prior_dues_paise bigint NOT NULL DEFAULT 0 CHECK (prior_dues_paise >= 0),
  total_current_paise bigint NOT NULL DEFAULT 0,
  printed_total_paise bigint,
  electricity_paid_paise bigint NOT NULL DEFAULT 0 CHECK (electricity_paid_paise >= 0),
  maintenance_paid_paise bigint NOT NULL DEFAULT 0 CHECK (maintenance_paid_paise >= 0),
  adjustment_paid_paise bigint NOT NULL DEFAULT 0 CHECK (adjustment_paid_paise >= 0),
  due_date date,
  late_penalty_per_day_paise bigint NOT NULL DEFAULT 0,
  maintenance_waived boolean NOT NULL DEFAULT false,
  electricity_waived boolean NOT NULL DEFAULT false,
  waiver_reason text,
  recipient_contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  recipient_name_snapshot text,
  recipient_role_snapshot contact_role,
  recipient_whatsapp_snapshot text,
  source_import_entry_id uuid UNIQUE REFERENCES import_entries(id) ON DELETE SET NULL,
  has_arithmetic_mismatch boolean NOT NULL DEFAULT false,
  mismatch_details text,
  review_status review_status NOT NULL DEFAULT 'ok',
  review_notes text,
  receipt_verification_status verification_status NOT NULL DEFAULT 'verified',
  issued_by uuid REFERENCES profiles(id),
  issued_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enforce one regular non-void bill per unit and billing period
CREATE UNIQUE INDEX IF NOT EXISTS uniq_regular_bill_per_unit_period
  ON bills (unit_id, billing_period)
  WHERE bill_kind = 'regular' AND status <> 'void';

CREATE INDEX IF NOT EXISTS idx_bills_building_period ON bills (building_id, billing_period);
CREATE INDEX IF NOT EXISTS idx_bills_unit_period ON bills (unit_id, billing_period);
CREATE INDEX IF NOT EXISTS idx_bills_review_status ON bills (review_status) WHERE review_status = 'needs_review';

-- Bill Audit Log (issuance, corrections, reissues, voiding, review resolutions)
CREATE TABLE IF NOT EXISTS bill_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id uuid NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  action text NOT NULL,
  actor_id uuid REFERENCES profiles(id),
  reason text,
  before_json jsonb,
  after_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Record 3: Collections (Payments Actually Received)
CREATE TABLE IF NOT EXISTS collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number text NOT NULL UNIQUE,
  idempotency_key text NOT NULL UNIQUE,
  building_id uuid NOT NULL REFERENCES buildings(id) ON DELETE RESTRICT,
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  collection_date date NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  payment_mode payment_mode NOT NULL,
  reference_number text,
  collector_id uuid REFERENCES profiles(id),
  collected_by_name text NOT NULL,
  notes text,
  status collection_status NOT NULL DEFAULT 'posted',
  reversed_at timestamptz,
  reversed_by uuid REFERENCES profiles(id),
  reversal_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_collections_date ON collections (collection_date);
CREATE INDEX IF NOT EXISTS idx_collections_building ON collections (building_id, collection_date);
CREATE INDEX IF NOT EXISTS idx_collections_unit ON collections (unit_id, collection_date);

-- Payment Allocations split across charge heads (maintenance, electricity, adjustment, prior_dues)
CREATE TABLE IF NOT EXISTS collection_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  bill_id uuid REFERENCES bills(id) ON DELETE RESTRICT,
  opening_balance_id uuid REFERENCES opening_balances(id) ON DELETE RESTRICT,
  charge_head charge_head NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  CONSTRAINT chk_allocation_target CHECK (
    (bill_id IS NOT NULL AND opening_balance_id IS NULL)
    OR (bill_id IS NULL AND opening_balance_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_allocations_bill ON collection_allocations (bill_id);
CREATE INDEX IF NOT EXISTS idx_allocations_opening ON collection_allocations (opening_balance_id);

-- Updated-at trigger helper
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_profiles_updated ON profiles;
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_buildings_updated ON buildings;
CREATE TRIGGER trg_buildings_updated BEFORE UPDATE ON buildings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_units_updated ON units;
CREATE TRIGGER trg_units_updated BEFORE UPDATE ON units FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_setups_updated ON unit_billing_setups;
CREATE TRIGGER trg_setups_updated BEFORE UPDATE ON unit_billing_setups FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_contacts_updated ON contacts;
CREATE TRIGGER trg_contacts_updated BEFORE UPDATE ON contacts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_occupancies_updated ON unit_occupancies;
CREATE TRIGGER trg_occupancies_updated BEFORE UPDATE ON unit_occupancies FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_opening_updated ON opening_balances;
CREATE TRIGGER trg_opening_updated BEFORE UPDATE ON opening_balances FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_bills_updated ON bills;
CREATE TRIGGER trg_bills_updated BEFORE UPDATE ON bills FOR EACH ROW EXECUTE FUNCTION set_updated_at();
