-- Rename the 5 buildings to standardized uppercase names while preserving building codes and FKs
UPDATE public.buildings
SET
  name = 'RYHAN SQUARE A BLOCK',
  address = 'RYHAN SQUARE A BLOCK',
  payment_instructions = 'Pay by 7th of the following month. Late payment penalty ₹200/day. Mention RYHAN SQUARE A BLOCK & Unit No.'
WHERE code = 'SQUARE_A';

UPDATE public.buildings
SET
  name = 'RYHAN SQUARE B BLOCK',
  address = 'RYHAN SQUARE B BLOCK',
  payment_instructions = 'Pay by 7th of the following month. Late payment penalty ₹200/day. Mention RYHAN SQUARE B BLOCK & Flat No.'
WHERE code = 'B_SQUARE';

UPDATE public.buildings
SET
  name = 'RYHAN SQUARE C BLOCK',
  address = 'RYHAN SQUARE C BLOCK',
  payment_instructions = 'Pay by 7th of the following month. Late payment penalty ₹200/day. Mention RYHAN SQUARE C BLOCK & Flat No.'
WHERE code = 'RYHAN_C';

UPDATE public.buildings
SET
  name = 'LONDON HOUSE 3',
  address = 'LONDON HOUSE 3',
  payment_instructions = 'Pay by 9th of the following month. Late payment penalty ₹200/day. Mention LONDON HOUSE 3 & Unit No.'
WHERE code = 'LONDON_3';

UPDATE public.buildings
SET
  name = 'KAILASHA',
  address = 'KAILASHA',
  payment_instructions = 'Pay via UPI or Bank Transfer. Mention KAILASHA & Flat No. in payment remarks.'
WHERE code = 'KAILASHA';
