"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Info,
  Search,
  Upload,
} from "lucide-react";
import { PageHeader, SectionCard } from "@/components/ui";
import { formatINR } from "@/lib/money";
import type { ParsedImportEntry, WorkbookImportPreview } from "@/types/domain";

interface QueueImportEntry {
  id: string;
  building_id: string;
  source_file_name: string;
  sheet_name: string;
  raw_unit_label: string | null;
  normalized_unit_number: string | null;
  occupant_name_hint: string | null;
  classification: string;
  electricity_amount_paise: number;
  maintenance_amount_paise: number;
  printed_total_paise: number;
  cell_refs_json: Record<string, string>;
  validation_messages_json: Array<{ level: string; message: string; cellRef?: string }>;
  building?: { id: string; name: string; code: string };
}

interface QueueBillMismatch {
  id: string;
  bill_number: string;
  billing_period: string;
  past_reading: number | null;
  current_reading: number | null;
  units_consumed: number | null;
  electricity_rate_paise: number;
  electricity_amount_paise: number;
  maintenance_amount_paise: number;
  total_current_paise: number;
  mismatch_details: string | null;
  building?: { name: string };
  unit?: { unit_number: string };
}

export function ImportClient() {
  const [files, setFiles] = useState<FileList | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState<WorkbookImportPreview | null>(null);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inspectedEntry, setInspectedEntry] = useState<{
    entry: ParsedImportEntry;
    clickedRef: string;
  } | null>(null);

  // Review Queue state
  const [importQueue, setImportQueue] = useState<QueueImportEntry[]>([]);
  const [billQueue, setBillQueue] = useState<QueueBillMismatch[]>([]);
  const [mapUnitInputs, setMapUnitInputs] = useState<Record<string, string>>({});
  const [mapTypeInputs, setMapTypeInputs] = useState<Record<string, "flat" | "shop" | "combined">>({});
  const [reasonInputs, setReasonInputs] = useState<Record<string, string>>({});

  async function refreshReviewQueue() {
    const res = await fetch("/api/import/review");
    if (!res.ok) return;
    const data = await res.json();
    setImportQueue(data.importQueue ?? []);
    setBillQueue(data.billQueue ?? []);
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/import/review")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setImportQueue(data.importQueue ?? []);
          setBillQueue(data.billQueue ?? []);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function handlePreviewUpload(useSample: boolean) {
    setLoading(true);
    setError(null);
    setConfirmMessage(null);
    try {
      let res: Response;
      if (useSample) {
        res = await fetch("/api/import/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ useSampleWorkbooks: true, billingPeriod: "2026-11" }),
        });
      } else {
        if (!files || files.length === 0) {
          setError("Select one or more .xlsx workbooks first.");
          setLoading(false);
          return;
        }
        const fd = new FormData();
        fd.append("billingPeriod", "2026-11");
        Array.from(files).forEach((f) => fd.append("files", f));
        res = await fetch("/api/import/preview", { method: "POST", body: fd });
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Preview failed");
      setPreview(data.preview);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to parse workbooks");
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmImport() {
    if (!preview) return;
    setConfirming(true);
    setError(null);
    try {
      const res = await fetch("/api/import/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preview }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Confirm failed");
      setConfirmMessage(
        data.alreadyConfirmed
          ? `Batch already imported earlier (idempotent check passed — 0 duplicates created).`
          : `Import confirmed: ${data.billsCreated} November bills created, ${data.openingBalancesCreated} prior-period opening balances recorded, ${data.reviewQueueCount} items placed in Review Queue.`
      );
      await refreshReviewQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Confirm error");
    } finally {
      setConfirming(false);
    }
  }

  async function resolveUnmappedEntry(item: QueueImportEntry) {
    const unitNum = (mapUnitInputs[item.id] ?? item.normalized_unit_number ?? "").trim();
    if (!unitNum) {
      setError("Enter a unit number before mapping.");
      return;
    }
    const res = await fetch("/api/import/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "import_entry",
        entryId: item.id,
        action: "map_unit",
        unitNumber: unitNum,
        unitType: mapTypeInputs[item.id] ?? (unitNum === "4th,4,5" ? "combined" : "flat"),
        occupantName: item.occupant_name_hint ?? undefined,
        note: `Confirmed unit mapping: ${unitNum}`,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to resolve entry");
      return;
    }
    await refreshReviewQueue();
  }

  async function resolveBillMismatch(
    billId: string,
    action: "approve_printed" | "adjust_to_computed"
  ) {
    const reason = (reasonInputs[billId] ?? "").trim() || `Staff selected ${action}`;
    const res = await fetch("/api/import/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "bill_mismatch",
        billId,
        action,
        reason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to resolve mismatch");
      return;
    }
    await refreshReviewQueue();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workbook Ingestion"
        title="Excel Import &amp; Reconciliation"
        description="Supports single-row registers (KAILASHA Nov26) and multi-row invoice blocks (RYHAN SQUARE A/B/C, LONDON HOUSE 3) with idempotent import checks."
        actions={
          <button
            type="button"
            onClick={() => handlePreviewUpload(true)}
            disabled={loading}
            className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 transition-colors shadow-xs"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {loading ? "Parsing..." : "Load & Preview Attached Nov 2026 Workbooks"}
          </button>
        }
      />

      <SectionCard
        title="Upload .xlsx Workbooks"
        subtitle="Drop one or more building Excel registers to inspect parsed rows, mismatches, and prior balances before committing"
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70">
          <input
            type="file"
            multiple
            accept=".xlsx"
            onChange={(e) => setFiles(e.target.files)}
            className="text-xs sm:text-sm text-slate-700 flex-1 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-200 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-800 hover:file:bg-slate-300"
          />
          <button
            type="button"
            onClick={() => handlePreviewUpload(false)}
            disabled={loading}
            className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-xs transition-colors"
          >
            <Upload className="w-4 h-4" />
            Preview Uploaded Files
          </button>
        </div>

        {error && (
          <div className="mt-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
            {error}
          </div>
        )}

        {confirmMessage && (
          <div className="mt-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{confirmMessage}</span>
          </div>
        )}
      </SectionCard>

      {/* Preview Results */}
      {preview && (
        <div className="space-y-5">
          <div className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 text-white rounded-3xl border border-slate-800 p-5 sm:p-6 space-y-4 shadow-xl">
            <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-teal-500/15 blur-3xl" />
            <div className="relative flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-[0.14em] text-teal-300 font-bold">
                  Import Preview Reconciliation ({preview.billingPeriod})
                </p>
                <h2 className="font-display text-2xl font-extrabold tracking-tight mt-0.5 tabular-nums">
                  {preview.reconciliation.totalEntries} Source Entries Parsed
                </h2>
              </div>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={confirming}
                className="px-5 py-3 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-bold text-sm transition-colors shadow-sm"
              >
                {confirming ? "Importing..." : "Confirm & Import Idempotently"}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <p className="text-slate-400">Combined</p>
                <p className="text-lg font-bold tabular-nums">{preview.reconciliation.combined}</p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <p className="text-slate-400">Maint. Only</p>
                <p className="text-lg font-bold tabular-nums">{preview.reconciliation.maintenance_only}</p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <p className="text-slate-400">Elec. Only</p>
                <p className="text-lg font-bold tabular-nums">{preview.reconciliation.electricity_only}</p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <p className="text-slate-400">Waived</p>
                <p className="text-lg font-bold tabular-nums">{preview.reconciliation.waived}</p>
              </div>
              <div className="bg-amber-500/15 border border-amber-400/30 rounded-xl p-3">
                <p className="text-amber-200">Needs Review</p>
                <p className="text-lg font-bold text-amber-300 tabular-nums">
                  {preview.reconciliation.needsReview}
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <p className="text-slate-400">Printed Total</p>
                <p className="text-base font-bold tabular-nums">
                  {formatINR(preview.reconciliation.totalPrintedPaise)}
                </p>
              </div>
            </div>
          </div>

          {preview.buildings.map((bld) => (
            <div
              key={bld.buildingCode}
              className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs"
            >
              <div className="p-4 sm:p-5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {bld.buildingName}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      ({bld.sourceFileName} → {bld.sheetName} • {bld.layoutType})
                    </span>
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                    {bld.counts.total} entries • {bld.counts.combined} combined •{" "}
                    {bld.counts.maintenance_only} maint-only • {bld.counts.electricity_only}{" "}
                    elec-only • {bld.counts.waived} waived
                  </p>
                </div>
                <div className="text-right text-xs tabular-nums">
                  <p className="font-bold text-slate-900">
                    Elec: {formatINR(bld.totals.electricityPaise)} | Maint:{" "}
                    {formatINR(bld.totals.maintenancePaise)}
                  </p>
                  {bld.totals.priorDuesPaise > 0 && (
                    <p className="text-amber-700 font-medium">
                      Separate Prior Dues: {formatINR(bld.totals.priorDuesPaise)}
                    </p>
                  )}
                </div>
              </div>

              {bld.missingUnitsNotice.length > 0 && (
                <div className="px-4 py-2.5 bg-teal-50 border-b border-teal-200 text-xs text-teal-900 flex items-center gap-2">
                  <Info className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>{bld.missingUnitsNotice.join(" ")}</span>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Unit</th>
                      <th className="px-4 py-2.5">Class.</th>
                      <th className="px-4 py-2.5">Reading</th>
                      <th className="px-4 py-2.5 text-right">Elec (₹)</th>
                      <th className="px-4 py-2.5 text-right">Maint (₹)</th>
                      <th className="px-4 py-2.5 text-right">Prior (₹)</th>
                      <th className="px-4 py-2.5 text-right">Total (₹)</th>
                      <th className="px-4 py-2.5">Cell Ref</th>
                      <th className="px-4 py-2.5">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bld.entries.map((entry) => (
                      <tr
                        key={entry.sourceKey}
                        className={
                          entry.resolutionStatus === "needs_review"
                            ? "bg-amber-50/70"
                            : "hover:bg-slate-50/80"
                        }
                      >
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {entry.normalizedUnitNumber ?? (
                            <span className="text-rose-700 italic">Unnumbered</span>
                          )}
                          {entry.isVacantHint && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                              Vacant
                            </span>
                          )}
                          {entry.occupantNameHint && (
                            <span className="block text-[10px] font-normal text-slate-500">
                              {entry.occupantNameHint}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 capitalize text-slate-700">
                          {entry.classification.replace(/_/g, " ")}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 tabular-nums">
                          {entry.pastReading !== null && entry.presentReading !== null
                            ? `${entry.pastReading} → ${entry.presentReading}`
                            : entry.meterNote ?? "—"}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatINR(entry.electricityAmountPaise)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatINR(entry.maintenanceAmountPaise)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-amber-700 tabular-nums">
                          {entry.priorDuesPaise > 0 ? formatINR(entry.priorDuesPaise) : "—"}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                          {formatINR(entry.printedTotalPaise)}
                        </td>
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setInspectedEntry({
                                entry,
                                clickedRef: entry.cellRefs.blockRange ?? entry.cellRefs.unit ?? "",
                              })
                            }
                            className="px-2 py-0.5 rounded-md bg-teal-50 hover:bg-teal-100 text-teal-700 font-mono text-[11px]"
                          >
                            {entry.cellRefs.unit ?? entry.cellRefs.blockRange}
                          </button>
                        </td>
                        <td className="px-4 py-2.5 max-w-xs">
                          {entry.validationMessages.length === 0 ? (
                            <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                              OK
                            </span>
                          ) : (
                            <div className="space-y-0.5">
                              {entry.validationMessages.map((m, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() =>
                                    setInspectedEntry({
                                      entry,
                                      clickedRef: m.cellRef ?? entry.cellRefs.blockRange ?? "",
                                    })
                                  }
                                  className={`block text-left text-[11px] hover:underline ${
                                    m.level === "error"
                                      ? "text-rose-700 font-semibold"
                                      : m.level === "warning"
                                        ? "text-amber-800 font-medium"
                                        : "text-slate-600"
                                  }`}
                                >
                                  {m.cellRef ? `[${m.cellRef}] ` : ""}
                                  {m.message}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Persistent Review Queue */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-600" />
              Review Queue ({importQueue.length + billQueue.length} unresolved)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Unmapped units (London 4th,4,5 &amp; unnumbered entry) and preserved arithmetic mismatches awaiting staff verification.
            </p>
          </div>
        </div>

        {importQueue.length === 0 && billQueue.length === 0 ? (
          <p className="text-sm text-slate-500">No items currently awaiting review.</p>
        ) : (
          <div className="space-y-3">
            {importQueue.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-3"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {item.building?.name} • Source Label:{" "}
                      <span className="font-mono">
                        {item.raw_unit_label ?? "(Unnumbered)"}
                      </span>
                      {item.occupant_name_hint ? ` (${item.occupant_name_hint})` : ""}
                    </p>
                    <p className="text-xs text-slate-600 tabular-nums">
                      {item.source_file_name} → {item.sheet_name} ({item.cell_refs_json?.blockRange}) • Total:{" "}
                      <strong>{formatINR(item.printed_total_paise)}</strong>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={mapUnitInputs[item.id] ?? item.normalized_unit_number ?? ""}
                    onChange={(e) =>
                      setMapUnitInputs({ ...mapUnitInputs, [item.id]: e.target.value })
                    }
                    placeholder="Assign unit number (e.g. 4th,4,5 or Shop 2)"
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold w-56"
                  />
                  <select
                    value={
                      mapTypeInputs[item.id] ??
                      (item.normalized_unit_number === "4th,4,5" ? "combined" : "flat")
                    }
                    onChange={(e) =>
                      setMapTypeInputs({
                        ...mapTypeInputs,
                        [item.id]: e.target.value as "flat" | "shop" | "combined",
                      })
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                  >
                    <option value="flat">Flat</option>
                    <option value="shop">Shop</option>
                    <option value="combined">Approved Combined Unit</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => resolveUnmappedEntry(item)}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                  >
                    Confirm Mapping &amp; Issue Bill
                  </button>
                </div>
              </div>
            ))}

            {billQueue.map((bill) => (
              <div
                key={bill.id}
                className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {bill.building?.name} • Unit {bill.unit?.unit_number} ({bill.bill_number})
                    </p>
                    <p className="text-xs text-amber-900">{bill.mismatch_details}</p>
                  </div>
                  <p className="text-sm font-bold text-slate-900 tabular-nums">
                    Printed: {formatINR(bill.total_current_paise)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={reasonInputs[bill.id] ?? ""}
                    onChange={(e) =>
                      setReasonInputs({ ...reasonInputs, [bill.id]: e.target.value })
                    }
                    placeholder="Audit note / resolution reason"
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs flex-1 min-w-[200px]"
                  />
                  <button
                    type="button"
                    onClick={() => resolveBillMismatch(bill.id, "approve_printed")}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                  >
                    Approve Printed Amount
                  </button>
                  {bill.past_reading !== null && bill.current_reading !== null && (
                    <button
                      type="button"
                      onClick={() => resolveBillMismatch(bill.id, "adjust_to_computed")}
                      className="px-3.5 py-2 rounded-xl border border-teal-600 text-teal-700 text-xs font-semibold hover:bg-teal-50"
                    >
                      Recalculate from Meter Diff
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Source Cell Inspector Modal */}
      {inspectedEntry && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Search className="w-4 h-4 text-teal-700" />
                Source Cell Inspector — {inspectedEntry.clickedRef}
              </h3>
              <button
                type="button"
                onClick={() => setInspectedEntry(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Workbook: <strong>{inspectedEntry.entry.sourceFileName}</strong> → Sheet{" "}
              <strong>{inspectedEntry.entry.sheetName}</strong>
            </p>
            <div className="bg-slate-950 text-slate-100 rounded-xl p-3.5 font-mono text-xs overflow-x-auto">
              <pre>{JSON.stringify({ cellRefs: inspectedEntry.entry.cellRefs, raw: inspectedEntry.entry.rawPayload }, null, 2)}</pre>
            </div>
            <div className="space-y-1">
              {inspectedEntry.entry.validationMessages.map((m, i) => (
                <p key={i} className="text-xs text-slate-700">
                  • [{m.code}] {m.message}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
