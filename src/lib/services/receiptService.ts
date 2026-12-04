import type { SupabaseClient } from "@supabase/supabase-js";
import { formatPeriodLabel } from "@/lib/dates";
import type { ReceiptPdfInput } from "@/lib/pdf/generators";

export async function fetchReceiptPayload(
  supabase: SupabaseClient,
  collectionId: string
): Promise<{ payload: ReceiptPdfInput; unitNumber: string } | null> {
  const { data: col, error } = await supabase
    .from("collections")
    .select(
      `
      *,
      building:buildings(name),
      unit:units(unit_number),
      allocations:collection_allocations(
        charge_head, amount_paise,
        bill:bills(bill_number, billing_period),
        opening_balance:opening_balances(source_period)
      )
    `
    )
    .eq("id", collectionId)
    .single();

  if (error || !col) return null;

  const [{ data: unitBills }, { data: unitOpenings }] = await Promise.all([
    supabase
      .from("bills")
      .select(
        "electricity_amount_paise, electricity_paid_paise, maintenance_amount_paise, maintenance_paid_paise, adjustment_amount_paise, adjustment_paid_paise"
      )
      .eq("unit_id", col.unit_id)
      .neq("status", "void"),
    supabase
      .from("opening_balances")
      .select("amount_paise, paid_paise")
      .eq("unit_id", col.unit_id),
  ]);

  let maintenanceRemainingPaise = 0;
  let electricityRemainingPaise = 0;
  let adjustmentRemainingPaise = 0;
  for (const b of unitBills ?? []) {
    maintenanceRemainingPaise += Math.max(
      0,
      Number(b.maintenance_amount_paise) - Number(b.maintenance_paid_paise)
    );
    electricityRemainingPaise += Math.max(
      0,
      Number(b.electricity_amount_paise) - Number(b.electricity_paid_paise)
    );
    adjustmentRemainingPaise += Math.max(
      0,
      Number(b.adjustment_amount_paise) - Number(b.adjustment_paid_paise)
    );
  }

  let priorDuesRemainingPaise = 0;
  for (const ob of unitOpenings ?? []) {
    priorDuesRemainingPaise += Math.max(0, Number(ob.amount_paise) - Number(ob.paid_paise));
  }

  const totalRemainingPaise =
    maintenanceRemainingPaise +
    electricityRemainingPaise +
    adjustmentRemainingPaise +
    priorDuesRemainingPaise;

  const allocations = (
    (col.allocations ?? []) as Array<{
      charge_head: string;
      amount_paise: number;
      bill?: { bill_number: string; billing_period: string } | null;
      opening_balance?: { source_period: string } | null;
    }>
  ).map((a) => ({
    label: a.bill
      ? `${a.bill.bill_number} (${formatPeriodLabel(a.bill.billing_period)})`
      : `Opening Balance (${a.opening_balance?.source_period ?? "Prior"})`,
    chargeHead: a.charge_head,
    amountPaise: Number(a.amount_paise),
  }));

  const unitNumber = col.unit?.unit_number ?? "unit";

  return {
    unitNumber,
    payload: {
      receiptNumber: col.receipt_number,
      buildingName: col.building.name,
      unitNumber,
      collectionDate: col.collection_date,
      amountPaise: Number(col.amount_paise),
      paymentMode: col.payment_mode,
      referenceNumber: col.reference_number,
      collectedByName: col.collected_by_name,
      status: col.status,
      reversalReason: col.reversal_reason,
      notes: col.notes,
      allocations,
      remainingBreakdown: {
        maintenanceRemainingPaise,
        electricityRemainingPaise,
        adjustmentRemainingPaise,
        priorDuesRemainingPaise,
        totalRemainingPaise,
      },
    },
  };
}
