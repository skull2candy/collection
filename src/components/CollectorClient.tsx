"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  IndianRupee,
  RotateCcw,
  Share2,
} from "lucide-react";
import { formatDateIST, formatPeriodLabel, todayIST } from "@/lib/dates";
import { formatINR, rupeesToPaise } from "@/lib/money";
import type { PaymentMode, UserRole } from "@/types/domain";

interface BuildingOption {
  id: string;
  name: string;
}

interface UnitOption {
  id: string;
  building_id: string;
  unit_number: string;
}

interface UnpaidBill {
  id: string;
  bill_number: string;
  billing_period: string;
  status: string;
  electricity_amount_paise: number;
  electricity_paid_paise: number;
  maintenance_amount_paise: number;
  maintenance_paid_paise: number;
  adjustment_amount_paise: number;
  adjustment_paid_paise: number;
}

interface UnpaidOpening {
  id: string;
  source_period: string;
  amount_paise: number;
  paid_paise: number;
  verification_status: string;
}

interface CollectionRow {
  id: string;
  receipt_number: string;
  collection_date: string;
  amount_paise: number;
  payment_mode: string;
  reference_number: string | null;
  collected_by_name: string;
  status: string;
  reversal_reason: string | null;
  allocations?: Array<{
    charge_head: string;
    amount_paise: number;
    bill?: { bill_number: string } | null;
  }>;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `col-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CollectorClient({
  buildings,
  units,
  collectorName,
  userRole,
  initialBuildingId,
  initialUnitId,
}: {
  buildings: BuildingOption[];
  units: UnitOption[];
  collectorName: string;
  userRole: UserRole;
  initialBuildingId?: string;
  initialUnitId?: string;
}) {
  const [buildingId, setBuildingId] = useState(
    initialBuildingId || buildings[0]?.id || ""
  );
  const buildingUnits = useMemo(
    () => units.filter((u) => u.building_id === buildingId),
    [units, buildingId]
  );
  const [unitId, setUnitId] = useState(
    initialUnitId || buildingUnits[0]?.id || ""
  );

  const [bills, setBills] = useState<UnpaidBill[]>([]);
  const [openings, setOpenings] = useState<UnpaidOpening[]>([]);
  const [collections, setCollections] = useState<CollectionRow[]>([]);
  const [loadingUnit, setLoadingUnit] = useState(false);

  // Per-target charge allocation input strings (in rupees)
  // Key format: `bill:<billId>:<head>` or `ob:<obId>`
  const [allocInputs, setAllocInputs] = useState<Record<string, string>>({});
  const [collectionDate, setCollectionDate] = useState(todayIST());
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("upi");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receiptResult, setReceiptResult] = useState<{
    collectionId: string;
    receiptNumber: string;
  } | null>(null);
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [reversalReason, setReversalReason] = useState("");

  const activeUnitId = useMemo(
    () => (buildingUnits.some((u) => u.id === unitId) ? unitId : (buildingUnits[0]?.id ?? "")),
    [buildingUnits, unitId]
  );

  const loadUnitCharges = async (targetUnitId: string) => {
    if (!targetUnitId) return;
    setLoadingUnit(true);
    setError(null);
    try {
      const res = await fetch(`/api/units/${targetUnitId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load unit dues");
      setBills(
        ((data.bills ?? []) as UnpaidBill[]).filter((b) => b.status !== "void")
      );
      setOpenings((data.openingBalances ?? []) as UnpaidOpening[]);
      setCollections((data.collections ?? []) as CollectionRow[]);
      setAllocInputs({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dues");
    } finally {
      setLoadingUnit(false);
    }
  };

  useEffect(() => {
    if (!activeUnitId) return;
    let cancelled = false;
    fetch(`/api/units/${activeUnitId}`)
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok) {
          setError(data.error || "Failed to load unit dues");
          return;
        }
        setBills(
          ((data.bills ?? []) as UnpaidBill[]).filter((b) => b.status !== "void")
        );
        setOpenings((data.openingBalances ?? []) as UnpaidOpening[]);
        setCollections((data.collections ?? []) as CollectionRow[]);
        setAllocInputs({});
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load dues");
      });
    return () => {
      cancelled = true;
    };
  }, [activeUnitId]);

  const unpaidBills = useMemo(() => {
    return bills
      .map((b) => {
        const maintRem = Math.max(0, Number(b.maintenance_amount_paise) - Number(b.maintenance_paid_paise));
        const elecRem = Math.max(0, Number(b.electricity_amount_paise) - Number(b.electricity_paid_paise));
        const adjRem = Math.max(0, Number(b.adjustment_amount_paise) - Number(b.adjustment_paid_paise));
        return {
          ...b,
          maintRem,
          elecRem,
          adjRem,
          totalRem: maintRem + elecRem + adjRem,
        };
      })
      .filter((b) => b.totalRem > 0);
  }, [bills]);

  const unpaidOpenings = useMemo(() => {
    return openings
      .map((o) => ({
        ...o,
        rem: Math.max(0, Number(o.amount_paise) - Number(o.paid_paise)),
      }))
      .filter((o) => o.rem > 0);
  }, [openings]);

  // Live allocation list & remaining preview
  const computedAllocations = useMemo(() => {
    const items: Array<{
      bill_id?: string | null;
      opening_balance_id?: string | null;
      charge_head: "maintenance" | "electricity" | "adjustment" | "prior_dues";
      amount_paise: number;
    }> = [];

    for (const b of unpaidBills) {
      for (const [head, maxPaise] of [
        ["maintenance", b.maintRem],
        ["electricity", b.elecRem],
        ["adjustment", b.adjRem],
      ] as const) {
        if (maxPaise <= 0) continue;
        const raw = allocInputs[`bill:${b.id}:${head}`];
        if (!raw) continue;
        try {
          const p = rupeesToPaise(raw);
          if (p > 0) {
            items.push({ bill_id: b.id, charge_head: head, amount_paise: p });
          }
        } catch {
          // ignore invalid partial typing
        }
      }
    }

    for (const ob of unpaidOpenings) {
      const raw = allocInputs[`ob:${ob.id}`];
      if (!raw) continue;
      try {
        const p = rupeesToPaise(raw);
        if (p > 0) {
          items.push({
            opening_balance_id: ob.id,
            charge_head: "prior_dues",
            amount_paise: p,
          });
        }
      } catch {
        // ignore
      }
    }

    const totalEnteringPaise = items.reduce((s, a) => s + a.amount_paise, 0);
    return { items, totalEnteringPaise };
  }, [unpaidBills, unpaidOpenings, allocInputs]);

  function quickFillBill(
    b: (typeof unpaidBills)[number],
    mode: "maint" | "elec" | "full"
  ) {
    const next = { ...allocInputs };
    if (mode === "maint" || mode === "full") {
      if (b.maintRem > 0) next[`bill:${b.id}:maintenance`] = String(b.maintRem / 100);
    }
    if (mode === "elec" || mode === "full") {
      if (b.elecRem > 0) next[`bill:${b.id}:electricity`] = String(b.elecRem / 100);
    }
    if (mode === "full" && b.adjRem > 0) {
      next[`bill:${b.id}:adjustment`] = String(b.adjRem / 100);
    }
    setAllocInputs(next);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (computedAllocations.totalEnteringPaise <= 0) {
      setError("Enter at least one payment allocation amount.");
      return;
    }
    setSubmitting(true);
    setError(null);

    const reqKey = idempotencyKey || generateIdempotencyKey();
    if (!idempotencyKey) setIdempotencyKey(reqKey);

    try {
      const res = await fetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: reqKey,
          buildingId,
          unitId: activeUnitId,
          collectionDate,
          amountPaise: computedAllocations.totalEnteringPaise,
          paymentMode,
          referenceNumber: referenceNumber.trim() || null,
          collectedByName: collectorName,
          notes: notes.trim() || null,
          allocations: computedAllocations.items,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to record payment");
        setSubmitting(false);
        return;
      }

      setReceiptResult({
        collectionId: data.collectionId,
        receiptNumber: data.receiptNumber,
      });
      setReferenceNumber("");
      setNotes("");
      setIdempotencyKey("");
      await loadUnitCharges(activeUnitId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReverse(collectionId: string) {
    if (!reversalReason.trim()) return;
    const res = await fetch(`/api/collections/${collectionId}/reverse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reversalReason.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to reverse receipt");
      return;
    }
    setReversingId(null);
    setReversalReason("");
    await loadUnitCharges(activeUnitId);
  }

  async function shareReceiptPdf(collectionId: string, receiptNumber: string) {
    const url = `/api/receipts/${collectionId}/pdf`;
    const resp = await fetch(url);
    const blob = await resp.blob();
    const file = new File([blob], `${receiptNumber}.pdf`, { type: "application/pdf" });
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      (!navigator.canShare || navigator.canShare({ files: [file] }))
    ) {
      await navigator.share({ title: `Receipt ${receiptNumber}`, files: [file] });
    } else {
      const a = document.createElement("a");
      a.href = `${url}?download=1`;
      a.download = `${receiptNumber}.pdf`;
      a.click();
    }
  }

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      {/* Receipt Success Banner */}
      {receiptResult && (
        <div className="bg-emerald-900 text-white rounded-2xl p-5 shadow-md space-y-3">
          <div className="flex items-center gap-2 text-emerald-300 text-sm font-semibold">
            <CheckCircle2 className="w-5 h-5" />
            Payment Recorded — Receipt {receiptResult.receiptNumber}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() =>
                shareReceiptPdf(receiptResult.collectionId, receiptResult.receiptNumber)
              }
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
            >
              <Share2 className="w-4 h-4" />
              Share Receipt PDF
            </button>
            <a
              href={`/api/receipts/${receiptResult.collectionId}/pdf?download=1`}
              className="px-4 py-2.5 rounded-xl bg-white text-slate-900 font-semibold text-xs flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Download Receipt PDF
            </a>
            <a
              href={`/api/receipts/${receiptResult.collectionId}/pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 rounded-xl border border-emerald-400/50 text-white font-semibold text-xs"
            >
              Open A4 PDF
            </a>
          </div>
        </div>
      )}

      {/* Collector Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-4"
      >
        <div>
          <h1 className="text-xl font-bold text-slate-900">Collect Payment</h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Select flat, allocate full or partial payment to Maintenance / Electricity, and issue receipt.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Building
            </label>
            <select
              value={buildingId}
              onChange={(e) => {
                const nextBuildingId = e.target.value;
                const nextUnit = units.find((u) => u.building_id === nextBuildingId);
                setBuildingId(nextBuildingId);
                setUnitId(nextUnit?.id ?? "");
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium"
            >
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Flat / Unit
            </label>
            <select
              value={activeUnitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium"
            >
              {buildingUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.unit_number}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loadingUnit ? (
          <p className="text-sm text-slate-500 py-4">Loading unpaid charges...</p>
        ) : unpaidBills.length === 0 && unpaidOpenings.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-600">
            No unpaid charges outstanding for this unit.
          </div>
        ) : (
          <div className="space-y-4">
            {unpaidBills.map((b) => {
              const maintPay = (() => {
                try {
                  return rupeesToPaise(allocInputs[`bill:${b.id}:maintenance`] || "0");
                } catch {
                  return 0;
                }
              })();
              const elecPay = (() => {
                try {
                  return rupeesToPaise(allocInputs[`bill:${b.id}:electricity`] || "0");
                } catch {
                  return 0;
                }
              })();
              const adjPay = (() => {
                try {
                  return rupeesToPaise(allocInputs[`bill:${b.id}:adjustment`] || "0");
                } catch {
                  return 0;
                }
              })();

              return (
                <div
                  key={b.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900 text-sm">
                        {b.bill_number} ({formatPeriodLabel(b.billing_period)})
                      </span>
                      <span className="ml-2 text-xs text-slate-500">
                        Total Due: {formatINR(b.totalRem)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {b.maintRem > 0 && (
                        <button
                          type="button"
                          onClick={() => quickFillBill(b, "maint")}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-semibold hover:bg-slate-100"
                        >
                          Maint {formatINR(b.maintRem)}
                        </button>
                      )}
                      {b.elecRem > 0 && (
                        <button
                          type="button"
                          onClick={() => quickFillBill(b, "elec")}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-semibold hover:bg-slate-100"
                        >
                          Elec {formatINR(b.elecRem)}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => quickFillBill(b, "full")}
                        className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700"
                      >
                        Full {formatINR(b.totalRem)}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {b.maintRem > 0 && (
                      <div className="bg-white rounded-lg border border-slate-200 p-3">
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-semibold text-slate-700">Maintenance</span>
                          <span className="text-slate-500">Due: {formatINR(b.maintRem)}</span>
                        </div>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={b.maintRem / 100}
                          step="0.01"
                          placeholder="0"
                          value={allocInputs[`bill:${b.id}:maintenance`] ?? ""}
                          onChange={(e) =>
                            setAllocInputs({
                              ...allocInputs,
                              [`bill:${b.id}:maintenance`]: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-bold"
                        />
                        <p className="text-[11px] text-slate-500 mt-1">
                          Remaining after payment:{" "}
                          <strong className="text-slate-800">
                            {formatINR(Math.max(0, b.maintRem - maintPay))}
                          </strong>
                        </p>
                      </div>
                    )}

                    {b.elecRem > 0 && (
                      <div className="bg-white rounded-lg border border-slate-200 p-3">
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-semibold text-slate-700">Electricity</span>
                          <span className="text-slate-500">Due: {formatINR(b.elecRem)}</span>
                        </div>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={b.elecRem / 100}
                          step="0.01"
                          placeholder="0"
                          value={allocInputs[`bill:${b.id}:electricity`] ?? ""}
                          onChange={(e) =>
                            setAllocInputs({
                              ...allocInputs,
                              [`bill:${b.id}:electricity`]: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-bold"
                        />
                        <p className="text-[11px] text-slate-500 mt-1">
                          Remaining after payment:{" "}
                          <strong className="text-slate-800">
                            {formatINR(Math.max(0, b.elecRem - elecPay))}
                          </strong>
                        </p>
                      </div>
                    )}

                    {b.adjRem > 0 && (
                      <div className="bg-white rounded-lg border border-slate-200 p-3">
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-semibold text-slate-700">Adjustment</span>
                          <span className="text-slate-500">Due: {formatINR(b.adjRem)}</span>
                        </div>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={b.adjRem / 100}
                          step="0.01"
                          placeholder="0"
                          value={allocInputs[`bill:${b.id}:adjustment`] ?? ""}
                          onChange={(e) =>
                            setAllocInputs({
                              ...allocInputs,
                              [`bill:${b.id}:adjustment`]: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-bold"
                        />
                        <p className="text-[11px] text-slate-500 mt-1">
                          Remaining:{" "}
                          <strong>{formatINR(Math.max(0, b.adjRem - adjPay))}</strong>
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {unpaidOpenings.map((ob) => (
              <div
                key={ob.id}
                className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    Prior Dues ({ob.source_period})
                  </p>
                  <p className="text-xs text-amber-800">
                    Status: {ob.verification_status} • Remaining: {formatINR(ob.rem)}
                  </p>
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={ob.rem / 100}
                  step="0.01"
                  placeholder="Enter ₹"
                  value={allocInputs[`ob:${ob.id}`] ?? ""}
                  onChange={(e) =>
                    setAllocInputs({ ...allocInputs, [`ob:${ob.id}`]: e.target.value })
                  }
                  className="w-full sm:w-40 px-3 py-2 rounded-lg border border-amber-300 bg-white text-sm font-bold"
                />
              </div>
            ))}

            {/* Payment metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Collection Date (IST)
                </label>
                <input
                  type="date"
                  required
                  value={collectionDate}
                  onChange={(e) => setCollectionDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Payment Mode
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium"
                >
                  <option value="upi">UPI</option>
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Reference / UTR / Cheque #
                </label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Optional ref #"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Collection notes (optional)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />

            <button
              type="submit"
              disabled={submitting || computedAllocations.totalEnteringPaise <= 0}
              className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-base flex items-center justify-center gap-2 transition"
            >
              <IndianRupee className="w-5 h-5" />
              {submitting
                ? "Recording..."
                : `Record Payment (${formatINR(computedAllocations.totalEnteringPaise)}) & Generate Receipt`}
            </button>
          </div>
        )}
      </form>

      {/* Unit Recent Receipts */}
      {collections.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
            Recent Receipts for Unit
          </h2>
          <div className="divide-y divide-slate-100">
            {collections.map((c) => (
              <div key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {c.receipt_number}{" "}
                    <span
                      className={`ml-1.5 px-2 py-0.5 rounded text-[10px] uppercase font-bold ${
                        c.status === "reversed"
                          ? "bg-rose-100 text-rose-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {c.status}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatDateIST(c.collection_date)} • {c.payment_mode.toUpperCase()} •{" "}
                    {c.collected_by_name}
                    {c.reference_number ? ` • Ref: ${c.reference_number}` : ""}
                  </p>
                  {c.reversal_reason && (
                    <p className="text-xs text-rose-700 mt-0.5">
                      Reversed: {c.reversal_reason}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-slate-900 mr-2">
                    {formatINR(c.amount_paise)}
                  </span>
                  <a
                    href={`/api/receipts/${c.id}/pdf`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                  >
                    PDF
                  </a>
                  {c.status === "posted" &&
                    (userRole === "admin" || userRole === "billing_staff") && (
                      <button
                        type="button"
                        onClick={() => setReversingId(c.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50 flex items-center gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reverse
                      </button>
                    )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {reversingId && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Reverse Receipt</h3>
            <p className="text-xs text-slate-600">
              Reversing restores the unpaid balance on the linked bill. Enter a mandatory audit reason.
            </p>
            <input
              type="text"
              value={reversalReason}
              onChange={(e) => setReversalReason(e.target.value)}
              placeholder="e.g., Cheque bounced / Wrong unit selected"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setReversingId(null);
                  setReversalReason("");
                }}
                className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleReverse(reversingId)}
                disabled={reversalReason.trim().length < 3}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold disabled:opacity-50"
              >
                Confirm Reversal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
