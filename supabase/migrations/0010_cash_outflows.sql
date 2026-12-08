-- Isolated Cash Book & Outflows (Expenses & Cash Handovers)
-- Strictly separate from billing, revenue reports, and dashboard KPIs.

CREATE SEQUENCE IF NOT EXISTS public.cash_outflow_seq START 1;

CREATE TABLE IF NOT EXISTS public.cash_outflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text UNIQUE,
  entry_number text UNIQUE NOT NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('expense', 'handover')),
  entry_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  building_id uuid REFERENCES public.buildings(id) ON DELETE SET NULL,
  category text NOT NULL,
  title text NOT NULL,
  recipient_name text,
  notes text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'void')),
  recorded_by uuid REFERENCES public.profiles(id),
  recorded_by_name text NOT NULL,
  voided_at timestamptz,
  voided_by uuid REFERENCES public.profiles(id),
  void_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cash_outflows_status_date
  ON public.cash_outflows (status, entry_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cash_outflows_type_status
  ON public.cash_outflows (entry_type, status);

CREATE INDEX IF NOT EXISTS idx_cash_outflows_building
  ON public.cash_outflows (building_id);

ALTER TABLE public.cash_outflows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cash_outflows_select ON public.cash_outflows;
CREATE POLICY cash_outflows_select ON public.cash_outflows
  FOR SELECT USING (is_staff());

DROP POLICY IF EXISTS cash_outflows_insert ON public.cash_outflows;
CREATE POLICY cash_outflows_insert ON public.cash_outflows
  FOR INSERT WITH CHECK (is_staff());

DROP POLICY IF EXISTS cash_outflows_update ON public.cash_outflows;
CREATE POLICY cash_outflows_update ON public.cash_outflows
  FOR UPDATE USING (is_billing_or_admin()) WITH CHECK (is_billing_or_admin());

-- Atomic RPC to record an Expense or Cash Handover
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
  p_actor_name text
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
    recorded_by_name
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
    COALESCE(NULLIF(trim(p_actor_name), ''), 'Staff')
  )
  RETURNING id INTO v_new_id;

  RETURN QUERY SELECT v_new_id, v_new_number, false;
END;
$$;

-- Reverse / void a cash expense or handover entry (Admin / Billing Staff)
CREATE OR REPLACE FUNCTION public.reverse_cash_outflow(
  p_entry_id uuid,
  p_actor_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entry public.cash_outflows%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_actor_id AND is_active = true AND role IN ('admin', 'billing_staff')
  ) THEN
    RAISE EXCEPTION 'Only admin or billing staff can void a cash book entry.';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Please provide a reason (minimum 3 characters).';
  END IF;

  SELECT * INTO v_entry FROM public.cash_outflows WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cash book entry not found.';
  END IF;

  IF v_entry.status = 'void' THEN
    RETURN;
  END IF;

  UPDATE public.cash_outflows
  SET
    status = 'void',
    voided_at = now(),
    voided_by = p_actor_id,
    void_reason = trim(p_reason)
  WHERE id = p_entry_id;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, INSERT, UPDATE ON public.cash_outflows TO authenticated, service_role;
    GRANT USAGE, SELECT ON SEQUENCE public.cash_outflow_seq TO authenticated, service_role;
    GRANT EXECUTE ON FUNCTION public.record_cash_outflow(text, text, date, bigint, uuid, text, text, text, text, uuid, text) TO authenticated, service_role;
    GRANT EXECUTE ON FUNCTION public.reverse_cash_outflow(uuid, uuid, text) TO authenticated, service_role;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
