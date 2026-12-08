"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  IndianRupee,
  MessageCircle,
  Printer,
  RotateCcw,
  Share2,
  Trash2,
} from "lucide-react";
import { formatDateIST, formatPeriodLabel } from "@/lib/dates";
import { renderBillPngBlob, shareOrDownloadPngBlob } from "@/lib/image/pngGenerator";
import { formatINR, rupeesToPaise } from "@/lib/money";
import type { BillPdfInput } from "@/lib/pdf/generators";
import { calculateElectricityWithSlabs } from "@/lib/services/billingService";
import {
  buildRegularWhatsAppChatUrl,
  formatDisplayPhone,
  isValidWhatsAppNumber,
} from "@/lib/whatsapp";

interface OccupancyContact {
  id: string;
  role: "owner" | "tenant";
  is_current: boolean;
  is_bill_recipient: boolean;
  contact: {
    id: string;
    full_name: string;
    whatsapp_number: string | null;
    email: string | null;
  } | null;
}

interface BillDetailProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  bill: any;
  banner?: string | null;
  canEditBill: boolean;
  isAdmin?: boolean;
}

export function BillDetailClient({ bill, banner, canEditBill, isAdmin = false }: BillDetailProps) {
  const router = useRouter();
  const occupancies = (bill.unit?.occupancies ?? []) as OccupancyContact[];
  const currentOwner = occupancies.find((o) => o.is_current && o.role === "owner");
  const currentTenant = occupancies.find((o) => o.is_current && o.role === "tenant");
  const savedRecipient =
    occupancies.find((o) => o.is_current && o.is_bill_recipient) ??
    currentTenant ??
    currentOwner ??
    null;

  const [shareNote, setShareNote] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  const [editingContact, setEditingContact] = useState<{
    id: string;
    role: string;
    name: string;
    phone: string;
  } | null>(null);
  const [savingPhone, setSavingPhone] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [voidModalOpen, setVoidModalOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editPast, setEditPast] = useState(
    bill.past_reading !== null && bill.past_reading !== undefined ? String(bill.past_reading) : ""
  );
  const [editCurrent, setEditCurrent] = useState(
    bill.current_reading !== null && bill.current_reading !== undefined ? String(bill.current_reading) : ""
  );
  const [editFreeUnits, setEditFreeUnits] = useState(String(bill.free_units_applied ?? 0));
  const [editElecRateRupees, setEditElecRateRupees] = useState(
    String(Number(bill.electricity_rate_paise ?? 0) / 100)
  );
  const [editElecRupees, setEditElecRupees] = useState(
    String(Number(bill.electricity_amount_paise ?? 0) / 100)
  );
  const [editMaintRupees, setEditMaintRupees] = useState(
    String(Number(bill.maintenance_amount_paise ?? 0) / 100)
  );
  const [editAdjRupees, setEditAdjRupees] = useState(
    String(Number(bill.adjustment_amount_paise ?? 0) / 100)
  );
  const [editDueDate, setEditDueDate] = useState(bill.due_date ?? "");
  const [editMaintWaived, setEditMaintWaived] = useState(Boolean(bill.maintenance_waived));
  const [editElecWaived, setEditElecWaived] = useState(Boolean(bill.electricity_waived));
  const [editWaiverReason, setEditWaiverReason] = useState(bill.waiver_reason ?? "");
  const [editReason, setEditReason] = useState("");
  const [billActionBusy, setBillActionBusy] = useState(false);
  const [billActionError, setBillActionError] = useState<string | null>(null);

  const pdfUrl = `/api/bills/${bill.id}/pdf`;
  const pdfDownloadUrl = `/api/bills/${bill.id}/pdf?download=1`;

  const maintRem = Math.max(0, Number(bill.maintenance_amount_paise) - Number(bill.maintenance_paid_paise));
  const elecRem = Math.max(0, Number(bill.electricity_amount_paise) - Number(bill.electricity_paid_paise));
  const adjRem = Math.max(0, Number(bill.adjustment_amount_paise) - Number(bill.adjustment_paid_paise));
  const totalRem = maintRem + elecRem + adjRem;
  const totalPaid =
    Number(bill.maintenance_paid_paise) +
    Number(bill.electricity_paid_paise) +
    Number(bill.adjustment_paid_paise);

  async function handleVoidBill(e: React.FormEvent) {
    e.preventDefault();
    setBillActionBusy(true);
    setBillActionError(null);
    const res = await fetch(`/api/bills/${bill.id}/reverse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: voidReason.trim() }),
    });
    const data = await res.json();
    setBillActionBusy(false);
    if (!res.ok) {
      setBillActionError(data.error || "Failed to void/reverse bill");
      return;
    }
    setVoidModalOpen(false);
    setVoidReason("");
    router.refresh();
  }

  async function handleDeleteBill() {
    setBillActionBusy(true);
    setBillActionError(null);
    const res = await fetch(`/api/bills/${bill.id}`, { method: "DELETE" });
    const data = await res.json();
    setBillActionBusy(false);
    if (!res.ok) {
      setBillActionError(data.error || "Failed to delete bill");
      return;
    }
    router.push(`/units/${bill.unit_id}`);
    router.refresh();
  }

  function openEditModal() {
    setBillActionError(null);
    setEditPast(
      bill.past_reading !== null && bill.past_reading !== undefined ? String(bill.past_reading) : ""
    );
    setEditCurrent(
      bill.current_reading !== null && bill.current_reading !== undefined ? String(bill.current_reading) : ""
    );
    setEditFreeUnits(String(bill.free_units_applied ?? 0));
    setEditElecRateRupees(String(Number(bill.electricity_rate_paise ?? 0) / 100));
    setEditElecRupees(String(Number(bill.electricity_amount_paise ?? 0) / 100));
    setEditMaintRupees(String(Number(bill.maintenance_amount_paise ?? 0) / 100));
    setEditAdjRupees(String(Number(bill.adjustment_amount_paise ?? 0) / 100));
    setEditDueDate(bill.due_date ?? "");
    setEditMaintWaived(Boolean(bill.maintenance_waived));
    setEditElecWaived(Boolean(bill.electricity_waived));
    setEditWaiverReason(bill.waiver_reason ?? "");
    setEditReason("");
    setEditModalOpen(true);
  }

  function recalcEditElectricity(
    nextPast = editPast,
    nextCurr = editCurrent,
    nextFree = editFreeUnits,
    nextRate = editElecRateRupees,
    nextWaived = editElecWaived
  ) {
    if (nextWaived) {
      setEditElecRupees("0");
      return;
    }
    if (nextPast.trim() === "" || nextCurr.trim() === "") return;
    const p = Number(nextPast);
    const c = Number(nextCurr);
    if (!Number.isFinite(p) || !Number.isFinite(c) || c < p) return;
    const rateP = rupeesToPaise(nextRate || "0");
    const freeU = Math.max(0, Math.round(Number(nextFree || "0")));
    const res = calculateElectricityWithSlabs(c - p, rateP, freeU);
    setEditElecRupees(String(res.electricityAmountPaise / 100));
  }

  async function handleSaveEditBill(e: React.FormEvent) {
    e.preventDefault();
    setBillActionBusy(true);
    setBillActionError(null);

    try {
      const pVal = editPast.trim() === "" ? null : Math.round(Number(editPast));
      const cVal = editCurrent.trim() === "" ? null : Math.round(Number(editCurrent));
      const freeVal = Math.max(0, Math.round(Number(editFreeUnits || "0")));
      const consumed = pVal !== null && cVal !== null ? Math.max(0, cVal - pVal) : bill.units_consumed;
      const freeApplied = consumed !== null ? Math.min(consumed, freeVal) : freeVal;
      const chgUnits = consumed !== null ? Math.max(0, consumed - freeApplied) : null;

      const res = await fetch(`/api/bills/${bill.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          past_reading: pVal,
          current_reading: cVal,
          units_consumed: consumed,
          free_units_applied: freeApplied,
          chargeable_units: chgUnits,
          electricity_rate_paise: rupeesToPaise(editElecRateRupees || "0"),
          electricity_amount_paise: editElecWaived ? 0 : rupeesToPaise(editElecRupees || "0"),
          maintenance_amount_paise: editMaintWaived ? 0 : rupeesToPaise(editMaintRupees || "0"),
          adjustment_amount_paise: rupeesToPaise(editAdjRupees || "0"),
          due_date: editDueDate.trim() || null,
          late_penalty_per_day_paise: Number(bill.late_penalty_per_day_paise ?? 0),
          maintenance_waived: editMaintWaived,
          electricity_waived: editElecWaived,
          waiver_reason: editWaiverReason.trim() || null,
          reason: editReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBillActionError(data.error || "Failed to update bill");
        setBillActionBusy(false);
        return;
      }
      setBillActionBusy(false);
      setEditModalOpen(false);
      router.refresh();
    } catch (err) {
      setBillActionError(err instanceof Error ? err.message : "Invalid numeric input");
      setBillActionBusy(false);
    }
  }

  function buildBillImageInput(): BillPdfInput {
    return {
      billNumber: bill.bill_number,
      buildingName: bill.building?.name ?? "",
      buildingAddress: bill.building?.address,
      unitNumber: bill.unit?.unit_number ?? "unit",
      unitType: bill.unit?.unit_type ?? "flat",
      billingPeriod: bill.billing_period,
      classification: bill.classification,
      status: bill.status,
      issuedAt: bill.issued_at,
      dueDate: bill.due_date,
      latePenaltyPerDayPaise: Number(bill.late_penalty_per_day_paise ?? 0),
      pastReading: bill.past_reading,
      currentReading: bill.current_reading,
      unitsConsumed: bill.units_consumed,
      freeUnitsApplied: Number(bill.free_units_applied ?? 0),
      chargeableUnits: bill.chargeable_units,
      slabBreakdown: bill.slab_breakdown_json,
      electricityRatePaise: Number(bill.electricity_rate_paise ?? 0),
      electricityAmountPaise: Number(bill.electricity_amount_paise ?? 0),
      maintenanceAmountPaise: Number(bill.maintenance_amount_paise ?? 0),
      adjustmentAmountPaise: Number(bill.adjustment_amount_paise ?? 0),
      priorDuesPaise: Number(bill.prior_dues_paise ?? 0),
      totalCurrentPaise: Number(bill.total_current_paise ?? 0),
      electricityPaidPaise: Number(bill.electricity_paid_paise ?? 0),
      maintenancePaidPaise: Number(bill.maintenance_paid_paise ?? 0),
      adjustmentPaidPaise: Number(bill.adjustment_paid_paise ?? 0),
      maintenanceWaived: Boolean(bill.maintenance_waived),
      electricityWaived: Boolean(bill.electricity_waived),
      waiverReason: bill.waiver_reason,
      recipientName: savedRecipient?.contact?.full_name ?? bill.recipient_name_snapshot,
      recipientRole: savedRecipient?.role ?? bill.recipient_role_snapshot,
      recipientWhatsapp: formatDisplayPhone(
        savedRecipient?.contact?.whatsapp_number ?? bill.recipient_whatsapp_snapshot
      ),
      paymentInstructions: bill.building?.payment_instructions ?? "",
      meterNote: bill.unit?.meter_note,
      hasMismatch: bill.has_arithmetic_mismatch,
      mismatchDetails: bill.mismatch_details,
    };
  }

  async function handleSharePng() {
    setSharing(true);
    setShareNote(null);
    try {
      const blob = await renderBillPngBlob(buildBillImageInput());
      const fileName = `${bill.bill_number}-${bill.unit?.unit_number ?? "unit"}.png`.replace(
        /[^a-zA-Z0-9._-]/g,
        "_"
      );
      const outcome = await shareOrDownloadPngBlob(
        blob,
        fileName,
        `${bill.building?.name} ${bill.unit?.unit_number} — ${formatPeriodLabel(bill.billing_period)} Bill`
      );
      if (outcome === "shared") {
        setShareNote("Native share menu opened with the PNG image.");
      } else if (outcome === "cancelled") {
        setShareNote("Share cancelled.");
      } else {
        setShareNote(
          "This browser doesn't support native file sharing — PNG image downloaded instead. Use Open Tenant/Owner Chat to attach it in regular WhatsApp."
        );
      }
    } catch {
      setShareNote("Could not generate PNG image. Use Download PNG or Printable A4 PDF below.");
    } finally {
      setSharing(false);
    }
  }

  async function handleDownloadPng() {
    setShareNote(null);
    const blob = await renderBillPngBlob(buildBillImageInput());
    const fileName = `${bill.bill_number}-${bill.unit?.unit_number ?? "unit"}.png`.replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setShareNote("PNG image downloaded. Use Open Tenant/Owner Chat to attach it in regular WhatsApp.");
  }

  async function handleSavePhone(e: React.FormEvent) {
    e.preventDefault();
    if (!editingContact) return;
    setSavingPhone(true);
    setPhoneError(null);

    const res = await fetch(`/api/units/${bill.unit_id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        updateContactPhone: {
          contactId: editingContact.id,
          whatsappNumber: editingContact.phone,
          fullName: editingContact.name,
        },
      }),
    });
    const data = await res.json();
    setSavingPhone(false);
    if (!res.ok) {
      setPhoneError(data.error || "Failed to update phone number");
      return;
    }
    setEditingContact(null);
    router.refresh();
  }

  const tenantWaUrl = buildRegularWhatsAppChatUrl(currentTenant?.contact?.whatsapp_number);
  const ownerWaUrl = buildRegularWhatsAppChatUrl(currentOwner?.contact?.whatsapp_number);

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      {banner && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{banner}</span>
        </div>
      )}

      {/* Bill Hero & Amounts */}
      <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-sm">
        <div className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 p-5 sm:p-7 text-white">
          <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-teal-500/15 blur-3xl" />
          <div className="relative flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-teal-300">
                {bill.building?.name} • {bill.bill_number}
              </p>
              <h1 className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight text-white mt-1">
                Unit {bill.unit?.unit_number} — {formatPeriodLabel(bill.billing_period)}
              </h1>
              <p className="text-xs text-slate-300 mt-1">
                Issued {formatDateIST(bill.issued_at)} • Due{" "}
                {bill.due_date ? formatDateIST(bill.due_date) : "On Receipt"}
              </p>
            </div>

            <div className="text-left sm:text-right">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border ${
                  bill.status === "paid"
                    ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/30"
                    : bill.status === "void"
                      ? "bg-rose-500/20 text-rose-200 border-rose-400/30"
                      : bill.status === "needs_review"
                        ? "bg-amber-500/20 text-amber-200 border-amber-400/30"
                        : "bg-teal-500/20 text-teal-200 border-teal-400/30"
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {bill.status.replace(/_/g, " ")}
              </span>
              <p className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-2 tabular-nums">
                {formatINR(bill.total_current_paise)}
              </p>
              <p className="text-xs text-slate-300 tabular-nums">
                Remaining:{" "}
                <strong className={totalRem > 0 ? "text-amber-300" : "text-emerald-300"}>
                  {formatINR(totalRem)}
                </strong>
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-4">

        {/* Reading & Breakdown */}
        {(bill.past_reading !== null || bill.current_reading !== null) && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs sm:text-sm text-slate-700 flex flex-wrap gap-4">
            <span>Previous: <strong>{bill.past_reading ?? "—"}</strong></span>
            <span>Current: <strong>{bill.current_reading ?? "—"}</strong></span>
            <span>Units: <strong>{bill.units_consumed ?? "—"}</strong></span>
            {Number(bill.free_units_applied ?? 0) > 0 && (
              <>
                <span className="text-emerald-700">
                  Free Slab: <strong>{bill.free_units_applied}</strong>
                </span>
                <span>
                  Chargeable: <strong>{bill.chargeable_units ?? 0}</strong>
                </span>
              </>
            )}
            <span>Rate: <strong>{formatINR(bill.electricity_rate_paise)}/unit</strong></span>
          </div>
        )}

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-sm">
          <div className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600 grid grid-cols-4 text-xs uppercase">
            <span>Charge</span>
            <span className="text-right">Billed</span>
            <span className="text-right">Paid</span>
            <span className="text-right">Remaining</span>
          </div>
          <div className="px-4 py-2.5 grid grid-cols-4 items-center">
            <span className="font-medium text-slate-800">Electricity</span>
            <span className="text-right">{formatINR(bill.electricity_amount_paise)}</span>
            <span className="text-right text-emerald-700">{formatINR(bill.electricity_paid_paise)}</span>
            <span className="text-right font-semibold">{formatINR(elecRem)}</span>
          </div>
          <div className="px-4 py-2.5 grid grid-cols-4 items-center">
            <span className="font-medium text-slate-800">Maintenance</span>
            <span className="text-right">{formatINR(bill.maintenance_amount_paise)}</span>
            <span className="text-right text-emerald-700">{formatINR(bill.maintenance_paid_paise)}</span>
            <span className="text-right font-semibold">{formatINR(maintRem)}</span>
          </div>
          {bill.adjustment_amount_paise !== 0 && (
            <div className="px-4 py-2.5 grid grid-cols-4 items-center">
              <span className="font-medium text-slate-800">Adjustment</span>
              <span className="text-right">{formatINR(bill.adjustment_amount_paise)}</span>
              <span className="text-right text-emerald-700">{formatINR(bill.adjustment_paid_paise)}</span>
              <span className="text-right font-semibold">{formatINR(adjRem)}</span>
            </div>
          )}
        </div>

        {bill.prior_dues_paise > 0 && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            Separate Prior-Period Opening Balance on record:{" "}
            <strong>{formatINR(bill.prior_dues_paise)}</strong> (unverified imported balance).
          </div>
        )}
        </div>
      </div>

      {/* Recipient + Regular WhatsApp & PDF Actions */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              Saved Bill Recipient
            </h2>
            {savedRecipient?.contact ? (
              <div className="mt-1">
                <p className="text-lg font-bold text-slate-900">
                  {savedRecipient.contact.full_name}{" "}
                  <span className="text-xs font-semibold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700 ml-1">
                    {savedRecipient.role}
                  </span>
                </p>
                <p
                  className={`text-sm font-medium mt-0.5 ${
                    isValidWhatsAppNumber(savedRecipient.contact.whatsapp_number)
                      ? "text-emerald-700"
                      : "text-amber-700"
                  }`}
                >
                  WhatsApp: {formatDisplayPhone(savedRecipient.contact.whatsapp_number)}
                </p>
              </div>
            ) : (
              <p className="text-sm text-amber-700 mt-1">
                No owner or tenant contact assigned yet. Add one in{" "}
                <Link href={`/units/${bill.unit_id}`} className="underline font-semibold">
                  Unit Profile
                </Link>
                .
              </p>
            )}
          </div>

          {savedRecipient?.contact && (
            <button
              type="button"
              onClick={() =>
                setEditingContact({
                  id: savedRecipient.contact!.id,
                  role: savedRecipient.role,
                  name: savedRecipient.contact!.full_name,
                  phone: savedRecipient.contact!.whatsapp_number ?? "",
                })
              }
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Phone
            </button>
          )}
        </div>

        {/* Share PNG Image vs Chat Actions (strictly separated) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={handleSharePng}
            disabled={sharing}
            className="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition"
          >
            <Share2 className="w-4 h-4" />
            {sharing ? "Preparing Image..." : "Share PNG Image (WhatsApp)"}
          </button>

          <button
            type="button"
            onClick={handleDownloadPng}
            className="w-full py-3.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm flex items-center justify-center gap-2 transition"
          >
            <Download className="w-4 h-4" />
            Download PNG Image
          </button>
        </div>

        {/* Separate Saved-Number Chat Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {currentTenant?.contact && (
            <div className="flex items-center gap-2">
              {tenantWaUrl ? (
                <a
                  href={tenantWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-2.5 px-3 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-semibold text-sm flex items-center justify-center gap-2 transition"
                >
                  <MessageCircle className="w-4 h-4" />
                  Open Tenant Chat
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setEditingContact({
                      id: currentTenant.contact!.id,
                      role: "tenant",
                      name: currentTenant.contact!.full_name,
                      phone: "",
                    })
                  }
                  className="flex-1 py-2.5 px-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 font-semibold text-xs"
                >
                  Add Tenant WhatsApp Number
                </button>
              )}
              <button
                type="button"
                title="Edit Tenant Phone"
                onClick={() =>
                  setEditingContact({
                    id: currentTenant.contact!.id,
                    role: "tenant",
                    name: currentTenant.contact!.full_name,
                    phone: currentTenant.contact!.whatsapp_number ?? "",
                  })
                }
                className="p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
              >
                <Edit3 className="w-4 h-4" />
              </button>
            </div>
          )}

          {currentOwner?.contact && (
            <div className="flex items-center gap-2">
              {ownerWaUrl ? (
                <a
                  href={ownerWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-2.5 px-3 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  Open Owner Chat
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setEditingContact({
                      id: currentOwner.contact!.id,
                      role: "owner",
                      name: currentOwner.contact!.full_name,
                      phone: "",
                    })
                  }
                  className="flex-1 py-2.5 px-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 font-semibold text-xs"
                >
                  Add Owner WhatsApp Number
                </button>
              )}
              <button
                type="button"
                title="Edit Owner Phone"
                onClick={() =>
                  setEditingContact({
                    id: currentOwner.contact!.id,
                    role: "owner",
                    name: currentOwner.contact!.full_name,
                    phone: currentOwner.contact!.whatsapp_number ?? "",
                  })
                }
                className="p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
              >
                <Edit3 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {shareNote && (
          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
            {shareNote}
          </p>
        )}

        <div className="flex flex-wrap gap-2.5 pt-3 border-t border-slate-100">
          <a
            href={pdfUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            Open Printable A4 PDF
          </a>
          <a
            href={pdfDownloadUrl}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Download A4 PDF
          </a>
          {totalRem > 0 && bill.status !== "void" && (
            <Link
              href={`/collect?buildingId=${bill.building_id}&unitId=${bill.unit_id}`}
              className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 flex items-center gap-1.5 transition-colors"
            >
              <IndianRupee className="w-3.5 h-3.5" />
              Collect Payment
            </Link>
          )}
          <Link
            href={`/units/${bill.unit_id}`}
            className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Unit Profile & Ledger
          </Link>
          {canEditBill && (
            <Link
              href={`/bill?unitId=${bill.unit_id}`}
              className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Generate Another Bill
            </Link>
          )}
          {canEditBill && bill.status !== "void" && (
            <button
              type="button"
              onClick={openEditModal}
              className="px-3.5 py-2 rounded-lg border border-sky-300 bg-sky-50 text-sky-900 text-xs font-semibold hover:bg-sky-100 flex items-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Bill
            </button>
          )}
          {canEditBill && bill.status !== "void" && totalPaid === 0 && (
            <button
              type="button"
              onClick={() => {
                setBillActionError(null);
                setVoidModalOpen(true);
              }}
              className="px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100 flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reverse / Void Bill
            </button>
          )}
          {isAdmin && totalPaid === 0 && (
            <button
              type="button"
              onClick={() => {
                setBillActionError(null);
                setDeleteConfirmOpen(true);
              }}
              className="px-3.5 py-2 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-xs font-semibold hover:bg-rose-100 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Bill
            </button>
          )}
        </div>
      </div>

      {/* Audit Trail */}
      {Array.isArray(bill.audit_logs) && bill.audit_logs.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Bill Audit Trail
          </h3>
          <div className="space-y-1.5 text-xs text-slate-600">
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {bill.audit_logs.map((log: any) => (
              <div key={log.id} className="flex justify-between gap-2 py-1 border-b border-slate-100 last:border-0">
                <span>
                  <strong className="uppercase text-slate-800">{log.action}</strong>
                  {log.reason ? ` — ${log.reason}` : ""}
                </span>
                <span className="text-slate-400 shrink-0">{formatDateIST(log.created_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Inline Edit Phone Modal */}
      {editModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEditBill}
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-3.5 shadow-xl my-6"
          >
            <h3 className="text-base font-bold text-slate-900">
              Edit Bill {bill.bill_number}
            </h3>
            {totalPaid > 0 && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
                Payments already allocated: Maint {formatINR(bill.maintenance_paid_paise)} • Elec{" "}
                {formatINR(bill.electricity_paid_paise)}. Edited amounts cannot go below paid amounts.
              </p>
            )}
            {billActionError && (
              <p className="text-xs text-rose-700 bg-rose-50 p-2 rounded-lg">{billActionError}</p>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Past Reading
                </label>
                <input
                  type="number"
                  min={0}
                  value={editPast}
                  onChange={(e) => {
                    setEditPast(e.target.value);
                    recalcEditElectricity(e.target.value, editCurrent, editFreeUnits, editElecRateRupees, editElecWaived);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Curr Reading
                </label>
                <input
                  type="number"
                  min={0}
                  value={editCurrent}
                  onChange={(e) => {
                    setEditCurrent(e.target.value);
                    recalcEditElectricity(editPast, e.target.value, editFreeUnits, editElecRateRupees, editElecWaived);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Free Units Slab
                </label>
                <input
                  type="number"
                  min={0}
                  value={editFreeUnits}
                  onChange={(e) => {
                    setEditFreeUnits(e.target.value);
                    recalcEditElectricity(editPast, editCurrent, e.target.value, editElecRateRupees, editElecWaived);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Rate (₹/unit)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editElecRateRupees}
                  onChange={(e) => {
                    setEditElecRateRupees(e.target.value);
                    recalcEditElectricity(editPast, editCurrent, editFreeUnits, e.target.value, editElecWaived);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Electricity (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={editElecWaived}
                  value={editElecWaived ? "0" : editElecRupees}
                  onChange={(e) => setEditElecRupees(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm font-bold disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Maintenance (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={editMaintWaived}
                  value={editMaintWaived ? "0" : editMaintRupees}
                  onChange={(e) => setEditMaintRupees(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm font-bold disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Adjustment (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={editAdjRupees}
                  onChange={(e) => setEditAdjRupees(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Due Date
                </label>
                <input
                  type="date"
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div className="flex flex-col gap-1.5 pt-3">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={editMaintWaived}
                    onChange={(e) => setEditMaintWaived(e.target.checked)}
                  />
                  Waive Maintenance
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={editElecWaived}
                    onChange={(e) => {
                      setEditElecWaived(e.target.checked);
                      recalcEditElectricity(editPast, editCurrent, editFreeUnits, editElecRateRupees, e.target.checked);
                    }}
                  />
                  Waive Electricity
                </label>
              </div>
            </div>

            {(editMaintWaived || editElecWaived || editWaiverReason) && (
              <input
                type="text"
                value={editWaiverReason}
                onChange={(e) => setEditWaiverReason(e.target.value)}
                placeholder="Waiver note (optional)"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
              />
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Audit Reason for Edit *
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="e.g., Corrected meter reading / applied free slab"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={billActionBusy || editReason.trim().length < 3}
                className="px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {billActionBusy ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}

      {voidModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleVoidBill}
            className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">
              Reverse / Void Bill {bill.bill_number}
            </h3>
            <p className="text-xs text-slate-600">
              Voiding marks this bill as void with an audit trail, restores the unit&apos;s previous approved meter reading, and allows issuing a corrected regular bill for {formatPeriodLabel(bill.billing_period)}.
            </p>
            {billActionError && (
              <p className="text-xs text-rose-700 bg-rose-50 p-2 rounded-lg">{billActionError}</p>
            )}
            <input
              type="text"
              required
              minLength={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Reason (e.g., Wrong reading entered)"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidModalOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={billActionBusy || voidReason.trim().length < 3}
                className="px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold disabled:opacity-50"
              >
                {billActionBusy ? "Voiding..." : "Confirm Void Bill"}
              </button>
            </div>
          </form>
        </div>
      )}

      {deleteConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-rose-900">
              Permanently Delete {bill.bill_number}?
            </h3>
            <p className="text-xs text-slate-600">
              This removes the unpaid bill permanently and restores the unit&apos;s prior meter reading. Only bills without receipt allocation history can be deleted.
            </p>
            {billActionError && (
              <p className="text-xs text-rose-700 bg-rose-50 p-2 rounded-lg">{billActionError}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={billActionBusy}
                onClick={handleDeleteBill}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold disabled:opacity-50"
              >
                {billActionBusy ? "Deleting..." : "Delete Permanently"}
              </button>
            </div>
          </div>
        </div>
      )}

      {editingContact && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePhone}
            className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">
              Edit {editingContact.role.toUpperCase()} WhatsApp Number
            </h3>
            {phoneError && (
              <p className="text-xs text-rose-700 bg-rose-50 p-2 rounded-lg">{phoneError}</p>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Name</label>
              <input
                type="text"
                required
                value={editingContact.name}
                onChange={(e) =>
                  setEditingContact({ ...editingContact, name: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                WhatsApp Number (10-digit Indian mobile or +91...)
              </label>
              <input
                type="tel"
                value={editingContact.phone}
                onChange={(e) =>
                  setEditingContact({ ...editingContact, phone: e.target.value })
                }
                placeholder="9876543210"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingContact(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPhone}
                className="px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-semibold"
              >
                {savingPhone ? "Saving..." : "Save Number"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
