-- Admin-only RPC to inspect Main Supabase PostgreSQL database and table storage sizes
CREATE OR REPLACE FUNCTION public.get_admin_database_storage_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_db_bytes bigint;
  v_tables jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin' AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Forbidden: admin access required';
  END IF;

  SELECT pg_database_size(current_database()) INTO v_db_bytes;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'tableName', c.relname,
        'rowCount', COALESCE(s.n_live_tup, 0),
        'totalBytes', pg_total_relation_size(c.oid),
        'tableBytes', pg_relation_size(c.oid),
        'indexBytes', GREATEST(0, pg_total_relation_size(c.oid) - pg_relation_size(c.oid))
      )
      ORDER BY pg_total_relation_size(c.oid) DESC
    ),
    '[]'::jsonb
  )
  INTO v_tables
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
  WHERE n.nspname = 'public'
    AND c.relkind = 'r';

  RETURN jsonb_build_object(
    'databaseBytes', v_db_bytes,
    'tables', v_tables
  );
END;
$$;
