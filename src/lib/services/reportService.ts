import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIST } from "@/lib/dates";
import type {
  InDepthWorkbookInput,
  ReportExportPayload,
} from "@/lib/excel/reportExporter";
import type { PendingPayerItem } from "@/lib/services/collectionService";
import { compareUnitNumbers } from "@/lib/units/unitOrder";

export type ReportType =
  | "building_summary"
  | "flat_ledger"
  | "daily_collections"
  | "collector_summary"
  | "outstanding_dues"
  | "bills_register";

export interface ReportFilters {
  billPeriod?: string;
  buildingId?: string;
  unitId?: string;
  fromDate?: string;
  toDate?: string;
  collectorName?: string;
  paymentMode?: string;
}

export async function fetchDashboardAndReports(
  supabase: SupabaseClient,
  filters: ReportFilters
) {
  let billsQuery = supabase
    .from("bills")
    .select(
      "*, building:buildings(id, code, name), unit:units(id, unit_number, unit_type, is_vacant)"
    )
    .neq("status", "void")
    .order("billing_period", { ascending: false });

  if (filters.billPeriod) billsQuery = billsQuery.eq("billing_period", filters.billPeriod);
  if (filters.buildingId) billsQuery = billsQuery.eq("building_id", filters.buildingId);
  if (filters.unitId) billsQuery = billsQuery.eq("unit_id", filters.unitId);

  let openingsQuery = supabase
    .from("opening_balances")
    .select("*, building:buildings(id, code, name), unit:units(id, unit_number)");
  if (filters.buildingId) openingsQuery = openingsQuery.eq("building_id", filters.buildingId);
  if (filters.unitId) openingsQuery = openingsQuery.eq("unit_id", filters.unitId);

  let colQuery = supabase
    .from("collections")
    .select(
      `
      *,
      building:buildings(id, code, name),
      unit:units(id, unit_number),
      allocations:collection_allocations(charge_head, amount_paise, bill_id, opening_balance_id)
    `
    )
    .eq("status", "posted")
    .order("collection_date", { ascending: false });

  if (filters.buildingId) colQuery = colQuery.eq("building_id", filters.buildingId);
  if (filters.unitId) colQuery = colQuery.eq("unit_id", filters.unitId);
  if (filters.fromDate) colQuery = colQuery.gte("collection_date", filters.fromDate);
  if (filters.toDate) colQuery = colQuery.lte("collection_date", filters.toDate);
  if (filters.paymentMode) colQuery = colQuery.eq("payment_mode", filters.paymentMode);
  if (filters.collectorName) colQuery = colQuery.ilike("collected_by_name", `%${filters.collectorName}%`);

  let unitsQuery = supabase
    .from("units")
    .select(
      "id, building_id, unit_number, unit_type, is_vacant, occupancies:unit_occupancies(role, is_current, contact:contacts(full_name, whatsapp_number))"
    );
  if (filters.buildingId) unitsQuery = unitsQuery.eq("building_id", filters.buildingId);
  if (filters.unitId) unitsQuery = unitsQuery.eq("id", filters.unitId);

  const [{ data: buildings }, { data: units }, { data: bills }, { data: openings }, { data: collections }] =
    await Promise.all([
      supabase.from("buildings").select("id, code, name").order("name"),
      unitsQuery,
      billsQuery,
      openingsQuery,
      colQuery,
    ]);

  const unitRows = units ?? [];
  const billRows = bills ?? [];
  const openingRows = openings ?? [];
  const colRows = collections ?? [];
  const today = todayIST();

  // Map unit occupancies & building lookup for quick access
  const buildingNameById = new Map<string, string>(
    (buildings ?? []).map((b) => [b.id, b.name])
  );
  const unitContactMap = new Map<
    string,
    {
      ownerName: string | null;
      ownerWhatsapp: string | null;
      tenantName: string | null;
      tenantWhatsapp: string | null;
    }
  >();
  for (const u of unitRows) {
    const occs = (u.occupancies ?? []) as unknown as Array<{
      role: string;
      is_current: boolean;
      contact: { full_name: string; whatsapp_number: string | null } | null;
    }>;
    const owner = occs.find((o) => o.is_current && o.role === "owner")?.contact ?? null;
    const tenant = occs.find((o) => o.is_current && o.role === "tenant")?.contact ?? null;
    unitContactMap.set(u.id, {
      ownerName: owner?.full_name ?? null,
      ownerWhatsapp: owner?.whatsapp_number ?? null,
      tenantName: tenant?.full_name ?? null,
      tenantWhatsapp: tenant?.whatsapp_number ?? null,
    });
  }

  // Dashboard Summary Cards
  let billedMaintenancePaise = 0;
  let billedElectricityPaise = 0;
  let billedAdjustmentPaise = 0;
  let confirmedMaintDuePaise = 0;
  let confirmedElecDuePaise = 0;
  let confirmedAdjDuePaise = 0;
  let unreconciledImportedPaise = 0;

  for (const b of billRows) {
    const maint = Number(b.maintenance_amount_paise);
    const elec = Number(b.electricity_amount_paise);
    const adj = Number(b.adjustment_amount_paise);
    const maintRem = Math.max(0, maint - Number(b.maintenance_paid_paise));
    const elecRem = Math.max(0, elec - Number(b.electricity_paid_paise));
    const adjRem = Math.max(0, adj - Number(b.adjustment_paid_paise));

    billedMaintenancePaise += maint;
    billedElectricityPaise += elec;
    billedAdjustmentPaise += adj;

    if (b.receipt_verification_status === "unverified") {
      unreconciledImportedPaise += maintRem + elecRem + adjRem;
    } else {
      confirmedMaintDuePaise += maintRem;
      confirmedElecDuePaise += elecRem;
      confirmedAdjDuePaise += adjRem;
    }
  }

  for (const ob of openingRows) {
    const rem = Math.max(0, Number(ob.amount_paise) - Number(ob.paid_paise));
    if (ob.verification_status === "unverified") {
      unreconciledImportedPaise += rem;
    } else {
      confirmedAdjDuePaise += rem;
    }
  }

  let collectedMaintenancePaise = 0;
  let collectedElectricityPaise = 0;
  let collectedOtherPaise = 0;
  const paymentModeBreakdown = {
    cashPaise: 0,
    upiPaise: 0,
    bankTransferPaise: 0,
    chequePaise: 0,
  };

  for (const c of colRows) {
    const cAmt = Number(c.amount_paise);
    if (c.payment_mode === "cash") paymentModeBreakdown.cashPaise += cAmt;
    else if (c.payment_mode === "upi") paymentModeBreakdown.upiPaise += cAmt;
    else if (c.payment_mode === "bank_transfer") paymentModeBreakdown.bankTransferPaise += cAmt;
    else if (c.payment_mode === "cheque") paymentModeBreakdown.chequePaise += cAmt;

    for (const a of (c.allocations ?? []) as Array<{ charge_head: string; amount_paise: number }>) {
      const amt = Number(a.amount_paise);
      if (a.charge_head === "maintenance") collectedMaintenancePaise += amt;
      else if (a.charge_head === "electricity") collectedElectricityPaise += amt;
      else collectedOtherPaise += amt;
    }
  }

  let overduePaise = 0;
  let overdueBillsCount = 0;
  let reviewBillsCount = 0;
  for (const b of billRows) {
    if (b.review_status === "needs_review") reviewBillsCount += 1;
    const rem =
      Math.max(0, Number(b.maintenance_amount_paise) - Number(b.maintenance_paid_paise)) +
      Math.max(0, Number(b.electricity_amount_paise) - Number(b.electricity_paid_paise)) +
      Math.max(0, Number(b.adjustment_amount_paise) - Number(b.adjustment_paid_paise));
    if (rem > 0 && b.due_date && b.due_date < today) {
      overduePaise += rem;
      overdueBillsCount += 1;
    }
  }

  const totalBilledPaise = billedMaintenancePaise + billedElectricityPaise + billedAdjustmentPaise;
  const totalCollectedPaise =
    collectedMaintenancePaise + collectedElectricityPaise + collectedOtherPaise;
  const confirmedOutstandingPaise =
    confirmedMaintDuePaise + confirmedElecDuePaise + confirmedAdjDuePaise;
  const collectionRatePct =
    totalBilledPaise > 0
      ? Math.round((totalCollectedPaise / totalBilledPaise) * 1000) / 10
      : 0;
  const unitsCount = unitRows.length;
  const vacantUnitsCount = unitRows.filter((u) => u.is_vacant).length;

  // Monthly Billed vs Collected chart
  const monthMap = new Map<
    string,
    { month: string; billedPaise: number; collectedPaise: number }
  >();
  for (const b of billRows) {
    const key = b.billing_period as string;
    const entry = monthMap.get(key) ?? { month: key, billedPaise: 0, collectedPaise: 0 };
    entry.billedPaise += Number(b.total_current_paise);
    monthMap.set(key, entry);
  }
  for (const c of colRows) {
    const key = String(c.collection_date).slice(0, 7);
    const entry = monthMap.get(key) ?? { month: key, billedPaise: 0, collectedPaise: 0 };
    entry.collectedPaise += Number(c.amount_paise);
    monthMap.set(key, entry);
  }
  const monthlyChart = Array.from(monthMap.values()).sort((a, b) =>
    a.month.localeCompare(b.month)
  );

  // Building Summary & Building-wise Dues chart
  const buildingSummaryMap = new Map<
    string,
    {
      buildingId: string;
      buildingName: string;
      buildingCode: string;
      billsCount: number;
      maintenanceBilledPaise: number;
      electricityBilledPaise: number;
      totalBilledPaise: number;
      maintenanceCollectedPaise: number;
      electricityCollectedPaise: number;
      totalCollectedPaise: number;
      confirmedOutstandingPaise: number;
      unreconciledImportedPaise: number;
    }
  >();

  for (const bld of buildings ?? []) {
    buildingSummaryMap.set(bld.id, {
      buildingId: bld.id,
      buildingName: bld.name,
      buildingCode: bld.code,
      billsCount: 0,
      maintenanceBilledPaise: 0,
      electricityBilledPaise: 0,
      totalBilledPaise: 0,
      maintenanceCollectedPaise: 0,
      electricityCollectedPaise: 0,
      totalCollectedPaise: 0,
      confirmedOutstandingPaise: 0,
      unreconciledImportedPaise: 0,
    });
  }

  for (const b of billRows) {
    const row = buildingSummaryMap.get(b.building_id);
    if (!row) continue;
    row.billsCount += 1;
    row.maintenanceBilledPaise += Number(b.maintenance_amount_paise);
    row.electricityBilledPaise += Number(b.electricity_amount_paise);
    row.totalBilledPaise += Number(b.total_current_paise);
    const rem =
      Math.max(0, Number(b.maintenance_amount_paise) - Number(b.maintenance_paid_paise)) +
      Math.max(0, Number(b.electricity_amount_paise) - Number(b.electricity_paid_paise)) +
      Math.max(0, Number(b.adjustment_amount_paise) - Number(b.adjustment_paid_paise));
    if (b.receipt_verification_status === "unverified") {
      row.unreconciledImportedPaise += rem;
    } else {
      row.confirmedOutstandingPaise += rem;
    }
  }

  for (const ob of openingRows) {
    const row = buildingSummaryMap.get(ob.building_id);
    if (!row) continue;
    const rem = Math.max(0, Number(ob.amount_paise) - Number(ob.paid_paise));
    if (ob.verification_status === "unverified") row.unreconciledImportedPaise += rem;
    else row.confirmedOutstandingPaise += rem;
  }

  for (const c of colRows) {
    const row = buildingSummaryMap.get(c.building_id);
    if (!row) continue;
    row.totalCollectedPaise += Number(c.amount_paise);
    for (const a of (c.allocations ?? []) as Array<{ charge_head: string; amount_paise: number }>) {
      if (a.charge_head === "maintenance") row.maintenanceCollectedPaise += Number(a.amount_paise);
      if (a.charge_head === "electricity") row.electricityCollectedPaise += Number(a.amount_paise);
    }
  }

  const buildingSummary = Array.from(buildingSummaryMap.values()).map((b) => ({
    ...b,
    collectionRatePct:
      b.totalBilledPaise > 0
        ? Math.round((b.totalCollectedPaise / b.totalBilledPaise) * 1000) / 10
        : 0,
  }));

  const billById = new Map(billRows.map((b) => [b.id, b]));

  // Daily Collections report rows
  const dailyCollections = colRows.map((c) => {
    const allocs = (c.allocations ?? []) as Array<{
      charge_head: string;
      amount_paise: number;
      bill_id?: string | null;
    }>;
    const maintPaid = allocs
      .filter((a) => a.charge_head === "maintenance")
      .reduce((s, a) => s + Number(a.amount_paise), 0);
    const elecPaid = allocs
      .filter((a) => a.charge_head === "electricity")
      .reduce((s, a) => s + Number(a.amount_paise), 0);
    const otherPaid = allocs
      .filter((a) => a.charge_head !== "maintenance" && a.charge_head !== "electricity")
      .reduce((s, a) => s + Number(a.amount_paise), 0);

    let meterReading: string | null = null;
    for (const a of allocs) {
      if (!a.bill_id) continue;
      const b = billById.get(a.bill_id);
      if (b && (b.past_reading !== null || b.current_reading !== null)) {
        if (b.past_reading !== null && b.current_reading !== null) {
          const u = b.units_consumed ?? Math.max(0, Number(b.current_reading) - Number(b.past_reading));
          meterReading = `${u} u • ${b.past_reading} | ${b.current_reading}`;
        } else if (b.current_reading !== null) {
          meterReading = `Curr: ${b.current_reading}`;
        } else {
          meterReading = `Prev: ${b.past_reading}`;
        }
        break;
      }
    }

    return {
      collectionId: c.id,
      receiptNumber: c.receipt_number,
      collectionDate: c.collection_date,
      buildingId: c.building_id,
      buildingName: c.building?.name ?? "",
      unitId: c.unit_id,
      unitNumber: c.unit?.unit_number ?? "",
      paymentMode: c.payment_mode,
      referenceNumber: c.reference_number ?? "",
      collectorName: c.collected_by_name,
      maintenancePaidPaise: maintPaid,
      electricityPaidPaise: elecPaid,
      otherPaidPaise: otherPaid,
      amountPaise: Number(c.amount_paise),
      meterReading,
    };
  });

  // Collector Summary report rows
  const collectorMap = new Map<
    string,
    {
      collectorName: string;
      receiptCount: number;
      cashPaise: number;
      upiPaise: number;
      bankTransferPaise: number;
      chequePaise: number;
      maintenancePaise: number;
      electricityPaise: number;
      totalPaise: number;
    }
  >();
  for (const dc of dailyCollections) {
    const item = collectorMap.get(dc.collectorName) ?? {
      collectorName: dc.collectorName,
      receiptCount: 0,
      cashPaise: 0,
      upiPaise: 0,
      bankTransferPaise: 0,
      chequePaise: 0,
      maintenancePaise: 0,
      electricityPaise: 0,
      totalPaise: 0,
    };
    item.receiptCount += 1;
    if (dc.paymentMode === "cash") item.cashPaise += dc.amountPaise;
    if (dc.paymentMode === "upi") item.upiPaise += dc.amountPaise;
    if (dc.paymentMode === "bank_transfer") item.bankTransferPaise += dc.amountPaise;
    if (dc.paymentMode === "cheque") item.chequePaise += dc.amountPaise;
    item.maintenancePaise += dc.maintenancePaidPaise;
    item.electricityPaise += dc.electricityPaidPaise;
    item.totalPaise += dc.amountPaise;
    collectorMap.set(dc.collectorName, item);
  }
  const collectorSummary = Array.from(collectorMap.values());

  // Outstanding Dues report rows
  const outstandingDues = billRows
    .map((b) => {
      const maintDue = Math.max(0, Number(b.maintenance_amount_paise) - Number(b.maintenance_paid_paise));
      const elecDue = Math.max(0, Number(b.electricity_amount_paise) - Number(b.electricity_paid_paise));
      const adjDue = Math.max(0, Number(b.adjustment_amount_paise) - Number(b.adjustment_paid_paise));
      const totalDue = maintDue + elecDue + adjDue;
      const contacts = unitContactMap.get(b.unit_id);
      return {
        billId: b.id,
        billNumber: b.bill_number,
        buildingId: b.building_id,
        buildingName: b.building?.name ?? "",
        unitId: b.unit_id,
        unitNumber: b.unit?.unit_number ?? "",
        ownerName: contacts?.ownerName ?? "",
        tenantName: contacts?.tenantName ?? "",
        billingPeriod: b.billing_period,
        dueDate: b.due_date,
        isOverdue: Boolean(b.due_date && b.due_date < today && totalDue > 0),
        status: b.status,
        verificationStatus: b.receipt_verification_status,
        maintenanceDuePaise: maintDue,
        electricityDuePaise: elecDue,
        adjustmentDuePaise: adjDue,
        totalDuePaise: totalDue,
        pastReading: b.past_reading,
        currentReading: b.current_reading,
        unitsConsumed: b.units_consumed,
      };
    })
    .filter((r) => r.totalDuePaise > 0)
    .sort((a, b) => {
      const bCmp = a.buildingName.localeCompare(b.buildingName);
      return bCmp !== 0 ? bCmp : compareUnitNumbers(a.unitNumber, b.unitNumber, a.buildingName);
    });

  const billsRegister = billRows.map((b) => {
    const paidPaise =
      Number(b.maintenance_paid_paise) +
      Number(b.electricity_paid_paise) +
      Number(b.adjustment_paid_paise);
    const remainingPaise = Math.max(0, Number(b.total_current_paise) - paidPaise);
    return {
      billId: b.id,
      billNumber: b.bill_number,
      buildingId: b.building_id,
      buildingName: b.building?.name ?? "",
      unitId: b.unit_id,
      unitNumber: b.unit?.unit_number ?? "",
      billingPeriod: b.billing_period,
      classification: b.classification,
      dueDate: b.due_date,
      status: b.status,
      reviewStatus: b.review_status,
      pastReading: b.past_reading,
      currentReading: b.current_reading,
      unitsConsumed: b.units_consumed,
      electricityRatePaise: Number(b.electricity_rate_paise),
      maintenanceAmountPaise: Number(b.maintenance_amount_paise),
      electricityAmountPaise: Number(b.electricity_amount_paise),
      totalCurrentPaise: Number(b.total_current_paise),
      paidPaise,
      remainingPaise,
    };
  }).sort((a, b) => {
    const pCmp = b.billingPeriod.localeCompare(a.billingPeriod);
    if (pCmp !== 0) return pCmp;
    const bCmp = a.buildingName.localeCompare(b.buildingName);
    return bCmp !== 0 ? bCmp : compareUnitNumbers(a.unitNumber, b.unitNumber, a.buildingName);
  });

  const topOverdueUnits = [...outstandingDues]
    .sort((a, b) => b.totalDuePaise - a.totalDuePaise)
    .slice(0, 10);

  // Flat Ledger rows (combined bills + opening balances + collections chronological)
  const ledgerEvents: Array<{
    sortDate: string;
    buildingName: string;
    unitNumber: string;
    entryType: string;
    reference: string;
    period: string;
    maintenancePaise: number;
    electricityPaise: number;
    debitPaise: number;
    creditPaise: number;
    verification: string;
  }> = [];

  for (const b of billRows) {
    ledgerEvents.push({
      sortDate: String(b.issued_at).slice(0, 10),
      buildingName: b.building?.name ?? "",
      unitNumber: b.unit?.unit_number ?? "",
      entryType: "Bill Issued",
      reference: b.bill_number,
      period: b.billing_period,
      maintenancePaise: Number(b.maintenance_amount_paise),
      electricityPaise: Number(b.electricity_amount_paise),
      debitPaise: Number(b.total_current_paise),
      creditPaise: 0,
      verification: b.receipt_verification_status,
    });
  }
  for (const ob of openingRows) {
    ledgerEvents.push({
      sortDate: String(ob.created_at).slice(0, 10),
      buildingName: ob.building?.name ?? "",
      unitNumber: ob.unit?.unit_number ?? "",
      entryType: "Opening Balance",
      reference: `OB-${ob.source_period}`,
      period: ob.source_period,
      maintenancePaise: 0,
      electricityPaise: 0,
      debitPaise: Number(ob.amount_paise),
      creditPaise: 0,
      verification: ob.verification_status,
    });
  }
  for (const dc of dailyCollections) {
    ledgerEvents.push({
      sortDate: dc.collectionDate,
      buildingName: dc.buildingName,
      unitNumber: dc.unitNumber,
      entryType: `Collection (${dc.paymentMode.toUpperCase()})`,
      reference: dc.receiptNumber,
      period: dc.collectionDate.slice(0, 7),
      maintenancePaise: dc.maintenancePaidPaise,
      electricityPaise: dc.electricityPaidPaise,
      debitPaise: 0,
      creditPaise: dc.amountPaise,
      verification: "verified",
    });
  }

  ledgerEvents.sort((a, b) => a.sortDate.localeCompare(b.sortDate));
  let running = 0;
  const flatLedger = ledgerEvents.map((ev) => {
    running += ev.debitPaise - ev.creditPaise;
    return { ...ev, runningBalancePaise: running };
  });

  // Combined Unit-Level Records (everything per unit/bill for Building-wise & Combined Excel sheets)
  const latestColByBillId = new Map<string, (typeof colRows)[number]>();
  const latestColByUnitId = new Map<string, (typeof colRows)[number]>();
  for (const c of colRows) {
    if (!latestColByUnitId.has(c.unit_id)) {
      latestColByUnitId.set(c.unit_id, c);
    }
    const allocs = (c.allocations ?? []) as Array<{ bill_id?: string | null }>;
    for (const a of allocs) {
      if (a.bill_id && !latestColByBillId.has(a.bill_id)) {
        latestColByBillId.set(a.bill_id, c);
      }
    }
  }

  const obDueByUnitId = new Map<string, number>();
  for (const ob of openingRows) {
    const rem = Math.max(0, Number(ob.amount_paise) - Number(ob.paid_paise));
    obDueByUnitId.set(ob.unit_id, (obDueByUnitId.get(ob.unit_id) ?? 0) + rem);
  }

  const unitInfoById = new Map(unitRows.map((u) => [u.id, u]));
  const combinedUnitRecords: Array<{
    buildingId: string;
    buildingName: string;
    unitId: string;
    unitNumber: string;
    unitType: string;
    isVacant: boolean;
    tenantName: string;
    tenantWhatsapp: string;
    ownerName: string;
    ownerWhatsapp: string;
    billNumber: string;
    billingPeriod: string;
    billStatus: string;
    pastReading: number | null;
    currentReading: number | null;
    unitsConsumed: number | null;
    maintenanceBilledPaise: number;
    electricityBilledPaise: number;
    totalBilledPaise: number;
    maintenancePaidPaise: number;
    electricityPaidPaise: number;
    totalPaidPaise: number;
    remainingDuePaise: number;
    priorDuePaise: number;
    collectionId: string | null;
    receiptNumber: string;
    latestPayDate: string | null;
    paymentMode: string;
    collectorName: string;
    referenceNumber: string;
  }> = [];

  const unitsWithBillIds = new Set<string>();
  for (const b of billRows) {
    unitsWithBillIds.add(b.unit_id);
    const uInfo = unitInfoById.get(b.unit_id);
    const contacts = unitContactMap.get(b.unit_id);
    const col = latestColByBillId.get(b.id) ?? latestColByUnitId.get(b.unit_id) ?? null;
    const paidMaint = Number(b.maintenance_paid_paise);
    const paidElec = Number(b.electricity_paid_paise);
    const paidAdj = Number(b.adjustment_paid_paise);
    const totalPaid = paidMaint + paidElec + paidAdj;
    const totalBilled = Number(b.total_current_paise);
    const remDue = Math.max(0, totalBilled - totalPaid);

    combinedUnitRecords.push({
      buildingId: b.building_id,
      buildingName: b.building?.name ?? buildingNameById.get(b.building_id) ?? "",
      unitId: b.unit_id,
      unitNumber: b.unit?.unit_number ?? uInfo?.unit_number ?? "",
      unitType: String(uInfo?.unit_type ?? "flat"),
      isVacant: Boolean(uInfo?.is_vacant),
      tenantName: contacts?.tenantName ?? "",
      tenantWhatsapp: contacts?.tenantWhatsapp ?? "",
      ownerName: contacts?.ownerName ?? "",
      ownerWhatsapp: contacts?.ownerWhatsapp ?? "",
      billNumber: b.bill_number,
      billingPeriod: b.billing_period,
      billStatus: b.status,
      pastReading: b.past_reading,
      currentReading: b.current_reading,
      unitsConsumed: b.units_consumed,
      maintenanceBilledPaise: Number(b.maintenance_amount_paise),
      electricityBilledPaise: Number(b.electricity_amount_paise),
      totalBilledPaise: totalBilled,
      maintenancePaidPaise: paidMaint,
      electricityPaidPaise: paidElec,
      totalPaidPaise: totalPaid,
      remainingDuePaise: remDue,
      priorDuePaise: obDueByUnitId.get(b.unit_id) ?? 0,
      collectionId: col?.id ?? null,
      receiptNumber: col?.receipt_number ?? "",
      latestPayDate: col?.collection_date ?? null,
      paymentMode: col?.payment_mode ?? "",
      collectorName: col?.collected_by_name ?? "",
      referenceNumber: col?.reference_number ?? "",
    });
  }

  // Include units with no bill in the filtered window so building sheets remain complete
  for (const u of unitRows) {
    if (unitsWithBillIds.has(u.id)) continue;
    const contacts = unitContactMap.get(u.id);
    const col = latestColByUnitId.get(u.id) ?? null;
    combinedUnitRecords.push({
      buildingId: u.building_id,
      buildingName: buildingNameById.get(u.building_id) ?? "",
      unitId: u.id,
      unitNumber: u.unit_number,
      unitType: String((u as unknown as { unit_type?: string }).unit_type ?? "flat"),
      isVacant: Boolean(u.is_vacant),
      tenantName: contacts?.tenantName ?? "",
      tenantWhatsapp: contacts?.tenantWhatsapp ?? "",
      ownerName: contacts?.ownerName ?? "",
      ownerWhatsapp: contacts?.ownerWhatsapp ?? "",
      billNumber: "",
      billingPeriod: filters.billPeriod ?? "",
      billStatus: u.is_vacant ? "vacant" : "no_bill",
      pastReading: null,
      currentReading: null,
      unitsConsumed: null,
      maintenanceBilledPaise: 0,
      electricityBilledPaise: 0,
      totalBilledPaise: 0,
      maintenancePaidPaise: 0,
      electricityPaidPaise: 0,
      totalPaidPaise: col ? Number(col.amount_paise) : 0,
      remainingDuePaise: 0,
      priorDuePaise: obDueByUnitId.get(u.id) ?? 0,
      collectionId: col?.id ?? null,
      receiptNumber: col?.receipt_number ?? "",
      latestPayDate: col?.collection_date ?? null,
      paymentMode: col?.payment_mode ?? "",
      collectorName: col?.collected_by_name ?? "",
      referenceNumber: col?.reference_number ?? "",
    });
  }

  combinedUnitRecords.sort((a, b) => {
    const bCmp = a.buildingName.localeCompare(b.buildingName);
    if (bCmp !== 0) return bCmp;
    const uCmp = compareUnitNumbers(a.unitNumber, b.unitNumber, a.buildingName);
    if (uCmp !== 0) return uCmp;
    return b.billingPeriod.localeCompare(a.billingPeriod);
  });

  return {
    buildings: buildings ?? [],
    cards: {
      totalBilledPaise,
      billedMaintenancePaise,
      billedElectricityPaise,
      totalCollectedPaise,
      collectedMaintenancePaise,
      collectedElectricityPaise,
      confirmedOutstandingPaise,
      confirmedMaintDuePaise,
      confirmedElecDuePaise,
      unreconciledImportedPaise,
      collectionRatePct,
      overduePaise,
      overdueBillsCount,
      reviewBillsCount,
      unitsCount,
      vacantUnitsCount,
    },
    charts: {
      monthlyChart,
      paymentModeBreakdown,
      buildingDuesChart: buildingSummary.map((b) => ({
        buildingId: b.buildingId,
        buildingName: b.buildingName,
        totalBilledPaise: b.totalBilledPaise,
        totalCollectedPaise: b.totalCollectedPaise,
        collectionRatePct: b.collectionRatePct,
        confirmedOutstandingPaise: b.confirmedOutstandingPaise,
        unreconciledImportedPaise: b.unreconciledImportedPaise,
      })),
    },
    topOverdueUnits,
    reports: {
      buildingSummary,
      flatLedger,
      dailyCollections,
      collectorSummary,
      outstandingDues,
      billsRegister,
      combinedUnitRecords,
    },
  };
}

export function buildReportExportPayload(
  reportType: ReportType,
  data: Awaited<ReturnType<typeof fetchDashboardAndReports>>,
  screenshotUrlMap?: Record<string, string>
): ReportExportPayload {
  switch (reportType) {
    case "building_summary":
      return {
        sheetName: "Building Summary",
        title: "Building Summary Report",
        subtitle: "Amounts in INR (Maintenance & Electricity broken out)",
        columns: [
          { key: "buildingName", header: "Building", type: "text", width: 24 },
          { key: "billsCount", header: "Bills", type: "integer", width: 10, sumTotal: true },
          { key: "maintenanceBilledPaise", header: "Maint. Billed (₹)", type: "inr", width: 18, sumTotal: true },
          { key: "electricityBilledPaise", header: "Elec. Billed (₹)", type: "inr", width: 18, sumTotal: true },
          { key: "totalBilledPaise", header: "Total Billed (₹)", type: "inr", width: 18, sumTotal: true },
          { key: "maintenanceCollectedPaise", header: "Maint. Collected (₹)", type: "inr", width: 20, sumTotal: true },
          { key: "electricityCollectedPaise", header: "Elec. Collected (₹)", type: "inr", width: 20, sumTotal: true },
          { key: "totalCollectedPaise", header: "Total Collected (₹)", type: "inr", width: 18, sumTotal: true },
          { key: "collectionRatePct", header: "Collection %", type: "percent", width: 14 },
          { key: "confirmedOutstandingPaise", header: "Confirmed Due (₹)", type: "inr", width: 18, sumTotal: true },
          { key: "unreconciledImportedPaise", header: "Unreconciled Bal (₹)", type: "inr", width: 20, sumTotal: true },
        ],
        rows: data.reports.buildingSummary,
      };
    case "daily_collections":
      return {
        sheetName: "Daily Collections",
        title: "Daily Collections Report",
        subtitle: "Posted collections by payment date with payment proof screenshot links",
        columns: [
          { key: "collectionDate", header: "Payment Date", type: "date", width: 14 },
          { key: "receiptNumber", header: "Receipt #", type: "text", width: 18 },
          { key: "buildingName", header: "Building", type: "text", width: 22 },
          { key: "unitNumber", header: "Unit", type: "text", width: 12 },
          { key: "paymentMode", header: "Mode", type: "text", width: 14 },
          { key: "referenceNumber", header: "Reference", type: "text", width: 18 },
          { key: "collectorName", header: "Collector", type: "text", width: 18 },
          { key: "maintenancePaidPaise", header: "Maint. Paid (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "electricityPaidPaise", header: "Elec. Paid (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "otherPaidPaise", header: "Other Paid (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "amountPaise", header: "Total Received (₹)", type: "inr", width: 18, sumTotal: true },
          { key: "screenshotUrl", header: "Screenshot Link", type: "link", width: 18 },
        ],
        rows: data.reports.dailyCollections.map((c) => ({
          ...c,
          screenshotUrl: screenshotUrlMap?.[c.collectionId] ?? null,
        })),
      };
    case "collector_summary":
      return {
        sheetName: "Collector Summary",
        title: "Collector Summary Report",
        columns: [
          { key: "collectorName", header: "Collector", type: "text", width: 22 },
          { key: "receiptCount", header: "Receipts", type: "integer", width: 12, sumTotal: true },
          { key: "cashPaise", header: "Cash (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "upiPaise", header: "UPI (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "bankTransferPaise", header: "Bank Transfer (₹)", type: "inr", width: 18, sumTotal: true },
          { key: "chequePaise", header: "Cheque (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "maintenancePaise", header: "Maint. (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "electricityPaise", header: "Elec. (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "totalPaise", header: "Total Collected (₹)", type: "inr", width: 18, sumTotal: true },
        ],
        rows: data.reports.collectorSummary,
      };
    case "outstanding_dues":
      return {
        sheetName: "Outstanding Dues",
        title: "Outstanding Dues Report",
        columns: [
          { key: "buildingName", header: "Building", type: "text", width: 22 },
          { key: "unitNumber", header: "Unit", type: "text", width: 12 },
          { key: "tenantName", header: "Tenant", type: "text", width: 18 },
          { key: "ownerName", header: "Owner", type: "text", width: 18 },
          { key: "billNumber", header: "Bill #", type: "text", width: 18 },
          { key: "billingPeriod", header: "Period", type: "text", width: 12 },
          { key: "dueDate", header: "Due Date", type: "date", width: 14 },
          { key: "isOverdue", header: "Overdue?", type: "boolean", width: 10 },
          { key: "verificationStatus", header: "Verification", type: "text", width: 14 },
          { key: "maintenanceDuePaise", header: "Maint. Due (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "electricityDuePaise", header: "Elec. Due (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "adjustmentDuePaise", header: "Adj. Due (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "totalDuePaise", header: "Total Due (₹)", type: "inr", width: 18, sumTotal: true },
        ],
        rows: data.reports.outstandingDues,
      };
    case "bills_register":
      return {
        sheetName: "Bills Register",
        title: "Issued Bills Register",
        columns: [
          { key: "buildingName", header: "Building", type: "text", width: 22 },
          { key: "unitNumber", header: "Unit", type: "text", width: 12 },
          { key: "billNumber", header: "Bill #", type: "text", width: 18 },
          { key: "billingPeriod", header: "Period", type: "text", width: 12 },
          { key: "dueDate", header: "Due Date", type: "date", width: 14 },
          { key: "status", header: "Status", type: "text", width: 14 },
          { key: "reviewStatus", header: "Review", type: "text", width: 14 },
          { key: "pastReading", header: "Past Reading", type: "integer", width: 13 },
          { key: "currentReading", header: "Curr Reading", type: "integer", width: 13 },
          { key: "unitsConsumed", header: "Units", type: "integer", width: 10, sumTotal: true },
          { key: "electricityRatePaise", header: "Rate (₹)", type: "inr", width: 12 },
          { key: "maintenanceAmountPaise", header: "Maint. (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "electricityAmountPaise", header: "Elec. (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "totalCurrentPaise", header: "Total Billed (₹)", type: "inr", width: 18, sumTotal: true },
          { key: "paidPaise", header: "Paid (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "remainingPaise", header: "Remaining (₹)", type: "inr", width: 18, sumTotal: true },
        ],
        rows: data.reports.billsRegister,
      };
    case "flat_ledger":
    default:
      return {
        sheetName: "Flat Ledger",
        title: "Flat Ledger Report",
        columns: [
          { key: "sortDate", header: "Date", type: "date", width: 14 },
          { key: "buildingName", header: "Building", type: "text", width: 22 },
          { key: "unitNumber", header: "Unit", type: "text", width: 12 },
          { key: "entryType", header: "Type", type: "text", width: 20 },
          { key: "reference", header: "Reference", type: "text", width: 18 },
          { key: "period", header: "Period", type: "text", width: 12 },
          { key: "maintenancePaise", header: "Maintenance (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "electricityPaise", header: "Electricity (₹)", type: "inr", width: 16, sumTotal: true },
          { key: "debitPaise", header: "Billed / Debit (₹)", type: "inr", width: 18, sumTotal: true },
          { key: "creditPaise", header: "Paid / Credit (₹)", type: "inr", width: 18, sumTotal: true },
          { key: "runningBalancePaise", header: "Running Bal (₹)", type: "inr", width: 18 },
        ],
        rows: data.reports.flatLedger,
      };
  }
}

export function buildInDepthExportInput(
  data: Awaited<ReturnType<typeof fetchDashboardAndReports>>,
  pendingPayers: PendingPayerItem[],
  filters: ReportFilters,
  activeReportType: ReportType = "building_summary",
  options?: { screenshotUrlMap?: Record<string, string> }
): InDepthWorkbookInput {
  const screenshotUrlMap = options?.screenshotUrlMap ?? {};

  const combinedColumns: ReportExportPayload["columns"] = [
    { key: "buildingName", header: "Building", type: "text", width: 22 },
    { key: "unitNumber", header: "Unit", type: "text", width: 12 },
    { key: "unitType", header: "Type", type: "text", width: 10 },
    { key: "isVacant", header: "Vacant?", type: "boolean", width: 9 },
    { key: "tenantName", header: "Tenant Name", type: "text", width: 18 },
    { key: "tenantWhatsapp", header: "Tenant Phone", type: "text", width: 15 },
    { key: "ownerName", header: "Owner Name", type: "text", width: 18 },
    { key: "ownerWhatsapp", header: "Owner Phone", type: "text", width: 15 },
    { key: "billNumber", header: "Bill #", type: "text", width: 16 },
    { key: "billingPeriod", header: "Period", type: "text", width: 11 },
    { key: "billStatus", header: "Status", type: "text", width: 13 },
    { key: "pastReading", header: "Previous", type: "integer", width: 11 },
    { key: "currentReading", header: "Current", type: "integer", width: 11 },
    { key: "unitsConsumed", header: "Units", type: "integer", width: 9, sumTotal: true },
    { key: "maintenanceBilledPaise", header: "Maint. Billed (₹)", type: "inr", width: 16, sumTotal: true },
    { key: "electricityBilledPaise", header: "Elec. Billed (₹)", type: "inr", width: 16, sumTotal: true },
    { key: "totalBilledPaise", header: "Total Billed (₹)", type: "inr", width: 16, sumTotal: true },
    { key: "maintenancePaidPaise", header: "Maint. Paid (₹)", type: "inr", width: 16, sumTotal: true },
    { key: "electricityPaidPaise", header: "Elec. Paid (₹)", type: "inr", width: 16, sumTotal: true },
    { key: "totalPaidPaise", header: "Total Paid (₹)", type: "inr", width: 16, sumTotal: true },
    { key: "remainingDuePaise", header: "Remaining Due (₹)", type: "inr", width: 17, sumTotal: true },
    { key: "priorDuePaise", header: "Prior Due (₹)", type: "inr", width: 15, sumTotal: true },
    { key: "receiptNumber", header: "Receipt #", type: "text", width: 17 },
    { key: "latestPayDate", header: "Pay Date", type: "date", width: 13 },
    { key: "paymentMode", header: "Mode", type: "text", width: 13 },
    { key: "collectorName", header: "Collector", type: "text", width: 16 },
    { key: "referenceNumber", header: "Ref / UTR", type: "text", width: 15 },
    { key: "screenshotUrl", header: "Screenshot Link", type: "link", width: 18 },
  ];

  const combinedRows = data.reports.combinedUnitRecords.map((r) => ({
    ...r,
    screenshotUrl: r.collectionId ? (screenshotUrlMap[r.collectionId] ?? null) : null,
  }));

  const combinedMasterSheet: ReportExportPayload = {
    sheetName: "Combined All Buildings",
    title: "Combined Building-Wise Master Sheet (Bills, Contacts, Readings, Payments & Screenshots)",
    subtitle: "Ordered per building (GF→UG→FF→SF→TF→4th→5th→Shop for RYHAN SQUARE B BLOCK/A BLOCK/LONDON HOUSE 3; ascending for KAILASHA/RYHAN SQUARE C BLOCK)",
    columns: combinedColumns,
    rows: combinedRows,
  };

  // Dedicated per-building Combined worksheets
  const buildingCombinedSheets: ReportExportPayload[] = [];
  const buildingNames = Array.from(new Set(combinedRows.map((r) => r.buildingName).filter(Boolean))).sort();
  for (const bName of buildingNames) {
    const bRows = combinedRows.filter((r) => r.buildingName === bName);
    buildingCombinedSheets.push({
      sheetName: bName.slice(0, 31),
      title: `${bName} — Complete Combined Ledger`,
      subtitle: "Unit-by-unit contacts, meter readings, billing, collections, dues & payment screenshot links",
      columns: combinedColumns,
      rows: bRows,
    });
  }

  const pendingSheet: ReportExportPayload = {
    sheetName: "Need to Pay (Contacts)",
    title: "Tenants & Owners Who Need to Pay",
    subtitle: "Unit-wise unpaid balances with Tenant & Owner WhatsApp numbers",
    columns: [
      { key: "buildingName", header: "Building", type: "text", width: 22 },
      { key: "unitNumber", header: "Unit", type: "text", width: 12 },
      { key: "unitType", header: "Type", type: "text", width: 10 },
      { key: "isVacant", header: "Vacant?", type: "boolean", width: 10 },
      { key: "tenantName", header: "Tenant Name", type: "text", width: 20 },
      { key: "tenantWhatsapp", header: "Tenant WhatsApp", type: "text", width: 16 },
      { key: "ownerName", header: "Owner Name", type: "text", width: 20 },
      { key: "ownerWhatsapp", header: "Owner WhatsApp", type: "text", width: 16 },
      { key: "recipientRole", header: "Bill Recipient", type: "text", width: 14 },
      { key: "unpaidBillsCount", header: "Unpaid Bills", type: "integer", width: 12, sumTotal: true },
      { key: "earliestDueDate", header: "Earliest Due", type: "date", width: 14 },
      { key: "isOverdue", header: "Overdue?", type: "boolean", width: 10 },
      { key: "maintenanceDuePaise", header: "Maint. Due (₹)", type: "inr", width: 16, sumTotal: true },
      { key: "electricityDuePaise", header: "Elec. Due (₹)", type: "inr", width: 16, sumTotal: true },
      { key: "priorAndAdjPaise", header: "Prior/Adj Due (₹)", type: "inr", width: 17, sumTotal: true },
      { key: "totalDuePaise", header: "Total Due (₹)", type: "inr", width: 18, sumTotal: true },
      { key: "hasUnverifiedImported", header: "Unverified Import?", type: "boolean", width: 16 },
    ],
    rows: pendingPayers
      .map((p) => ({
        buildingName: p.buildingName,
        unitNumber: p.unitNumber,
        unitType: p.unitType,
        isVacant: p.isVacant,
        tenantName: p.tenant?.name ?? "",
        tenantWhatsapp: p.tenant?.whatsapp ?? "",
        ownerName: p.owner?.name ?? "",
        ownerWhatsapp: p.owner?.whatsapp ?? "",
        recipientRole: p.recipientRole ?? "",
        unpaidBillsCount: p.unpaidBillsCount,
        earliestDueDate: p.earliestDueDate,
        isOverdue: p.isOverdue,
        maintenanceDuePaise: p.maintenanceDuePaise,
        electricityDuePaise: p.electricityDuePaise,
        priorAndAdjPaise: p.priorDuesPaise + p.adjustmentDuePaise,
        totalDuePaise: p.totalDuePaise,
        hasUnverifiedImported: p.hasUnverifiedImported,
      }))
      .sort((a, b) => {
        const bCmp = a.buildingName.localeCompare(b.buildingName);
        return bCmp !== 0 ? bCmp : compareUnitNumbers(a.unitNumber, b.unitNumber, a.buildingName);
      }),
  };

  const allReportTypes: ReportType[] = [
    "building_summary",
    "outstanding_dues",
    "bills_register",
    "daily_collections",
    "collector_summary",
    "flat_ledger",
  ];
  const orderedTypes = [
    activeReportType,
    ...allReportTypes.filter((t) => t !== activeReportType),
  ];

  const reportSheets = orderedTypes.map((t) =>
    buildReportExportPayload(t, data, screenshotUrlMap)
  );
  const sheets: ReportExportPayload[] = [
    reportSheets[0],
    combinedMasterSheet,
    pendingSheet,
    ...reportSheets.slice(1),
    ...buildingCombinedSheets,
  ];

  const activeFilters: string[] = [];
  if (filters.buildingId) {
    const bName = data.buildings.find((b) => b.id === filters.buildingId)?.name;
    activeFilters.push(`Building: ${bName ?? filters.buildingId}`);
  } else {
    activeFilters.push("Building: All");
  }
  if (filters.billPeriod) activeFilters.push(`Period: ${filters.billPeriod}`);
  if (filters.fromDate || filters.toDate) {
    activeFilters.push(`Pay Dates: ${filters.fromDate || "..."} to ${filters.toDate || "..."}`);
  }
  if (filters.paymentMode) activeFilters.push(`Mode: ${filters.paymentMode}`);
  if (filters.collectorName) activeFilters.push(`Collector: ${filters.collectorName}`);

  return {
    filterSummary: activeFilters.join(" • "),
    cards: data.cards,
    paymentModeBreakdown: data.charts.paymentModeBreakdown,
    monthlyChart: data.charts.monthlyChart,
    buildingChart: data.charts.buildingDuesChart,
    sheets,
  };
}
