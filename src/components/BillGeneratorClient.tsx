"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, FileText, Gauge, Zap } from "lucide-react";
import { currentPeriodIST } from "@/lib/dates";
import { usePersistedState } from "@/lib/hooks/usePersistedState";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { computeBillDraft, type ElectricitySlabTier } from "@/lib/services/billingService";
import { compareUnitNumbers } from "@/lib/units/unitOrder";
import type { BillingMode } from "@/types/domain";

interface UnitRecord {
  id: string;
  building_id: string;
  unit_number: string;
  unit_type: string;
  is_vacant: boolean;
  last_approved_reading: number | null;
  meter_note: string | null;
  building: {
    id: string;
    name: string;
    code: string;
    default_electricity_rate_paise: number;
    default_maintenance_rate_paise: number;
  };
  billing_setup:
    | Array<{
        billing_mode: BillingMode;
        maintenance_eligible: boolean;
        maintenance_rate_paise: number;
        electricity_eligible: boolean;
        electricity_rate_paise: number;
        free_electricity_units?: number;
        electricity_slabs_json?: ElectricitySlabTier[] | null;
      }>
    | {
        billing_mode: BillingMode;
        maintenance_eligible: boolean;
        maintenance_rate_paise: number;
        electricity_eligible: boolean;
        electricity_rate_paise: number;
        free_electricity_units?: number;
        electricity_slabs_json?: ElectricitySlabTier[] | null;
      }
    | null;
  occupancies?: Array<{
    role: string;
    is_current: boolean;
    is_bill_recipient: boolean;
    contact?: { full_name: string; whatsapp_number: string | null } | null;
  }>;
}

interface BuildingOption {
  id: string;
  name: string;
  code: string;
}

export function BillGeneratorClient({
  buildings,
  units,
  initialUnitId,
}: {
  buildings: BuildingOption[];
  units: UnitRecord[];
  initialUnitId?: string;
}) {
  const router = useRouter();
  const initialUnit = units.find((u) => u.id === initialUnitId);

  const [buildingId, setBuildingId] = usePersistedState<string>(
    "bill_gen_building",
    buildings[0]?.id ?? "",
    initialUnit?.building_id
  );
  const [unitId, setUnitId] = usePersistedState<string>(
    "bill_gen_unit",
    units[0]?.id ?? "",
    initialUnit?.id
  );
  const [billingPeriod, setBillingPeriod] = usePersistedState<string>(
    "bill_gen_period",
    currentPeriodIST()
  );
  const [currentReadingInput, setCurrentReadingInput] = useState<string>("");
  const [meterResetConfirmed, setMeterResetConfirmed] = useState(false);
  const [maintenanceWaived, setMaintenanceWaived] = useState(false);
  const [electricityWaived, setElectricityWaived] = useState(false);
  const [waiverReason, setWaiverReason] = useState("");
  const [adjustmentRupees, setAdjustmentRupees] = useState("0");
  const [freeUnitsOverrideInput, setFreeUnitsOverrideInput] = useState<string>("");
  const [unresolvedOpeningPaise, setUnresolvedOpeningPaise] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeBuildingId = buildings.some((b) => b.id === buildingId)
    ? buildingId
    : (buildings[0]?.id ?? "");

  const buildingUnits = useMemo(
    () =>
      units
        .filter((u) => u.building_id === activeBuildingId)
        .sort((a, b) =>
          compareUnitNumbers(a.unit_number, b.unit_number, a.building?.name ?? a.building?.code)
        ),
    [units, activeBuildingId]
  );

  const selectedUnit = useMemo(
    () => buildingUnits.find((u) => u.id === unitId) ?? buildingUnits[0] ?? null,
    [buildingUnits, unitId]
  );

  useEffect(() => {
    if (!selectedUnit) return;
    let active = true;
    fetch(`/api/units/${selectedUnit.id}`)
      .then((r) => r.json())
      .then((d) => {
        if (!active || !d.openingBalances) return;
        const unverified = (
          d.openingBalances as Array<{
            amount_paise: number;
            paid_paise: number;
            verification_status: string;
          }>
        ).reduce((sum, ob) => {
          const rem = Math.max(0, Number(ob.amount_paise) - Number(ob.paid_paise));
          return ob.verification_status === "unverified" ? sum + rem : sum;
        }, 0);
        setUnresolvedOpeningPaise(unverified);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedUnit]);

  const setup = useMemo(() => {
    if (!selectedUnit) return null;
    const raw = selectedUnit.billing_setup;
    const s = Array.isArray(raw) ? raw[0] : raw;
    return {
      billingMode: (s?.billing_mode ?? "combined") as BillingMode,
      maintenanceEligible: s?.maintenance_eligible ?? true,
      maintenanceRatePaise:
        s?.maintenance_rate_paise ?? selectedUnit.building.default_maintenance_rate_paise,
      electricityEligible: s?.electricity_eligible ?? true,
      electricityRatePaise:
        s?.electricity_rate_paise ?? selectedUnit.building.default_electricity_rate_paise,
      freeElectricityUnits: s?.free_electricity_units ?? 0,
      electricitySlabs: s?.electricity_slabs_json ?? null,
    };
  }, [selectedUnit]);

  const needsMeterReading = Boolean(
    setup &&
      setup.electricityEligible &&
      setup.billingMode !== "maintenance_only" &&
      setup.billingMode !== "waived" &&
      !electricityWaived
  );

  const parsedCurrentReading =
    currentReadingInput.trim() === "" ? null : Number(currentReadingInput.trim());

  const draft = useMemo(() => {
    if (!selectedUnit || !setup) return null;
    let adjPaise = 0;
    try {
      adjPaise = rupeesToPaise(adjustmentRupees || "0");
    } catch {
      adjPaise = 0;
    }
    const hasOverride = freeUnitsOverrideInput.trim() !== "";
    const effectiveFreeUnits = hasOverride
      ? Math.max(0, Number(freeUnitsOverrideInput.trim()) || 0)
      : setup.freeElectricityUnits;

    return computeBillDraft({
      billingMode: setup.billingMode,
      maintenanceEligible: setup.maintenanceEligible,
      maintenanceRatePaise: setup.maintenanceRatePaise,
      electricityEligible: setup.electricityEligible,
      electricityRatePaise: setup.electricityRatePaise,
      freeElectricityUnits: effectiveFreeUnits,
      electricitySlabs: hasOverride ? null : setup.electricitySlabs,
      pastReading: setup.electricityEligible ? (selectedUnit.last_approved_reading ?? 0) : null,
      currentReading: Number.isFinite(parsedCurrentReading) ? parsedCurrentReading : null,
      meterResetConfirmed,
      maintenanceWaived,
      electricityWaived,
      adjustmentPaise: adjPaise,
      unresolvedOpeningBalancePaise: unresolvedOpeningPaise,
    });
  }, [
    selectedUnit,
    setup,
    parsedCurrentReading,
    freeUnitsOverrideInput,
    meterResetConfirmed,
    maintenanceWaived,
    electricityWaived,
    adjustmentRupees,
    unresolvedOpeningPaise,
  ]);

  const recipient = useMemo(() => {
    const occs = selectedUnit?.occupancies ?? [];
    return (
      occs.find((o) => o.is_current && o.is_bill_recipient) ??
      occs.find((o) => o.is_current) ??
      null
    );
  }, [selectedUnit]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedUnit) return;
    setError(null);
    setSubmitting(true);

    try {
      let adjPaise = 0;
      try {
        adjPaise = rupeesToPaise(adjustmentRupees || "0");
      } catch {
        adjPaise = 0;
      }

      const res = await fetch("/api/bills/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId: selectedUnit.id,
          billingPeriod,
          currentReading: needsMeterReading ? parsedCurrentReading : null,
          meterResetConfirmed,
          maintenanceWaived,
          electricityWaived,
          waiverReason: waiverReason.trim() || undefined,
          adjustmentPaise: adjPaise,
          freeUnitsOverride:
            freeUnitsOverrideInput.trim() !== ""
              ? Math.max(0, Number(freeUnitsOverrideInput.trim()) || 0)
              : null,
          billKind: "regular",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to generate bill");
        setSubmitting(false);
        return;
      }
      router.push(
        `/bills/${data.billId}${data.alreadyExisted ? "?existing=1" : "?created=1"}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleGenerate} className="space-y-5 max-w-3xl mx-auto">
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-teal-700">
              Fast Bill Issuance
            </p>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 mt-0.5">
              Generate Bill Immediately
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Select building, unit, enter reading (if applicable), and generate shareable PNG / A4 PDF.
            </p>
          </div>
          <span className="px-3 py-1 rounded-full border border-teal-200 bg-teal-50 text-teal-700 text-xs font-semibold">
            IST
          </span>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              1. Building
            </label>
            <select
              value={activeBuildingId}
              onChange={(e) => {
                const nextBuildingId = e.target.value;
                const nextFirstUnit = units.find((u) => u.building_id === nextBuildingId);
                setBuildingId(nextBuildingId);
                setUnitId(nextFirstUnit?.id ?? "");
                setCurrentReadingInput("");
                setMeterResetConfirmed(false);
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              2. Flat / Unit
            </label>
            <select
              value={selectedUnit?.id ?? ""}
              onChange={(e) => {
                setUnitId(e.target.value);
                setCurrentReadingInput("");
                setMeterResetConfirmed(false);
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              {buildingUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.unit_number} {u.is_vacant ? "(Vacant)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              Billing Month
            </label>
            <input
              type="month"
              value={billingPeriod}
              onChange={(e) => setBillingPeriod(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>

        {selectedUnit && setup && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-semibold uppercase">
                {setup.billingMode.replace(/_/g, " ")}
              </span>
              {selectedUnit.is_vacant && (
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                  VACANT {setup.maintenanceEligible ? "• MAINT. APPLICABLE" : ""}
                </span>
              )}
              {selectedUnit.meter_note && (
                <span className="text-slate-600">Note: {selectedUnit.meter_note}</span>
              )}
            </div>
            <div className="text-slate-600">
              Recipient:{" "}
              <span className="font-semibold text-slate-900">
                {recipient?.contact?.full_name ?? "Unassigned"}
              </span>
            </div>
          </div>
        )}

        {/* Step 3: Current Reading (hidden/optional for maintenance-only units) */}
        {selectedUnit && setup && (
          <div className="pt-1 space-y-4">
            {setup.electricityEligible && setup.billingMode !== "maintenance_only" && setup.billingMode !== "waived" ? (
              <div className="p-4 rounded-xl border border-sky-200 bg-sky-50/50 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <Gauge className="w-4 h-4 text-sky-600" />
                    3. Current Meter Reading
                  </label>
                  <span className="text-xs font-medium text-slate-600">
                    Previous Approved:{" "}
                    <strong className="text-slate-900 text-sm">
                      {selectedUnit.last_approved_reading ?? 0}
                    </strong>{" "}
                    ({formatINR(setup.electricityRatePaise)}/unit)
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    required={!electricityWaived}
                    disabled={electricityWaived}
                    value={currentReadingInput}
                    onChange={(e) => setCurrentReadingInput(e.target.value)}
                    placeholder={`Enter reading (min ${selectedUnit.last_approved_reading ?? 0})`}
                    className="w-full px-4 py-3 rounded-xl border border-slate-300 bg-white text-lg font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-50"
                  />
                  <div className="flex flex-col justify-center gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                        Free Units Slab (default: {setup.freeElectricityUnits} units free)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={freeUnitsOverrideInput}
                        onChange={(e) => setFreeUnitsOverrideInput(e.target.value)}
                        placeholder={`${setup.freeElectricityUnits} (leave blank for unit default)`}
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={meterResetConfirmed}
                        onChange={(e) => setMeterResetConfirmed(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Meter was reset / replaced (flags for review)
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={electricityWaived}
                        onChange={(e) => setElectricityWaived(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Waive electricity for this period
                    </label>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/70 text-sm text-emerald-900 flex items-center gap-2">
                <Zap className="w-4 h-4 shrink-0 text-emerald-700" />
                <span>
                  {setup.billingMode === "maintenance_only"
                    ? "Maintenance-only unit — no meter reading required. Tap Generate Bill below."
                    : "Electricity not billed under current setup."}
                </span>
              </div>
            )}

            {/* Waivers & Adjustments */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {setup.maintenanceEligible && setup.billingMode !== "electricity_only" && (
                <div className="p-3 rounded-xl border border-slate-200 space-y-2">
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={maintenanceWaived}
                      onChange={(e) => setMaintenanceWaived(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Waive maintenance for this period ({formatINR(setup.maintenanceRatePaise)})
                  </label>
                  {(maintenanceWaived || electricityWaived) && (
                    <input
                      type="text"
                      value={waiverReason}
                      onChange={(e) => setWaiverReason(e.target.value)}
                      placeholder="Waiver reason (optional)"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  )}
                </div>
              )}

              <div className="p-3 rounded-xl border border-slate-200">
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Adjustment (₹, optional)
                </label>
                <input
                  type="number"
                  step="1"
                  value={adjustmentRupees}
                  onChange={(e) => setAdjustmentRupees(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Live Calculation Preview Card */}
      {draft && selectedUnit && (
        <div className="bg-slate-900 text-white rounded-2xl p-4 sm:p-6 shadow-md space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-sky-300">
              Live Bill Summary — {selectedUnit.building.name} • {selectedUnit.unit_number}
            </h2>
            <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-200">
              {draft.classification.replace(/_/g, " ")}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div className="bg-slate-800/70 rounded-xl p-3">
              <p className="text-xs text-slate-400">Units Consumed</p>
              <p className="text-lg font-bold mt-0.5">
                {draft.unitsConsumed !== null ? draft.unitsConsumed : "—"}
              </p>
              {draft.freeUnitsApplied > 0 && (
                <p className="text-[11px] text-emerald-300 mt-0.5">
                  Free: {draft.freeUnitsApplied} • Chg: {draft.chargeableUnits ?? 0}
                </p>
              )}
            </div>
            <div className="bg-slate-800/70 rounded-xl p-3">
              <p className="text-xs text-slate-400">Electricity</p>
              <p className="text-lg font-bold mt-0.5">
                {formatINR(draft.electricityAmountPaise)}
              </p>
            </div>
            <div className="bg-slate-800/70 rounded-xl p-3">
              <p className="text-xs text-slate-400">Maintenance</p>
              <p className="text-lg font-bold mt-0.5">
                {formatINR(draft.maintenanceAmountPaise)}
              </p>
            </div>
            <div className="bg-sky-600/30 border border-sky-400/40 rounded-xl p-3">
              <p className="text-xs text-sky-200">Current Bill Total</p>
              <p className="text-xl font-extrabold mt-0.5 text-white">
                {formatINR(draft.totalCurrentPaise)}
              </p>
            </div>
          </div>

          {draft.needsReview && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 p-3 text-xs text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5 text-amber-300">
                <AlertTriangle className="w-4 h-4" />
                Bill will be flagged for review:
              </div>
              {draft.reviewReasons.map((r, i) => (
                <p key={i}>• {r}</p>
              ))}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || (needsMeterReading && parsedCurrentReading === null)}
            className="w-full py-3.5 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:opacity-50 text-slate-950 font-bold text-base transition-colors flex items-center justify-center gap-2 shadow-xs"
          >
            {submitting ? (
              "Generating Bill..."
            ) : (
              <>
                <FileText className="w-5 h-5" />
                4. Generate Bill &amp; Shareable PNG / PDF
              </>
            )}
          </button>

          <p className="text-[11px] text-slate-400 flex items-center gap-1.5 justify-center">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Enforces 1 regular bill per unit & month — repeat taps open the existing bill.
          </p>
        </div>
      )}
    </form>
  );
}
