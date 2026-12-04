import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { computeDueDateForPeriod } from "@/lib/dates";
import { computeBillDraft } from "@/lib/services/billingService";
import type { BillingMode } from "@/types/domain";

const generateBillSchema = z.object({
  unitId: z.string().uuid(),
  billingPeriod: z.string().regex(/^\d{4}-\d{2}$/),
  currentReading: z.number().int().min(0).nullable().optional(),
  meterResetConfirmed: z.boolean().optional(),
  maintenanceWaived: z.boolean().default(false),
  electricityWaived: z.boolean().default(false),
  waiverReason: z.string().trim().optional(),
  adjustmentPaise: z.number().int().default(0),
  freeUnitsOverride: z.number().int().min(0).nullable().optional(),
  billKind: z.enum(["regular", "supplementary", "reissue"]).default("regular"),
  correctionReason: z.string().trim().optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiAuth(["admin", "billing_staff"]);
  if (!auth.ok) return auth.response;

  try {
    const body = generateBillSchema.parse(await request.json());

    const [{ data: unit, error: uErr }, { data: openBals }] = await Promise.all([
      auth.supabase
        .from("units")
        .select(
          `
          *,
          building:buildings(*),
          billing_setup:unit_billing_setups(*)
        `
        )
        .eq("id", body.unitId)
        .single(),
      auth.supabase
        .from("opening_balances")
        .select("amount_paise, paid_paise, verification_status")
        .eq("unit_id", body.unitId),
    ]);

    if (uErr || !unit) {
      return NextResponse.json({ error: "Unit not found" }, { status: 404 });
    }

    const setup = Array.isArray(unit.billing_setup) ? unit.billing_setup[0] : unit.billing_setup;
    const building = unit.building;

    const billingMode: BillingMode = setup?.billing_mode ?? "combined";
    const maintenanceEligible = setup?.maintenance_eligible ?? true;
    const maintenanceRatePaise = setup?.maintenance_rate_paise ?? building.default_maintenance_rate_paise;
    const electricityEligible = setup?.electricity_eligible ?? true;
    const electricityRatePaise = setup?.electricity_rate_paise ?? building.default_electricity_rate_paise;
    const freeElectricityUnits =
      body.freeUnitsOverride !== undefined && body.freeUnitsOverride !== null
        ? body.freeUnitsOverride
        : (setup?.free_electricity_units ?? 0);
    const electricitySlabs = setup?.electricity_slabs_json ?? null;

    if (
      electricityEligible &&
      billingMode !== "maintenance_only" &&
      billingMode !== "waived" &&
      !body.electricityWaived &&
      (body.currentReading === null || body.currentReading === undefined)
    ) {
      return NextResponse.json(
        { error: "Current meter reading is required for electricity-enabled units (or mark electricity waived)." },
        { status: 400 }
      );
    }

    const unresolvedOpeningPaise = (openBals ?? []).reduce((sum, ob) => {
      const rem = Math.max(0, Number(ob.amount_paise) - Number(ob.paid_paise));
      return ob.verification_status === "unverified" ? sum + rem : sum;
    }, 0);

    const pastReading = unit.last_approved_reading ?? 0;
    const draft = computeBillDraft({
      billingMode,
      maintenanceEligible,
      maintenanceRatePaise,
      electricityEligible,
      electricityRatePaise,
      freeElectricityUnits,
      electricitySlabs: body.freeUnitsOverride !== undefined && body.freeUnitsOverride !== null ? null : electricitySlabs,
      pastReading: electricityEligible ? pastReading : null,
      currentReading: body.currentReading ?? null,
      meterResetConfirmed: body.meterResetConfirmed,
      maintenanceWaived: body.maintenanceWaived,
      electricityWaived: body.electricityWaived,
      adjustmentPaise: body.adjustmentPaise,
      unresolvedOpeningBalancePaise: unresolvedOpeningPaise,
    });

    const dueDay = setup?.due_day ?? building.default_due_day ?? 7;
    const dueDate = computeDueDateForPeriod(body.billingPeriod, dueDay);
    const latePenalty = setup?.late_penalty_per_day_paise ?? building.late_penalty_per_day_paise ?? 20000;

    const { data: rpcResult, error: rpcErr } = await auth.supabase.rpc("issue_bill", {
      p_unit_id: body.unitId,
      p_billing_period: body.billingPeriod,
      p_past_reading: electricityEligible ? pastReading : null,
      p_current_reading: body.currentReading ?? null,
      p_units_consumed: draft.unitsConsumed,
      p_electricity_rate_paise: electricityRatePaise,
      p_electricity_amount_paise: draft.electricityAmountPaise,
      p_maintenance_amount_paise: draft.maintenanceAmountPaise,
      p_adjustment_amount_paise: draft.adjustmentPaise,
      p_prior_dues_paise: unresolvedOpeningPaise,
      p_due_date: dueDate,
      p_late_penalty_per_day_paise: latePenalty,
      p_maintenance_waived: body.maintenanceWaived,
      p_electricity_waived: body.electricityWaived,
      p_waiver_reason: body.waiverReason ?? null,
      p_classification: draft.classification,
      p_needs_review: draft.needsReview,
      p_review_notes: draft.reviewReasons.join(" | ") || null,
      p_actor_id: auth.profile.id,
      p_bill_kind: body.billKind,
      p_correction_reason: body.correctionReason ?? null,
      p_free_units_applied: draft.freeUnitsApplied,
      p_chargeable_units: draft.chargeableUnits,
      p_slab_breakdown_json: draft.slabBreakdown.length > 0 ? draft.slabBreakdown : null,
    });

    if (rpcErr || !rpcResult || !rpcResult[0]) {
      return NextResponse.json(
        { error: rpcErr?.message ?? "Failed to issue bill" },
        { status: 400 }
      );
    }

    const issued = rpcResult[0];
    return NextResponse.json({
      billId: issued.bill_id,
      billNumber: issued.bill_number,
      alreadyExisted: issued.already_existed,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate bill";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
