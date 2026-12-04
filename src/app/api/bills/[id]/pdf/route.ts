import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { generateBillPdf } from "@/lib/pdf/generators";
import { formatDisplayPhone } from "@/lib/whatsapp";

export async function GET(
  request: Request,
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
          role, is_current, is_bill_recipient,
          contact:contacts(full_name, whatsapp_number)
        )
      )
    `
    )
    .eq("id", id)
    .single();

  if (error || !bill) {
    return NextResponse.json({ error: "Bill not found" }, { status: 404 });
  }

  const occupancies = (bill.unit?.occupancies ?? []) as Array<{
    role: string;
    is_current: boolean;
    is_bill_recipient: boolean;
    contact?: { full_name: string; whatsapp_number: string | null } | null;
  }>;
  const currentRecipient =
    occupancies.find((o) => o.is_current && o.is_bill_recipient) ??
    occupancies.find((o) => o.is_current);

  const pdfBytes = await generateBillPdf({
    billNumber: bill.bill_number,
    buildingName: bill.building.name,
    buildingAddress: bill.building.address,
    unitNumber: bill.unit.unit_number,
    unitType: bill.unit.unit_type,
    billingPeriod: bill.billing_period,
    classification: bill.classification,
    status: bill.status,
    issuedAt: bill.issued_at,
    dueDate: bill.due_date,
    latePenaltyPerDayPaise: bill.late_penalty_per_day_paise,
    pastReading: bill.past_reading,
    currentReading: bill.current_reading,
    unitsConsumed: bill.units_consumed,
    freeUnitsApplied: bill.free_units_applied ?? 0,
    chargeableUnits: bill.chargeable_units,
    slabBreakdown: bill.slab_breakdown_json,
    electricityRatePaise: bill.electricity_rate_paise,
    electricityAmountPaise: bill.electricity_amount_paise,
    maintenanceAmountPaise: bill.maintenance_amount_paise,
    adjustmentAmountPaise: bill.adjustment_amount_paise,
    priorDuesPaise: bill.prior_dues_paise,
    totalCurrentPaise: bill.total_current_paise,
    electricityPaidPaise: bill.electricity_paid_paise,
    maintenancePaidPaise: bill.maintenance_paid_paise,
    adjustmentPaidPaise: bill.adjustment_paid_paise,
    maintenanceWaived: bill.maintenance_waived,
    electricityWaived: bill.electricity_waived,
    waiverReason: bill.waiver_reason,
    recipientName: currentRecipient?.contact?.full_name ?? bill.recipient_name_snapshot,
    recipientRole: currentRecipient?.role ?? bill.recipient_role_snapshot,
    recipientWhatsapp: formatDisplayPhone(
      currentRecipient?.contact?.whatsapp_number ?? bill.recipient_whatsapp_snapshot
    ),
    paymentInstructions: bill.building.payment_instructions,
    meterNote: bill.unit.meter_note,
    hasMismatch: bill.has_arithmetic_mismatch,
    mismatchDetails: bill.mismatch_details,
  });

  const { searchParams } = new URL(request.url);
  const download = searchParams.get("download") === "1";
  const safeName = `${bill.bill_number}-${bill.unit.unit_number}.pdf`.replace(/[^a-zA-Z0-9._-]/g, "_");

  return new NextResponse(Buffer.from(pdfBytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}
