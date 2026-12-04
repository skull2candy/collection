-- Building Billing & Collections - Transactional RPCs & Row Level Security

-- Role lookup helpers for RLS
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = true;
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_billing_or_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND is_active = true AND role IN ('admin', 'billing_staff')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND is_active = true AND role = 'admin'
  );
$$;

-- Transactional RPC: Issue a monthly bill (idempotent on repeat tap for regular bill)
CREATE OR REPLACE FUNCTION public.issue_bill(
  p_unit_id uuid,
  p_billing_period text,
  p_past_reading integer,
  p_current_reading integer,
  p_units_consumed integer,
  p_electricity_rate_paise bigint,
  p_electricity_amount_paise bigint,
  p_maintenance_amount_paise bigint,
  p_adjustment_amount_paise bigint,
  p_prior_dues_paise bigint,
  p_due_date date,
  p_late_penalty_per_day_paise bigint,
  p_maintenance_waived boolean,
  p_electricity_waived boolean,
  p_waiver_reason text,
  p_classification billing_mode,
  p_needs_review boolean,
  p_review_notes text,
  p_actor_id uuid,
  p_bill_kind bill_kind DEFAULT 'regular',
  p_correction_reason text DEFAULT NULL
)
RETURNS TABLE (bill_id uuid, bill_number text, already_existed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unit units%ROWTYPE;
  v_existing bills%ROWTYPE;
  v_new_id uuid;
  v_new_number text;
  v_period_compact text;
  v_total_current bigint;
  v_status bill_status;
  v_review review_status;
  v_recipient_id uuid;
  v_recipient_name text;
  v_recipient_role contact_role;
  v_recipient_wa text;
BEGIN
  -- Lock the unit row to serialize concurrent bill issuance for the same unit
  -- Enforce role when invoked via authenticated session
  IF auth.uid() IS NOT NULL AND NOT public.is_billing_or_admin() THEN
    RAISE EXCEPTION 'Forbidden: only admin or billing_staff can issue bills';
  END IF;

  SELECT * INTO v_unit FROM units WHERE id = p_unit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unit % not found', p_unit_id;
  END IF;

  -- Check for existing non-void regular bill on repeat tap
  IF p_bill_kind = 'regular' THEN
    SELECT * INTO v_existing
    FROM bills
    WHERE unit_id = p_unit_id
      AND billing_period = p_billing_period
      AND bill_kind = 'regular'
      AND status <> 'void'
    LIMIT 1;

    IF FOUND THEN
      RETURN QUERY SELECT v_existing.id, v_existing.bill_number, true;
      RETURN;
    END IF;
  END IF;

  -- If reissue, void the prior active regular bill with an audit entry
  IF p_bill_kind = 'reissue' THEN
    SELECT * INTO v_existing
    FROM bills
    WHERE unit_id = p_unit_id
      AND billing_period = p_billing_period
      AND bill_kind = 'regular'
      AND status <> 'void'
    FOR UPDATE
    LIMIT 1;

    IF FOUND THEN
      IF (v_existing.electricity_paid_paise + v_existing.maintenance_paid_paise + v_existing.adjustment_paid_paise) > 0 THEN
        RAISE EXCEPTION 'Cannot reissue bill % because payments are already allocated to it. Reverse collections first.', v_existing.bill_number;
      END IF;

      UPDATE bills SET status = 'void' WHERE id = v_existing.id;
      INSERT INTO bill_audit_logs (bill_id, action, actor_id, reason, before_json)
      VALUES (v_existing.id, 'voided_for_reissue', p_actor_id, COALESCE(p_correction_reason, 'Reissued'), to_jsonb(v_existing));
    END IF;
  END IF;

  -- Snapshot current bill recipient
  SELECT uo.contact_id, c.full_name, uo.role, c.whatsapp_number
  INTO v_recipient_id, v_recipient_name, v_recipient_role, v_recipient_wa
  FROM unit_occupancies uo
  JOIN contacts c ON c.id = uo.contact_id
  WHERE uo.unit_id = p_unit_id AND uo.is_current = true
  ORDER BY uo.is_bill_recipient DESC, (uo.role = 'tenant') DESC
  LIMIT 1;

  v_total_current := GREATEST(0, p_electricity_amount_paise) + GREATEST(0, p_maintenance_amount_paise) + COALESCE(p_adjustment_amount_paise, 0);
  v_period_compact := replace(p_billing_period, '-', '');
  v_new_number := 'INV-' || v_period_compact || '-' || lpad(nextval('bill_number_seq')::text, 4, '0');

  IF p_needs_review THEN
    v_status := 'needs_review';
    v_review := 'needs_review';
  ELSE
    v_status := CASE WHEN v_total_current = 0 THEN 'paid' ELSE 'issued' END;
    v_review := 'ok';
  END IF;

  INSERT INTO bills (
    bill_number, building_id, unit_id, billing_period,
    bill_kind, classification, status,
    past_reading, current_reading, units_consumed, electricity_rate_paise,
    electricity_amount_paise, maintenance_amount_paise, adjustment_amount_paise,
    prior_dues_paise, total_current_paise,
    due_date, late_penalty_per_day_paise,
    maintenance_waived, electricity_waived, waiver_reason,
    recipient_contact_id, recipient_name_snapshot, recipient_role_snapshot, recipient_whatsapp_snapshot,
    review_status, review_notes, issued_by
  )
  VALUES (
    v_new_number, v_unit.building_id, p_unit_id, p_billing_period,
    CASE WHEN p_bill_kind = 'reissue' THEN 'regular'::bill_kind ELSE p_bill_kind END,
    p_classification, v_status,
    p_past_reading, p_current_reading, p_units_consumed, COALESCE(p_electricity_rate_paise, 0),
    GREATEST(0, p_electricity_amount_paise), GREATEST(0, p_maintenance_amount_paise), COALESCE(p_adjustment_amount_paise, 0),
    GREATEST(0, COALESCE(p_prior_dues_paise, 0)), v_total_current,
    p_due_date, GREATEST(0, COALESCE(p_late_penalty_per_day_paise, 0)),
    COALESCE(p_maintenance_waived, false), COALESCE(p_electricity_waived, false), p_waiver_reason,
    v_recipient_id, v_recipient_name, v_recipient_role, v_recipient_wa,
    v_review, p_review_notes, p_actor_id
  )
  RETURNING id INTO v_new_id;

  -- Update unit's last approved reading only when reading is valid and does not require review
  IF NOT p_needs_review AND p_current_reading IS NOT NULL THEN
    UPDATE units
    SET last_approved_reading = p_current_reading,
        last_reading_date = (now() AT TIME ZONE 'Asia/Kolkata')::date
    WHERE id = p_unit_id;
  END IF;

  INSERT INTO bill_audit_logs (bill_id, action, actor_id, reason, after_json)
  VALUES (
    v_new_id,
    CASE WHEN p_bill_kind = 'reissue' THEN 'reissued' ELSE 'issued' END,
    p_actor_id,
    p_correction_reason,
    jsonb_build_object(
      'bill_number', v_new_number,
      'electricity_amount_paise', p_electricity_amount_paise,
      'maintenance_amount_paise', p_maintenance_amount_paise,
      'adjustment_amount_paise', p_adjustment_amount_paise,
      'total_current_paise', v_total_current,
      'needs_review', p_needs_review
    )
  );

  RETURN QUERY SELECT v_new_id, v_new_number, false;
END;
$$;

-- Transactional RPC: Record payment collection with per-charge allocations and idempotency
CREATE OR REPLACE FUNCTION public.record_collection(
  p_idempotency_key text,
  p_building_id uuid,
  p_unit_id uuid,
  p_collection_date date,
  p_amount_paise bigint,
  p_payment_mode payment_mode,
  p_reference_number text,
  p_collector_id uuid,
  p_collected_by_name text,
  p_notes text,
  p_allocations jsonb
)
RETURNS TABLE (collection_id uuid, receipt_number text, already_existed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing collections%ROWTYPE;
  v_collection_id uuid;
  v_receipt_number text;
  v_alloc jsonb;
  v_alloc_sum bigint := 0;
  v_bill bills%ROWTYPE;
  v_opening opening_balances%ROWTYPE;
  v_head charge_head;
  v_amt bigint;
  v_remaining bigint;
  v_bill_id uuid;
  v_opening_id uuid;
  v_total_due bigint;
  v_total_paid bigint;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_staff() THEN
    RAISE EXCEPTION 'Forbidden: inactive or unauthorized staff account';
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Collection amount must be positive';
  END IF;

  -- Idempotency check to prevent duplicates on network retries
  SELECT * INTO v_existing FROM collections WHERE idempotency_key = p_idempotency_key LIMIT 1;
  IF FOUND THEN
    RETURN QUERY SELECT v_existing.id, v_existing.receipt_number, true;
    RETURN;
  END IF;

  -- Validate allocation sum
  FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations)
  LOOP
    v_amt := (v_alloc->>'amount_paise')::bigint;
    IF v_amt IS NULL OR v_amt <= 0 THEN
      RAISE EXCEPTION 'Each allocation amount must be positive';
    END IF;
    v_alloc_sum := v_alloc_sum + v_amt;
  END LOOP;

  IF v_alloc_sum <> p_amount_paise THEN
    RAISE EXCEPTION 'Sum of allocations (%) does not match collection amount (%)', v_alloc_sum, p_amount_paise;
  END IF;

  v_receipt_number := 'RCP-' || to_char(p_collection_date, 'YYYYMM') || '-' || lpad(nextval('receipt_number_seq')::text, 4, '0');

  INSERT INTO collections (
    receipt_number, idempotency_key, building_id, unit_id,
    collection_date, amount_paise, payment_mode, reference_number,
    collector_id, collected_by_name, notes, status
  )
  VALUES (
    v_receipt_number, p_idempotency_key, p_building_id, p_unit_id,
    p_collection_date, p_amount_paise, p_payment_mode, p_reference_number,
    p_collector_id, p_collected_by_name, p_notes, 'posted'
  )
  RETURNING id INTO v_collection_id;

  -- Apply each allocation safely with row-level locks
  FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations)
  LOOP
    v_head := (v_alloc->>'charge_head')::charge_head;
    v_amt := (v_alloc->>'amount_paise')::bigint;
    v_bill_id := NULLIF(v_alloc->>'bill_id', '')::uuid;
    v_opening_id := NULLIF(v_alloc->>'opening_balance_id', '')::uuid;

    IF v_bill_id IS NOT NULL THEN
      SELECT * INTO v_bill FROM bills WHERE id = v_bill_id FOR UPDATE;
      IF NOT FOUND OR v_bill.unit_id <> p_unit_id OR v_bill.status = 'void' THEN
        RAISE EXCEPTION 'Invalid target bill % for unit %', v_bill_id, p_unit_id;
      END IF;

      IF v_head = 'maintenance' THEN
        v_remaining := v_bill.maintenance_amount_paise - v_bill.maintenance_paid_paise;
        IF v_amt > v_remaining THEN
          RAISE EXCEPTION 'Maintenance allocation (%) exceeds remaining maintenance (%)', v_amt, v_remaining;
        END IF;
        UPDATE bills SET maintenance_paid_paise = maintenance_paid_paise + v_amt WHERE id = v_bill_id;
      ELSIF v_head = 'electricity' THEN
        v_remaining := v_bill.electricity_amount_paise - v_bill.electricity_paid_paise;
        IF v_amt > v_remaining THEN
          RAISE EXCEPTION 'Electricity allocation (%) exceeds remaining electricity (%)', v_amt, v_remaining;
        END IF;
        UPDATE bills SET electricity_paid_paise = electricity_paid_paise + v_amt WHERE id = v_bill_id;
      ELSIF v_head = 'adjustment' THEN
        v_remaining := GREATEST(0, v_bill.adjustment_amount_paise) - v_bill.adjustment_paid_paise;
        IF v_amt > v_remaining THEN
          RAISE EXCEPTION 'Adjustment allocation (%) exceeds remaining adjustment (%)', v_amt, v_remaining;
        END IF;
        UPDATE bills SET adjustment_paid_paise = adjustment_paid_paise + v_amt WHERE id = v_bill_id;
      ELSE
        RAISE EXCEPTION 'Charge head % is not valid on a bill row (use opening_balance_id for prior_dues)', v_head;
      END IF;

      -- Recompute bill status
      SELECT * INTO v_bill FROM bills WHERE id = v_bill_id;
      v_total_due := v_bill.electricity_amount_paise + v_bill.maintenance_amount_paise + GREATEST(0, v_bill.adjustment_amount_paise);
      v_total_paid := v_bill.electricity_paid_paise + v_bill.maintenance_paid_paise + v_bill.adjustment_paid_paise;

      UPDATE bills
      SET status = CASE
        WHEN v_total_paid >= v_total_due THEN 'paid'::bill_status
        WHEN v_total_paid > 0 THEN 'partially_paid'::bill_status
        ELSE 'issued'::bill_status
      END
      WHERE id = v_bill_id AND status <> 'needs_review';

      INSERT INTO collection_allocations (collection_id, bill_id, charge_head, amount_paise)
      VALUES (v_collection_id, v_bill_id, v_head, v_amt);

    ELSIF v_opening_id IS NOT NULL THEN
      SELECT * INTO v_opening FROM opening_balances WHERE id = v_opening_id FOR UPDATE;
      IF NOT FOUND OR v_opening.unit_id <> p_unit_id THEN
        RAISE EXCEPTION 'Invalid opening balance % for unit %', v_opening_id, p_unit_id;
      END IF;

      v_remaining := v_opening.amount_paise - v_opening.paid_paise;
      IF v_amt > v_remaining THEN
        RAISE EXCEPTION 'Prior dues allocation (%) exceeds remaining opening balance (%)', v_amt, v_remaining;
      END IF;

      UPDATE opening_balances
      SET paid_paise = paid_paise + v_amt,
          verification_status = CASE WHEN paid_paise + v_amt >= amount_paise THEN 'verified'::verification_status ELSE verification_status END
      WHERE id = v_opening_id;

      INSERT INTO collection_allocations (collection_id, opening_balance_id, charge_head, amount_paise)
      VALUES (v_collection_id, v_opening_id, v_head, v_amt);
    ELSE
      RAISE EXCEPTION 'Allocation must specify either bill_id or opening_balance_id';
    END IF;
  END LOOP;

  RETURN QUERY SELECT v_collection_id, v_receipt_number, false;
END;
$$;

-- Transactional RPC: Authorized Reversal of a posted collection
CREATE OR REPLACE FUNCTION public.reverse_collection(
  p_collection_id uuid,
  p_actor_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_col collections%ROWTYPE;
  v_alloc collection_allocations%ROWTYPE;
  v_bill bills%ROWTYPE;
  v_total_due bigint;
  v_total_paid bigint;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_billing_or_admin() THEN
    RAISE EXCEPTION 'Forbidden: only admin or billing_staff can reverse collections';
  END IF;

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'Reversal reason is required';
  END IF;

  SELECT * INTO v_col FROM collections WHERE id = p_collection_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Collection % not found', p_collection_id;
  END IF;
  IF v_col.status = 'reversed' THEN
    RAISE EXCEPTION 'Collection % is already reversed', v_col.receipt_number;
  END IF;

  FOR v_alloc IN SELECT * FROM collection_allocations WHERE collection_id = p_collection_id
  LOOP
    IF v_alloc.bill_id IS NOT NULL THEN
      SELECT * INTO v_bill FROM bills WHERE id = v_alloc.bill_id FOR UPDATE;
      IF v_alloc.charge_head = 'maintenance' THEN
        UPDATE bills SET maintenance_paid_paise = GREATEST(0, maintenance_paid_paise - v_alloc.amount_paise) WHERE id = v_alloc.bill_id;
      ELSIF v_alloc.charge_head = 'electricity' THEN
        UPDATE bills SET electricity_paid_paise = GREATEST(0, electricity_paid_paise - v_alloc.amount_paise) WHERE id = v_alloc.bill_id;
      ELSIF v_alloc.charge_head = 'adjustment' THEN
        UPDATE bills SET adjustment_paid_paise = GREATEST(0, adjustment_paid_paise - v_alloc.amount_paise) WHERE id = v_alloc.bill_id;
      END IF;

      SELECT * INTO v_bill FROM bills WHERE id = v_alloc.bill_id;
      v_total_due := v_bill.electricity_amount_paise + v_bill.maintenance_amount_paise + GREATEST(0, v_bill.adjustment_amount_paise);
      v_total_paid := v_bill.electricity_paid_paise + v_bill.maintenance_paid_paise + v_bill.adjustment_paid_paise;

      UPDATE bills
      SET status = CASE
        WHEN v_total_paid >= v_total_due AND v_total_due > 0 THEN 'paid'::bill_status
        WHEN v_total_paid > 0 THEN 'partially_paid'::bill_status
        ELSE 'issued'::bill_status
      END
      WHERE id = v_alloc.bill_id AND status <> 'void' AND status <> 'needs_review';
    ELSIF v_alloc.opening_balance_id IS NOT NULL THEN
      UPDATE opening_balances
      SET paid_paise = GREATEST(0, paid_paise - v_alloc.amount_paise)
      WHERE id = v_alloc.opening_balance_id;
    END IF;
  END LOOP;

  UPDATE collections
  SET status = 'reversed',
      reversed_at = now(),
      reversed_by = p_actor_id,
      reversal_reason = btrim(p_reason)
  WHERE id = p_collection_id;
END;
$$;

-- Enable Row Level Security on all tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE buildings ENABLE ROW LEVEL SECURITY;
ALTER TABLE units ENABLE ROW LEVEL SECURITY;
ALTER TABLE unit_billing_setups ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE unit_occupancies ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE opening_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE bill_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE collection_allocations ENABLE ROW LEVEL SECURITY;

-- Profiles policies
DROP POLICY IF EXISTS profiles_select ON profiles;
CREATE POLICY profiles_select ON profiles FOR SELECT USING (id = auth.uid() OR is_admin());
DROP POLICY IF EXISTS profiles_admin_all ON profiles;
CREATE POLICY profiles_admin_all ON profiles FOR ALL USING (is_admin()) WITH CHECK (is_admin());

-- Read policies for active authenticated staff
DROP POLICY IF EXISTS buildings_select ON buildings;
CREATE POLICY buildings_select ON buildings FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS buildings_write ON buildings;
CREATE POLICY buildings_write ON buildings FOR ALL USING (is_billing_or_admin()) WITH CHECK (is_billing_or_admin());

DROP POLICY IF EXISTS units_select ON units;
CREATE POLICY units_select ON units FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS units_write ON units;
CREATE POLICY units_write ON units FOR ALL USING (is_billing_or_admin()) WITH CHECK (is_billing_or_admin());

DROP POLICY IF EXISTS setups_select ON unit_billing_setups;
CREATE POLICY setups_select ON unit_billing_setups FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS setups_write ON unit_billing_setups;
CREATE POLICY setups_write ON unit_billing_setups FOR ALL USING (is_billing_or_admin()) WITH CHECK (is_billing_or_admin());

DROP POLICY IF EXISTS contacts_select ON contacts;
CREATE POLICY contacts_select ON contacts FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS contacts_write ON contacts;
CREATE POLICY contacts_write ON contacts FOR ALL USING (is_staff()) WITH CHECK (is_staff());

DROP POLICY IF EXISTS occupancies_select ON unit_occupancies;
CREATE POLICY occupancies_select ON unit_occupancies FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS occupancies_write ON unit_occupancies;
CREATE POLICY occupancies_write ON unit_occupancies FOR ALL USING (is_billing_or_admin()) WITH CHECK (is_billing_or_admin());

DROP POLICY IF EXISTS import_batches_select ON import_batches;
CREATE POLICY import_batches_select ON import_batches FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS import_batches_write ON import_batches;
CREATE POLICY import_batches_write ON import_batches FOR ALL USING (is_billing_or_admin()) WITH CHECK (is_billing_or_admin());

DROP POLICY IF EXISTS import_entries_select ON import_entries;
CREATE POLICY import_entries_select ON import_entries FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS import_entries_write ON import_entries;
CREATE POLICY import_entries_write ON import_entries FOR ALL USING (is_billing_or_admin()) WITH CHECK (is_billing_or_admin());

DROP POLICY IF EXISTS opening_balances_select ON opening_balances;
CREATE POLICY opening_balances_select ON opening_balances FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS opening_balances_write ON opening_balances;
CREATE POLICY opening_balances_write ON opening_balances FOR ALL USING (is_billing_or_admin()) WITH CHECK (is_billing_or_admin());

DROP POLICY IF EXISTS bills_select ON bills;
CREATE POLICY bills_select ON bills FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS bills_write ON bills;
CREATE POLICY bills_write ON bills FOR ALL USING (is_billing_or_admin()) WITH CHECK (is_billing_or_admin());

DROP POLICY IF EXISTS bill_audit_select ON bill_audit_logs;
CREATE POLICY bill_audit_select ON bill_audit_logs FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS bill_audit_insert ON bill_audit_logs;
CREATE POLICY bill_audit_insert ON bill_audit_logs FOR INSERT WITH CHECK (is_billing_or_admin());

DROP POLICY IF EXISTS collections_select ON collections;
CREATE POLICY collections_select ON collections FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS collections_insert ON collections;
CREATE POLICY collections_insert ON collections FOR INSERT WITH CHECK (is_staff());
DROP POLICY IF EXISTS collections_update ON collections;
CREATE POLICY collections_update ON collections FOR UPDATE USING (is_billing_or_admin()) WITH CHECK (is_billing_or_admin());

DROP POLICY IF EXISTS allocations_select ON collection_allocations;
CREATE POLICY allocations_select ON collection_allocations FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS allocations_insert ON collection_allocations;
CREATE POLICY allocations_insert ON collection_allocations FOR INSERT WITH CHECK (is_staff());

-- Auto-create profile when a new auth user is created in Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(COALESCE(NEW.email, 'staff'), '@', 1)),
    COALESCE(NEW.email, ''),
    'collector'::user_role
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();
