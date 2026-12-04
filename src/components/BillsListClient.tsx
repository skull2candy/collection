"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Download, FileText, IndianRupee, Search, Share2 } from "lucide-react";
import { formatDateIST, formatPeriodLabel } from "@/lib/dates";
import { renderBillPngBlob, shareOrDownloadPngBlob } from "@/lib/image/pngGenerator";
import { formatINR } from "@/lib/money";
import type { BillPdfInput } from "@/lib/pdf/generators";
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
  const [buildingFilter, setBuildingFilter] = useState("all");
  const [periodFilter, setPeriodFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("active");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter((b) => {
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
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-5 h-5 text-sky-600" />
              All Generated Bills ({filtered.length})
            </h1>
            <p className="text-xs text-slate-500">
              Billed: <strong>{formatINR(totals.billed)}</strong> • Paid:{" "}
              <strong className="text-emerald-700">{formatINR(totals.paid)}</strong> • Remaining:{" "}
              <strong className="text-slate-900">{formatINR(totals.remaining)}</strong>
            </p>
          </div>
        </div>

        {notice && (
          <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
            {notice}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <select
            value={buildingFilter}
            onChange={(e) => setBuildingFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium"
          >
            <option value="all">All Buildings</option>
            {buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <input
            type="month"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm"
          />

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium"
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
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Bill #, unit, owner, tenant..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm"
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-sm text-slate-500">
          No generated bills match your filters.
        </div>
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
                className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/bills/${b.id}`}
                      className="text-sm font-bold font-mono text-sky-700 hover:underline"
                    >
                      {b.bill_number}
                    </Link>
                    <span className="text-xs font-semibold text-slate-800">
                      {b.building?.name} • {b.unit?.unit_number}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                      {formatPeriodLabel(b.billing_period)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        b.status === "paid"
                          ? "bg-emerald-100 text-emerald-800"
                          : b.status === "void"
                            ? "bg-rose-100 text-rose-800"
                            : b.status === "needs_review"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-sky-100 text-sky-800"
                      }`}
                    >
                      {b.status.replace(/_/g, " ")}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600">
                    Maint: <strong>{formatINR(b.maintenance_amount_paise)}</strong> • Elec:{" "}
                    <strong>{formatINR(b.electricity_amount_paise)}</strong>
                    {b.units_consumed !== null ? ` (${b.units_consumed} units)` : ""} • Issued{" "}
                    {formatDateIST(b.issued_at)}
                    {b.due_date ? ` • Due ${formatDateIST(b.due_date)}` : ""}
                  </p>

                  {recipient?.contact && (
                    <p className="text-xs text-slate-500">
                      Recipient: <strong>{recipient.contact.full_name}</strong> ({recipient.role})
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <div className="text-left sm:text-right mr-2">
                    <p className="text-base font-extrabold text-slate-900">
                      {formatINR(b.total_current_paise)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Due: <strong className="text-slate-800">{formatINR(rem)}</strong>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleShareOrDownloadPng(b, "share")}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    Share PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShareOrDownloadPng(b, "download")}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    PNG
                  </button>
                  <Link
                    href={`/bills/${b.id}`}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                  >
                    Open / Edit
                  </Link>
                  {rem > 0 && b.status !== "void" && (
                    <Link
                      href={`/collect?buildingId=${b.building_id}&unitId=${b.unit_id}`}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700 flex items-center gap-1"
                    >
                      <IndianRupee className="w-3.5 h-3.5" />
                      Collect
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
