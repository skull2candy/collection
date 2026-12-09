-- Add itemized product bill lines (for Supplies & itemized expenses) to cash_outflows
ALTER TABLE public.cash_outflows
  ADD COLUMN IF NOT EXISTS line_items jsonb;

DROP FUNCTION IF EXISTS public.record_cash_outflow(
  text, text, date, bigint, uuid, text, text, text, text, uuid, text
);

CREATE OR REPLACE FUNCTION public.record_cash_outflow(
  p_idempotency_key text,
  p_entry_type text,
  p_entry_date date,
  p_amount_paise bigint,
  p_building_id uuid,
  p_category text,
  p_title text,
  p_recipient_name text,
  p_notes text,
  p_actor_id uuid,
  p_actor_name text,
  p_line_items jsonb DEFAULT NULL
)
RETURNS TABLE (entry_id uuid, entry_number text, already_existed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.cash_outflows%ROWTYPE;
  v_new_id uuid;
  v_new_number text;
  v_date date;
  v_prefix text;
  v_clean_items jsonb;
BEGIN
  IF p_entry_type NOT IN ('expense', 'handover') THEN
    RAISE EXCEPTION 'Invalid entry type: %. Must be expense or handover.', p_entry_type;
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero.';
  END IF;

  IF p_title IS NULL OR length(trim(p_title)) = 0 THEN
    RAISE EXCEPTION 'Description / title is required.';
  END IF;

  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_existing
    FROM public.cash_outflows
    WHERE idempotency_key = trim(p_idempotency_key);
    IF FOUND THEN
      RETURN QUERY SELECT v_existing.id, v_existing.entry_number, true;
      RETURN;
    END IF;
  END IF;

  IF p_line_items IS NOT NULL AND jsonb_typeof(p_line_items) = 'array' AND jsonb_array_length(p_line_items) > 0 THEN
    v_clean_items := p_line_items;
  ELSE
    v_clean_items := NULL;
  END IF;

  v_date := COALESCE(p_entry_date, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_prefix := CASE WHEN p_entry_type = 'handover' THEN 'HND' ELSE 'EXP' END;
  v_new_number :=
    v_prefix || '-' || to_char(v_date, 'YYYYMM') || '-' || lpad(nextval('public.cash_outflow_seq')::text, 4, '0');

  INSERT INTO public.cash_outflows (
    idempotency_key,
    entry_number,
    entry_type,
    entry_date,
    amount_paise,
    building_id,
    category,
    title,
    recipient_name,
    notes,
    recorded_by,
    recorded_by_name,
    line_items
  )
  VALUES (
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    v_new_number,
    p_entry_type,
    v_date,
    p_amount_paise,
    p_building_id,
    COALESCE(NULLIF(trim(p_category), ''), CASE WHEN p_entry_type = 'handover' THEN 'Cash Handover' ELSE 'General Expense' END),
    trim(p_title),
    NULLIF(trim(COALESCE(p_recipient_name, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    p_actor_id,
    COALESCE(NULLIF(trim(p_actor_name), ''), 'Staff'),
    v_clean_items
  )
  RETURNING id INTO v_new_id;

  RETURN QUERY SELECT v_new_id, v_new_number, false;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.record_cash_outflow(
      text, text, date, bigint, uuid, text, text, text, text, uuid, text, jsonb
    ) TO authenticated, service_role;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
