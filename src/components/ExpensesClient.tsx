"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  HandCoins,
  Info,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  Wallet,
} from "lucide-react";
import {
  Button,
  EmptyState,
  Modal,
  PageHeader,
  SectionCard,
  StatusBadge,
} from "@/components/ui";
import { useToast } from "@/components/ToastProvider";
import { formatDateIST, todayIST } from "@/lib/dates";
import { formatINR, rupeesToPaise } from "@/lib/money";
import {
  type CashBookOverview,
  type CashOutflowEntry,
  type CashOutflowType,
  computeSuppliesBillLineItems,
} from "@/lib/services/expenseService";
import type { UserRole } from "@/types/domain";

const EXPENSE_CATEGORIES = [
  "Cleaning",
  "Repairs & Maintenance",
  "DG / Electricity",
  "Plumbing / Water",
  "Staff / Security",
  "Supplies",
  "Misc",
];

const HANDOVER_CATEGORIES = [
  "Owner Handover",
  "Office Cash Deposit",
  "Bank Cash Deposit",
  "Manager Handover",
  "Other Handover",
];

const PRODUCT_UNITS = ["pcs", "ltr", "kg", "box", "pack", "mtr", "set"];

interface DraftLineItem {
  id: string;
  productName: string;
  quantity: string;
  unit: string;
  unitPriceRupees: string;
}

function createEmptyLineItem(): DraftLineItem {
  return {
    id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    productName: "",
    quantity: "1",
    unit: "pcs",
    unitPriceRupees: "",
  };
}

const CASH_OUTFLOWS_SETUP_SQL = `-- Isolated Cash Book & Outflows (Expenses & Cash Handovers)
CREATE SEQUENCE IF NOT EXISTS public.cash_outflow_seq START 1;

CREATE TABLE IF NOT EXISTS public.cash_outflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text UNIQUE,
  entry_number text UNIQUE NOT NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('expense', 'handover')),
  entry_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  building_id uuid REFERENCES public.buildings(id) ON DELETE SET NULL,
  category text NOT NULL,
  title text NOT NULL,
  recipient_name text,
  notes text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'void')),
  recorded_by uuid REFERENCES public.profiles(id),
  recorded_by_name text NOT NULL,
  voided_at timestamptz,
  voided_by uuid REFERENCES public.profiles(id),
  void_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cash_outflows_status_date ON public.cash_outflows (status, entry_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cash_outflows_type_status ON public.cash_outflows (entry_type, status);
CREATE INDEX IF NOT EXISTS idx_cash_outflows_building ON public.cash_outflows (building_id);

ALTER TABLE public.cash_outflows ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cash_outflows_select ON public.cash_outflows;
CREATE POLICY cash_outflows_select ON public.cash_outflows FOR SELECT USING (is_staff());
DROP POLICY IF EXISTS cash_outflows_insert ON public.cash_outflows;
CREATE POLICY cash_outflows_insert ON public.cash_outflows FOR INSERT WITH CHECK (is_staff());
DROP POLICY IF EXISTS cash_outflows_update ON public.cash_outflows;
CREATE POLICY cash_outflows_update ON public.cash_outflows FOR UPDATE USING (is_billing_or_admin()) WITH CHECK (is_billing_or_admin());

CREATE OR REPLACE FUNCTION public.record_cash_outflow(
  p_idempotency_key text,
  p_entry_type text,
  p_entry_date date,
  p_amount_paise bigint,
  p_building_id uuid,
  p_category text,
  p_title text,
  p_recipient_name text,
  p_notes text,
  p_actor_id uuid,
  p_actor_name text
)
RETURNS TABLE (entry_id uuid, entry_number text, already_existed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.cash_outflows%ROWTYPE;
  v_new_id uuid;
  v_new_number text;
  v_date date;
  v_prefix text;
BEGIN
  IF p_entry_type NOT IN ('expense', 'handover') THEN
    RAISE EXCEPTION 'Invalid entry type: %. Must be expense or handover.', p_entry_type;
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero.';
  END IF;
  IF p_title IS NULL OR length(trim(p_title)) = 0 THEN
    RAISE EXCEPTION 'Description / title is required.';
  END IF;
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_existing FROM public.cash_outflows WHERE idempotency_key = trim(p_idempotency_key);
    IF FOUND THEN
      RETURN QUERY SELECT v_existing.id, v_existing.entry_number, true;
      RETURN;
    END IF;
  END IF;
  v_date := COALESCE(p_entry_date, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_prefix := CASE WHEN p_entry_type = 'handover' THEN 'HND' ELSE 'EXP' END;
  v_new_number := v_prefix || '-' || to_char(v_date, 'YYYYMM') || '-' || lpad(nextval('public.cash_outflow_seq')::text, 4, '0');
  INSERT INTO public.cash_outflows (
    idempotency_key, entry_number, entry_type, entry_date, amount_paise, building_id, category, title, recipient_name, notes, recorded_by, recorded_by_name
  )
  VALUES (
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''), v_new_number, p_entry_type, v_date, p_amount_paise, p_building_id,
    COALESCE(NULLIF(trim(p_category), ''), CASE WHEN p_entry_type = 'handover' THEN 'Cash Handover' ELSE 'General Expense' END),
    trim(p_title), NULLIF(trim(COALESCE(p_recipient_name, '')), ''), NULLIF(trim(COALESCE(p_notes, '')), ''),
    p_actor_id, COALESCE(NULLIF(trim(p_actor_name), ''), 'Staff')
  )
  RETURNING id INTO v_new_id;
  RETURN QUERY SELECT v_new_id, v_new_number, false;
END;
$$;

CREATE OR REPLACE FUNCTION public.reverse_cash_outflow(
  p_entry_id uuid,
  p_actor_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entry public.cash_outflows%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_actor_id AND is_active = true AND role IN ('admin', 'billing_staff')
  ) THEN
    RAISE EXCEPTION 'Only admin or billing staff can void a cash book entry.';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Please provide a reason (minimum 3 characters).';
  END IF;
  SELECT * INTO v_entry FROM public.cash_outflows WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cash book entry not found.';
  END IF;
  IF v_entry.status = 'void' THEN
    RETURN;
  END IF;
  UPDATE public.cash_outflows SET status = 'void', voided_at = now(), voided_by = p_actor_id, void_reason = trim(p_reason) WHERE id = p_entry_id;
END;
$$;

GRANT SELECT, INSERT, UPDATE ON public.cash_outflows TO authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.cash_outflow_seq TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_cash_outflow(text, text, date, bigint, uuid, text, text, text, text, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reverse_cash_outflow(uuid, uuid, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';`;

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `cash-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ExpensesClient({
  initialOverview,
  userRole,
}: {
  initialOverview: CashBookOverview;
  userRole: UserRole;
}) {
  const canReverse = userRole === "admin" || userRole === "billing_staff";
  const [overview, setOverview] = useState<CashBookOverview>(initialOverview);
  const [refreshing, setRefreshing] = useState(false);

  // Entry form state
  const [entryType, setEntryType] = useState<CashOutflowType>("expense");
  const [entryDate, setEntryDate] = useState<string>(todayIST());
  const [amountInput, setAmountInput] = useState<string>("");
  const [buildingId, setBuildingId] = useState<string>("");
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [title, setTitle] = useState<string>("");
  const [recipientName, setRecipientName] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [manualItemized, setManualItemized] = useState(false);
  const [lineItems, setLineItems] = useState<DraftLineItem[]>([
    {
      id: "item-initial-1",
      productName: "",
      quantity: "1",
      unit: "pcs",
      unitPriceRupees: "",
    },
  ]);
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Ledger filters
  const [typeFilter, setTypeFilter] = useState<"all" | "expense" | "handover">("all");
  const [includeVoided, setIncludeVoided] = useState(false);
  const [filterBuildingId, setFilterBuildingId] = useState<string>("all");
  const [search, setSearch] = useState<string>("");

  // Reverse modal
  const [reversingEntry, setReversingEntry] = useState<CashOutflowEntry | null>(null);
  const [reverseReason, setReverseReason] = useState<string>("");
  const [reversingBusy, setReversingBusy] = useState(false);

  // Expandable itemized bill details
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const { pushToast } = useToast();

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  // Supabase SQL setup modal
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(CASH_OUTFLOWS_SETUP_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 3000);
    } catch {
      setCopiedSql(false);
    }
  }

  function switchEntryType(nextType: CashOutflowType) {
    setEntryType(nextType);
    setCategory(
      nextType === "handover" ? HANDOVER_CATEGORIES[0] : EXPENSE_CATEGORIES[0]
    );
    setManualItemized(false);
    setIdempotencyKey("");
    setError(null);
  }

  const isItemizedMode =
    entryType === "expense" && (category === "Supplies" || manualItemized);

  async function handleRefresh() {
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch("/api/expenses", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to refresh cash book");
        return;
      }
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to refresh cash book");
    } finally {
      setRefreshing(false);
    }
  }

  const parsedAmountPaise = useMemo(() => {
    try {
      if (!amountInput.trim()) return 0;
      const p = rupeesToPaise(amountInput);
      return p > 0 ? p : 0;
    } catch {
      return 0;
    }
  }, [amountInput]);

  const itemizedCalculation = useMemo(() => {
    const parsedRows = lineItems.map((row) => {
      const qty = Number(row.quantity || 0);
      let pricePaise = 0;
      try {
        if (row.unitPriceRupees.trim()) {
          pricePaise = rupeesToPaise(row.unitPriceRupees);
        }
      } catch {
        pricePaise = 0;
      }
      return {
        productName: row.productName,
        quantity: Number.isFinite(qty) ? qty : 0,
        unit: row.unit,
        unitPricePaise: pricePaise,
      };
    });
    return computeSuppliesBillLineItems(parsedRows);
  }, [lineItems]);

  const effectiveAmountPaise = isItemizedMode
    ? itemizedCalculation.totalPaise
    : parsedAmountPaise;

  const projectedBalancePaise =
    overview.summary.availableCashBalancePaise - effectiveAmountPaise;

  function updateLineItem(id: string, patch: Partial<DraftLineItem>) {
    setLineItems((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  async function submitOutflowRequest(): Promise<boolean> {
    if (isItemizedMode) {
      if (itemizedCalculation.items.length === 0 || effectiveAmountPaise <= 0) {
        setError("Add at least one product with quantity and unit price.");
        return false;
      }
    } else if (effectiveAmountPaise <= 0) {
      setError("Enter a valid positive INR amount.");
      return false;
    }
    if (!isItemizedMode && !title.trim()) {
      setError(
        entryType === "handover"
          ? "Enter a brief description for this cash handover."
          : "Enter what this expense was for."
      );
      return false;
    }
    setSubmitting(true);
    setError(null);
    setSuccessNotice(null);

    const reqKey = idempotencyKey || generateIdempotencyKey();
    if (!idempotencyKey) setIdempotencyKey(reqKey);

    try {
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: reqKey,
          entryType,
          entryDate,
          amountPaise: effectiveAmountPaise,
          buildingId: buildingId || null,
          category: category.trim() || (entryType === "handover" ? "Owner Handover" : "Misc"),
          title: title.trim() || undefined,
          recipientName: recipientName.trim() || null,
          notes: notes.trim() || null,
          lineItems: isItemizedMode ? itemizedCalculation.items : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = String(data.error || "Failed to save entry");
        if (
          msg.includes("0010_cash_outflows") ||
          msg.includes("cash_outflows") ||
          msg.includes("record_cash_outflow") ||
          msg.includes("schema cache")
        ) {
          setShowSetupModal(true);
        }
        setError(msg);
        return false;
      }
      if (data.overview) {
        setOverview(data.overview);
      }
      setShowSetupModal(false);
      const savedLabel = `${entryType === "handover" ? "Cash Handover" : isItemizedMode ? "Supplies Bill" : "Expense"} ${data.entryNumber} saved`;
      setSuccessNotice(
        `${savedLabel} (${formatINR(effectiveAmountPaise)} deducted from Cash Main Balance).`
      );
      pushToast({
        title: savedLabel,
        description: `− ${formatINR(effectiveAmountPaise)} from Cash Main Balance`,
        tone: "success",
      });
      setAmountInput("");
      setTitle("");
      setRecipientName("");
      setNotes("");
      setLineItems([createEmptyLineItem()]);
      setIdempotencyKey("");
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await submitOutflowRequest();
  }

  async function handleConfirmReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!reversingEntry) return;
    setReversingBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/expenses/${reversingEntry.id}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reverseReason }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to reverse entry");
        return;
      }
      if (data.overview) {
        setOverview(data.overview);
      }
      pushToast({
        title: `Voided ${reversingEntry.entry_number}`,
        description: `${formatINR(reversingEntry.amount_paise)} restored to Cash Balance`,
        tone: "warning",
      });
      setReversingEntry(null);
      setReverseReason("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reverse entry");
    } finally {
      setReversingBusy(false);
    }
  }

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return overview.entries.filter((entry) => {
      if (!includeVoided && entry.status === "void") return false;
      if (typeFilter !== "all" && entry.entry_type !== typeFilter) return false;
      if (filterBuildingId === "common" && entry.building_id !== null) return false;
      if (
        filterBuildingId !== "all" &&
        filterBuildingId !== "common" &&
        entry.building_id !== filterBuildingId
      ) {
        return false;
      }
      if (!q) return true;
      return (
        entry.entry_number.toLowerCase().includes(q) ||
        entry.title.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        (entry.recipient_name?.toLowerCase().includes(q) ?? false) ||
        (entry.building?.name.toLowerCase().includes(q) ?? false) ||
        entry.recorded_by_name.toLowerCase().includes(q)
      );
    });
  }, [overview.entries, includeVoided, typeFilter, filterBuildingId, search]);

  const filteredOutflowPaise = useMemo(
    () =>
      filteredEntries.reduce(
        (sum, e) => (e.status === "active" ? sum + Number(e.amount_paise) : sum),
        0
      ),
    [filteredEntries]
  );

  const { summary } = overview;
  const cashBase = Math.max(1, summary.cashCollectedPaise);
  const expPct = Math.min(100, (summary.totalExpensesPaise / cashBase) * 100);
  const hndPct = Math.min(100 - expPct, (summary.totalHandoversPaise / cashBase) * 100);
  const inHandPct = Math.max(0, 100 - expPct - hndPct);

  const presetCategories =
    entryType === "handover" ? HANDOVER_CATEGORIES : EXPENSE_CATEGORIES;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Isolated Cash Book • Off-Dashboard"
        title="Cash Expenses & Handovers"
        description="Cash payments collected act as your Main Cash Balance. Recording Expenses or Handovers deducts directly from Cash Balance without affecting Billing, Receipts, or Management Dashboard metrics."
        actions={
          <>
            <StatusBadge label="Isolated from Reports" tone="teal" dot />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleRefresh}
              disabled={refreshing}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              {refreshing ? "Refreshing..." : "Refresh Balance"}
            </Button>
          </>
        }
      />

      {overview.schemaMissing && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">One-time Supabase SQL setup required</p>
              <p className="mt-0.5 text-amber-800">
                Run{" "}
                <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono">
                  supabase/migrations/0010_cash_outflows.sql
                </code>{" "}
                inside Supabase SQL Editor to create the Cash Outflows table.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowSetupModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-3 py-2 text-xs font-bold text-white shadow-xs"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy Setup SQL
          </button>
        </div>
      )}

      {/* Architectural Cash Vault Summary Card (#101B2D) */}
      <div className="rounded-xl border border-[#1E2E47] bg-[#101B2D] p-5 sm:p-6 text-white shadow-sm">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 min-w-0">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#6EE7B7]">
              <Wallet className="w-3 h-3" />
              Available Cash Main Balance
            </div>
            <p
              className={`font-display text-3xl sm:text-4xl font-bold tracking-tight tabular-nums ${
                summary.availableCashBalancePaise < 0 ? "text-[#FCA5A5]" : "text-white"
              }`}
            >
              {formatINR(summary.availableCashBalancePaise)}
            </p>
            <p className="text-xs text-white/70 tabular-nums">
              Cash Collected ({formatINR(summary.cashCollectedPaise)}) − Expenses (
              {formatINR(summary.totalExpensesPaise)}) − Handovers (
              {formatINR(summary.totalHandoversPaise)})
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 lg:min-w-[460px]">
            <div className="rounded-lg border border-[#16A36A]/35 bg-[#16A36A]/15 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#6EE7B7] flex items-center gap-1">
                <ArrowDownLeft className="w-3.5 h-3.5" />
                Cash Inflow (+)
              </p>
              <p className="font-display text-lg font-bold text-white tabular-nums mt-1">
                {formatINR(summary.cashCollectedPaise)}
              </p>
              <p className="text-[11px] text-white/70 mt-0.5">
                {summary.cashReceiptsCount} cash receipts
              </p>
            </div>

            <div className="rounded-lg border border-[#E5A13A]/35 bg-[#E5A13A]/15 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#FCD34D] flex items-center gap-1">
                <ArrowUpRight className="w-3.5 h-3.5" />
                Expenses (−)
              </p>
              <p className="font-display text-lg font-bold text-white tabular-nums mt-1">
                {formatINR(summary.totalExpensesPaise)}
              </p>
              <p className="text-[11px] text-white/70 mt-0.5">
                {summary.activeExpensesCount} active entries
              </p>
            </div>

            <div className="rounded-lg border border-white/15 bg-white/5 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/80 flex items-center gap-1">
                <HandCoins className="w-3.5 h-3.5" />
                Handovers (−)
              </p>
              <p className="font-display text-lg font-bold text-white tabular-nums mt-1">
                {formatINR(summary.totalHandoversPaise)}
              </p>
              <p className="text-[11px] text-white/70 mt-0.5">
                {summary.activeHandoversCount} handovers
              </p>
            </div>
          </div>
        </div>

        {/* Utilization Progress Bar */}
        <div className="mt-5 pt-4 border-t border-white/10 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/70">
            <span>Cash Allocation Breakdown</span>
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#16A36A]" />
                In Hand ({Math.round(inHandPct)}%)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#E5A13A]" />
                Expenses ({Math.round(expPct)}%)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#64748B]" />
                Handovers ({Math.round(hndPct)}%)
              </span>
            </div>
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#1E2E47]">
            <div
              className="bg-[#16A36A] transition-all duration-500"
              style={{ width: `${inHandPct}%` }}
            />
            <div
              className="bg-[#E5A13A] transition-all duration-500"
              style={{ width: `${expPct}%` }}
            />
            <div
              className="bg-[#64748B] transition-all duration-500"
              style={{ width: `${hndPct}%` }}
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {successNotice && (
        <div className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>{successNotice}</span>
        </div>
      )}

      {/* Main Two-Column Cash Book Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Record Expense or Handover Form */}
        <SectionCard
          className="lg:col-span-5"
          title="Record Cash Deduction"
          subtitle="Both Expenses and Cash Handovers subtract directly from Main Balance"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Expense vs Handover Toggle */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
              <button
                type="button"
                onClick={() => switchEntryType("expense")}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-bold transition-all ${
                  entryType === "expense"
                    ? "bg-amber-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                Expense (−)
              </button>
              <button
                type="button"
                onClick={() => switchEntryType("handover")}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-bold transition-all ${
                  entryType === "handover"
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <HandCoins className="w-3.5 h-3.5" />
                Handover (−)
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  {isItemizedMode ? "Bill Total (Auto)" : "Amount (₹) *"}
                </label>
                {isItemizedMode ? (
                  <div className="w-full px-3 py-2.5 rounded-xl border border-amber-200 bg-amber-50/70 text-sm font-extrabold text-amber-900 tabular-nums flex items-center justify-between">
                    <span>{formatINR(effectiveAmountPaise)}</span>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-700">
                      {itemizedCalculation.items.length} item{itemizedCalculation.items.length === 1 ? "" : "s"}
                    </span>
                  </div>
                ) : (
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    step="0.01"
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="e.g. 500"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                )}
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Date (IST)
                </label>
                <input
                  type="date"
                  required
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>

            {/* Category Quick Chips */}
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                Category
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {presetCategories.map((c) => {
                  const active = category === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCategory(c)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? entryType === "handover"
                            ? "bg-indigo-600 text-white"
                            : "bg-amber-600 text-white"
                          : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
              {entryType === "expense" && category !== "Supplies" && (
                <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={manualItemized}
                    onChange={(e) => setManualItemized(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Itemized product bill (Product × Qty × Price)
                </label>
              )}
            </div>

            {/* Itemized Supplies / Product Bill Builder */}
            {isItemizedMode && (
              <div className="rounded-2xl border border-amber-200/90 bg-amber-50/40 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                    <ShoppingBag className="w-4 h-4 text-amber-700" />
                    <span>Supplies Itemized Bill (Qty × Price)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLineItems((prev) => [...prev, createEmptyLineItem()])}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Product
                  </button>
                </div>

                <div className="space-y-2.5">
                  {lineItems.map((row, idx) => {
                    const qty = Number(row.quantity || 0);
                    let unitPricePaise = 0;
                    try {
                      if (row.unitPriceRupees.trim()) {
                        unitPricePaise = rupeesToPaise(row.unitPriceRupees);
                      }
                    } catch {
                      unitPricePaise = 0;
                    }
                    const rowAmt =
                      Number.isFinite(qty) && qty > 0 && unitPricePaise > 0
                        ? Math.round(qty * unitPricePaise)
                        : 0;

                    return (
                      <div
                        key={row.id}
                        className="rounded-xl border border-amber-200/80 bg-white p-2.5 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold text-slate-400 w-4 shrink-0">
                            #{idx + 1}
                          </span>
                          <input
                            type="text"
                            required
                            value={row.productName}
                            onChange={(e) =>
                              updateLineItem(row.id, { productName: e.target.value })
                            }
                            placeholder="Product name (e.g. LED Bulb 12W)"
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                          />
                          {lineItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setLineItems((prev) => prev.filter((r) => r.id !== row.id))
                              }
                              title="Remove product"
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-12 gap-2 items-center">
                          <div className="col-span-3">
                            <label className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5">
                              Qty
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0.01"
                              step="any"
                              required
                              value={row.quantity}
                              onChange={(e) =>
                                updateLineItem(row.id, { quantity: e.target.value })
                              }
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-900"
                            />
                          </div>
                          <div className="col-span-3">
                            <label className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5">
                              Unit
                            </label>
                            <select
                              value={row.unit}
                              onChange={(e) =>
                                updateLineItem(row.id, { unit: e.target.value })
                              }
                              className="w-full px-1.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
                            >
                              {PRODUCT_UNITS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="col-span-3">
                            <label className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5">
                              Price (₹)
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0.01"
                              step="0.01"
                              required
                              value={row.unitPriceRupees}
                              onChange={(e) =>
                                updateLineItem(row.id, {
                                  unitPriceRupees: e.target.value,
                                })
                              }
                              placeholder="0"
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-900"
                            />
                          </div>
                          <div className="col-span-3 text-right">
                            <span className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5">
                              Amount
                            </span>
                            <span className="text-xs font-extrabold text-amber-800 tabular-nums">
                              {formatINR(rowAmt)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between border-t border-amber-200/80 pt-2 text-xs">
                  <span className="font-semibold text-amber-900">
                    Bill Total ({itemizedCalculation.items.length} valid item
                    {itemizedCalculation.items.length === 1 ? "" : "s"})
                  </span>
                  <span className="font-display text-sm font-extrabold text-amber-950 tabular-nums">
                    {formatINR(itemizedCalculation.totalPaise)}
                  </span>
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                {entryType === "handover"
                  ? "Handover Description *"
                  : isItemizedMode
                    ? "Bill Title / Invoice Name (Optional)"
                    : "Expense Title / Particulars *"}
              </label>
              <input
                type="text"
                required={!isItemizedMode}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  entryType === "handover"
                    ? "e.g. Weekly cash handover to Owner"
                    : isItemizedMode
                      ? "Auto-fills from products if left blank"
                      : "e.g. Staircase cleaning supplies / Motor repair"
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  {entryType === "handover" ? "Handed Over To" : "Paid To (Vendor)"}
                </label>
                <input
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder={
                    entryType === "handover" ? "Owner / Office name" : "Vendor / Staff name"
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Building (Optional)
                </label>
                <select
                  value={buildingId}
                  onChange={(e) => setBuildingId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
                >
                  <option value="">Common / Portfolio</option>
                  {overview.buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Notes (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Bill/voucher ref or remarks"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            {/* Live Balance Projection Preview */}
            <div
              className={`rounded-xl border p-3 text-xs space-y-1 tabular-nums ${
                projectedBalancePaise < 0
                  ? "border-rose-200 bg-rose-50/70 text-rose-900"
                  : "border-slate-200 bg-slate-50 text-slate-700"
              }`}
            >
              <div className="flex justify-between">
                <span>Current Cash Main Balance</span>
                <span className="font-semibold">
                  {formatINR(summary.availableCashBalancePaise)}
                </span>
              </div>
              {effectiveAmountPaise > 0 && (
                <div className="flex justify-between text-rose-700 font-medium">
                  <span>
                    {entryType === "handover" ? "Handover Deduction" : "Expense Deduction"}
                  </span>
                  <span>− {formatINR(effectiveAmountPaise)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200/80 pt-1.5 font-bold text-slate-900">
                <span>Balance After Entry</span>
                <span className={projectedBalancePaise < 0 ? "text-rose-700" : "text-teal-800"}>
                  {formatINR(projectedBalancePaise)}
                </span>
              </div>
            </div>

            {overview.schemaMissing && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                <span>Supabase table not created yet.</span>
                <button
                  type="button"
                  onClick={() => setShowSetupModal(true)}
                  className="shrink-0 font-bold text-amber-800 underline hover:text-amber-950"
                >
                  Copy SQL
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className={`w-full py-3 rounded-xl font-bold text-sm text-white shadow-sm transition-all disabled:opacity-50 ${
                entryType === "handover"
                  ? "bg-indigo-600 hover:bg-indigo-700"
                  : "bg-amber-600 hover:bg-amber-700"
              }`}
            >
              {submitting
                ? "Saving..."
                : entryType === "handover"
                  ? `Record Cash Handover${effectiveAmountPaise > 0 ? ` (− ${formatINR(effectiveAmountPaise)})` : ""}`
                  : isItemizedMode
                    ? `Save Supplies Bill${effectiveAmountPaise > 0 ? ` (− ${formatINR(effectiveAmountPaise)})` : ""}`
                    : `Record Cash Expense${effectiveAmountPaise > 0 ? ` (− ${formatINR(effectiveAmountPaise)})` : ""}`}
            </button>
          </form>
        </SectionCard>

        {/* Right: Outflow Ledger */}
        <div className="lg:col-span-7 space-y-5">
          <SectionCard
            title={`Cash Outflows Register (${filteredEntries.length})`}
            subtitle={`Active filtered total: − ${formatINR(filteredOutflowPaise)}`}
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "all", label: "All Outflows" },
                  { id: "expense", label: "Expenses Only" },
                  { id: "handover", label: "Handovers Only" },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      setTypeFilter(t.id as "all" | "expense" | "handover")
                    }
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                      typeFilter === t.id
                        ? "bg-slate-900 text-white"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setIncludeVoided((v) => !v)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                    includeVoided
                      ? "bg-rose-100 text-rose-800 border border-rose-200"
                      : "border border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                  }`}
                >
                  {includeVoided ? "Showing Voided" : "Show Voided"}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  value={filterBuildingId}
                  onChange={(e) => setFilterBuildingId(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
                >
                  <option value="all">All Buildings &amp; Common</option>
                  <option value="common">Common / Portfolio Only</option>
                  {overview.buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search title, recipient, #, staff..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              {filteredEntries.length === 0 ? (
                <EmptyState
                  icon={<Banknote className="w-5 h-5" />}
                  title="No cash outflows recorded yet"
                  description="Record an Expense or Cash Handover on the left to track deductions from your Cash Main Balance."
                />
              ) : (
                <div className="space-y-2.5">
                  {filteredEntries.map((entry) => {
                    const isHandover = entry.entry_type === "handover";
                    const isVoid = entry.status === "void";
                    const hasItems =
                      Array.isArray(entry.line_items) && entry.line_items.length > 0;
                    const isExpanded = Boolean(expandedIds[entry.id]);

                    return (
                      <div
                        key={entry.id}
                        className={`rounded-xl border p-4 transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                          isVoid
                            ? "border-[#E5EAF0] bg-[#F5F7FA] opacity-75"
                            : "border-[#E5EAF0] bg-white hover:border-[#64748B]/40"
                        }`}
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#172033]">
                              {entry.entry_number}
                            </span>
                            <StatusBadge
                              label={isHandover ? "HANDOVER" : "EXPENSE"}
                              tone={isHandover ? "indigo" : "amber"}
                              dot={!isVoid}
                            />
                            {isVoid && <StatusBadge label="VOIDED" tone="rose" />}
                            <span className="rounded bg-[#F5F7FA] border border-[#E5EAF0] px-2 py-0.5 text-[11px] font-medium text-[#718096]">
                              {entry.category}
                            </span>
                            {entry.building?.name && (
                              <span className="inline-flex items-center gap-1 rounded bg-[#16856B]/10 px-2 py-0.5 text-[11px] font-semibold text-[#16856B]">
                                <Building2 className="w-3 h-3" />
                                {entry.building.name}
                              </span>
                            )}
                          </div>

                          <p className="font-display text-sm font-bold text-[#172033]">
                            {entry.title}
                          </p>

                          <p className="text-xs text-[#718096]">
                            {formatDateIST(entry.entry_date)} • Recorded by{" "}
                            <strong className="text-[#172033]">
                              {entry.recorded_by_name}
                            </strong>
                            {entry.recipient_name
                              ? ` • ${isHandover ? "Handed to" : "Paid to"}: ${entry.recipient_name}`
                              : ""}
                          </p>

                          {entry.notes && (
                            <p className="text-[11px] text-[#718096] italic">
                              {entry.notes}
                            </p>
                          )}

                          {hasItems && (
                            <div className="pt-1">
                              <button
                                type="button"
                                onClick={() => toggleExpanded(entry.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E5A13A]/35 bg-[#E5A13A]/10 px-2.5 py-1 text-[11px] font-semibold text-[#9A6312] hover:bg-[#E5A13A]/15"
                              >
                                <ShoppingBag className="w-3 h-3" />
                                {isExpanded
                                  ? "Hide itemized bill"
                                  : `View ${entry.line_items!.length} itemized product${entry.line_items!.length === 1 ? "" : "s"}`}
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>

                              {isExpanded && (
                                <div className="mt-2 overflow-hidden rounded-lg border border-[#E5A13A]/30 bg-[#FFFDF7]">
                                  <table className="w-full text-[11px]">
                                    <thead className="bg-[#E5A13A]/15 text-[10px] font-bold uppercase text-[#9A6312]">
                                      <tr>
                                        <th className="px-2.5 py-1.5 text-left">Product</th>
                                        <th className="px-2.5 py-1.5 text-right">Qty</th>
                                        <th className="px-2.5 py-1.5 text-right">Price</th>
                                        <th className="px-2.5 py-1.5 text-right">Amount</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[#E5EAF0]">
                                      {entry.line_items!.map((item, liIdx) => (
                                        <tr key={liIdx}>
                                          <td className="px-2.5 py-1.5 font-semibold text-[#172033]">
                                            {item.productName}
                                          </td>
                                          <td className="px-2.5 py-1.5 text-right tabular-nums text-[#718096]">
                                            {item.quantity}
                                            {item.unit ? ` ${item.unit}` : ""}
                                          </td>
                                          <td className="px-2.5 py-1.5 text-right tabular-nums text-[#718096]">
                                            {formatINR(item.unitPricePaise)}
                                          </td>
                                          <td className="px-2.5 py-1.5 text-right font-bold tabular-nums text-[#172033]">
                                            {formatINR(item.amountPaise)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          )}

                          {isVoid && entry.void_reason && (
                            <p className="text-[11px] text-[#DC5252]">
                              Void reason: {entry.void_reason}
                            </p>
                          )}
                        </div>

                        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                          <p
                            className={`font-display text-base font-bold tabular-nums ${
                              isVoid
                                ? "line-through text-[#718096]"
                                : isHandover
                                  ? "text-[#101B2D]"
                                  : "text-[#C57D12]"
                            }`}
                          >
                            − {formatINR(entry.amount_paise)}
                          </p>

                          {canReverse && !isVoid && (
                            <button
                              type="button"
                              onClick={() => {
                                setReversingEntry(entry);
                                setReverseReason("");
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#DC5252]/30 bg-[#DC5252]/5 px-2.5 py-1 text-[11px] font-semibold text-[#DC5252] hover:bg-[#DC5252]/10"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Void
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </SectionCard>

          {/* Cash Inflow Reference List */}
          <SectionCard
            title={`Recent Cash Receipts Feeding Main Balance (${summary.cashReceiptsCount} total)`}
            subtitle="Read-only view of posted cash collections included in Main Balance"
            noPadding
          >
            {overview.recentCashReceipts.length === 0 ? (
              <div className="p-5 text-center text-xs text-[#718096]">
                No posted cash collections recorded yet.
              </div>
            ) : (
              <>
                <div className="sm:hidden divide-y divide-[#E5EAF0]">
                  {overview.recentCashReceipts.map((r) => (
                    <div key={r.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-mono font-semibold text-[#172033]">
                          {r.receipt_number}
                        </p>
                        <p className="text-[#718096] truncate">
                          {r.building?.name ?? "—"} • {r.unit?.unit_number ?? "—"}
                        </p>
                        <p className="text-[11px] text-[#718096]">
                          {formatDateIST(r.collection_date)} • {r.collected_by_name}
                        </p>
                      </div>
                      <span className="shrink-0 font-bold tabular-nums text-[#16A36A]">
                        + {formatINR(r.amount_paise)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F5F7FA] text-[11px] font-semibold uppercase tracking-wider text-[#718096] border-b border-[#E5EAF0]">
                      <tr>
                        <th className="px-4 py-2.5">Receipt</th>
                        <th className="px-4 py-2.5">Building • Unit</th>
                        <th className="px-4 py-2.5">Date</th>
                        <th className="px-4 py-2.5">Collector</th>
                        <th className="px-4 py-2.5 text-right">Cash Inflow</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5EAF0]">
                      {overview.recentCashReceipts.map((r) => (
                        <tr key={r.id} className="hover:bg-[#F5F7FA]/80">
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#172033]">
                            {r.receipt_number}
                          </td>
                          <td className="px-4 py-2.5 text-[#172033]">
                            {r.building?.name ?? "—"} • {r.unit?.unit_number ?? "—"}
                          </td>
                          <td className="px-4 py-2.5 text-[#718096]">
                            {formatDateIST(r.collection_date)}
                          </td>
                          <td className="px-4 py-2.5 text-[#718096]">
                            {r.collected_by_name}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold tabular-nums text-[#16A36A]">
                            + {formatINR(r.amount_paise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </SectionCard>
        </div>
      </div>

      {/* Supabase SQL Setup Modal */}
      {showSetupModal && (
        <Modal
          title="One-Time Supabase Cash Book Setup"
          subtitle="Run this SQL once in Supabase Dashboard → SQL Editor → Run"
          onClose={() => setShowSetupModal(false)}
          maxWidth="max-w-2xl"
        >
          <div className="space-y-4 text-xs sm:text-sm">
            <p className="text-slate-600">
              Your <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">cash_outflows</code> table is not in Supabase yet. Click <strong>Copy SQL</strong> below, paste it into your Supabase SQL Editor, click <strong>Run</strong>, and then click <strong>Save Entry Now</strong> below.
            </p>
            <pre className="max-h-60 overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-emerald-300">
              {CASH_OUTFLOWS_SETUP_SQL}
            </pre>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCopySql}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                <Copy className="w-3.5 h-3.5 text-teal-700" />
                {copiedSql ? "Copied SQL!" : "Copy SQL"}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  const ok = await submitOutflowRequest();
                  if (!ok) await handleRefresh();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-bold text-white disabled:opacity-60"
              >
                {submitting ? "Checking & Saving..." : "I've Run the SQL — Save Entry Now"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Void / Reverse Modal */}
      {reversingEntry && (
        <Modal
          title={`Void ${reversingEntry.entry_number}?`}
          subtitle={`${reversingEntry.title} • ${formatINR(reversingEntry.amount_paise)}`}
          onClose={() => (reversingBusy ? null : setReversingEntry(null))}
          maxWidth="max-w-md"
        >
          <form onSubmit={handleConfirmReverse} className="space-y-4 text-sm">
            <p className="text-slate-600 text-xs sm:text-sm">
              Voiding restores{" "}
              <strong className="text-slate-900">
                {formatINR(reversingEntry.amount_paise)}
              </strong>{" "}
              back into your Cash Main Balance. An audit note is kept on this voided record.
            </p>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Void Reason (min 3 characters) *
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="e.g. Duplicate entry or wrong amount"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={reversingBusy}
                onClick={() => setReversingEntry(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reversingBusy}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {reversingBusy ? "Voiding..." : "Confirm Void"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
