import type { SupabaseClient } from "@supabase/supabase-js";

export type CashOutflowType = "expense" | "handover";
export type CashOutflowStatus = "active" | "void";

export interface ExpenseLineItem {
  productName: string;
  quantity: number;
  unit?: string | null;
  unitPricePaise: number;
  amountPaise: number;
}

export function computeSuppliesBillLineItems(
  rawItems: Array<{
    productName: string;
    quantity: number;
    unit?: string | null;
    unitPricePaise: number;
  }>
): {
  items: ExpenseLineItem[];
  totalPaise: number;
} {
  const items: ExpenseLineItem[] = [];
  let totalPaise = 0;
  for (const row of rawItems) {
    const qty = Number(row.quantity);
    const price = Math.round(Number(row.unitPricePaise));
    const amt = Math.round(qty * price);
    if (!row.productName.trim() || !Number.isFinite(qty) || qty <= 0 || price <= 0 || amt <= 0) {
      continue;
    }
    items.push({
      productName: row.productName.trim(),
      quantity: Math.round(qty * 1000) / 1000,
      unit: row.unit?.trim() || null,
      unitPricePaise: price,
      amountPaise: amt,
    });
    totalPaise += amt;
  }
  return { items, totalPaise };
}

export interface CashOutflowEntry {
  id: string;
  entry_number: string;
  entry_type: CashOutflowType;
  entry_date: string;
  amount_paise: number;
  building_id: string | null;
  category: string;
  title: string;
  recipient_name: string | null;
  notes: string | null;
  line_items?: ExpenseLineItem[] | null;
  status: CashOutflowStatus;
  recorded_by: string | null;
  recorded_by_name: string;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
  building?: { id: string; name: string } | null;
}

export interface CashInflowReceipt {
  id: string;
  receipt_number: string;
  collection_date: string;
  amount_paise: number;
  collected_by_name: string;
  building?: { id: string; name: string } | null;
  unit?: { id: string; unit_number: string } | null;
}

export interface CashBookSummary {
  cashCollectedPaise: number;
  cashReceiptsCount: number;
  totalExpensesPaise: number;
  activeExpensesCount: number;
  totalHandoversPaise: number;
  activeHandoversCount: number;
  availableCashBalancePaise: number;
}

export interface CashBookOverview {
  schemaMissing: boolean;
  buildings: Array<{ id: string; name: string }>;
  summary: CashBookSummary;
  entries: CashOutflowEntry[];
  recentCashReceipts: CashInflowReceipt[];
}

export async function fetchCashBookOverview(
  supabase: SupabaseClient
): Promise<CashBookOverview> {
  const [{ data: buildingsData }, { data: cashCollections }, outflowsRes] =
    await Promise.all([
      supabase.from("buildings").select("id, name").order("name"),
      supabase
        .from("collections")
        .select(
          `
          id, receipt_number, collection_date, amount_paise, collected_by_name,
          building:buildings(id, name),
          unit:units(id, unit_number)
        `
        )
        .eq("payment_mode", "cash")
        .eq("status", "posted")
        .order("collection_date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("cash_outflows")
        .select(
          `
          *,
          building:buildings(id, name)
        `
        )
        .order("entry_date", { ascending: false })
        .order("created_at", { ascending: false }),
    ]);

  const cashRows = (cashCollections ?? []) as unknown as CashInflowReceipt[];
  const cashCollectedPaise = cashRows.reduce(
    (sum, c) => sum + Number(c.amount_paise ?? 0),
    0
  );

  const schemaMissing = Boolean(
    outflowsRes.error &&
      (outflowsRes.error.code === "42P01" ||
        outflowsRes.error.message.includes("cash_outflows") ||
        outflowsRes.error.message.includes("schema cache"))
  );

  const entries = schemaMissing
    ? []
    : ((outflowsRes.data ?? []) as unknown as CashOutflowEntry[]);

  let totalExpensesPaise = 0;
  let activeExpensesCount = 0;
  let totalHandoversPaise = 0;
  let activeHandoversCount = 0;

  for (const e of entries) {
    if (e.status !== "active") continue;
    const amt = Number(e.amount_paise ?? 0);
    if (e.entry_type === "handover") {
      totalHandoversPaise += amt;
      activeHandoversCount += 1;
    } else {
      totalExpensesPaise += amt;
      activeExpensesCount += 1;
    }
  }

  const availableCashBalancePaise =
    cashCollectedPaise - totalExpensesPaise - totalHandoversPaise;

  return {
    schemaMissing,
    buildings: (buildingsData ?? []) as Array<{ id: string; name: string }>,
    summary: {
      cashCollectedPaise,
      cashReceiptsCount: cashRows.length,
      totalExpensesPaise,
      activeExpensesCount,
      totalHandoversPaise,
      activeHandoversCount,
      availableCashBalancePaise,
    },
    entries,
    recentCashReceipts: cashRows.slice(0, 25),
  };
}
