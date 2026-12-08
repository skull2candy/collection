"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FilterX,
  IndianRupee,
  RefreshCw,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { PageHeader, SectionCard, StatCard, StatusBadge } from "@/components/ui";
import { formatDateIST, formatPeriodLabel, todayIST } from "@/lib/dates";
import { usePersistedState } from "@/lib/hooks/usePersistedState";
import {
  downloadPngBlob,
  formatMeterReadingLabel,
  renderBuildingCollectedPngBlob,
  renderBuildingPendingPngBlob,
} from "@/lib/image/pngGenerator";
import { formatINR } from "@/lib/money";
import type { ReportType } from "@/lib/services/reportService";

interface DashboardPayload {
  buildings: Array<{ id: string; code: string; name: string }>;
  cards: {
    totalBilledPaise: number;
    billedMaintenancePaise: number;
    billedElectricityPaise: number;
    totalCollectedPaise: number;
    collectedMaintenancePaise: number;
    collectedElectricityPaise: number;
    confirmedOutstandingPaise: number;
    confirmedMaintDuePaise: number;
    confirmedElecDuePaise: number;
    unreconciledImportedPaise: number;
    collectionRatePct: number;
    overduePaise: number;
    overdueBillsCount: number;
    reviewBillsCount: number;
    unitsCount: number;
    vacantUnitsCount: number;
  };
  charts: {
    monthlyChart: Array<{
      month: string;
      billedPaise: number;
      collectedPaise: number;
    }>;
    paymentModeBreakdown: {
      cashPaise: number;
      upiPaise: number;
      bankTransferPaise: number;
      chequePaise: number;
    };
    buildingDuesChart: Array<{
      buildingId: string;
      buildingName: string;
      totalBilledPaise: number;
      totalCollectedPaise: number;
      collectionRatePct: number;
      confirmedOutstandingPaise: number;
      unreconciledImportedPaise: number;
    }>;
  };
  topOverdueUnits: Array<{
    billId: string;
    billNumber: string;
    buildingId: string;
    buildingName: string;
    unitId: string;
    unitNumber: string;
    ownerName: string;
    tenantName: string;
    billingPeriod: string;
    dueDate: string | null;
    isOverdue: boolean;
    maintenanceDuePaise: number;
    electricityDuePaise: number;
    totalDuePaise: number;
  }>;
  reports: {
    buildingSummary: Array<{
      buildingId: string;
      buildingName: string;
      billsCount: number;
      collectionRatePct: number;
      maintenanceBilledPaise: number;
      electricityBilledPaise: number;
      totalBilledPaise: number;
      maintenanceCollectedPaise: number;
      electricityCollectedPaise: number;
      totalCollectedPaise: number;
      confirmedOutstandingPaise: number;
      unreconciledImportedPaise: number;
    }>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    flatLedger: any[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    dailyCollections: any[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    collectorSummary: any[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    outstandingDues: any[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    billsRegister: any[];
  };
}

const REPORT_TABS: Array<{ id: ReportType; label: string }> = [
  { id: "building_summary", label: "Building Summary" },
  { id: "outstanding_dues", label: "Outstanding Dues" },
  { id: "bills_register", label: "Issued Bills Register" },
  { id: "daily_collections", label: "Daily Collections" },
  { id: "collector_summary", label: "Collector Summary" },
  { id: "flat_ledger", label: "Flat Ledger" },
];

export function DashboardClient({
  initialData,
}: {
  initialData: DashboardPayload;
}) {
  const [data, setData] = useState<DashboardPayload>(initialData);
  const [activeTab, setActiveTab] = usePersistedState<ReportType>(
    "dash_active_tab",
    "building_summary"
  );
  const [billPeriod, setBillPeriod] = usePersistedState("dash_period", "");
  const [buildingId, setBuildingId] = usePersistedState("dash_building", "");
  const [fromDate, setFromDate] = usePersistedState("dash_from_date", "");
  const [toDate, setToDate] = usePersistedState("dash_to_date", "");
  const [collectorName, setCollectorName] = usePersistedState("dash_collector", "");
  const [paymentMode, setPaymentMode] = usePersistedState("dash_mode", "");
  const [loading, setLoading] = useState(false);
  const [exportingPng, setExportingPng] = useState<"pending" | "collected" | null>(null);
  const [activeModeKey, setActiveModeKey] = useState<string | null>(null);

  async function handleExportDashboardPng(kind: "pending" | "collected") {
    setExportingPng(kind);
    try {
      const scopeLabel = buildingId
        ? data.buildings.find((b) => b.id === buildingId)?.name ?? "Selected Building"
        : "All Buildings";
      const slug = scopeLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      if (kind === "pending") {
        const blob = await renderBuildingPendingPngBlob({
          scopeLabel,
          generatedDateLabel: formatDateIST(todayIST()),
          rows: data.reports.outstandingDues.map((r) => ({
            buildingId: r.buildingId || r.buildingName,
            buildingName: r.buildingName,
            unitNumber: r.unitNumber,
            payerLabel: r.tenantName || r.ownerName || "Resident / Owner",
            meterReading: formatMeterReadingLabel(
              r.pastReading,
              r.currentReading,
              r.unitsConsumed
            ),
            maintenanceDuePaise: Number(r.maintenanceDuePaise ?? 0),
            electricityDuePaise: Number(r.electricityDuePaise ?? 0),
            priorDuePaise: 0,
            totalDuePaise: Number(r.totalDuePaise ?? 0),
          })),
        });
        downloadPngBlob(blob, `pending-payments-${slug}-${todayIST()}.png`);
      } else {
        const blob = await renderBuildingCollectedPngBlob({
          scopeLabel,
          generatedDateLabel: formatDateIST(todayIST()),
          rows: data.reports.dailyCollections.map((r) => ({
            buildingId: r.buildingId || r.buildingName,
            buildingName: r.buildingName,
            unitNumber: r.unitNumber,
            receiptNumber: r.receiptNumber,
            collectionDate: r.collectionDate,
            paymentMode: r.paymentMode,
            collectorName: r.collectorName,
            meterReading: r.meterReading ?? null,
            maintenancePaidPaise: Number(r.maintenancePaidPaise ?? 0),
            electricityPaidPaise: Number(r.electricityPaidPaise ?? 0),
            otherPaidPaise: 0,
            totalPaidPaise: Number(r.amountPaise ?? 0),
          })),
        });
        downloadPngBlob(blob, `collected-payments-${slug}-${todayIST()}.png`);
      }
    } finally {
      setExportingPng(null);
    }
  }

  const hasFilters = Boolean(
    billPeriod || buildingId || fromDate || toDate || collectorName.trim() || paymentMode
  );

  function clearFilters() {
    setBillPeriod("");
    setBuildingId("");
    setFromDate("");
    setToDate("");
    setCollectorName("");
    setPaymentMode("");
  }

  const buildQueryString = useCallback(() => {
    const params = new URLSearchParams();
    if (billPeriod) params.set("billPeriod", billPeriod);
    if (buildingId) params.set("buildingId", buildingId);
    if (fromDate) params.set("fromDate", fromDate);
    if (toDate) params.set("toDate", toDate);
    if (collectorName.trim()) params.set("collectorName", collectorName.trim());
    if (paymentMode) params.set("paymentMode", paymentMode);
    return params.toString();
  }, [billPeriod, buildingId, fromDate, toDate, collectorName, paymentMode]);

  const refreshData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString();
      const res = await fetch(`/api/reports${qs ? `?${qs}` : ""}`);
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  const skippedInitialFetchRef = useRef(false);

  useEffect(() => {
    const qs = buildQueryString();
    // Skip redundant duplicate fetch when Dashboard first mounts with SSR initialData and no filters
    if (!skippedInitialFetchRef.current && !qs) {
      skippedInitialFetchRef.current = true;
      return;
    }
    skippedInitialFetchRef.current = true;
    let cancelled = false;
    fetch(`/api/reports${qs ? `?${qs}` : ""}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json) setData(json);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [buildQueryString]);

  const exportUrl = `/api/reports/export?reportType=${activeTab}${
    buildQueryString() ? `&${buildQueryString()}` : ""
  }`;

  const maxMonthlyVal = Math.max(
    1,
    ...data.charts.monthlyChart.flatMap((m) => [m.billedPaise, m.collectedPaise])
  );
  const maxBuildingDue = Math.max(
    1,
    ...data.charts.buildingDuesChart.map(
      (b) => b.confirmedOutstandingPaise + b.unreconciledImportedPaise
    )
  );

  const modeTotals = data.charts.paymentModeBreakdown;
  const modeSumPaise =
    modeTotals.cashPaise +
    modeTotals.upiPaise +
    modeTotals.bankTransferPaise +
    modeTotals.chequePaise;
  const totalModePaise = Math.max(1, modeSumPaise);

  const heroPct = Math.max(0, Math.min(100, data.cards.collectionRatePct));
  const gaugeRadius = 42;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const gaugeDashOffset = gaugeCircumference * (1 - heroPct / 100);

  const modeSlices = [
    {
      key: "upi",
      label: "UPI",
      paise: modeTotals.upiPaise,
      stroke: "#10b981",
      bar: "bg-emerald-500",
      dot: "bg-emerald-500",
    },
    {
      key: "cash",
      label: "Cash",
      paise: modeTotals.cashPaise,
      stroke: "#0d9488",
      bar: "bg-teal-600",
      dot: "bg-teal-600",
    },
    {
      key: "bank_transfer",
      label: "Bank Transfer",
      paise: modeTotals.bankTransferPaise,
      stroke: "#6366f1",
      bar: "bg-indigo-500",
      dot: "bg-indigo-500",
    },
    {
      key: "cheque",
      label: "Cheque",
      paise: modeTotals.chequePaise,
      stroke: "#f59e0b",
      bar: "bg-amber-500",
      dot: "bg-amber-500",
    },
  ];
  const donutRadius = 46;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const activeModeSlice =
    modeSlices.find((s) => s.key === activeModeKey) ?? null;

  const billedSplitBase = Math.max(
    1,
    data.cards.totalCollectedPaise +
      data.cards.confirmedOutstandingPaise +
      data.cards.unreconciledImportedPaise
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Executive Overview • INR"
        title="Management Dashboard & Reports"
        description="Live billing, collections, building drill-downs, overdue watchlist, and 8-sheet Excel export."
        actions={
          <>
            <Link
              href="/collect?tab=pending"
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 transition-colors"
            >
              <Users className="w-3.5 h-3.5" />
              Who Needs to Pay
            </Link>
            <button
              type="button"
              onClick={refreshData}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-xs transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              disabled={exportingPng !== null}
              onClick={() => handleExportDashboardPng("pending")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingPng === "pending" ? "Rendering..." : "Pending PNG"}
            </button>
            <button
              type="button"
              disabled={exportingPng !== null}
              onClick={() => handleExportDashboardPng("collected")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingPng === "collected" ? "Rendering..." : "Collected PNG"}
            </button>
            <a
              href={exportUrl}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Export Full Report .xlsx
            </a>
          </>
        }
      />

      {/* Quick Building Filter Strip */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          onClick={() => setBuildingId("")}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
            buildingId === ""
              ? "bg-slate-900 text-white shadow-xs"
              : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
          }`}
        >
          All Buildings ({data.buildings.length})
        </button>
        {data.buildings.map((b) => {
          const active = buildingId === b.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => setBuildingId(active ? "" : b.id)}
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

      {/* Hero Executive Cashflow Progress Banner */}
      <div className="relative overflow-hidden rounded-3xl border border-slate-800/80 bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 p-5 sm:p-6 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-teal-500/15 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-5">
            <div className="relative h-24 w-24 shrink-0">
              <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                <circle
                  cx="50"
                  cy="50"
                  r={gaugeRadius}
                  fill="none"
                  stroke="rgba(148, 163, 184, 0.2)"
                  strokeWidth="9"
                />
                <circle
                  cx="50"
                  cy="50"
                  r={gaugeRadius}
                  fill="none"
                  stroke="#14b8a6"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={gaugeCircumference}
                  strokeDashoffset={gaugeDashOffset}
                  className="transition-all duration-700"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-display text-lg font-extrabold tabular-nums text-white">
                  {heroPct}%
                </span>
                <span className="text-[9px] font-semibold uppercase tracking-wider text-teal-300">
                  Collected
                </span>
              </div>
            </div>

            <div className="space-y-2 min-w-0">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/15 border border-teal-400/25 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-teal-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {buildingId
                  ? data.buildings.find((b) => b.id === buildingId)?.name ?? "Selected Building"
                  : "All 5 Buildings Portfolio"}
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white tabular-nums">
                {formatINR(data.cards.totalCollectedPaise)}{" "}
                <span className="text-sm font-medium text-slate-400">
                  of {formatINR(data.cards.totalBilledPaise)} billed
                </span>
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Collected: {formatINR(data.cards.totalCollectedPaise)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-teal-400" />
                  Confirmed Due: {formatINR(data.cards.confirmedOutstandingPaise)}
                </span>
                {data.cards.unreconciledImportedPaise > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-amber-400" />
                    Awaiting Proof: {formatINR(data.cards.unreconciledImportedPaise)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 lg:min-w-[260px]">
            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px] font-medium text-slate-300">
                <span>Collection Split</span>
                <span className="tabular-nums text-teal-300">{heroPct}% realized</span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="bg-emerald-400 transition-all duration-500"
                  style={{
                    width: `${(data.cards.totalCollectedPaise / billedSplitBase) * 100}%`,
                  }}
                />
                <div
                  className="bg-teal-500 transition-all duration-500"
                  style={{
                    width: `${(data.cards.confirmedOutstandingPaise / billedSplitBase) * 100}%`,
                  }}
                />
                <div
                  className="bg-amber-400 transition-all duration-500"
                  style={{
                    width: `${(data.cards.unreconciledImportedPaise / billedSplitBase) * 100}%`,
                  }}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Link
                href="/collect"
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 hover:bg-teal-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors"
              >
                <IndianRupee className="w-3.5 h-3.5" />
                Record Collection
              </Link>
              <Link
                href="/bill"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
              >
                Generate Bill →
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Structured Filter Toolbar */}
      <SectionCard
        title="Report Filters"
        subtitle="Slice metrics, charts, and exported sheets across any building, month, or payment mode"
        action={
          hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              <FilterX className="w-3.5 h-3.5" />
              Reset Filters
            </button>
          ) : null
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Building
            </label>
            <select
              value={buildingId}
              onChange={(e) => setBuildingId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="">All Buildings</option>
              {data.buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Bill Period
            </label>
            <input
              type="month"
              value={billPeriod}
              onChange={(e) => setBillPeriod(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Pay Date From
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Pay Date To
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Payment Mode
            </label>
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="">All Modes</option>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Collector
            </label>
            <input
              type="text"
              value={collectorName}
              onChange={(e) => setCollectorName(e.target.value)}
              placeholder="Filter collector..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>
      </SectionCard>

      {/* 6 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <StatCard
          label="Total Billed"
          value={formatINR(data.cards.totalBilledPaise)}
          hint={`Maint: ${formatINR(data.cards.billedMaintenancePaise)} • Elec: ${formatINR(
            data.cards.billedElectricityPaise
          )}`}
          icon={<FileSpreadsheet className="w-4 h-4" />}
          tone="slate"
        />

        <StatCard
          label={`Total Collected (${data.cards.collectionRatePct}%)`}
          value={formatINR(data.cards.totalCollectedPaise)}
          hint={`Maint: ${formatINR(data.cards.collectedMaintenancePaise)} • Elec: ${formatINR(
            data.cards.collectedElectricityPaise
          )}`}
          icon={<TrendingUp className="w-4 h-4" />}
          tone="emerald"
          progressPct={data.cards.collectionRatePct}
        />

        <StatCard
          label="Confirmed Outstanding"
          value={formatINR(data.cards.confirmedOutstandingPaise)}
          hint={`Maint: ${formatINR(data.cards.confirmedMaintDuePaise)} • Elec: ${formatINR(
            data.cards.confirmedElecDuePaise
          )}`}
          icon={<IndianRupee className="w-4 h-4" />}
          tone="teal"
          progressPct={
            data.cards.totalBilledPaise > 0
              ? Math.round(
                  (data.cards.confirmedOutstandingPaise / data.cards.totalBilledPaise) * 100
                )
              : 0
          }
        />

        <StatCard
          label="Imported Awaiting Reconciliation"
          value={formatINR(data.cards.unreconciledImportedPaise)}
          hint="Pending payment proof in Excel imports"
          icon={<AlertTriangle className="w-4 h-4" />}
          tone="amber"
        />

        <StatCard
          label="Overdue Past Due Date"
          value={formatINR(data.cards.overduePaise)}
          hint={`${data.cards.overdueBillsCount} unpaid bills past due date (IST)`}
          icon={<Clock className="w-4 h-4" />}
          tone="rose"
        />

        <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="absolute inset-x-0 top-0 h-1 bg-indigo-600" />
          <div className="flex items-start justify-between gap-3 pt-1">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Portfolio &amp; Review Health
              </p>
              <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                {data.cards.unitsCount} Units
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {data.cards.vacantUnitsCount} vacant •{" "}
                <Link
                  href="/import"
                  className="text-amber-700 font-semibold hover:underline"
                >
                  {data.cards.reviewBillsCount} review items
                </Link>
              </p>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              {data.cards.reviewBillsCount > 0 ? (
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Charts + Payment Mode Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <SectionCard
          title="Monthly Billed vs Collected"
          subtitle="Billed (teal) compared with receipts (emerald)"
        >
          {data.charts.monthlyChart.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No billing periods yet.
            </p>
          ) : (
            <div className="space-y-3.5">
              <div className="flex items-center gap-4 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-teal-600" /> Billed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" /> Collected
                </span>
              </div>
              {data.charts.monthlyChart.map((m) => {
                const mRate =
                  m.billedPaise > 0
                    ? Math.round((m.collectedPaise / m.billedPaise) * 100)
                    : 0;
                return (
                  <div key={m.month} className="space-y-1.5">
                    <div className="flex justify-between items-center text-xs font-medium gap-2">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                        {formatPeriodLabel(m.month)}
                        <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          {mRate}%
                        </span>
                      </span>
                      <span className="text-slate-600 tabular-nums">
                        {formatINR(m.billedPaise)} / {formatINR(m.collectedPaise)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-teal-600 rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.max(2, (m.billedPaise / maxMonthlyVal) * 100)}%`,
                          }}
                        />
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.max(2, (m.collectedPaise / maxMonthlyVal) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Building Dues & Collection %"
          subtitle="Click any building to filter dashboard"
          action={
            buildingId ? (
              <button
                type="button"
                onClick={() => setBuildingId("")}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Clear
              </button>
            ) : null
          }
        >
          <div className="space-y-2">
            {data.charts.buildingDuesChart.map((b) => {
              const total =
                b.confirmedOutstandingPaise + b.unreconciledImportedPaise;
              const selected = buildingId === b.buildingId;
              return (
                <button
                  key={b.buildingId}
                  type="button"
                  onClick={() => setBuildingId(selected ? "" : b.buildingId)}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all ${
                    selected
                      ? "bg-teal-50/70 border-teal-300 shadow-xs"
                      : "border-transparent hover:bg-slate-50 hover:border-slate-200"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-semibold mb-1.5">
                    <span className="flex items-center gap-1.5 text-slate-800">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      {b.buildingName}
                      <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                        {b.collectionRatePct}%
                      </span>
                    </span>
                    <span className="text-slate-800 tabular-nums">
                      {formatINR(total)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden flex">
                    <div
                      className="h-full bg-teal-600"
                      style={{
                        width: `${(b.confirmedOutstandingPaise / maxBuildingDue) * 100}%`,
                      }}
                    />
                    <div
                      className="h-full bg-amber-400"
                      style={{
                        width: `${(b.unreconciledImportedPaise / maxBuildingDue) * 100}%`,
                      }}
                    />
                    {total === 0 && <div className="h-full w-1.5 bg-emerald-500" />}
                  </div>
                </button>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard
          title="Payment Mode Mix"
          subtitle="Interactive split across collection channels"
          action={<Wallet className="w-4 h-4 text-teal-600" />}
        >
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-center py-1">
              <div className="relative h-36 w-36">
                <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
                  <circle
                    cx="60"
                    cy="60"
                    r={donutRadius}
                    fill="none"
                    stroke="#f1f5f9"
                    strokeWidth="14"
                  />
                  {(() => {
                    let cumulative = 0;
                    return modeSlices.map((slice) => {
                      if (slice.paise <= 0 || modeSumPaise <= 0) return null;
                      const fraction = slice.paise / modeSumPaise;
                      const dash = fraction * donutCircumference;
                      const offset = -cumulative;
                      cumulative += dash;
                      const isDimmed =
                        activeModeKey !== null && activeModeKey !== slice.key;
                      return (
                        <circle
                          key={slice.key}
                          cx="60"
                          cy="60"
                          r={donutRadius}
                          fill="none"
                          stroke={slice.stroke}
                          strokeWidth={activeModeKey === slice.key ? 16 : 14}
                          strokeDasharray={`${dash} ${donutCircumference}`}
                          strokeDashoffset={offset}
                          strokeLinecap="butt"
                          opacity={isDimmed ? 0.35 : 1}
                          className="cursor-pointer transition-all duration-200"
                          onMouseEnter={() => setActiveModeKey(slice.key)}
                          onMouseLeave={() => setActiveModeKey(null)}
                          onClick={() =>
                            setActiveModeKey((prev) =>
                              prev === slice.key ? null : slice.key
                            )
                          }
                        />
                      );
                    });
                  })()}
                </svg>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {activeModeSlice ? activeModeSlice.label : "All Modes"}
                  </span>
                  <span className="font-display text-xs font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {formatINR(
                      activeModeSlice ? activeModeSlice.paise : modeSumPaise
                    )}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              {modeSlices.map((m) => {
                const pct =
                  modeSumPaise > 0
                    ? Math.round((m.paise / totalModePaise) * 100)
                    : 0;
                const active = activeModeKey === m.key;
                return (
                  <button
                    key={m.key}
                    type="button"
                    onMouseEnter={() => setActiveModeKey(m.key)}
                    onMouseLeave={() => setActiveModeKey(null)}
                    onClick={() =>
                      setActiveModeKey((prev) => (prev === m.key ? null : m.key))
                    }
                    className={`w-full text-left rounded-xl p-2 transition-colors ${
                      active ? "bg-slate-100/90" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex justify-between font-medium mb-1">
                      <span className="flex items-center gap-2 text-slate-700">
                        <span className={`h-2.5 w-2.5 rounded-full ${m.dot}`} />
                        {m.label}
                      </span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatINR(m.paise)}{" "}
                        <span className="text-slate-400 font-normal">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${m.bar} transition-all duration-500`}
                        style={{
                          width: `${
                            modeSumPaise > 0
                              ? Math.max(2, (m.paise / totalModePaise) * 100)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </SectionCard>
      </div>

      {/* Top Overdue / Highest Unpaid Watchlist */}
      {data.topOverdueUnits.length > 0 && (
        <SectionCard
          title="Top Unpaid & Overdue Watchlist"
          subtitle="Highest-priority tenant and owner balances"
          noPadding
          action={
            <Link
              href="/collect?tab=pending"
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
            >
              View All Need to Pay <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Building • Unit</th>
                  <th className="px-4 py-3">Tenant / Owner</th>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3 text-right">Maint Due</th>
                  <th className="px-4 py-3 text-right">Elec Due</th>
                  <th className="px-4 py-3 text-right">Total Due</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.topOverdueUnits.map((u) => (
                  <tr key={u.billId} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      <Link href={`/units/${u.unitId}`} className="hover:text-teal-700">
                        {u.buildingName} • {u.unitNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {u.tenantName || u.ownerName || "Unassigned"}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">{u.billNumber}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-700">
                          {u.dueDate ? formatDateIST(u.dueDate) : "—"}
                        </span>
                        {u.isOverdue && <StatusBadge label="Overdue" tone="rose" dot />}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatINR(u.maintenanceDuePaise)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatINR(u.electricityDuePaise)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900">
                      {formatINR(u.totalDuePaise)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-3">
                        <Link
                          href={`/bills/${u.billId}`}
                          className="text-slate-600 font-semibold hover:text-slate-900"
                        >
                          Bill
                        </Link>
                        <Link
                          href={`/collect?buildingId=${u.buildingId}&unitId=${u.unitId}`}
                          className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-700 font-semibold hover:bg-emerald-100"
                        >
                          Collect
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* 6 Report Tabs & Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {REPORT_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  activeTab === t.id
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {activeTab === "building_summary" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Building</th>
                  <th className="px-4 py-3 text-right">Bills</th>
                  <th className="px-4 py-3 text-right">Maint Billed</th>
                  <th className="px-4 py-3 text-right">Elec Billed</th>
                  <th className="px-4 py-3 text-right">Maint Coll.</th>
                  <th className="px-4 py-3 text-right">Elec Coll.</th>
                  <th className="px-4 py-3 text-right">Rate</th>
                  <th className="px-4 py-3 text-right">Confirmed Due</th>
                  <th className="px-4 py-3 text-right">Unreconciled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.buildingSummary.map((r) => (
                  <tr key={r.buildingId} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-semibold text-slate-900">{r.buildingName}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-600">{r.billsCount}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.maintenanceBilledPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.electricityBilledPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-700 font-medium">{formatINR(r.maintenanceCollectedPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-700 font-medium">{formatINR(r.electricityCollectedPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold">{r.collectionRatePct}%</td>
                    <td className="px-4 py-3 text-right tabular-nums font-bold text-slate-900">{formatINR(r.confirmedOutstandingPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-amber-700">{formatINR(r.unreconciledImportedPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === "outstanding_dues" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Building</th>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3">Tenant / Owner</th>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3">Period</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3 text-right">Maint Due</th>
                  <th className="px-4 py-3 text-right">Elec Due</th>
                  <th className="px-4 py-3 text-right">Total Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.outstandingDues.map((r) => (
                  <tr key={r.billId} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 text-slate-700">{r.buildingName}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{r.unitNumber}</td>
                    <td className="px-4 py-3 text-slate-600">{r.tenantName || r.ownerName || "—"}</td>
                    <td className="px-4 py-3">
                      <Link href={`/bills/${r.billId}`} className="text-teal-700 font-semibold hover:underline font-mono">
                        {r.billNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-3">{formatPeriodLabel(r.billingPeriod)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        label={r.verificationStatus}
                        tone={r.verificationStatus === "confirmed" ? "emerald" : "amber"}
                      />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.maintenanceDuePaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.electricityDuePaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-bold text-slate-900">{formatINR(r.totalDuePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === "bills_register" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3">Building • Unit</th>
                  <th className="px-4 py-3">Period</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Maint</th>
                  <th className="px-4 py-3 text-right">Elec</th>
                  <th className="px-4 py-3 text-right">Billed</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Remaining</th>
                  <th className="px-4 py-3 text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.billsRegister.map((r) => (
                  <tr key={r.billId} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">{r.billNumber}</td>
                    <td className="px-4 py-3">{r.buildingName} • {r.unitNumber}</td>
                    <td className="px-4 py-3">{formatPeriodLabel(r.billingPeriod)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        label={r.status.replace(/_/g, " ")}
                        tone={
                          r.status === "paid"
                            ? "emerald"
                            : r.status === "voided"
                              ? "slate"
                              : r.status === "partially_paid"
                                ? "amber"
                                : "teal"
                        }
                      />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.maintenanceAmountPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.electricityAmountPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold">{formatINR(r.totalCurrentPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-700">{formatINR(r.paidPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-bold">{formatINR(r.remainingPaise)}</td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/bills/${r.billId}`}
                        className="text-teal-700 font-semibold hover:underline"
                      >
                        Manage →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === "daily_collections" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Receipt #</th>
                  <th className="px-4 py-3">Building • Unit</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Collector</th>
                  <th className="px-4 py-3 text-right">Maint Paid</th>
                  <th className="px-4 py-3 text-right">Elec Paid</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.dailyCollections.map((r) => (
                  <tr key={r.collectionId} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">{formatDateIST(r.collectionDate)}</td>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">{r.receiptNumber}</td>
                    <td className="px-4 py-3">{r.buildingName} • {r.unitNumber}</td>
                    <td className="px-4 py-3 uppercase text-slate-600">{r.paymentMode}</td>
                    <td className="px-4 py-3">{r.collectorName}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.maintenancePaidPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.electricityPaidPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-bold text-slate-900">{formatINR(r.amountPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === "collector_summary" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Collector</th>
                  <th className="px-4 py-3 text-right">Receipts</th>
                  <th className="px-4 py-3 text-right">Cash</th>
                  <th className="px-4 py-3 text-right">UPI</th>
                  <th className="px-4 py-3 text-right">Bank</th>
                  <th className="px-4 py-3 text-right">Cheque</th>
                  <th className="px-4 py-3 text-right">Maint</th>
                  <th className="px-4 py-3 text-right">Elec</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.collectorSummary.map((r) => (
                  <tr key={r.collectorName} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-semibold text-slate-900">{r.collectorName}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.receiptCount}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.cashPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.upiPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.bankTransferPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.chequePaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.maintenancePaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.electricityPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-bold text-slate-900">{formatINR(r.totalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === "flat_ledger" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Building • Unit</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Ref</th>
                  <th className="px-4 py-3 text-right">Maint</th>
                  <th className="px-4 py-3 text-right">Elec</th>
                  <th className="px-4 py-3 text-right">Debit</th>
                  <th className="px-4 py-3 text-right">Credit</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.flatLedger.map((r, i) => (
                  <tr key={`${r.reference}-${i}`} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">{formatDateIST(r.sortDate)}</td>
                    <td className="px-4 py-3 font-medium">{r.buildingName} • {r.unitNumber}</td>
                    <td className="px-4 py-3">{r.entryType}</td>
                    <td className="px-4 py-3 font-mono text-slate-700">{r.reference}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.maintenancePaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.electricityPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.debitPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-700 font-medium">{formatINR(r.creditPaise)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-bold text-slate-900">{formatINR(r.runningBalancePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
