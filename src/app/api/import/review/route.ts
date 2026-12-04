import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";

export async function GET() {
  const auth = await requireApiAuth(["admin", "billing_staff"]);
  if (!auth.ok) return auth.response;

  const [{ data: importQueue }, { data: billQueue }, { data: units }] = await Promise.all([
    auth.supabase
      .from("import_entries")
      .select("*, building:buildings(id, code, name)")
      .eq("resolution_status", "needs_review")
      .order("created_at", { ascending: true }),
    auth.supabase
      .from("bills")
      .select("*, building:buildings(id, code, name), unit:units(id, unit_number, unit_type)")
      .eq("review_status", "needs_review")
      .neq("status", "void")
      .order("created_at", { ascending: true }),
    auth.supabase
      .from("units")
      .select("id, building_id, unit_number, unit_type")
      .order("unit_number", { ascending: true }),
  ]);

  return NextResponse.json({
    importQueue: importQueue ?? [],
    billQueue: billQueue ?? [],
    units: units ?? [],
  });
}

const resolveSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("import_entry"),
    entryId: z.string().uuid(),
    action: z.enum(["map_unit", "skip"]),
    unitNumber: z.string().trim().min(1).optional(),
    unitType: z.enum(["flat", "shop", "combined"]).optional(),
    occupantName: z.string().trim().optional(),
    note: z.string().trim().optional(),
  }),
  z.object({
    kind: z.literal("bill_mismatch"),
    billId: z.string().uuid(),
    action: z.enum(["approve_printed", "adjust_to_computed"]),
    reason: z.string().trim().min(1),
  }),
]);

export async function POST(request: Request) {
  const auth = await requireApiAuth(["admin", "billing_staff"]);
  if (!auth.ok) return auth.response;

  try {
    const parsed = resolveSchema.parse(await request.json());

    if (parsed.kind === "import_entry") {
      const { data: entry, error: eErr } = await auth.supabase
        .from("import_entries")
        .select("*, building:buildings(id, code)")
        .eq("id", parsed.entryId)
        .single();
      if (eErr || !entry) {
        return NextResponse.json({ error: "Import entry not found" }, { status: 404 });
      }

      if (parsed.action === "skip") {
        await auth.supabase
          .from("import_entries")
          .update({
            resolution_status: "skipped",
            resolution_action: parsed.note ?? "Skipped by staff",
            resolved_by: auth.profile.id,
            resolved_at: new Date().toISOString(),
          })
          .eq("id", entry.id);
        return NextResponse.json({ ok: true });
      }

      const targetUnitNumber = parsed.unitNumber ?? entry.normalized_unit_number;
      if (!targetUnitNumber) {
        return NextResponse.json({ error: "Unit number is required to map entry" }, { status: 400 });
      }

      // Find or create unit
      let { data: unit } = await auth.supabase
        .from("units")
        .select("id")
        .eq("building_id", entry.building_id)
        .eq("unit_number", targetUnitNumber)
        .maybeSingle();

      if (!unit) {
        const { data: createdUnit, error: uErr } = await auth.supabase
          .from("units")
          .insert({
            building_id: entry.building_id,
            unit_number: targetUnitNumber,
            unit_type: parsed.unitType ?? (targetUnitNumber === "4th,4,5" ? "combined" : "flat"),
            last_approved_reading: entry.present_reading,
            last_reading_date: entry.present_reading !== null ? "2026-11-30" : null,
          })
          .select("id")
          .single();
        if (uErr || !createdUnit) {
          return NextResponse.json({ error: uErr?.message ?? "Failed to create unit" }, { status: 400 });
        }
        unit = createdUnit;

        await auth.supabase.from("unit_billing_setups").upsert(
          {
            unit_id: unit.id,
            billing_mode: "combined",
            maintenance_eligible: true,
            maintenance_rate_paise: entry.maintenance_amount_paise || 200000,
            electricity_eligible: true,
            electricity_rate_paise: entry.rate_paise || 1000,
            due_day: 9,
            late_penalty_per_day_paise: 20000,
            updated_by: auth.profile.id,
          },
          { onConflict: "unit_id", ignoreDuplicates: true }
        );
      }

      // Save occupant hint if present
      const occName = parsed.occupantName || entry.occupant_name_hint;
      if (occName) {
        const { data: existingOcc } = await auth.supabase
          .from("unit_occupancies")
          .select("id")
          .eq("unit_id", unit.id)
          .eq("is_current", true)
          .maybeSingle();
        if (!existingOcc) {
          const { data: contact } = await auth.supabase
            .from("contacts")
            .insert({ full_name: occName, notes: "Resolved from Nov 2026 review queue" })
            .select("id")
            .single();
          if (contact) {
            await auth.supabase.from("unit_occupancies").insert({
              unit_id: unit.id,
              contact_id: contact.id,
              role: "tenant",
              is_current: true,
              is_bill_recipient: true,
            });
          }
        }
      }

      // Issue bill for the resolved import entry if not already created
      const { data: existingBill } = await auth.supabase
        .from("bills")
        .select("id")
        .eq("unit_id", unit.id)
        .eq("billing_period", "2026-11")
        .eq("bill_kind", "regular")
        .neq("status", "void")
        .maybeSingle();

      if (!existingBill) {
        const { count } = await auth.supabase
          .from("bills")
          .select("id", { count: "exact", head: true });
        const billNum = `INV-202611-${String((count ?? 0) + 1).padStart(4, "0")}`;
        const totalCurrent = entry.electricity_amount_paise + entry.maintenance_amount_paise;

        await auth.supabase.from("bills").insert({
          bill_number: billNum,
          building_id: entry.building_id,
          unit_id: unit.id,
          billing_period: "2026-11",
          bill_kind: "regular",
          classification: entry.classification,
          status: totalCurrent === 0 ? "paid" : "issued",
          past_reading: entry.past_reading,
          current_reading: entry.present_reading,
          units_consumed: entry.printed_units ?? entry.computed_units,
          electricity_rate_paise: entry.rate_paise ?? 1000,
          electricity_amount_paise: entry.electricity_amount_paise,
          maintenance_amount_paise: entry.maintenance_amount_paise,
          adjustment_amount_paise: 0,
          prior_dues_paise: entry.prior_dues_paise,
          total_current_paise: totalCurrent,
          printed_total_paise: entry.printed_total_paise,
          due_date: entry.due_date,
          late_penalty_per_day_paise: entry.late_penalty_per_day_paise ?? 20000,
          source_import_entry_id: entry.id,
          has_arithmetic_mismatch: entry.has_arithmetic_mismatch,
          review_status: "resolved",
          review_notes: parsed.note ?? `Mapped to ${targetUnitNumber}`,
          receipt_verification_status: "unverified",
          issued_by: auth.profile.id,
        });
      }

      await auth.supabase
        .from("import_entries")
        .update({
          resolved_unit_id: unit.id,
          normalized_unit_number: targetUnitNumber,
          resolution_status: "resolved",
          resolution_action: parsed.note ?? `Mapped to ${targetUnitNumber}`,
          resolved_by: auth.profile.id,
          resolved_at: new Date().toISOString(),
        })
        .eq("id", entry.id);

      return NextResponse.json({ ok: true, unitId: unit.id });
    }

    // Resolve bill mismatch
    const { data: bill, error: bErr } = await auth.supabase
      .from("bills")
      .select("*")
      .eq("id", parsed.billId)
      .single();
    if (bErr || !bill) {
      return NextResponse.json({ error: "Bill not found" }, { status: 404 });
    }

    if (parsed.action === "approve_printed") {
      const nextStatus =
        bill.electricity_paid_paise + bill.maintenance_paid_paise >= bill.total_current_paise
          ? bill.total_current_paise === 0
            ? "paid"
            : "paid"
          : bill.electricity_paid_paise + bill.maintenance_paid_paise > 0
            ? "partially_paid"
            : "issued";

      await auth.supabase
        .from("bills")
        .update({
          review_status: "resolved",
          review_notes: parsed.reason,
          status: nextStatus,
        })
        .eq("id", bill.id);

      await auth.supabase.from("bill_audit_logs").insert({
        bill_id: bill.id,
        action: "review_approved_printed",
        actor_id: auth.profile.id,
        reason: parsed.reason,
        before_json: bill,
      });

      return NextResponse.json({ ok: true });
    }

    // Adjust to computed units = (current - past) * rate
    if (bill.past_reading === null || bill.current_reading === null) {
      return NextResponse.json({ error: "Cannot compute units without past and current readings" }, { status: 400 });
    }
    const computedUnits = Math.abs(bill.current_reading - bill.past_reading);
    const rate = bill.electricity_rate_paise || 1000;
    const newElec = computedUnits * rate;
    const newTotal = newElec + bill.maintenance_amount_paise + bill.adjustment_amount_paise;

    await auth.supabase
      .from("bills")
      .update({
        units_consumed: computedUnits,
        electricity_amount_paise: newElec,
        total_current_paise: newTotal,
        review_status: "resolved",
        review_notes: parsed.reason,
        status: "issued",
      })
      .eq("id", bill.id);

    await auth.supabase.from("bill_audit_logs").insert({
      bill_id: bill.id,
      action: "review_adjusted_to_computed",
      actor_id: auth.profile.id,
      reason: parsed.reason,
      before_json: {
        units_consumed: bill.units_consumed,
        electricity_amount_paise: bill.electricity_amount_paise,
        total_current_paise: bill.total_current_paise,
      },
      after_json: {
        units_consumed: computedUnits,
        electricity_amount_paise: newElec,
        total_current_paise: newTotal,
      },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to resolve review item";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
