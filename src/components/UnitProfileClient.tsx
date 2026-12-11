"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  FileText,
  Gauge,
  IndianRupee,
  MessageCircle,
  Save,
  UserPlus,
  Wallet,
} from "lucide-react";
import { StatCard } from "@/components/ui";
import { formatDateIST, formatPeriodLabel } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { buildRegularWhatsAppChatUrl, formatDisplayPhone } from "@/lib/whatsapp";
import type { BillingMode, UnitType } from "@/types/domain";

interface UnitProfileProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  unit: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  bills: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  openingBalances: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  collections: any[];
  canEditSetup: boolean;
}

export function UnitProfileClient({
  unit,
  bills,
  openingBalances,
  collections,
  canEditSetup,
}: UnitProfileProps) {
  const router = useRouter();
  const setupRaw = Array.isArray(unit.billing_setup)
    ? unit.billing_setup[0]
    : unit.billing_setup;

  const [unitType, setUnitType] = useState<UnitType>(unit.unit_type);
  const [isVacant, setIsVacant] = useState<boolean>(unit.is_vacant);
  const [meterNumber, setMeterNumber] = useState<string>(unit.meter_number ?? "");
  const [meterNote, setMeterNote] = useState<string>(unit.meter_note ?? "");
  const [lastReading, setLastReading] = useState<string>(
    unit.last_approved_reading !== null ? String(unit.last_approved_reading) : ""
  );

  const [billingMode, setBillingMode] = useState<BillingMode>(
    setupRaw?.billing_mode ?? "combined"
  );
  const [maintEligible, setMaintEligible] = useState<boolean>(
    setupRaw?.maintenance_eligible ?? true
  );
  const [maintRupees, setMaintRupees] = useState<string>(
    String((setupRaw?.maintenance_rate_paise ?? 200000) / 100)
  );
  const [elecEligible, setElecEligible] = useState<boolean>(
    setupRaw?.electricity_eligible ?? true
  );
  const [elecRateRupees, setElecRateRupees] = useState<string>(
    String((setupRaw?.electricity_rate_paise ?? 1000) / 100)
  );
  const [freeElecUnits, setFreeElecUnits] = useState<string>(
    String(setupRaw?.free_electricity_units ?? 0)
  );

  const [savingSetup, setSavingSetup] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add/update contact modal
  const [contactModal, setContactModal] = useState<{
    role: "owner" | "tenant";
    fullName: string;
    whatsappNumber: string;
    isBillRecipient: boolean;
  } | null>(null);

  // Quick phone edit
  const [phoneEdit, setPhoneEdit] = useState<{
    contactId: string;
    fullName: string;
    whatsappNumber: string;
  } | null>(null);

  const occupancies = (unit.occupancies ?? []) as Array<{
    id: string;
    role: "owner" | "tenant";
    is_current: boolean;
    is_bill_recipient: boolean;
    start_date: string | null;
    end_date: string | null;
    contact: { id: string; full_name: string; whatsapp_number: string | null } | null;
  }>;

  const currentOwner = occupancies.find((o) => o.is_current && o.role === "owner");
  const currentTenant = occupancies.find((o) => o.is_current && o.role === "tenant");
  const historyOccupancies = occupancies.filter((o) => !o.is_current);

  async function saveProfileAndSetup(e: React.FormEvent) {
    e.preventDefault();
    setSavingSetup(true);
    setNotice(null);
    setError(null);

    const res = await fetch(`/api/units/${unit.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        unit: {
          unit_type: unitType,
          is_vacant: isVacant,
          meter_number: meterNumber.trim() || null,
          meter_note: meterNote.trim() || null,
          last_approved_reading: lastReading.trim() ? Number(lastReading.trim()) : null,
        },
        billingSetup: {
          billing_mode: billingMode,
          maintenance_eligible: maintEligible,
          maintenance_rate_paise: Math.round(Number(maintRupees || 0) * 100),
          electricity_eligible: elecEligible,
          electricity_rate_paise: Math.round(Number(elecRateRupees || 0) * 100),
          free_electricity_units: Math.max(0, Math.round(Number(freeElecUnits || 0))),
        },
      }),
    });
    const data = await res.json();
    setSavingSetup(false);
    if (!res.ok) {
      setError(data.error || "Failed to update setup");
      return;
    }
    setNotice("Unit profile & ongoing billing setup saved.");
    router.refresh();
  }

  async function saveContactOccupancy(e: React.FormEvent) {
    e.preventDefault();
    if (!contactModal) return;
    setError(null);
    const res = await fetch(`/api/units/${unit.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        upsertOccupancy: contactModal,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to save contact");
      return;
    }
    setContactModal(null);
    setNotice("Contact updated and occupancy history recorded.");
    router.refresh();
  }

  async function setRecipient(role: "owner" | "tenant") {
    const res = await fetch(`/api/units/${unit.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ setRecipientRole: role }),
    });
    if (res.ok) {
      setNotice(`Bill recipient switched to ${role}.`);
      router.refresh();
    }
  }

  async function saveQuickPhone(e: React.FormEvent) {
    e.preventDefault();
    if (!phoneEdit) return;
    const res = await fetch(`/api/units/${unit.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        updateContactPhone: {
          contactId: phoneEdit.contactId,
          fullName: phoneEdit.fullName,
          whatsappNumber: phoneEdit.whatsappNumber,
        },
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Invalid phone number");
      return;
    }
    setPhoneEdit(null);
    setNotice("WhatsApp number updated.");
    router.refresh();
  }

  const totalPendingPaise = bills.reduce((sum, b) => {
    if (b.status === "void") return sum;
    const paid =
      Number(b.maintenance_paid_paise ?? 0) +
      Number(b.electricity_paid_paise ?? 0) +
      Number(b.adjustment_paid_paise ?? 0);
    return sum + Math.max(0, Number(b.total_current_paise ?? 0) - paid);
  }, 0);
  const totalCollectedPaise = collections.reduce(
    (sum, c) => (c.status === "posted" ? sum + Number(c.amount_paise ?? 0) : sum),
    0
  );

  return (
    <div className="space-y-6">
      {/* Dark Architectural Hero */}
      <div className="rounded-xl border border-[#1E2E47] bg-[#101B2D] p-5 sm:p-6 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#6EE7B7]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#16A36A]" />
                {unit.building?.name}
              </span>
              <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/85">
                {unit.unit_type}
              </span>
              {unit.is_vacant && (
                <span className="rounded-full bg-[#E5A13A]/20 border border-[#E5A13A]/40 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#FCD34D]">
                  Vacant
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Unit {unit.unit_number}
            </h1>
            <p className="text-xs text-white/70">
              {currentTenant?.contact?.full_name
                ? `Tenant: ${currentTenant.contact.full_name}`
                : currentOwner?.contact?.full_name
                  ? `Owner: ${currentOwner.contact.full_name}`
                  : "No current resident assigned"}
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {canEditSetup && (
              <Link
                href={`/bill?unitId=${unit.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 px-4 py-2 text-xs font-semibold text-white transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                Generate Bill
              </Link>
            )}
            <Link
              href={`/collect?buildingId=${unit.building_id}&unitId=${unit.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16856B] hover:bg-[#126D58] px-4 py-2 text-xs font-semibold text-white transition-colors"
            >
              <IndianRupee className="w-3.5 h-3.5" />
              Collect Payment
            </Link>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Pending Bill Balance"
          value={formatINR(totalPendingPaise)}
          hint={`${bills.filter((b) => b.status !== "void" && b.status !== "paid").length} unpaid/partial bills`}
          icon={<IndianRupee className="w-4.5 h-4.5" />}
          tone={totalPendingPaise > 0 ? "rose" : "emerald"}
        />
        <StatCard
          label="Total Collected"
          value={formatINR(totalCollectedPaise)}
          hint={`${collections.filter((c) => c.status === "posted").length} posted receipts`}
          icon={<Wallet className="w-4.5 h-4.5" />}
          tone="teal"
        />
        <StatCard
          label="Last Approved Meter"
          value={unit.last_approved_reading ?? "—"}
          hint={`Rate ${formatINR(setupRaw?.electricity_rate_paise ?? 0)}/unit • Mode ${billingMode.replace(/_/g, " ")}`}
          icon={<Gauge className="w-4.5 h-4.5" />}
          tone="indigo"
        />
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Ongoing Billing Setup & Meter Profile */}
        <form
          onSubmit={saveProfileAndSetup}
          className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900">
            Meter Details & Ongoing Billing Setup
          </h2>
          <p className="text-xs text-slate-500">
            Separate from monthly bills — changing setup applies only to future bills, preserving past invoices.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Unit Type
              </label>
              <select
                disabled={!canEditSetup}
                value={unitType}
                onChange={(e) => setUnitType(e.target.value as UnitType)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              >
                <option value="flat">Flat</option>
                <option value="shop">Shop</option>
                <option value="combined">Combined</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Billing Mode
              </label>
              <select
                disabled={!canEditSetup}
                value={billingMode}
                onChange={(e) => setBillingMode(e.target.value as BillingMode)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              >
                <option value="combined">Combined</option>
                <option value="maintenance_only">Maintenance Only</option>
                <option value="electricity_only">Electricity Only</option>
                <option value="waived">Waived</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 p-2.5 rounded-lg border border-slate-200">
              <input
                type="checkbox"
                disabled={!canEditSetup}
                checked={isVacant}
                onChange={(e) => setIsVacant(e.target.checked)}
              />
              Unit is Vacant
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 p-2.5 rounded-lg border border-slate-200">
              <input
                type="checkbox"
                disabled={!canEditSetup}
                checked={maintEligible}
                onChange={(e) => setMaintEligible(e.target.checked)}
              />
              Maintenance Eligible
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 p-2.5 rounded-lg border border-slate-200">
              <input
                type="checkbox"
                disabled={!canEditSetup}
                checked={elecEligible}
                onChange={(e) => setElecEligible(e.target.checked)}
              />
              Electricity Eligible
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Monthly Maintenance (₹)
              </label>
              <input
                type="number"
                disabled={!canEditSetup}
                value={maintRupees}
                onChange={(e) => setMaintRupees(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Electricity Rate (₹/unit)
              </label>
              <input
                type="number"
                disabled={!canEditSetup}
                value={elecRateRupees}
                onChange={(e) => setElecRateRupees(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Free Units Slab (0 = none)
              </label>
              <input
                type="number"
                min={0}
                disabled={!canEditSetup}
                value={freeElecUnits}
                onChange={(e) => setFreeElecUnits(e.target.value)}
                placeholder="e.g. 200"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
          {Number(freeElecUnits || 0) > 0 && (
            <p className="text-[11px] text-emerald-700 font-medium">
              First {freeElecUnits} units are free; units above {freeElecUnits} will be billed at ₹
              {elecRateRupees || 0}/unit.
            </p>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Last Approved Reading
              </label>
              <input
                type="number"
                disabled={!canEditSetup}
                value={lastReading}
                onChange={(e) => setLastReading(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Meter #
              </label>
              <input
                type="text"
                disabled={!canEditSetup}
                value={meterNumber}
                onChange={(e) => setMeterNumber(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Meter Note
            </label>
            <input
              type="text"
              disabled={!canEditSetup}
              value={meterNote}
              onChange={(e) => setMeterNote(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          {canEditSetup && (
            <button
              type="submit"
              disabled={savingSetup}
              className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs"
            >
              <Save className="w-4 h-4" />
              {savingSetup ? "Saving..." : "Save Unit & Billing Setup"}
            </button>
          )}
        </form>

        {/* Owner & Tenant Contacts */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Owner & Tenant Contacts
            </h2>
            {canEditSetup && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setContactModal({
                      role: "owner",
                      fullName: currentOwner?.contact?.full_name ?? "",
                      whatsappNumber: currentOwner?.contact?.whatsapp_number ?? "",
                      isBillRecipient: currentOwner?.is_bill_recipient ?? !currentTenant,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold flex items-center gap-1"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {currentOwner ? "Replace Owner" : "Add Owner"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setContactModal({
                      role: "tenant",
                      fullName: currentTenant?.contact?.full_name ?? "",
                      whatsappNumber: currentTenant?.contact?.whatsapp_number ?? "",
                      isBillRecipient: currentTenant?.is_bill_recipient ?? true,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold flex items-center gap-1"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {currentTenant ? "Replace Tenant" : "Add Tenant"}
                </button>
              </div>
            )}
          </div>

          {[
            { label: "Current Owner", role: "owner" as const, occ: currentOwner },
            { label: "Current Tenant", role: "tenant" as const, occ: currentTenant },
          ].map(({ label, role, occ }) => {
            const waUrl = buildRegularWhatsAppChatUrl(occ?.contact?.whatsapp_number);
            return (
              <div
                key={role}
                className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {label}
                  </span>
                  <div className="flex items-center gap-2">
                    {occ?.is_bill_recipient ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                        BILL RECIPIENT
                      </span>
                    ) : (
                      occ &&
                      canEditSetup && (
                        <button
                          type="button"
                          onClick={() => setRecipient(role)}
                          className="text-[11px] font-semibold text-sky-700 hover:underline"
                        >
                          Set as Bill Recipient
                        </button>
                      )
                    )}
                  </div>
                </div>
                {occ?.contact ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {occ.contact.full_name}
                      </p>
                      <p className="text-xs text-slate-600">
                        {formatDisplayPhone(occ.contact.whatsapp_number)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setPhoneEdit({
                            contactId: occ.contact!.id,
                            fullName: occ.contact!.full_name,
                            whatsappNumber: occ.contact!.whatsapp_number ?? "",
                          })
                        }
                        className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                      >
                        Edit WhatsApp
                      </button>
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          Chat
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 italic">None assigned</p>
                )}
              </div>
            );
          })}

          {historyOccupancies.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <p className="text-xs font-bold uppercase text-slate-500 mb-1.5">
                Occupancy History
              </p>
              <div className="space-y-1 text-xs text-slate-600">
                {historyOccupancies.map((h) => (
                  <p key={h.id}>
                    <strong className="uppercase">{h.role}</strong>: {h.contact?.full_name} (
                    {h.start_date ?? "?"} → {h.end_date ?? "ended"})
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bills, Opening Balances & Receipts */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-4">
        <h2 className="text-base font-bold text-slate-900">Bills & Ledger</h2>

        {openingBalances.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase text-amber-700">
              Opening / Prior-Period Balances
            </h3>
            {openingBalances.map((ob) => (
              <div
                key={ob.id}
                className="p-3 rounded-xl border border-amber-200 bg-amber-50 flex justify-between text-xs"
              >
                <span>
                  Period <strong>{ob.source_period}</strong> • {ob.notes} (
                  <strong className="uppercase">{ob.verification_status}</strong>)
                </span>
                <span>
                  Due:{" "}
                  <strong>
                    {formatINR(Number(ob.amount_paise) - Number(ob.paid_paise))}
                  </strong>
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Mobile Bills List */}
        <div className="sm:hidden divide-y divide-[#E5EAF0]">
          {bills.map((b) => {
            const rem =
              Math.max(0, Number(b.maintenance_amount_paise) - Number(b.maintenance_paid_paise)) +
              Math.max(0, Number(b.electricity_amount_paise) - Number(b.electricity_paid_paise)) +
              Math.max(0, Number(b.adjustment_amount_paise) - Number(b.adjustment_paid_paise));
            return (
              <div key={b.id} className="py-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-[#172033]">{b.bill_number}</span>
                  <span className="uppercase font-semibold text-[#718096]">
                    {b.status.replace(/_/g, " ")}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#718096] tabular-nums">
                  <span>{formatPeriodLabel(b.billing_period)}</span>
                  <span>
                    Total <strong className="text-[#172033]">{formatINR(b.total_current_paise)}</strong> • Due{" "}
                    <strong className={rem > 0 ? "text-[#DC5252]" : "text-[#16A36A]"}>
                      {formatINR(rem)}
                    </strong>
                  </span>
                </div>
                <Link href={`/bills/${b.id}`} className="inline-block text-[#16856B] font-semibold">
                  Open / Share →
                </Link>
              </div>
            );
          })}
        </div>

        {/* Desktop Bills Table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#F5F7FA] text-[#718096] uppercase border-b border-[#E5EAF0]">
              <tr>
                <th className="px-3 py-2">Bill #</th>
                <th className="px-3 py-2">Period</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Maint</th>
                <th className="px-3 py-2 text-right">Elec</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2 text-right">Remaining</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5EAF0]">
              {bills.map((b) => {
                const rem =
                  Math.max(0, Number(b.maintenance_amount_paise) - Number(b.maintenance_paid_paise)) +
                  Math.max(0, Number(b.electricity_amount_paise) - Number(b.electricity_paid_paise)) +
                  Math.max(0, Number(b.adjustment_amount_paise) - Number(b.adjustment_paid_paise));
                return (
                  <tr key={b.id} className="hover:bg-[#F5F7FA]/80">
                    <td className="px-3 py-2 font-mono font-bold text-[#172033]">{b.bill_number}</td>
                    <td className="px-3 py-2">{formatPeriodLabel(b.billing_period)}</td>
                    <td className="px-3 py-2 uppercase">{b.status.replace(/_/g, " ")}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatINR(b.maintenance_amount_paise)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatINR(b.electricity_amount_paise)}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatINR(b.total_current_paise)}</td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums">{formatINR(rem)}</td>
                    <td className="px-3 py-2">
                      <Link href={`/bills/${b.id}`} className="text-[#16856B] font-semibold hover:underline">
                        Open / Share
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {collections.length > 0 && (
          <div className="pt-2 space-y-2">
            <h3 className="text-xs font-bold uppercase text-slate-500">Receipts</h3>
            <div className="divide-y divide-slate-100 text-xs">
              {collections.map((c) => (
                <div key={c.id} className="py-2 flex justify-between items-center">
                  <span>
                    <strong>{c.receipt_number}</strong> • {formatDateIST(c.collection_date)} •{" "}
                    {c.payment_mode.toUpperCase()} ({c.status})
                  </span>
                  <div className="flex items-center gap-3">
                    <strong>{formatINR(c.amount_paise)}</strong>
                    <a
                      href={`/api/receipts/${c.id}/pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sky-700 font-semibold hover:underline"
                    >
                      Receipt PDF
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Contact Modals */}
      {contactModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={saveContactOccupancy}
            className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3.5 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">
              Save {contactModal.role.toUpperCase()} Profile
            </h3>
            <input
              type="text"
              required
              placeholder="Full Name"
              value={contactModal.fullName}
              onChange={(e) =>
                setContactModal({ ...contactModal, fullName: e.target.value })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              type="tel"
              placeholder="WhatsApp Number (e.g. 9876543210)"
              value={contactModal.whatsappNumber}
              onChange={(e) =>
                setContactModal({ ...contactModal, whatsappNumber: e.target.value })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={contactModal.isBillRecipient}
                onChange={(e) =>
                  setContactModal({ ...contactModal, isBillRecipient: e.target.checked })
                }
              />
              Set as default Bill Recipient
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setContactModal(null)}
                className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-semibold"
              >
                Save Contact
              </button>
            </div>
          </form>
        </div>
      )}

      {phoneEdit && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={saveQuickPhone}
            className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3.5 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">Edit WhatsApp Number</h3>
            <input
              type="text"
              required
              value={phoneEdit.fullName}
              onChange={(e) => setPhoneEdit({ ...phoneEdit, fullName: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              type="tel"
              value={phoneEdit.whatsappNumber}
              onChange={(e) =>
                setPhoneEdit({ ...phoneEdit, whatsappNumber: e.target.value })
              }
              placeholder="9876543210"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPhoneEdit(null)}
                className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-semibold"
              >
                Save Phone
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
