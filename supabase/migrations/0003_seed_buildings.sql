-- Seed the 4 buildings referenced in the November 2026 Excel workflow
INSERT INTO buildings (
  code, name, address,
  default_electricity_rate_paise, default_maintenance_rate_paise, default_shop_maintenance_rate_paise,
  default_due_day, late_penalty_per_day_paise, payment_instructions
)
VALUES
  (
    'KAILASHA',
    '54 A Kailasha',
    '54 A Kailasha',
    1000,   -- ₹10 / unit
    0,      -- Workbook does not establish maintenance terms
    0,
    7,
    20000,  -- ₹200 / day
    'Pay via UPI or Bank Transfer. Mention 54 A Kailasha & Flat No. in payment remarks.'
  ),
  (
    'RYHAN_C',
    'Ryhan Square C Block',
    'Ryhan Square C Block',
    1000,   -- ₹10 / unit
    200000, -- ₹2,000 / flat
    200000,
    7,
    20000,
    'Pay by 7th of the following month. Late payment penalty ₹200/day. Mention Ryhan Square C Block & Flat No.'
  ),
  (
    'SQUARE_A',
    'Square A',
    'Square A Block',
    800,    -- ₹8 / unit default
    150000, -- ₹1,500 / residential flat
    100000, -- ₹1,000 / shop
    7,
    20000,
    'Pay by 7th of the following month. Late payment penalty ₹200/day. Mention Square A & Unit No.'
  ),
  (
    'LONDON_3',
    'London 3',
    'London 3',
    1000,   -- ₹10 / unit
    200000, -- ₹2,000 / unit
    200000,
    9,
    20000,
    'Pay by 9th of the following month. Late payment penalty ₹200/day. Mention London 3 & Unit No.'
  )
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  default_electricity_rate_paise = EXCLUDED.default_electricity_rate_paise,
  default_maintenance_rate_paise = EXCLUDED.default_maintenance_rate_paise,
  default_shop_maintenance_rate_paise = EXCLUDED.default_shop_maintenance_rate_paise,
  default_due_day = EXCLUDED.default_due_day,
  late_penalty_per_day_paise = EXCLUDED.late_penalty_per_day_paise;
