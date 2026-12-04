import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";

export async function GET(request: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const buildingId = searchParams.get("buildingId");

  let query = auth.supabase
    .from("units")
    .select(
      `
      *,
      building:buildings(id, code, name, default_due_day, late_penalty_per_day_paise, payment_instructions),
      billing_setup:unit_billing_setups(*),
      occupancies:unit_occupancies(
        id, role, is_current, is_bill_recipient, start_date, end_date,
        contact:contacts(id, full_name, whatsapp_number, email)
      )
    `
    )
    .order("unit_number", { ascending: true });

  if (buildingId) {
    query = query.eq("building_id", buildingId);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ units: data ?? [] });
}

const createUnitSchema = z.object({
  building_id: z.string().uuid(),
  unit_number: z.string().trim().min(1).max(40),
  unit_type: z.enum(["flat", "shop", "combined"]).default("flat"),
  floor_label: z.string().trim().optional(),
  is_vacant: z.boolean().default(false),
  meter_number: z.string().trim().optional(),
  meter_note: z.string().trim().optional(),
  last_approved_reading: z.number().int().min(0).nullable().optional(),
  billing_mode: z.enum(["combined", "maintenance_only", "electricity_only", "waived"]).default("combined"),
  maintenance_eligible: z.boolean().default(true),
  maintenance_rate_paise: z.number().int().min(0).default(200000),
  electricity_eligible: z.boolean().default(true),
  electricity_rate_paise: z.number().int().min(0).default(1000),
  free_electricity_units: z.number().int().min(0).default(0),
  electricity_slabs_json: z
    .array(
      z.object({
        upToUnits: z.number().int().positive().nullable(),
        ratePaise: z.number().int().min(0),
      })
    )
    .nullable()
    .optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiAuth(["admin", "billing_staff"]);
  if (!auth.ok) return auth.response;

  try {
    const body = createUnitSchema.parse(await request.json());
    const { data: unit, error: uErr } = await auth.supabase
      .from("units")
      .insert({
        building_id: body.building_id,
        unit_number: body.unit_number,
        unit_type: body.unit_type,
        floor_label: body.floor_label || null,
        is_vacant: body.is_vacant,
        meter_number: body.meter_number || null,
        meter_note: body.meter_note || null,
        last_approved_reading: body.last_approved_reading ?? null,
      })
      .select()
      .single();

    if (uErr || !unit) {
      return NextResponse.json({ error: uErr?.message ?? "Failed to create unit" }, { status: 400 });
    }

    await auth.supabase.from("unit_billing_setups").insert({
      unit_id: unit.id,
      billing_mode: body.billing_mode,
      maintenance_eligible: body.maintenance_eligible,
      maintenance_rate_paise: body.maintenance_rate_paise,
      electricity_eligible: body.electricity_eligible,
      electricity_rate_paise: body.electricity_rate_paise,
      free_electricity_units: body.free_electricity_units,
      electricity_slabs_json: body.electricity_slabs_json ?? null,
      updated_by: auth.profile.id,
    });

    return NextResponse.json({ unit }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid unit payload";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
