"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Download, FileText, IndianRupee, Search, Share2 } from "lucide-react";
import { EmptyState, StatCard, StatusBadge } from "@/components/ui";
import { formatDateIST, formatPeriodLabel } from "@/lib/dates";
import { usePersistedState } from "@/lib/hooks/usePersistedState";
import { renderBillPngBlob, shareOrDownloadPngBlob } from "@/lib/image/pngGenerator";
import { formatINR } from "@/lib/money";
import type { BillPdfInput } from "@/lib/pdf/generators";
import { compareUnitNumbers } from "@/lib/units/unitOrder";
import { formatDisplayPhone } from "@/lib/whatsapp";

export interface GeneratedBillListItem {
  id: string;
  bill_number: string;
  building_id: string;
  unit_id: string;
  billing_period: string;
  classification: string;
  status: string;
  review_status: string;
  past_reading: number | null;
  current_reading: number | null;
  units_consumed: number | null;
  free_units_applied?: number;
  chargeable_units?: number | null;
  electricity_rate_paise: number;
  electricity_amount_paise: number;
  maintenance_amount_paise: number;
  adjustment_amount_paise: number;
  prior_dues_paise: number;
  total_current_paise: number;
  electricity_paid_paise: number;
  maintenance_paid_paise: number;
  adjustment_paid_paise: number;
  due_date: string | null;
  late_penalty_per_day_paise: number;
  maintenance_waived: boolean;
  electricity_waived: boolean;
  waiver_reason: string | null;
  recipient_name_snapshot: string | null;
  recipient_role_snapshot: string | null;
  recipient_whatsapp_snapshot: string | null;
  issued_at: string;
  building?: {
    id: string;
    name: string;
    code: string;
    payment_instructions?: string;
  } | null;
  unit?: {
    id: string;
    unit_number: string;
    unit_type: string;
    meter_note: string | null;
    occupancies?: Array<{
      role: string;
      is_current: boolean;
      is_bill_recipient: boolean;
      contact?: { full_name: string; whatsapp_number: string | null } | null;
    }>;
  } | null;
}

export function BillsListClient({
  buildings,
  bills,
}: {
  buildings: Array<{ id: string; name: string }>;
  bills: GeneratedBillListItem[];
}) {
  const [buildingFilter, setBuildingFilter] = usePersistedState("bills_list_building", "all");
  const [periodFilter, setPeriodFilter] = usePersistedState("bills_list_period", "");
  const [statusFilter, setStatusFilter] = usePersistedState<string>("bills_list_status", "active");
  const [search, setSearch] = usePersistedState("bills_list_search", "");
  const [notice, setNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills
      .filter((b) => {
        if (buildingFilter !== "all" && b.building_id !== buildingFilter) return false;
        if (periodFilter && b.billing_period !== periodFilter) return false;
        if (statusFilter === "active" && b.status === "void") return false;
        if (
          statusFilter !== "all" &&
          statusFilter !== "active" &&
          b.status !== statusFilter
        ) {
          return false;
        }
        if (!q) return true;
        const occs = b.unit?.occupancies ?? [];
        const contactMatch = occs.some((o) =>
          o.contact?.full_name.toLowerCase().includes(q)
        );
        return (
          b.bill_number.toLowerCase().includes(q) ||
          (b.unit?.unit_number.toLowerCase().includes(q) ?? false) ||
          (b.building?.name.toLowerCase().includes(q) ?? false) ||
          contactMatch
        );
      })
      .sort((a, b) => {
        const pCmp = b.billing_period.localeCompare(a.billing_period);
        if (pCmp !== 0) return pCmp;
        const bCmp = (a.building?.name ?? "").localeCompare(b.building?.name ?? "");
        if (bCmp !== 0) return bCmp;
        return compareUnitNumbers(
          a.unit?.unit_number ?? "",
          b.unit?.unit_number ?? "",
          a.building?.name
        );
      });
  }, [bills, buildingFilter, periodFilter, statusFilter, search]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, b) => {
        if (b.status === "void") return acc;
        const paid =
          Number(b.maintenance_paid_paise) +
          Number(b.electricity_paid_paise) +
          Number(b.adjustment_paid_paise);
        const billed = Number(b.total_current_paise);
        acc.billed += billed;
        acc.paid += paid;
        acc.remaining += Math.max(0, billed - paid);
        return acc;
      },
      { billed: 0, paid: 0, remaining: 0 }
    );
  }, [filtered]);

  function toBillPngInput(b: GeneratedBillListItem): BillPdfInput {
    const occs = b.unit?.occupancies ?? [];
    const recipient =
      occs.find((o) => o.is_current && o.is_bill_recipient) ??
      occs.find((o) => o.is_current);

    return {
      billNumber: b.bill_number,
      buildingName: b.building?.name ?? "",
      unitNumber: b.unit?.unit_number ?? "",
      unitType: b.unit?.unit_type ?? "flat",
      billingPeriod: b.billing_period,
      classification: b.classification,
      status: b.status,
      issuedAt: b.issued_at,
      dueDate: b.due_date,
      latePenaltyPerDayPaise: Number(b.late_penalty_per_day_paise ?? 0),
      pastReading: b.past_reading,
      currentReading: b.current_reading,
      unitsConsumed: b.units_consumed,
      freeUnitsApplied: Number(b.free_units_applied ?? 0),
      chargeableUnits: b.chargeable_units,
      electricityRatePaise: Number(b.electricity_rate_paise ?? 0),
      electricityAmountPaise: Number(b.electricity_amount_paise ?? 0),
      maintenanceAmountPaise: Number(b.maintenance_amount_paise ?? 0),
      adjustmentAmountPaise: Number(b.adjustment_amount_paise ?? 0),
      priorDuesPaise: Number(b.prior_dues_paise ?? 0),
      totalCurrentPaise: Number(b.total_current_paise ?? 0),
      electricityPaidPaise: Number(b.electricity_paid_paise ?? 0),
      maintenancePaidPaise: Number(b.maintenance_paid_paise ?? 0),
      adjustmentPaidPaise: Number(b.adjustment_paid_paise ?? 0),
      maintenanceWaived: b.maintenance_waived,
      electricityWaived: b.electricity_waived,
      waiverReason: b.waiver_reason,
      recipientName: recipient?.contact?.full_name ?? b.recipient_name_snapshot,
      recipientRole: recipient?.role ?? b.recipient_role_snapshot,
      recipientWhatsapp: formatDisplayPhone(
        recipient?.contact?.whatsapp_number ?? b.recipient_whatsapp_snapshot
      ),
      paymentInstructions:
        b.building?.payment_instructions ??
        "Pay via UPI or Bank Transfer. Mention Building & Unit Number in remarks.",
      meterNote: b.unit?.meter_note,
    };
  }

  async function handleShareOrDownloadPng(
    b: GeneratedBillListItem,
    mode: "share" | "download"
  ) {
    setNotice(null);
    const blob = await renderBillPngBlob(toBillPngInput(b));
    const fileName = `${b.bill_number}-${b.unit?.unit_number ?? "unit"}.png`.replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    );
    if (mode === "download") {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setNotice(`Downloaded ${fileName}.`);
      return;
    }
    const outcome = await shareOrDownloadPngBlob(
      blob,
      fileName,
      `${b.building?.name} ${b.unit?.unit_number} — ${formatPeriodLabel(b.billing_period)}`
    );
    if (outcome === "downloaded") {
      setNotice(`Downloaded ${fileName} (native share unsupported in this browser).`);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label={`Filtered Billed (${filtered.length} Bills)`}
          value={formatINR(totals.billed)}
          hint="Across selected building & status"
          icon={<FileText className="w-4.5 h-4.5" />}
          tone="slate"
        />
        <StatCard
          label="Collected on These Bills"
          value={formatINR(totals.paid)}
          hint={
            totals.billed > 0
              ? `${Math.round((totals.paid / totals.billed) * 100)}% collected`
              : "0% collected"
          }
          icon={<CheckCircle2 className="w-4.5 h-4.5" />}
          tone="emerald"
          progressPct={
            totals.billed > 0 ? Math.round((totals.paid / totals.billed) * 100) : 0
          }
        />
        <StatCard
          label="Remaining Balance"
          value={formatINR(totals.remaining)}
          hint="Pending recovery across filtered bills"
          icon={<Clock className="w-4.5 h-4.5" />}
          tone={totals.remaining > 0 ? "rose" : "teal"}
        />
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-xs space-y-4">
        {/* Scrollable Quick Building Filter Strip */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => setBuildingFilter("all")}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
              buildingFilter === "all"
                ? "bg-slate-900 text-white shadow-xs"
                : "border border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-900"
            }`}
          >
            All Buildings
          </button>
          {buildings.map((b) => {
            const active = buildingFilter === b.id;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => setBuildingFilter(active ? "all" : b.id)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  active
                    ? "bg-teal-700 text-white shadow-xs"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-teal-300 hover:text-teal-800"
                }`}
              >
                {b.name}
              </button>
            );
          })}
        </div>

        {notice && (
          <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
            {notice}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="month"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
          >
            <option value="active">All Active (excl. Void)</option>
            <option value="issued">Issued (Unpaid)</option>
            <option value="partially_paid">Partially Paid</option>
            <option value="paid">Paid</option>
            <option value="needs_review">Needs Review</option>
            <option value="void">Voided / Reversed</option>
            <option value="all">All (incl. Void)</option>
          </select>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Bill #, unit, owner, tenant..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-5 h-5" />}
          title="No generated bills match your filters"
          description="Try clearing the billing month or switching to All Buildings."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((b) => {
            const paid =
              Number(b.maintenance_paid_paise) +
              Number(b.electricity_paid_paise) +
              Number(b.adjustment_paid_paise);
            const rem = Math.max(0, Number(b.total_current_paise) - paid);
            const occs = b.unit?.occupancies ?? [];
            const recipient =
              occs.find((o) => o.is_current && o.is_bill_recipient) ??
              occs.find((o) => o.is_current);

            return (
              <div
                key={b.id}
                className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-xs hover:border-slate-300 hover:shadow-md transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/bills/${b.id}`}
                      className="text-sm font-bold font-mono text-teal-700 hover:underline"
                    >
                      {b.bill_number}
                    </Link>
                    <span className="font-display text-xs font-bold text-slate-900">
                      {b.building?.name} • {b.unit?.unit_number}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold">
                      {formatPeriodLabel(b.billing_period)}
                    </span>
                    <StatusBadge
                      label={b.status.replace(/_/g, " ").toUpperCase()}
                      tone={
                        b.status === "paid"
                          ? "emerald"
                          : b.status === "void"
                            ? "rose"
                            : b.status === "needs_review"
                              ? "amber"
                              : "teal"
                      }
                      dot
                    />
                  </div>

                  <p className="text-xs text-slate-600 tabular-nums">
                    Maint: <strong className="text-slate-800">{formatINR(b.maintenance_amount_paise)}</strong> • Elec:{" "}
                    <strong className="text-slate-800">{formatINR(b.electricity_amount_paise)}</strong>
                    {b.units_consumed !== null ? ` (${b.units_consumed} units)` : ""} • Issued{" "}
                    {formatDateIST(b.issued_at)}
                    {b.due_date ? ` • Due ${formatDateIST(b.due_date)}` : ""}
                  </p>

                  {recipient?.contact && (
                    <p className="text-xs text-slate-500">
                      Recipient: <strong className="text-slate-700">{recipient.contact.full_name}</strong>{" "}
                      <span className="capitalize">({recipient.role})</span>
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
                  <div className="text-left lg:text-right mr-1">
                    <p className="text-base font-bold text-slate-900 tabular-nums">
                      {formatINR(b.total_current_paise)}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      Remaining:{" "}
                      <strong className={rem > 0 ? "text-rose-700" : "text-emerald-700"}>
                        {formatINR(rem)}
                      </strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleShareOrDownloadPng(b, "share")}
                      className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      Share PNG
                    </button>
                    <button
                      type="button"
                      onClick={() => handleShareOrDownloadPng(b, "download")}
                      className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PNG
                    </button>
                    <Link
                      href={`/bills/${b.id}`}
                      className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Open / Edit
                    </Link>
                    {rem > 0 && b.status !== "void" && (
                      <Link
                        href={`/collect?buildingId=${b.building_id}&unitId=${b.unit_id}`}
                        className="px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1"
                      >
                        <IndianRupee className="w-3.5 h-3.5" />
                        Collect
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
