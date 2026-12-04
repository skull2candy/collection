-- Transactional RPC to Edit an existing non-void bill with full audit logging and payment safety checks

CREATE OR REPLACE FUNCTION public.edit_bill(
  p_bill_id uuid,
  p_actor_id uuid,
  p_past_reading integer,
  p_current_reading integer,
  p_units_consumed integer,
  p_free_units_applied integer,
  p_chargeable_units integer,
  p_electricity_rate_paise bigint,
  p_electricity_amount_paise bigint,
  p_maintenance_amount_paise bigint,
  p_adjustment_amount_paise bigint,
  p_due_date date,
  p_late_penalty_per_day_paise bigint,
  p_maintenance_waived boolean,
  p_electricity_waived boolean,
  p_waiver_reason text,
  p_reason text
)
RETURNS TABLE (bill_id uuid, bill_number text, total_current_paise bigint, status bill_status)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bill bills%ROWTYPE;
  v_latest_id uuid;
  v_total_current bigint;
  v_total_paid bigint;
  v_new_status bill_status;
  v_new_classification billing_mode;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_billing_or_admin() THEN
    RAISE EXCEPTION 'Forbidden: only admin or billing_staff can edit bills';
  END IF;

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'Audit reason is required when editing a bill';
  END IF;

  SELECT * INTO v_bill FROM bills WHERE id = p_bill_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bill % not found', p_bill_id;
  END IF;

  IF v_bill.status = 'void' THEN
    RAISE EXCEPTION 'Cannot edit voided bill %', v_bill.bill_number;
  END IF;

  IF p_electricity_amount_paise < 0 OR p_maintenance_amount_paise < 0 THEN
    RAISE EXCEPTION 'Electricity and maintenance amounts cannot be negative';
  END IF;

  IF p_electricity_amount_paise < v_bill.electricity_paid_paise THEN
    RAISE EXCEPTION 'Electricity amount (%) cannot be less than already paid amount (%)',
      p_electricity_amount_paise, v_bill.electricity_paid_paise;
  END IF;

  IF p_maintenance_amount_paise < v_bill.maintenance_paid_paise THEN
    RAISE EXCEPTION 'Maintenance amount (%) cannot be less than already paid amount (%)',
      p_maintenance_amount_paise, v_bill.maintenance_paid_paise;
  END IF;

  IF GREATEST(0, p_adjustment_amount_paise) < v_bill.adjustment_paid_paise THEN
    RAISE EXCEPTION 'Adjustment amount (%) cannot be less than already paid amount (%)',
      p_adjustment_amount_paise, v_bill.adjustment_paid_paise;
  END IF;

  v_total_current := GREATEST(0, p_electricity_amount_paise + p_maintenance_amount_paise + COALESCE(p_adjustment_amount_paise, 0));
  v_total_paid := v_bill.electricity_paid_paise + v_bill.maintenance_paid_paise + v_bill.adjustment_paid_paise;

  IF v_total_current = 0 OR v_total_paid >= v_total_current THEN
    v_new_status := 'paid';
  ELSIF v_total_paid > 0 THEN
    v_new_status := 'partially_paid';
  ELSE
    v_new_status := 'issued';
  END IF;

  IF COALESCE(p_maintenance_waived, false) AND COALESCE(p_electricity_waived, false)
     AND p_maintenance_amount_paise = 0 AND p_electricity_amount_paise = 0 THEN
    v_new_classification := 'waived';
  ELSIF p_maintenance_amount_paise > 0 AND (p_electricity_amount_paise > 0 OR p_current_reading IS NOT NULL) THEN
    v_new_classification := 'combined';
  ELSIF p_maintenance_amount_paise > 0 THEN
    v_new_classification := 'maintenance_only';
  ELSE
    v_new_classification := 'electricity_only';
  END IF;

  UPDATE bills
  SET past_reading = p_past_reading,
      current_reading = p_current_reading,
      units_consumed = p_units_consumed,
      free_units_applied = GREATEST(0, COALESCE(p_free_units_applied, 0)),
      chargeable_units = p_chargeable_units,
      electricity_rate_paise = GREATEST(0, COALESCE(p_electricity_rate_paise, 0)),
      electricity_amount_paise = p_electricity_amount_paise,
      maintenance_amount_paise = p_maintenance_amount_paise,
      adjustment_amount_paise = COALESCE(p_adjustment_amount_paise, 0),
      total_current_paise = v_total_current,
      due_date = p_due_date,
      late_penalty_per_day_paise = GREATEST(0, COALESCE(p_late_penalty_per_day_paise, 0)),
      maintenance_waived = COALESCE(p_maintenance_waived, false),
      electricity_waived = COALESCE(p_electricity_waived, false),
      waiver_reason = p_waiver_reason,
      classification = v_new_classification,
      status = v_new_status,
      review_status = CASE WHEN v_bill.review_status = 'needs_review' THEN 'resolved'::review_status ELSE v_bill.review_status END,
      has_arithmetic_mismatch = false
  WHERE bills.id = p_bill_id;

  -- If this is the unit's latest non-void bill with a reading, sync unit.last_approved_reading
  IF p_current_reading IS NOT NULL THEN
    SELECT b.id INTO v_latest_id
    FROM bills b
    WHERE b.unit_id = v_bill.unit_id AND b.status <> 'void' AND b.current_reading IS NOT NULL
    ORDER BY b.billing_period DESC, b.created_at DESC
    LIMIT 1;

    IF v_latest_id = p_bill_id THEN
      UPDATE units u
      SET last_approved_reading = p_current_reading
      WHERE u.id = v_bill.unit_id;
    END IF;
  END IF;

  INSERT INTO bill_audit_logs (bill_id, action, actor_id, reason, before_json, after_json)
  VALUES (
    p_bill_id,
    'edited',
    p_actor_id,
    btrim(p_reason),
    jsonb_build_object(
      'past_reading', v_bill.past_reading,
      'current_reading', v_bill.current_reading,
      'units_consumed', v_bill.units_consumed,
      'free_units_applied', v_bill.free_units_applied,
      'electricity_amount_paise', v_bill.electricity_amount_paise,
      'maintenance_amount_paise', v_bill.maintenance_amount_paise,
      'adjustment_amount_paise', v_bill.adjustment_amount_paise,
      'total_current_paise', v_bill.total_current_paise,
      'due_date', v_bill.due_date
    ),
    jsonb_build_object(
      'past_reading', p_past_reading,
      'current_reading', p_current_reading,
      'units_consumed', p_units_consumed,
      'free_units_applied', COALESCE(p_free_units_applied, 0),
      'electricity_amount_paise', p_electricity_amount_paise,
      'maintenance_amount_paise', p_maintenance_amount_paise,
      'adjustment_amount_paise', COALESCE(p_adjustment_amount_paise, 0),
      'total_current_paise', v_total_current,
      'due_date', p_due_date
    )
  );

  RETURN QUERY SELECT v_bill.id, v_bill.bill_number, v_total_current, v_new_status;
END;
$$;
