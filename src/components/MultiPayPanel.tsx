"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  Download,
  ImagePlus,
  IndianRupee,
  Layers,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { StatusBadge } from "@/components/ui";
import {
  type AllocatableBill,
  type AllocatableOpening,
  type AllocationPriority,
  allocateLumpSumFIFO,
  findSameTenantGroups,
} from "@/lib/collections/multiUnitAllocator";
import { formatPeriodLabel, todayIST } from "@/lib/dates";
import { formatINR, rupeesToPaise } from "@/lib/money";
import type { PendingPayerItem } from "@/lib/services/collectionService";
import { compareUnitNumbers } from "@/lib/units/unitOrder";
import type { PaymentMode } from "@/types/domain";

const SCREENSHOT_MODES = new Set(["upi", "bank_transfer", "cheque"]);

interface BuildingOption {
  id: string;
  name: string;
}

interface UnitOption {
  id: string;
  building_id: string;
  unit_number: string;
}

export interface BatchReceiptSummary {
  batchId: string;
  totalAmountPaise: number;
  paymentMode: PaymentMode;
  screenshotsCount: number;
  collections: Array<{
    collectionId: string;
    receiptNumber: string;
    buildingId: string;
    unitId: string;
    amountPaise: number;
  }>;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `batch-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function MultiPayPanel({
  buildings,
  units,
  pendingPayers,
  collectorName,
  screenshotDbConfigured,
  onBatchRecorded,
  onShareOrDownloadReceiptPng,
}: {
  buildings: BuildingOption[];
  units: UnitOption[];
  pendingPayers: PendingPayerItem[];
  collectorName: string;
  screenshotDbConfigured: boolean;
  onBatchRecorded: () => Promise<void>;
  onShareOrDownloadReceiptPng: (
    collectionId: string,
    receiptNumber: string,
    mode: "share" | "download"
  ) => Promise<void>;
}) {
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([]);
  const [pickerBuildingId, setPickerBuildingId] = useState<string>("all");
  const [pickerSearch, setPickerSearch] = useState<string>("");

  const [bills, setBills] = useState<AllocatableBill[]>([]);
  const [openings, setOpenings] = useState<AllocatableOpening[]>([]);
  const [loadingCharges, setLoadingCharges] = useState(false);

  const [allocInputs, setAllocInputs] = useState<Record<string, string>>({});
  const [lumpSumInput, setLumpSumInput] = useState<string>("");
  const [priority, setPriority] = useState<AllocationPriority>("oldest_first");

  const [collectionDate, setCollectionDate] = useState(todayIST());
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("upi");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [screenshotFiles, setScreenshotFiles] = useState<
    Array<{ id: string; file: File; previewUrl: string }>
  >([]);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<BatchReceiptSummary | null>(null);

  const sameTenantGroups = useMemo(
    () => findSameTenantGroups(pendingPayers),
    [pendingPayers]
  );

  const pendingByUnitId = useMemo(() => {
    const map = new Map<string, PendingPayerItem>();
    for (const p of pendingPayers) map.set(p.unitId, p);
    return map;
  }, [pendingPayers]);

  const buildingNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of buildings) map.set(b.id, b.name);
    return map;
  }, [buildings]);

  const pickerUnits = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return pendingPayers
      .filter((p) => {
        if (pickerBuildingId !== "all" && p.buildingId !== pickerBuildingId) {
          return false;
        }
        if (!q) return true;
        return (
          p.unitNumber.toLowerCase().includes(q) ||
          p.buildingName.toLowerCase().includes(q) ||
          (p.tenant?.name.toLowerCase().includes(q) ?? false) ||
          (p.owner?.name.toLowerCase().includes(q) ?? false) ||
          (p.tenant?.whatsapp?.includes(q) ?? false) ||
          (p.owner?.whatsapp?.includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        const bCmp = a.buildingName.localeCompare(b.buildingName);
        return bCmp !== 0
          ? bCmp
          : compareUnitNumbers(a.unitNumber, b.unitNumber, a.buildingName);
      });
  }, [pendingPayers, pickerBuildingId, pickerSearch]);

  async function fetchChargesForUnits(nextIds: string[]) {
    setSelectedUnitIds(nextIds);
    setError(null);
    setBatchResult(null);
    if (nextIds.length === 0) {
      setBills([]);
      setOpenings([]);
      setAllocInputs({});
      return;
    }
    setLoadingCharges(true);
    try {
      const res = await fetch(
        `/api/collections/unit-charges?unitIds=${encodeURIComponent(nextIds.join(","))}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load selected unit charges");
        return;
      }
      setBills((data.bills ?? []) as AllocatableBill[]);
      setOpenings((data.openings ?? []) as AllocatableOpening[]);
      setAllocInputs({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dues");
    } finally {
      setLoadingCharges(false);
    }
  }

  function toggleUnit(unitId: string) {
    const exists = selectedUnitIds.includes(unitId);
    const next = exists
      ? selectedUnitIds.filter((id) => id !== unitId)
      : [...selectedUnitIds, unitId].slice(0, 25);
    void fetchChargesForUnits(next);
  }

  function handleSelectGroup(unitIds: string[]) {
    void fetchChargesForUnits(unitIds.slice(0, 25));
  }

  function handleFillAll() {
    const next: Record<string, string> = {};
    for (const b of bills) {
      if (b.maintRem > 0) next[`bill:${b.id}:maintenance`] = String(b.maintRem / 100);
      if (b.elecRem > 0) next[`bill:${b.id}:electricity`] = String(b.elecRem / 100);
      if (b.adjRem > 0) next[`bill:${b.id}:adjustment`] = String(b.adjRem / 100);
    }
    for (const ob of openings) {
      if (ob.rem > 0) next[`ob:${ob.id}`] = String(ob.rem / 100);
    }
    setAllocInputs(next);
  }

  function handleAutoSplitLumpSum() {
    setError(null);
    let lumpPaise = 0;
    try {
      lumpPaise = rupeesToPaise(lumpSumInput || "0");
    } catch {
      lumpPaise = 0;
    }
    if (lumpPaise <= 0) {
      setError("Enter a positive total payment amount to auto-split.");
      return;
    }
    const result = allocateLumpSumFIFO({
      bills,
      openings,
      lumpSumPaise: lumpPaise,
      priority,
    });
    setAllocInputs(result.inputs);
    if (result.unallocatedPaise > 0) {
      setError(
        `Allocated full ${formatINR(result.allocatedPaise)} across all unpaid dues. Remaining ${formatINR(result.unallocatedPaise)} exceeds current dues.`
      );
    }
  }

  function handleAddScreenshots(files: FileList | File[] | null) {
    if (!files || files.length === 0) return;
    const incoming = Array.from(files);
    setScreenshotFiles((prev) => {
      const slots = Math.max(0, 10 - prev.length);
      const next = incoming.slice(0, slots).map((file, idx) => ({
        id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));
      return [...prev, ...next];
    });
  }

  function removeScreenshot(id: string) {
    setScreenshotFiles((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  }

  function clearScreenshots() {
    setScreenshotFiles((prev) => {
      for (const item of prev) URL.revokeObjectURL(item.previewUrl);
      return [];
    });
  }

  const totalDueAcrossSelectedPaise = useMemo(
    () =>
      bills.reduce((s, b) => s + b.totalRem, 0) +
      openings.reduce((s, o) => s + o.rem, 0),
    [bills, openings]
  );

  // Build grouped per-unit payment payloads from typed inputs
  const unitPaymentsComputed = useMemo(() => {
    const byUnit = new Map<
      string,
      {
        buildingId: string;
        unitId: string;
        buildingName: string;
        unitNumber: string;
        amountPaise: number;
        allocations: Array<{
          bill_id?: string | null;
          opening_balance_id?: string | null;
          charge_head: "maintenance" | "electricity" | "adjustment" | "prior_dues";
          amount_paise: number;
        }>;
      }
    >();

    const ensureUnit = (
      unitId: string,
      buildingId: string,
      buildingName: string,
      unitNumber: string
    ) => {
      let bucket = byUnit.get(unitId);
      if (!bucket) {
        bucket = {
          buildingId,
          unitId,
          buildingName,
          unitNumber,
          amountPaise: 0,
          allocations: [],
        };
        byUnit.set(unitId, bucket);
      }
      return bucket;
    };

    for (const b of bills) {
      for (const [head, maxPaise] of [
        ["maintenance", b.maintRem],
        ["electricity", b.elecRem],
        ["adjustment", b.adjRem],
      ] as const) {
        if (maxPaise <= 0) continue;
        const raw = allocInputs[`bill:${b.id}:${head}`];
        if (!raw) continue;
        try {
          const amt = rupeesToPaise(raw);
          if (amt > 0) {
            const bucket = ensureUnit(
              b.unitId,
              b.buildingId,
              b.buildingName,
              b.unitNumber
            );
            bucket.amountPaise += amt;
            bucket.allocations.push({
              bill_id: b.id,
              charge_head: head,
              amount_paise: amt,
            });
          }
        } catch {
          // ignore typing
        }
      }
    }

    for (const ob of openings) {
      const raw = allocInputs[`ob:${ob.id}`];
      if (!raw) continue;
      try {
        const amt = rupeesToPaise(raw);
        if (amt > 0) {
          const bucket = ensureUnit(
            ob.unitId,
            ob.buildingId,
            ob.buildingName,
            ob.unitNumber
          );
          bucket.amountPaise += amt;
          bucket.allocations.push({
            opening_balance_id: ob.id,
            charge_head: "prior_dues",
            amount_paise: amt,
          });
        }
      } catch {
        // ignore typing
      }
    }

    const list = Array.from(byUnit.values()).filter((u) => u.amountPaise > 0);
    const grandTotalPaise = list.reduce((s, u) => s + u.amountPaise, 0);
    return { list, grandTotalPaise };
  }, [bills, openings, allocInputs]);

  const unitGroupsRendered = useMemo(() => {
    return selectedUnitIds.map((uid) => {
      const unitBills = bills.filter((b) => b.unitId === uid);
      const unitOpenings = openings.filter((o) => o.unitId === uid);
      const pendingMeta = pendingByUnitId.get(uid);
      const unitFallback = units.find((u) => u.id === uid);
      const buildingName =
        unitBills[0]?.buildingName ??
        unitOpenings[0]?.buildingName ??
        pendingMeta?.buildingName ??
        (unitFallback ? buildingNameMap.get(unitFallback.building_id) : undefined) ??
        "Building";
      const unitNumber =
        unitBills[0]?.unitNumber ??
        unitOpenings[0]?.unitNumber ??
        pendingMeta?.unitNumber ??
        unitFallback?.unit_number ??
        "Unit";
      const payerName =
        pendingMeta?.tenant?.name || pendingMeta?.owner?.name || null;
      const subtotalEntering =
        unitPaymentsComputed.list.find((x) => x.unitId === uid)?.amountPaise ?? 0;
      const subtotalDue =
        unitBills.reduce((s, b) => s + b.totalRem, 0) +
        unitOpenings.reduce((s, o) => s + o.rem, 0);

      return {
        unitId: uid,
        buildingName,
        unitNumber,
        payerName,
        unitBills,
        unitOpenings,
        subtotalEntering,
        subtotalDue,
      };
    });
  }, [
    selectedUnitIds,
    bills,
    openings,
    pendingByUnitId,
    units,
    buildingNameMap,
    unitPaymentsComputed.list,
  ]);

  async function handleSubmitBatch(e: React.FormEvent) {
    e.preventDefault();
    if (unitPaymentsComputed.grandTotalPaise <= 0 || unitPaymentsComputed.list.length === 0) {
      setError("Enter payment amounts for at least one month or unit.");
      return;
    }
    const needsScreenshot = SCREENSHOT_MODES.has(paymentMode);
    if (needsScreenshot && screenshotFiles.length === 0) {
      setError(
        "At least one payment screenshot is mandatory for UPI, Bank Transfer, and Cheque payments."
      );
      return;
    }
    setSubmitting(true);
    setError(null);

    const reqKey = idempotencyKey || generateIdempotencyKey();
    if (!idempotencyKey) setIdempotencyKey(reqKey);

    try {
      const payloadObj = {
        idempotencyKey: reqKey,
        collectionDate,
        paymentMode,
        referenceNumber: referenceNumber.trim() || null,
        collectedByName: collectorName,
        notes: notes.trim() || null,
        unitPayments: unitPaymentsComputed.list.map((u) => ({
          buildingId: u.buildingId,
          unitId: u.unitId,
          amountPaise: u.amountPaise,
          allocations: u.allocations,
        })),
      };

      let res: Response;
      if (needsScreenshot && screenshotFiles.length > 0) {
        const fd = new FormData();
        fd.append("payload", JSON.stringify(payloadObj));
        for (const item of screenshotFiles) {
          fd.append("file", item.file);
        }
        res = await fetch("/api/collections/batch", {
          method: "POST",
          body: fd,
        });
      } else {
        res = await fetch("/api/collections/batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payloadObj),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to record combined payment");
        return;
      }

      setBatchResult({
        batchId: data.batchId,
        totalAmountPaise: data.totalAmountPaise,
        paymentMode,
        screenshotsCount: data.screenshotsCount ?? 0,
        collections: data.collections ?? [],
      });
      setReferenceNumber("");
      setNotes("");
      setLumpSumInput("");
      setIdempotencyKey("");
      clearScreenshots();
      await fetchChargesForUnits(selectedUnitIds);
      await onBatchRecorded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {batchResult && (
        <div className="rounded-3xl border border-emerald-500/40 bg-gradient-to-br from-emerald-950 via-slate-900 to-teal-950 text-white p-5 sm:p-6 shadow-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Combined Payment Recorded
              </p>
              <h3 className="font-display text-2xl font-extrabold mt-0.5 tabular-nums">
                {formatINR(batchResult.totalAmountPaise)} across{" "}
                {batchResult.collections.length}{" "}
                {batchResult.collections.length === 1 ? "Unit" : "Units"}
              </h3>
            </div>
            {batchResult.screenshotsCount > 0 && (
              <span className="rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 text-xs font-semibold text-emerald-200">
                Proof Attached ({batchResult.screenshotsCount} files)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {batchResult.collections.map((c) => {
              const pMeta = pendingByUnitId.get(c.unitId);
              const uObj = units.find((u) => u.id === c.unitId);
              const label = pMeta
                ? `${pMeta.buildingName} • ${pMeta.unitNumber}`
                : `${buildingNameMap.get(c.buildingId) ?? ""} • ${uObj?.unit_number ?? ""}`;
              return (
                <div
                  key={c.collectionId}
                  className="rounded-xl border border-white/15 bg-white/5 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-mono font-bold text-emerald-300">
                      {c.receiptNumber}
                    </p>
                    <p className="text-slate-200 font-semibold">{label}</p>
                    <p className="text-white font-bold tabular-nums">
                      {formatINR(c.amountPaise)}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onShareOrDownloadReceiptPng(
                          c.collectionId,
                          c.receiptNumber,
                          "share"
                        )
                      }
                      className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-2.5 py-1.5 flex items-center gap-1"
                    >
                      <Share2 className="w-3 h-3" />
                      Share
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onShareOrDownloadReceiptPng(
                          c.collectionId,
                          c.receiptNumber,
                          "download"
                        )
                      }
                      className="rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold px-2.5 py-1.5 flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" />
                      PNG
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Combined Form Card */}
      <form
        onSubmit={handleSubmitBatch}
        className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-xs space-y-5"
      >
        <div className="border-b border-slate-100 pb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-indigo-700 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />
              Single Tenant • Combined Payment
            </p>
            <h2 className="font-display text-xl font-extrabold text-slate-900 mt-0.5">
              Multi-Month &amp; Multi-Unit Collection
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Select 1 or more units paid together, split lump-sum payments across oldest months first, and upload 1 screenshot set for all receipts.
            </p>
          </div>
          {selectedUnitIds.length > 0 && (
            <StatusBadge
              label={`${selectedUnitIds.length} Unit${selectedUnitIds.length > 1 ? "s" : ""} Selected`}
              tone="indigo"
              dot
            />
          )}
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Quick Multi-Unit Tenant / Owner Suggestions */}
        {sameTenantGroups.length > 0 && (
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3.5 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-800 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              Tenants / Owners with Multiple Unpaid Units (1-Tap Select)
            </p>
            <div className="flex flex-wrap gap-2">
              {sameTenantGroups.slice(0, 8).map((g) => {
                const isGroupSelected =
                  g.unitIds.length === selectedUnitIds.length &&
                  g.unitIds.every((id) => selectedUnitIds.includes(id));
                return (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => handleSelectGroup(g.unitIds)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-all border ${
                      isGroupSelected
                        ? "bg-indigo-600 border-indigo-600 text-white shadow-xs"
                        : "bg-white border-indigo-200 text-indigo-900 hover:bg-indigo-100/70"
                    }`}
                  >
                    {g.label} ({g.unitIds.length} units • {formatINR(g.totalDuePaise)})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Search & Multi-Unit Selector */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
              1. Pick Units Included in This Payment
            </span>
            {selectedUnitIds.length > 0 && (
              <button
                type="button"
                onClick={() => void fetchChargesForUnits([])}
                className="text-xs font-semibold text-rose-700 hover:underline"
              >
                Clear Selection
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setPickerBuildingId("all")}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                pickerBuildingId === "all"
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
              }`}
            >
              All Buildings
            </button>
            {buildings.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() =>
                  setPickerBuildingId(pickerBuildingId === b.id ? "all" : b.id)
                }
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  pickerBuildingId === b.id
                    ? "bg-teal-700 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {b.name}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder="Search unit #, tenant name, owner name, or phone..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div className="max-h-52 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1">
            {pickerUnits.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 col-span-full text-center">
                No unpaid units match your filter.
              </p>
            ) : (
              pickerUnits.map((item) => {
                const checked = selectedUnitIds.includes(item.unitId);
                const resident = item.tenant?.name || item.owner?.name || "Unassigned";
                return (
                  <button
                    key={item.unitId}
                    type="button"
                    onClick={() => toggleUnit(item.unitId)}
                    className={`text-left rounded-xl border p-2.5 transition-all flex items-center justify-between gap-2 ${
                      checked
                        ? "border-teal-600 bg-teal-50/80 ring-1 ring-teal-500/40"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {item.buildingName} • {item.unitNumber}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {resident} • {item.unpaidBillsCount} unpaid bill
                        {item.unpaidBillsCount === 1 ? "" : "s"}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-extrabold tabular-nums text-slate-900">
                        {formatINR(item.totalDuePaise)}
                      </p>
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          checked ? "text-teal-700" : "text-slate-400"
                        }`}
                      >
                        {checked ? "Selected" : "Tap to Add"}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {selectedUnitIds.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {unitGroupsRendered.map((g) => (
                <span
                  key={g.unitId}
                  className="inline-flex items-center gap-1.5 rounded-full bg-teal-700 text-white px-2.5 py-1 text-[11px] font-semibold"
                >
                  <Building2 className="w-3 h-3" />
                  {g.buildingName} • {g.unitNumber}
                  <button
                    type="button"
                    onClick={() => toggleUnit(g.unitId)}
                    className="rounded-full hover:bg-teal-800 p-0.5"
                    aria-label={`Remove ${g.unitNumber}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Step 2: Combined Smart Split Bar & Month-by-Month Dues */}
        {selectedUnitIds.length > 0 && (
          <div className="space-y-4">
            {loadingCharges ? (
              <p className="text-xs text-slate-500 py-3">
                Loading unpaid bills across selected units...
              </p>
            ) : bills.length === 0 && openings.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                No unpaid dues found across the selected units.
              </div>
            ) : (
              <>
                {/* Smart Lump-Sum & Fill-All Toolbar */}
                <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-teal-950 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-teal-700" />
                        2. Auto-Fill or Split Lump Sum Across Months &amp; Units
                      </p>
                      <p className="text-[11px] text-teal-800 tabular-nums">
                        Combined Total Due:{" "}
                        <strong>{formatINR(totalDueAcrossSelectedPaise)}</strong> across{" "}
                        {bills.length} bill{bills.length === 1 ? "" : "s"}
                        {openings.length > 0 ? ` + ${openings.length} prior balance` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={handleFillAll}
                        className="rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-bold text-white shadow-xs"
                      >
                        Fill All Due ({formatINR(totalDueAcrossSelectedPaise)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAllocInputs({})}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={1}
                      step="0.01"
                      value={lumpSumInput}
                      onChange={(e) => setLumpSumInput(e.target.value)}
                      placeholder="Total ₹ paid by tenant..."
                      className="px-3 py-2 rounded-lg border border-teal-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <select
                      value={priority}
                      onChange={(e) =>
                        setPriority(e.target.value as AllocationPriority)
                      }
                      className="px-3 py-2 rounded-lg border border-teal-300 bg-white text-xs font-semibold text-slate-800"
                    >
                      <option value="oldest_first">Oldest Month First (FIFO)</option>
                      <option value="maint_first">Maintenance Priority First</option>
                      <option value="elec_first">Electricity Priority First</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleAutoSplitLumpSum}
                      className="rounded-lg bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs font-bold text-white"
                    >
                      Auto-Split Lump Sum
                    </button>
                  </div>
                </div>

                {/* Per-Unit Grouped Month List */}
                <div className="space-y-3">
                  {unitGroupsRendered.map((group) => (
                    <div
                      key={group.unitId}
                      className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
                        <div>
                          <p className="font-display text-sm font-extrabold text-slate-900">
                            {group.buildingName} • {group.unitNumber}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {group.payerName ? `${group.payerName} • ` : ""}Due{" "}
                            <strong className="text-slate-700">
                              {formatINR(group.subtotalDue)}
                            </strong>
                          </p>
                        </div>
                        <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-800 tabular-nums">
                          Paying: {formatINR(group.subtotalEntering)}
                        </span>
                      </div>

                      {group.unitOpenings.map((ob) => (
                        <div
                          key={ob.id}
                          className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <p className="font-bold text-slate-900">
                              Prior Dues ({ob.sourcePeriod})
                            </p>
                            <p className="text-amber-800">
                              Due: {formatINR(ob.rem)}
                            </p>
                          </div>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            max={ob.rem / 100}
                            step="0.01"
                            placeholder="0"
                            value={allocInputs[`ob:${ob.id}`] ?? ""}
                            onChange={(e) =>
                              setAllocInputs({
                                ...allocInputs,
                                [`ob:${ob.id}`]: e.target.value,
                              })
                            }
                            className="w-32 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-sm font-bold"
                          />
                        </div>
                      ))}

                      {group.unitBills.map((b) => (
                        <div
                          key={b.id}
                          className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-slate-900">
                              {formatPeriodLabel(b.billingPeriod)}{" "}
                              <span className="font-mono font-normal text-slate-500">
                                ({b.billNumber})
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const next = { ...allocInputs };
                                if (b.maintRem > 0)
                                  next[`bill:${b.id}:maintenance`] = String(
                                    b.maintRem / 100
                                  );
                                if (b.elecRem > 0)
                                  next[`bill:${b.id}:electricity`] = String(
                                    b.elecRem / 100
                                  );
                                if (b.adjRem > 0)
                                  next[`bill:${b.id}:adjustment`] = String(
                                    b.adjRem / 100
                                  );
                                setAllocInputs(next);
                              }}
                              className="rounded-md bg-slate-100 hover:bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                            >
                              Full {formatINR(b.totalRem)}
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                            {b.maintRem > 0 && (
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                                <span className="text-slate-600">
                                  Maint ({formatINR(b.maintRem)})
                                </span>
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
                                  className="w-24 px-2 py-1 rounded border border-slate-300 bg-white font-bold text-right"
                                />
                              </div>
                            )}
                            {b.elecRem > 0 && (
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                                <span className="text-slate-600">
                                  Elec ({formatINR(b.elecRem)})
                                </span>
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
                                  className="w-24 px-2 py-1 rounded border border-slate-300 bg-white font-bold text-right"
                                />
                              </div>
                            )}
                            {b.adjRem > 0 && (
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                                <span className="text-slate-600">
                                  Adj ({formatINR(b.adjRem)})
                                </span>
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
                                  className="w-24 px-2 py-1 rounded border border-slate-300 bg-white font-bold text-right"
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>

                {/* Payment Metadata & One Shared Screenshot Upload */}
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
                      onChange={(e) => {
                        const nextMode = e.target.value as PaymentMode;
                        setPaymentMode(nextMode);
                        if (!SCREENSHOT_MODES.has(nextMode)) clearScreenshots();
                      }}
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
                      Shared UTR / Ref #
                    </label>
                    <input
                      type="text"
                      value={referenceNumber}
                      onChange={(e) => setReferenceNumber(e.target.value)}
                      placeholder="Single UTR for whole batch"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>

                {SCREENSHOT_MODES.has(paymentMode) && (
                  <div
                    className={`rounded-xl border border-dashed p-3.5 space-y-3 ${
                      screenshotFiles.length > 0
                        ? "border-emerald-300 bg-emerald-50/40"
                        : "border-rose-300 bg-rose-50/40"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div
                          className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                            screenshotFiles.length > 0
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          <Camera className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900">
                            Shared Payment Screenshots * ({screenshotFiles.length}/10)
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Attaches automatically to all receipts generated in this batch
                            {!screenshotDbConfigured ? " (active on Vercel)" : ""}
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => screenshotInputRef.current?.click()}
                          className="rounded-lg bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white flex items-center gap-1"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          Choose Files
                        </button>
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 flex items-center gap-1"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Camera
                        </button>
                      </div>
                    </div>

                    <input
                      ref={screenshotInputRef}
                      type="file"
                      multiple
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        handleAddScreenshots(e.target.files);
                        e.target.value = "";
                      }}
                    />
                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        handleAddScreenshots(e.target.files);
                        e.target.value = "";
                      }}
                    />

                    {screenshotFiles.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {screenshotFiles.map((item) => (
                          <div
                            key={item.id}
                            className="relative rounded-lg border border-slate-200 bg-white p-1.5"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.previewUrl}
                              alt={item.file.name}
                              className="h-20 w-full object-cover rounded"
                            />
                            <button
                              type="button"
                              onClick={() => removeScreenshot(item.id)}
                              className="absolute top-2 right-2 rounded-full bg-rose-600 p-1 text-white shadow"
                              aria-label="Remove screenshot"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Combined Payment Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Tenant paid 2 months for GF-1 & GF-2 together"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>

                {/* Grand Total & Submit */}
                <div className="rounded-2xl bg-slate-950 text-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-teal-300 font-semibold">
                      Combined Batch Total
                    </p>
                    <p className="font-display text-2xl font-extrabold tabular-nums">
                      {formatINR(unitPaymentsComputed.grandTotalPaise)}
                    </p>
                    <p className="text-xs text-slate-400">
                      {unitPaymentsComputed.list.length} unit receipt
                      {unitPaymentsComputed.list.length === 1 ? "" : "s"} will be generated atomically
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      unitPaymentsComputed.grandTotalPaise <= 0 ||
                      (SCREENSHOT_MODES.has(paymentMode) && screenshotFiles.length === 0)
                    }
                    className="rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-5 py-3 text-sm font-bold text-slate-950 shadow-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <IndianRupee className="w-4 h-4" />
                    {submitting
                      ? "Recording Combined Payment..."
                      : "Record Combined Payment"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
