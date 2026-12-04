-- Transactional RPC to Void (Reverse) or Hard-Delete an unpaid bill
CREATE OR REPLACE FUNCTION public.void_or_delete_bill(
  p_bill_id uuid,
  p_actor_id uuid,
  p_action text, -- 'void' | 'delete'
  p_reason text DEFAULT NULL
)
RETURNS TABLE (bill_number text, action_taken text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bill bills%ROWTYPE;
  v_unit units%ROWTYPE;
  v_prev_reading integer;
  v_alloc_count integer;
BEGIN
  IF p_action NOT IN ('void', 'delete') THEN
    RAISE EXCEPTION 'Invalid action %. Expected void or delete', p_action;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    IF p_action = 'delete' AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Forbidden: only admin can permanently delete a bill';
    END IF;
    IF p_action = 'void' AND NOT public.is_billing_or_admin() THEN
      RAISE EXCEPTION 'Forbidden: only admin or billing_staff can reverse/void a bill';
    END IF;
  END IF;

  SELECT * INTO v_bill FROM bills WHERE id = p_bill_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bill % not found', p_bill_id;
  END IF;

  IF (v_bill.electricity_paid_paise + v_bill.maintenance_paid_paise + v_bill.adjustment_paid_paise) > 0 THEN
    RAISE EXCEPTION 'Cannot % bill % because payments are currently allocated to it. Reverse the collection receipts first.', p_action, v_bill.bill_number;
  END IF;

  IF p_action = 'void' THEN
    IF v_bill.status = 'void' THEN
      RAISE EXCEPTION 'Bill % is already voided', v_bill.bill_number;
    END IF;
    IF p_reason IS NULL OR btrim(p_reason) = '' THEN
      RAISE EXCEPTION 'Reason is required when reversing/voiding a bill';
    END IF;
  END IF;

  IF p_action = 'delete' THEN
    SELECT COUNT(*) INTO v_alloc_count FROM collection_allocations WHERE bill_id = p_bill_id;
    IF v_alloc_count > 0 THEN
      RAISE EXCEPTION 'Cannot permanently delete bill % because receipt allocation history references it. Void/Reverse it instead.', v_bill.bill_number;
    END IF;
  END IF;

  -- Restore unit.last_approved_reading if this bill updated it
  SELECT * INTO v_unit FROM units WHERE id = v_bill.unit_id FOR UPDATE;
  IF FOUND AND v_bill.current_reading IS NOT NULL AND v_unit.last_approved_reading = v_bill.current_reading THEN
    SELECT b.current_reading INTO v_prev_reading
    FROM bills b
    WHERE b.unit_id = v_bill.unit_id
      AND b.id <> p_bill_id
      AND b.status <> 'void'
      AND b.current_reading IS NOT NULL
    ORDER BY b.billing_period DESC, b.created_at DESC
    LIMIT 1;

    UPDATE units
    SET last_approved_reading = COALESCE(v_prev_reading, v_bill.past_reading)
    WHERE id = v_bill.unit_id;
  END IF;

  IF p_action = 'void' THEN
    UPDATE bills SET status = 'void' WHERE id = p_bill_id;
    INSERT INTO bill_audit_logs (bill_id, action, actor_id, reason, before_json)
    VALUES (p_bill_id, 'voided', p_actor_id, btrim(p_reason), to_jsonb(v_bill));
    RETURN QUERY SELECT v_bill.bill_number, 'voided'::text;
  ELSE
    DELETE FROM bills WHERE id = p_bill_id;
    RETURN QUERY SELECT v_bill.bill_number, 'deleted'::text;
  END IF;
END;
$$;
