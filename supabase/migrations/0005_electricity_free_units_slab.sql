-- Add electricity free-unit allowance and optional tiered slabs to ongoing setups & bill snapshots

ALTER TABLE unit_billing_setups
  ADD COLUMN IF NOT EXISTS free_electricity_units integer NOT NULL DEFAULT 0 CHECK (free_electricity_units >= 0),
  ADD COLUMN IF NOT EXISTS electricity_slabs_json jsonb;

ALTER TABLE bills
  ADD COLUMN IF NOT EXISTS free_units_applied integer NOT NULL DEFAULT 0 CHECK (free_units_applied >= 0),
  ADD COLUMN IF NOT EXISTS chargeable_units integer,
  ADD COLUMN IF NOT EXISTS slab_breakdown_json jsonb;

DROP FUNCTION IF EXISTS public.issue_bill(
  uuid, text, integer, integer, integer, bigint, bigint, bigint, bigint, bigint,
  date, bigint, boolean, boolean, text, billing_mode, boolean, text, uuid, bill_kind, text
);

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
  p_correction_reason text DEFAULT NULL,
  p_free_units_applied integer DEFAULT 0,
  p_chargeable_units integer DEFAULT NULL,
  p_slab_breakdown_json jsonb DEFAULT NULL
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
  IF auth.uid() IS NOT NULL AND NOT public.is_billing_or_admin() THEN
    RAISE EXCEPTION 'Forbidden: only admin or billing_staff can issue bills';
  END IF;

  SELECT * INTO v_unit FROM units WHERE id = p_unit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unit % not found', p_unit_id;
  END IF;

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
    past_reading, current_reading, units_consumed,
    free_units_applied, chargeable_units, slab_breakdown_json,
    electricity_rate_paise,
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
    p_past_reading, p_current_reading, p_units_consumed,
    GREATEST(0, COALESCE(p_free_units_applied, 0)),
    COALESCE(p_chargeable_units, GREATEST(0, COALESCE(p_units_consumed, 0) - GREATEST(0, COALESCE(p_free_units_applied, 0)))),
    p_slab_breakdown_json,
    COALESCE(p_electricity_rate_paise, 0),
    GREATEST(0, p_electricity_amount_paise), GREATEST(0, p_maintenance_amount_paise), COALESCE(p_adjustment_amount_paise, 0),
    GREATEST(0, COALESCE(p_prior_dues_paise, 0)), v_total_current,
    p_due_date, GREATEST(0, COALESCE(p_late_penalty_per_day_paise, 0)),
    COALESCE(p_maintenance_waived, false), COALESCE(p_electricity_waived, false), p_waiver_reason,
    v_recipient_id, v_recipient_name, v_recipient_role, v_recipient_wa,
    v_review, p_review_notes, p_actor_id
  )
  RETURNING id INTO v_new_id;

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
      'units_consumed', p_units_consumed,
      'free_units_applied', COALESCE(p_free_units_applied, 0),
      'chargeable_units', p_chargeable_units,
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
