"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  IndianRupee,
  Printer,
  Search,
  Share2,
} from "lucide-react";
import { Button, EmptyState, StatCard, StatusBadge } from "@/components/ui";
import { useToast } from "@/components/ToastProvider";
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
  const [unitFilter, setUnitFilter] = usePersistedState("bills_list_unit", "all");
  const [periodFilter, setPeriodFilter] = usePersistedState("bills_list_period", "");
  const [statusFilter, setStatusFilter] = usePersistedState<string>("bills_list_status", "active");
  const [sortBy, setSortBy] = usePersistedState<string>("bills_list_sort", "period_desc");
  const [search, setSearch] = usePersistedState("bills_list_search", "");
  const [page, setPage] = useState(1);
  const { pushToast } = useToast();

  const unitOptions = useMemo(() => {
    const map = new Map<string, { unitNumber: string; buildingName: string }>();
    for (const b of bills) {
      if (buildingFilter !== "all" && b.building_id !== buildingFilter) continue;
      if (b.unit?.unit_number) {
        map.set(b.unit.unit_number, {
          unitNumber: b.unit.unit_number,
          buildingName: b.building?.name ?? "",
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      compareUnitNumbers(a.unitNumber, b.unitNumber, a.buildingName)
    );
  }, [bills, buildingFilter]);

  const effectiveUnitFilter =
    unitFilter === "all" || unitOptions.some((u) => u.unitNumber === unitFilter)
      ? unitFilter
      : "all";

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills
      .filter((b) => {
        if (buildingFilter !== "all" && b.building_id !== buildingFilter) return false;
        if (effectiveUnitFilter !== "all" && b.unit?.unit_number !== effectiveUnitFilter) {
          return false;
        }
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
        const remA = Math.max(
          0,
          Number(a.total_current_paise) -
            (Number(a.maintenance_paid_paise) +
              Number(a.electricity_paid_paise) +
              Number(a.adjustment_paid_paise))
        );
        const remB = Math.max(
          0,
          Number(b.total_current_paise) -
            (Number(b.maintenance_paid_paise) +
              Number(b.electricity_paid_paise) +
              Number(b.adjustment_paid_paise))
        );
        if (sortBy === "due_desc") {
          if (remB !== remA) return remB - remA;
        } else if (sortBy === "period_asc") {
          const pCmp = a.billing_period.localeCompare(b.billing_period);
          if (pCmp !== 0) return pCmp;
        } else if (sortBy === "unit_asc") {
          const bCmp = (a.building?.name ?? "").localeCompare(b.building?.name ?? "");
          if (bCmp !== 0) return bCmp;
          return compareUnitNumbers(
            a.unit?.unit_number ?? "",
            b.unit?.unit_number ?? "",
            a.building?.name
          );
        } else {
          const pCmp = b.billing_period.localeCompare(a.billing_period);
          if (pCmp !== 0) return pCmp;
        }
        const bCmp = (a.building?.name ?? "").localeCompare(b.building?.name ?? "");
        if (bCmp !== 0) return bCmp;
        return compareUnitNumbers(
          a.unit?.unit_number ?? "",
          b.unit?.unit_number ?? "",
          a.building?.name
        );
      });
  }, [bills, buildingFilter, effectiveUnitFilter, periodFilter, statusFilter, sortBy, search]);

  const PAGE_SIZE = 20;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedBills = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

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
      pushToast({ title: "Bill PNG downloaded", description: fileName, tone: "success" });
      return;
    }
    const outcome = await shareOrDownloadPngBlob(
      blob,
      fileName,
      `${b.building?.name} ${b.unit?.unit_number} — ${formatPeriodLabel(b.billing_period)}`
    );
    if (outcome === "downloaded") {
      pushToast({
        title: "Downloaded Bill PNG",
        description: "Native share unavailable here — file saved locally.",
        tone: "info",
      });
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

      <div className="rounded-xl border border-[#E5EAF0] bg-white p-4 sm:p-5 shadow-xs space-y-4">
        {/* Scrollable Quick Building Filter Strip */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => {
              setBuildingFilter("all");
              setUnitFilter("all");
              setPage(1);
            }}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              buildingFilter === "all"
                ? "bg-[#101B2D] text-white"
                : "border border-[#E5EAF0] bg-[#F5F7FA] text-[#718096] hover:border-[#64748B]/40 hover:text-[#172033]"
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
                onClick={() => {
                  setBuildingFilter(active ? "all" : b.id);
                  setUnitFilter("all");
                  setPage(1);
                }}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-[#16856B] text-white"
                    : "border border-[#E5EAF0] bg-white text-[#718096] hover:border-[#16856B]/40 hover:text-[#16856B]"
                }`}
              >
                {b.name}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative lg:col-span-1">
            <Search className="w-4 h-4 text-[#718096] absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Bill #, unit, owner..."
              className="w-full min-h-9 pl-9 pr-3 py-2 rounded-lg border border-[#E5EAF0] bg-white text-xs sm:text-sm text-[#172033] placeholder:text-[#718096]/70 focus:outline-none focus:ring-2 focus:ring-[#16856B]"
            />
          </div>

          <select
            value={effectiveUnitFilter}
            onChange={(e) => {
              setUnitFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by Unit"
            className="min-h-9 px-3 py-2 rounded-lg border border-[#E5EAF0] bg-white text-xs sm:text-sm font-medium text-[#172033] focus:outline-none focus:ring-2 focus:ring-[#16856B]"
          >
            <option value="all">All Units ({unitOptions.length})</option>
            {unitOptions.map((u) => (
              <option key={u.unitNumber} value={u.unitNumber}>
                Unit {u.unitNumber}
              </option>
            ))}
          </select>

          <input
            type="month"
            value={periodFilter}
            onChange={(e) => {
              setPeriodFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by Month"
            className="min-h-9 px-3 py-2 rounded-lg border border-[#E5EAF0] bg-white text-xs sm:text-sm font-medium text-[#172033] focus:outline-none focus:ring-2 focus:ring-[#16856B]"
          />

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by Status"
            className="min-h-9 px-3 py-2 rounded-lg border border-[#E5EAF0] bg-white text-xs sm:text-sm font-medium text-[#172033] focus:outline-none focus:ring-2 focus:ring-[#16856B]"
          >
            <option value="active">All Active (excl. Void)</option>
            <option value="issued">Issued (Unpaid)</option>
            <option value="partially_paid">Partially Paid</option>
            <option value="paid">Paid</option>
            <option value="needs_review">Needs Review</option>
            <option value="void">Voided / Reversed</option>
            <option value="all">All (incl. Void)</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
            aria-label="Sort bills"
            className="min-h-9 px-3 py-2 rounded-lg border border-[#E5EAF0] bg-white text-xs sm:text-sm font-medium text-[#172033] focus:outline-none focus:ring-2 focus:ring-[#16856B]"
          >
            <option value="period_desc">Sort: Newest Month</option>
            <option value="period_asc">Sort: Oldest Month</option>
            <option value="due_desc">Sort: Highest Balance Due</option>
            <option value="unit_asc">Sort: Building &amp; Unit</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-5 h-5" />}
          title="No generated bills match your filters"
          description="Try clearing the billing month, unit filter, or switching to All Buildings."
        />
      ) : (
        <div className="space-y-3">
          {paginatedBills.map((b) => {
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
                className="rounded-xl border border-[#E5EAF0] bg-white p-4 sm:p-5 shadow-xs hover:border-[#64748B]/40 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/bills/${b.id}`}
                      className="text-sm font-bold font-mono text-[#16856B] hover:underline"
                    >
                      {b.bill_number}
                    </Link>
                    <span className="font-display text-xs font-bold text-[#172033]">
                      {b.building?.name} • {b.unit?.unit_number}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#F5F7FA] border border-[#E5EAF0] text-[#172033] text-[11px] font-semibold">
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

                  <p className="text-xs text-[#718096] tabular-nums">
                    Maint: <strong className="text-[#172033]">{formatINR(b.maintenance_amount_paise)}</strong> • Elec:{" "}
                    <strong className="text-[#172033]">{formatINR(b.electricity_amount_paise)}</strong>
                    {b.units_consumed !== null ? ` (${b.units_consumed} units)` : ""} • Issued{" "}
                    {formatDateIST(b.issued_at)}
                    {b.due_date ? ` • Due ${formatDateIST(b.due_date)}` : ""}
                  </p>

                  {recipient?.contact && (
                    <p className="text-xs text-[#718096]">
                      Recipient: <strong className="text-[#172033]">{recipient.contact.full_name}</strong>{" "}
                      <span className="capitalize">({recipient.role})</span>
                    </p>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between lg:justify-end gap-3 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-[#E5EAF0]">
                  <div className="text-left lg:text-right mr-1">
                    <p className="text-base font-bold text-[#172033] tabular-nums">
                      {formatINR(b.total_current_paise)}
                    </p>
                    <p className="text-[11px] text-[#718096] tabular-nums">
                      Remaining:{" "}
                      <strong className={rem > 0 ? "text-[#DC5252]" : "text-[#16A36A]"}>
                        {formatINR(rem)}
                      </strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleShareOrDownloadPng(b, "share")}
                      className="min-h-8 px-3 py-1.5 rounded-lg bg-[#16A36A] hover:bg-[#138A59] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      Share PNG
                    </button>
                    <button
                      type="button"
                      onClick={() => handleShareOrDownloadPng(b, "download")}
                      className="min-h-8 px-2.5 py-1.5 rounded-lg border border-[#E5EAF0] bg-white text-xs font-semibold text-[#172033] hover:bg-[#F5F7FA] flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PNG
                    </button>
                    <a
                      href={`/api/bills/${b.id}/pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-8 px-2.5 py-1.5 rounded-lg border border-[#E5EAF0] bg-white text-xs font-semibold text-[#172033] hover:bg-[#F5F7FA] flex items-center gap-1"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      PDF
                    </a>
                    <Link
                      href={`/bills/${b.id}`}
                      className="min-h-8 inline-flex items-center px-2.5 py-1.5 rounded-lg border border-[#E5EAF0] bg-white text-xs font-semibold text-[#172033] hover:bg-[#F5F7FA]"
                    >
                      Open
                    </Link>
                    {rem > 0 && b.status !== "void" && (
                      <Link
                        href={`/collect?buildingId=${b.building_id}&unitId=${b.unit_id}`}
                        className="min-h-8 px-3 py-1.5 rounded-lg bg-[#16856B] hover:bg-[#126D58] text-white text-xs font-semibold flex items-center gap-1"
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

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5EAF0] bg-white px-4 py-3 text-xs text-[#718096]">
              <span>
                Showing{" "}
                <strong className="text-[#172033] tabular-nums">
                  {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)}
                </strong>{" "}
                of <strong className="text-[#172033] tabular-nums">{filtered.length}</strong> bills
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </Button>
                <span className="px-2 font-semibold text-[#172033] tabular-nums">
                  Page {safePage} / {totalPages}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
