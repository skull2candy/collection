-- Multi-Unit & Multi-Month Batch Collection Support
ALTER TABLE public.collections
  ADD COLUMN IF NOT EXISTS batch_id uuid;

CREATE INDEX IF NOT EXISTS idx_collections_batch_id
  ON public.collections (batch_id)
  WHERE batch_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.record_batch_collection(
  p_batch_id uuid,
  p_idempotency_key text,
  p_collection_date date,
  p_payment_mode payment_mode,
  p_reference_number text,
  p_collector_id uuid,
  p_collected_by_name text,
  p_notes text,
  p_unit_payments jsonb
)
RETURNS TABLE (
  collection_id uuid,
  receipt_number text,
  building_id uuid,
  unit_id uuid,
  amount_paise bigint,
  already_existed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch_id uuid := COALESCE(p_batch_id, gen_random_uuid());
  v_item jsonb;
  v_unit_id uuid;
  v_building_id uuid;
  v_amount bigint;
  v_allocs jsonb;
  v_item_key text;
  v_res record;
  v_count integer := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_staff() THEN
    RAISE EXCEPTION 'Forbidden: inactive or unauthorized staff account';
  END IF;

  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'Idempotency key is required (minimum 8 characters)';
  END IF;

  IF p_unit_payments IS NULL OR jsonb_typeof(p_unit_payments) <> 'array' OR jsonb_array_length(p_unit_payments) = 0 THEN
    RAISE EXCEPTION 'At least one unit payment is required';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_unit_payments)
  LOOP
    v_unit_id := (v_item->>'unit_id')::uuid;
    v_building_id := (v_item->>'building_id')::uuid;
    v_amount := (v_item->>'amount_paise')::bigint;
    v_allocs := v_item->'allocations';

    IF v_unit_id IS NULL OR v_building_id IS NULL OR v_amount IS NULL OR v_amount <= 0 THEN
      RAISE EXCEPTION 'Each unit payment must specify valid building_id, unit_id, and positive amount_paise';
    END IF;

    v_item_key := trim(p_idempotency_key) || ':' || v_unit_id::text;

    SELECT * INTO v_res
    FROM public.record_collection(
      v_item_key,
      v_building_id,
      v_unit_id,
      p_collection_date,
      v_amount,
      p_payment_mode,
      p_reference_number,
      p_collector_id,
      p_collected_by_name,
      p_notes,
      v_allocs
    );

    UPDATE public.collections
    SET batch_id = COALESCE(collections.batch_id, v_batch_id)
    WHERE id = v_res.collection_id;

    collection_id := v_res.collection_id;
    receipt_number := v_res.receipt_number;
    building_id := v_building_id;
    unit_id := v_unit_id;
    amount_paise := v_amount;
    already_existed := v_res.already_existed;
    v_count := v_count + 1;
    RETURN NEXT;
  END LOOP;

  IF v_count = 0 THEN
    RAISE EXCEPTION 'No unit payments were processed';
  END IF;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.record_batch_collection(uuid, text, date, payment_mode, text, uuid, text, text, jsonb) TO authenticated, service_role;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
