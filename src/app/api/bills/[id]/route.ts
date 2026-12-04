import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;

  const { data: bill, error } = await auth.supabase
    .from("bills")
    .select(
      `
      *,
      building:buildings(*),
      unit:units(
        *,
        occupancies:unit_occupancies(
          id, role, is_current, is_bill_recipient,
          contact:contacts(id, full_name, whatsapp_number, email)
        )
      ),
      audit_logs:bill_audit_logs(*)
    `
    )
    .eq("id", id)
    .single();

  if (error || !bill) {
    return NextResponse.json({ error: "Bill not found" }, { status: 404 });
  }

  return NextResponse.json({ bill });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(["admin"]);
  if (!auth.ok) return auth.response;
  const { id } = await context.params;

  const { data, error } = await auth.supabase.rpc("void_or_delete_bill", {
    p_bill_id: id,
    p_actor_id: auth.profile.id,
    p_action: "delete",
    p_reason: null,
  });

  if (error || !data || !data[0]) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to delete bill" },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    billNumber: data[0].bill_number,
    action: data[0].action_taken,
  });
}

const editBillSchema = z.object({
  past_reading: z.number().int().min(0).nullable(),
  current_reading: z.number().int().min(0).nullable(),
  units_consumed: z.number().int().min(0).nullable(),
  free_units_applied: z.number().int().min(0).default(0),
  chargeable_units: z.number().int().min(0).nullable(),
  electricity_rate_paise: z.number().int().min(0).default(0),
  electricity_amount_paise: z.number().int().min(0),
  maintenance_amount_paise: z.number().int().min(0),
  adjustment_amount_paise: z.number().int().default(0),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  late_penalty_per_day_paise: z.number().int().min(0).default(0),
  maintenance_waived: z.boolean().default(false),
  electricity_waived: z.boolean().default(false),
  waiver_reason: z.string().trim().nullable().optional(),
  reason: z.string().trim().min(3, "Audit reason must be at least 3 characters"),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(["admin", "billing_staff"]);
  if (!auth.ok) return auth.response;
  const { id } = await context.params;

  try {
    const body = editBillSchema.parse(await request.json());
    const { data, error } = await auth.supabase.rpc("edit_bill", {
      p_bill_id: id,
      p_actor_id: auth.profile.id,
      p_past_reading: body.past_reading,
      p_current_reading: body.current_reading,
      p_units_consumed: body.units_consumed,
      p_free_units_applied: body.free_units_applied,
      p_chargeable_units: body.chargeable_units,
      p_electricity_rate_paise: body.electricity_rate_paise,
      p_electricity_amount_paise: body.electricity_amount_paise,
      p_maintenance_amount_paise: body.maintenance_amount_paise,
      p_adjustment_amount_paise: body.adjustment_amount_paise,
      p_due_date: body.due_date,
      p_late_penalty_per_day_paise: body.late_penalty_per_day_paise,
      p_maintenance_waived: body.maintenance_waived,
      p_electricity_waived: body.electricity_waived,
      p_waiver_reason: body.waiver_reason ?? null,
      p_reason: body.reason,
    });

    if (error || !data || !data[0]) {
      return NextResponse.json(
        { error: error?.message ?? "Failed to update bill" },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      billNumber: data[0].bill_number,
      totalCurrentPaise: data[0].total_current_paise,
      status: data[0].status,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid bill edit payload" },
      { status: 400 }
    );
  }
}
