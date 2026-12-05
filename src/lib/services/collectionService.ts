import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIST } from "@/lib/dates";

export interface PendingPayerItem {
  unitId: string;
  buildingId: string;
  buildingName: string;
  unitNumber: string;
  unitType: string;
  isVacant: boolean;
  owner: { name: string; whatsapp: string | null } | null;
  tenant: { name: string; whatsapp: string | null } | null;
  recipientRole: "owner" | "tenant" | null;
  maintenanceDuePaise: number;
  electricityDuePaise: number;
  adjustmentDuePaise: number;
  priorDuesPaise: number;
  totalDuePaise: number;
  unpaidBillsCount: number;
  earliestDueDate: string | null;
  isOverdue: boolean;
  hasUnverifiedImported: boolean;
  meterReading: string | null;
}

export async function fetchPendingPayers(
  supabase: SupabaseClient,
  buildingId?: string
): Promise<PendingPayerItem[]> {
  let unitsQ = supabase
    .from("units")
    .select(
      `
      id, building_id, unit_number, unit_type, is_vacant,
      building:buildings(id, name),
      occupancies:unit_occupancies(
        role, is_current, is_bill_recipient,
        contact:contacts(full_name, whatsapp_number)
      )
    `
    )
    .order("unit_number");
  if (buildingId) unitsQ = unitsQ.eq("building_id", buildingId);

  let billsQ = supabase
    .from("bills")
    .select(
      "id, unit_id, billing_period, due_date, receipt_verification_status, past_reading, current_reading, units_consumed, electricity_amount_paise, electricity_paid_paise, maintenance_amount_paise, maintenance_paid_paise, adjustment_amount_paise, adjustment_paid_paise"
    )
    .neq("status", "void")
    .neq("status", "paid")
    .order("billing_period", { ascending: false });
  if (buildingId) billsQ = billsQ.eq("building_id", buildingId);

  let obQ = supabase
    .from("opening_balances")
    .select("id, unit_id, amount_paise, paid_paise, verification_status");
  if (buildingId) obQ = obQ.eq("building_id", buildingId);

  const [{ data: units }, { data: bills }, { data: openings }] = await Promise.all([
    unitsQ,
    billsQ,
    obQ,
  ]);

  const today = todayIST();
  const unitMap = new Map<string, PendingPayerItem>();

  for (const u of units ?? []) {
    const occs = (u.occupancies ?? []) as unknown as Array<{
      role: "owner" | "tenant";
      is_current: boolean;
      is_bill_recipient: boolean;
      contact: { full_name: string; whatsapp_number: string | null } | null;
    }>;
    const curOwner = occs.find((o) => o.is_current && o.role === "owner");
    const curTenant = occs.find((o) => o.is_current && o.role === "tenant");
    const recipient = occs.find((o) => o.is_current && o.is_bill_recipient);
    const bld = Array.isArray(u.building) ? u.building[0] : u.building;

    unitMap.set(u.id, {
      unitId: u.id,
      buildingId: u.building_id,
      buildingName: bld?.name ?? "",
      unitNumber: u.unit_number,
      unitType: u.unit_type,
      isVacant: u.is_vacant,
      owner: curOwner?.contact
        ? { name: curOwner.contact.full_name, whatsapp: curOwner.contact.whatsapp_number }
        : null,
      tenant: curTenant?.contact
        ? { name: curTenant.contact.full_name, whatsapp: curTenant.contact.whatsapp_number }
        : null,
      recipientRole: recipient?.role ?? (curTenant ? "tenant" : curOwner ? "owner" : null),
      maintenanceDuePaise: 0,
      electricityDuePaise: 0,
      adjustmentDuePaise: 0,
      priorDuesPaise: 0,
      totalDuePaise: 0,
      unpaidBillsCount: 0,
      earliestDueDate: null,
      isOverdue: false,
      hasUnverifiedImported: false,
      meterReading: null,
    });
  }

  for (const b of bills ?? []) {
    const item = unitMap.get(b.unit_id);
    if (!item) continue;
    const mDue = Math.max(0, Number(b.maintenance_amount_paise) - Number(b.maintenance_paid_paise));
    const eDue = Math.max(0, Number(b.electricity_amount_paise) - Number(b.electricity_paid_paise));
    const aDue = Math.max(0, Number(b.adjustment_amount_paise) - Number(b.adjustment_paid_paise));
    const sum = mDue + eDue + aDue;
    if (sum <= 0) continue;

    if (!item.meterReading && (b.past_reading !== null || b.current_reading !== null)) {
      if (b.past_reading !== null && b.current_reading !== null) {
        const u = b.units_consumed ?? Math.max(0, Number(b.current_reading) - Number(b.past_reading));
        item.meterReading = `${u} u • ${b.past_reading} | ${b.current_reading}`;
      } else if (b.current_reading !== null) {
        item.meterReading = `Curr: ${b.current_reading}`;
      } else {
        item.meterReading = `Prev: ${b.past_reading}`;
      }
    }

    item.maintenanceDuePaise += mDue;
    item.electricityDuePaise += eDue;
    item.adjustmentDuePaise += aDue;
    item.totalDuePaise += sum;
    item.unpaidBillsCount += 1;
    if (b.receipt_verification_status === "unverified") {
      item.hasUnverifiedImported = true;
    }
    if (b.due_date) {
      if (!item.earliestDueDate || b.due_date < item.earliestDueDate) {
        item.earliestDueDate = b.due_date;
      }
      if (b.due_date < today) {
        item.isOverdue = true;
      }
    }
  }

  for (const ob of openings ?? []) {
    const item = unitMap.get(ob.unit_id);
    if (!item) continue;
    const rem = Math.max(0, Number(ob.amount_paise) - Number(ob.paid_paise));
    if (rem <= 0) continue;
    item.priorDuesPaise += rem;
    item.totalDuePaise += rem;
    if (ob.verification_status === "unverified") {
      item.hasUnverifiedImported = true;
    }
  }

  return Array.from(unitMap.values())
    .filter((i) => i.totalDuePaise > 0)
    .sort((a, b) => b.totalDuePaise - a.totalDuePaise);
}
