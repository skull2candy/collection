-- Seed B Square building, its 19 units, ongoing billing setups, and November bills (idempotent)

INSERT INTO buildings (
  code, name, address,
  default_electricity_rate_paise, default_maintenance_rate_paise, default_shop_maintenance_rate_paise,
  default_due_day, late_penalty_per_day_paise, payment_instructions
)
VALUES (
  'B_SQUARE',
  'B Square',
  'B Square',
  1000,   -- ₹10 / unit
  200000, -- ₹2,000 / flat
  200000,
  7,
  20000,  -- ₹200 / day
  'Pay by 7th of the following month. Late payment penalty ₹200/day. Mention B Square & Flat No.'
)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  default_electricity_rate_paise = EXCLUDED.default_electricity_rate_paise,
  default_maintenance_rate_paise = EXCLUDED.default_maintenance_rate_paise,
  default_due_day = EXCLUDED.default_due_day,
  late_penalty_per_day_paise = EXCLUDED.late_penalty_per_day_paise;

DO $$
DECLARE
  v_bld_id uuid;
  v_unit_id uuid;
  v_bill_exists boolean;
  v_bill_num text;
  rec record;
BEGIN
  SELECT id INTO v_bld_id FROM buildings WHERE code = 'B_SQUARE';

  FOR rec IN
    SELECT * FROM (VALUES
      -- unit_number, billing_mode, maint_paise, elec_eligible, past, curr, units, elec_paise, printed_total_paise, has_mismatch, mismatch_note
      ('GF-1',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('UG-1',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('UG-2',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('UG-3',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('FF-1',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('FF-2',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('FF-3',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('SF-1',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('SF-2',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('SF-3',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('TF-1',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('TF-2',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('TF-3',  'maintenance_only'::billing_mode, 200000::bigint, false, NULL::integer, NULL::integer, NULL::integer, 0::bigint,      200000::bigint, false, NULL::text),
      ('4th1',  'combined'::billing_mode,         200000::bigint, true,  6807,          7570,          763,           763000::bigint, 963000::bigint, false, 'Reading pair recorded as 7570-6807 (diff 763 units).'),
      ('4th2',  'combined'::billing_mode,         200000::bigint, true,  8963,          9248,          285,           285000::bigint, 485000::bigint, false, NULL::text),
      ('4th3',  'combined'::billing_mode,         200000::bigint, true,  14507,         14945,         438,           438000::bigint, 638000::bigint, false, NULL::text),
      ('5th1',  'combined'::billing_mode,         200000::bigint, true,  7518,          7669,          151,           151000::bigint, 351000::bigint, false, NULL::text),
      ('5th2',  'combined'::billing_mode,         200000::bigint, true,  9678,          9856,          178,           178000::bigint, 378000::bigint, false, 'Reading pair recorded as 9856-9678 (diff 178 units).'),
      ('5th3',  'combined'::billing_mode,         200000::bigint, true,  9427,          9598,          471,           471000::bigint, 671000::bigint, true,  'Readings 9427 -> 9598 imply 171 units (₹1,710), while sheet lists 471*10 = ₹4,710 electricity / ₹6,710 total. Preserved printed values for review.')
    ) AS t(unit_number, bmode, maint_paise, elec_eligible, past_r, curr_r, units_c, elec_paise, printed_tot, has_mismatch, mismatch_note)
  LOOP
    INSERT INTO units (
      building_id, unit_number, unit_type, is_vacant,
      last_approved_reading, last_reading_date
    )
    VALUES (
      v_bld_id, rec.unit_number, 'flat', false,
      CASE WHEN NOT rec.has_mismatch AND rec.curr_r IS NOT NULL THEN rec.curr_r ELSE NULL END,
      CASE WHEN NOT rec.has_mismatch AND rec.curr_r IS NOT NULL THEN DATE '2026-11-30' ELSE NULL END
    )
    ON CONFLICT (building_id, unit_number) DO NOTHING;

    SELECT id INTO v_unit_id FROM units WHERE building_id = v_bld_id AND unit_number = rec.unit_number;

    INSERT INTO unit_billing_setups (
      unit_id, billing_mode, maintenance_eligible, maintenance_rate_paise,
      electricity_eligible, electricity_rate_paise, due_day, late_penalty_per_day_paise
    )
    VALUES (
      v_unit_id, rec.bmode, true, rec.maint_paise,
      rec.elec_eligible, 1000, 7, 20000
    )
    ON CONFLICT (unit_id) DO NOTHING;

    SELECT EXISTS (
      SELECT 1 FROM bills
      WHERE unit_id = v_unit_id AND billing_period = '2026-11' AND bill_kind = 'regular' AND status <> 'void'
    ) INTO v_bill_exists;

    IF NOT v_bill_exists THEN
      v_bill_num := 'INV-202611-' || lpad(nextval('bill_number_seq')::text, 4, '0');
      INSERT INTO bills (
        bill_number, building_id, unit_id, billing_period,
        bill_kind, classification, status,
        past_reading, current_reading, units_consumed,
        free_units_applied, chargeable_units,
        electricity_rate_paise, electricity_amount_paise, maintenance_amount_paise,
        adjustment_amount_paise, prior_dues_paise, total_current_paise, printed_total_paise,
        due_date, late_penalty_per_day_paise,
        has_arithmetic_mismatch, mismatch_details,
        review_status, review_notes, receipt_verification_status
      )
      VALUES (
        v_bill_num, v_bld_id, v_unit_id, '2026-11',
        'regular', rec.bmode,
        CASE WHEN rec.has_mismatch THEN 'needs_review'::bill_status ELSE 'issued'::bill_status END,
        rec.past_r, rec.curr_r, rec.units_c,
        0, rec.units_c,
        1000, rec.elec_paise, rec.maint_paise,
        0, 0, rec.elec_paise + rec.maint_paise, rec.printed_tot,
        DATE '2026-12-07', 20000,
        rec.has_mismatch, CASE WHEN rec.has_mismatch THEN rec.mismatch_note ELSE NULL END,
        CASE WHEN rec.has_mismatch THEN 'needs_review'::review_status ELSE 'ok'::review_status END,
        CASE WHEN rec.mismatch_note IS NOT NULL THEN rec.mismatch_note ELSE 'Imported from B Square sheet (header Nov 2025 / due 7.12.2026).' END,
        'unverified'
      );
    END IF;
  END LOOP;
END $$;
