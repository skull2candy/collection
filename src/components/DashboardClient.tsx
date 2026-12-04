"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Filter,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { formatDateIST, formatPeriodLabel } from "@/lib/dates";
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
  const [activeTab, setActiveTab] = useState<ReportType>("building_summary");
  const [billPeriod, setBillPeriod] = useState("");
  const [buildingId, setBuildingId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [collectorName, setCollectorName] = useState("");
  const [paymentMode, setPaymentMode] = useState("");
  const [loading, setLoading] = useState(false);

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

  useEffect(() => {
    let cancelled = false;
    const qs = buildQueryString();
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
  const totalModePaise = Math.max(
    1,
    modeTotals.cashPaise +
      modeTotals.upiPaise +
      modeTotals.bankTransferPaise +
      modeTotals.chequePaise
  );

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-sky-600" />
              In-Depth Management Dashboard & Reports
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Live INR collection performance, building drill-down, overdue watchlist, and typed Excel exports.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/collect?tab=pending"
              className="px-3 py-2 rounded-xl border border-sky-300 bg-sky-50 text-sky-800 text-xs font-bold hover:bg-sky-100"
            >
              Who Needs to Pay
            </Link>
            <button
              type="button"
              onClick={refreshData}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <a
              href={exportUrl}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Export In-Depth .xlsx (8 Sheets)
            </a>
          </div>
        </div>

        {/* Filters bar */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              <Filter className="w-3 h-3 inline mr-1" />
              Building
            </label>
            <select
              value={buildingId}
              onChange={(e) => setBuildingId(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium"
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
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Bill Period
            </label>
            <input
              type="month"
              value={billPeriod}
              onChange={(e) => setBillPeriod(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Pay Date From
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Pay Date To
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Payment Mode
            </label>
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium"
            >
              <option value="">All Modes</option>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Collector
            </label>
            <input
              type="text"
              value={collectorName}
              onChange={(e) => setCollectorName(e.target.value)}
              placeholder="Filter collector..."
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
            />
          </div>
        </div>
      </div>

      {/* 6 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Total Billed
          </p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">
            {formatINR(data.cards.totalBilledPaise)}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            Maint: {formatINR(data.cards.billedMaintenancePaise)} • Elec:{" "}
            {formatINR(data.cards.billedElectricityPaise)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
              Total Collected
            </p>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
              {data.cards.collectionRatePct}% Rate
            </span>
          </div>
          <p className="text-2xl font-extrabold text-emerald-800 mt-1">
            {formatINR(data.cards.totalCollectedPaise)}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            Maint: {formatINR(data.cards.collectedMaintenancePaise)} • Elec:{" "}
            {formatINR(data.cards.collectedElectricityPaise)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-sky-200 p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">
            Confirmed Outstanding
          </p>
          <p className="text-2xl font-extrabold text-sky-900 mt-1">
            {formatINR(data.cards.confirmedOutstandingPaise)}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            Maint: {formatINR(data.cards.confirmedMaintDuePaise)} • Elec:{" "}
            {formatINR(data.cards.confirmedElecDuePaise)}
          </p>
        </div>

        <div className="bg-amber-50/70 rounded-2xl border border-amber-200 p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
            Imported Awaiting Reconciliation
          </p>
          <p className="text-2xl font-extrabold text-amber-900 mt-1">
            {formatINR(data.cards.unreconciledImportedPaise)}
          </p>
          <p className="text-xs text-amber-800 mt-1.5">
            Missing receipt evidence in Excel workbooks
          </p>
        </div>

        <div className="bg-rose-50/60 rounded-2xl border border-rose-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-rose-800">
              Overdue Past Due Date
            </p>
            <Clock className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-extrabold text-rose-900 mt-1">
            {formatINR(data.cards.overduePaise)}
          </p>
          <p className="text-xs text-rose-800 mt-1.5">
            {data.cards.overdueBillsCount} unpaid bills past due date (IST)
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Portfolio & Review Health
            </p>
            {data.cards.reviewBillsCount > 0 ? (
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            )}
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">
            {data.cards.unitsCount} Units
          </p>
          <p className="text-xs text-slate-600 mt-1.5">
            {data.cards.vacantUnitsCount} vacant •{" "}
            <Link href="/import" className="text-amber-700 font-semibold hover:underline">
              {data.cards.reviewBillsCount} bills need review
            </Link>
          </p>
        </div>
      </div>

      {/* Charts + Payment Mode Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-bold text-slate-900">
            Monthly Billed vs Collected
          </h2>
          {data.charts.monthlyChart.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No billing periods yet.</p>
          ) : (
            <div className="space-y-3">
              {data.charts.monthlyChart.map((m) => (
                <div key={m.month} className="space-y-1">
                  <div className="flex justify-between text-xs font-medium">
                    <span>{formatPeriodLabel(m.month)}</span>
                    <span className="text-slate-600">
                      {formatINR(m.billedPaise)} / {formatINR(m.collectedPaise)}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-sky-600 rounded-full"
                        style={{
                          width: `${Math.max(2, (m.billedPaise / maxMonthlyVal) * 100)}%`,
                        }}
                      />
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 rounded-full"
                        style={{
                          width: `${Math.max(2, (m.collectedPaise / maxMonthlyVal) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Building Dues & Collection % (Click to drill down)
            </h2>
            {buildingId && (
              <button
                type="button"
                onClick={() => setBuildingId("")}
                className="text-xs font-semibold text-sky-700 hover:underline"
              >
                Clear
              </button>
            )}
          </div>
          <div className="space-y-2.5">
            {data.charts.buildingDuesChart.map((b) => {
              const total =
                b.confirmedOutstandingPaise + b.unreconciledImportedPaise;
              const selected = buildingId === b.buildingId;
              return (
                <button
                  key={b.buildingId}
                  type="button"
                  onClick={() => setBuildingId(selected ? "" : b.buildingId)}
                  className={`w-full text-left p-2 rounded-xl transition ${
                    selected ? "bg-sky-50 ring-1 ring-sky-300" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-slate-800">
                      {b.buildingName}{" "}
                      <span className="text-[10px] text-emerald-700">
                        ({b.collectionRatePct}%)
                      </span>
                    </span>
                    <span className="text-slate-700">
                      {formatINR(b.confirmedOutstandingPaise + b.unreconciledImportedPaise)}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden flex">
                    <div
                      className="h-full bg-sky-600"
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
                    {total === 0 && <div className="h-full w-1 bg-emerald-500" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Wallet className="w-4 h-4 text-emerald-600" />
            Payment Mode Mix
          </h2>
          <div className="space-y-2.5 text-xs">
            {[
              { label: "UPI", paise: modeTotals.upiPaise, color: "bg-emerald-600" },
              { label: "Cash", paise: modeTotals.cashPaise, color: "bg-sky-600" },
              { label: "Bank Transfer", paise: modeTotals.bankTransferPaise, color: "bg-indigo-600" },
              { label: "Cheque", paise: modeTotals.chequePaise, color: "bg-amber-500" },
            ].map((m) => (
              <div key={m.label} className="space-y-1">
                <div className="flex justify-between font-medium">
                  <span>{m.label}</span>
                  <span>
                    {formatINR(m.paise)} (
                    {data.cards.totalCollectedPaise > 0
                      ? Math.round((m.paise / totalModePaise) * 100)
                      : 0}
                    %)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${m.color}`}
                    style={{
                      width: `${
                        data.cards.totalCollectedPaise > 0
                          ? Math.max(2, (m.paise / totalModePaise) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Top Overdue / Highest Unpaid Watchlist */}
      {data.topOverdueUnits.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Top Unpaid & Overdue Watchlist (Tenants & Owners)
            </h2>
            <Link
              href="/collect?tab=pending"
              className="text-xs font-semibold text-sky-700 hover:underline"
            >
              View All Need to Pay →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2">Building • Unit</th>
                  <th className="px-3 py-2">Tenant / Owner</th>
                  <th className="px-3 py-2">Bill #</th>
                  <th className="px-3 py-2">Due Date</th>
                  <th className="px-3 py-2 text-right">Maint Due</th>
                  <th className="px-3 py-2 text-right">Elec Due</th>
                  <th className="px-3 py-2 text-right">Total Due</th>
                  <th className="px-3 py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.topOverdueUnits.map((u) => (
                  <tr key={u.billId} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-bold">
                      <Link href={`/units/${u.unitId}`} className="hover:text-sky-700">
                        {u.buildingName} • {u.unitNumber}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {u.tenantName || u.ownerName || "Unassigned"}
                    </td>
                    <td className="px-3 py-2 font-mono">{u.billNumber}</td>
                    <td className="px-3 py-2">
                      {u.dueDate ? formatDateIST(u.dueDate) : "—"}
                      {u.isOverdue && (
                        <span className="ml-1 text-[10px] font-bold text-rose-700">
                          OVERDUE
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">{formatINR(u.maintenanceDuePaise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(u.electricityDuePaise)}</td>
                    <td className="px-3 py-2 text-right font-bold">{formatINR(u.totalDuePaise)}</td>
                    <td className="px-3 py-2 flex gap-2">
                      <Link
                        href={`/bills/${u.billId}`}
                        className="text-sky-700 font-semibold hover:underline"
                      >
                        Bill
                      </Link>
                      <Link
                        href={`/collect?buildingId=${u.buildingId}&unitId=${u.unitId}`}
                        className="text-emerald-700 font-semibold hover:underline"
                      >
                        Collect
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6 Report Tabs & Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap gap-2 bg-slate-50">
          {REPORT_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === t.id
                  ? "bg-slate-900 text-white"
                  : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          {activeTab === "building_summary" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2.5">Building</th>
                  <th className="px-3 py-2.5 text-right">Bills</th>
                  <th className="px-3 py-2.5 text-right">Maint Billed</th>
                  <th className="px-3 py-2.5 text-right">Elec Billed</th>
                  <th className="px-3 py-2.5 text-right">Maint Coll.</th>
                  <th className="px-3 py-2.5 text-right">Elec Coll.</th>
                  <th className="px-3 py-2.5 text-right">Rate</th>
                  <th className="px-3 py-2.5 text-right">Confirmed Due</th>
                  <th className="px-3 py-2.5 text-right">Unreconciled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.buildingSummary.map((r) => (
                  <tr key={r.buildingId} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-bold">{r.buildingName}</td>
                    <td className="px-3 py-2.5 text-right">{r.billsCount}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.maintenanceBilledPaise)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.electricityBilledPaise)}</td>
                    <td className="px-3 py-2.5 text-right text-emerald-700">{formatINR(r.maintenanceCollectedPaise)}</td>
                    <td className="px-3 py-2.5 text-right text-emerald-700">{formatINR(r.electricityCollectedPaise)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold">{r.collectionRatePct}%</td>
                    <td className="px-3 py-2.5 text-right font-bold">{formatINR(r.confirmedOutstandingPaise)}</td>
                    <td className="px-3 py-2.5 text-right text-amber-800">{formatINR(r.unreconciledImportedPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === "outstanding_dues" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2.5">Building</th>
                  <th className="px-3 py-2.5">Unit</th>
                  <th className="px-3 py-2.5">Tenant / Owner</th>
                  <th className="px-3 py-2.5">Bill #</th>
                  <th className="px-3 py-2.5">Period</th>
                  <th className="px-3 py-2.5">Verification</th>
                  <th className="px-3 py-2.5 text-right">Maint Due</th>
                  <th className="px-3 py-2.5 text-right">Elec Due</th>
                  <th className="px-3 py-2.5 text-right">Total Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.outstandingDues.map((r) => (
                  <tr key={r.billId} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5">{r.buildingName}</td>
                    <td className="px-3 py-2.5 font-bold">{r.unitNumber}</td>
                    <td className="px-3 py-2.5 text-slate-600">{r.tenantName || r.ownerName || "—"}</td>
                    <td className="px-3 py-2.5">
                      <Link href={`/bills/${r.billId}`} className="text-sky-700 hover:underline font-mono">
                        {r.billNumber}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">{formatPeriodLabel(r.billingPeriod)}</td>
                    <td className="px-3 py-2.5 uppercase">{r.verificationStatus}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.maintenanceDuePaise)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.electricityDuePaise)}</td>
                    <td className="px-3 py-2.5 text-right font-bold">{formatINR(r.totalDuePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === "bills_register" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2.5">Bill #</th>
                  <th className="px-3 py-2.5">Building • Unit</th>
                  <th className="px-3 py-2.5">Period</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Maint</th>
                  <th className="px-3 py-2.5 text-right">Elec</th>
                  <th className="px-3 py-2.5 text-right">Billed</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-3 py-2.5 text-right">Remaining</th>
                  <th className="px-3 py-2.5">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.billsRegister.map((r) => (
                  <tr key={r.billId} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono font-bold">{r.billNumber}</td>
                    <td className="px-3 py-2.5">{r.buildingName} • {r.unitNumber}</td>
                    <td className="px-3 py-2.5">{formatPeriodLabel(r.billingPeriod)}</td>
                    <td className="px-3 py-2.5 uppercase">{r.status.replace(/_/g, " ")}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.maintenanceAmountPaise)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.electricityAmountPaise)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold">{formatINR(r.totalCurrentPaise)}</td>
                    <td className="px-3 py-2.5 text-right text-emerald-700">{formatINR(r.paidPaise)}</td>
                    <td className="px-3 py-2.5 text-right font-bold">{formatINR(r.remainingPaise)}</td>
                    <td className="px-3 py-2.5">
                      <Link
                        href={`/bills/${r.billId}`}
                        className="text-sky-700 font-semibold hover:underline"
                      >
                        Open / Reverse / Delete
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === "daily_collections" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Receipt #</th>
                  <th className="px-3 py-2.5">Building • Unit</th>
                  <th className="px-3 py-2.5">Mode</th>
                  <th className="px-3 py-2.5">Collector</th>
                  <th className="px-3 py-2.5 text-right">Maint Paid</th>
                  <th className="px-3 py-2.5 text-right">Elec Paid</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.dailyCollections.map((r) => (
                  <tr key={r.collectionId} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5">{formatDateIST(r.collectionDate)}</td>
                    <td className="px-3 py-2.5 font-bold">{r.receiptNumber}</td>
                    <td className="px-3 py-2.5">{r.buildingName} • {r.unitNumber}</td>
                    <td className="px-3 py-2.5 uppercase">{r.paymentMode}</td>
                    <td className="px-3 py-2.5">{r.collectorName}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.maintenancePaidPaise)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.electricityPaidPaise)}</td>
                    <td className="px-3 py-2.5 text-right font-bold">{formatINR(r.amountPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === "collector_summary" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2.5">Collector</th>
                  <th className="px-3 py-2.5 text-right">Receipts</th>
                  <th className="px-3 py-2.5 text-right">Cash</th>
                  <th className="px-3 py-2.5 text-right">UPI</th>
                  <th className="px-3 py-2.5 text-right">Bank</th>
                  <th className="px-3 py-2.5 text-right">Cheque</th>
                  <th className="px-3 py-2.5 text-right">Maint</th>
                  <th className="px-3 py-2.5 text-right">Elec</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.collectorSummary.map((r) => (
                  <tr key={r.collectorName} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-bold">{r.collectorName}</td>
                    <td className="px-3 py-2.5 text-right">{r.receiptCount}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.cashPaise)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.upiPaise)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.bankTransferPaise)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.chequePaise)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.maintenancePaise)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.electricityPaise)}</td>
                    <td className="px-3 py-2.5 text-right font-bold">{formatINR(r.totalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === "flat_ledger" && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Building • Unit</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Ref</th>
                  <th className="px-3 py-2.5 text-right">Maint</th>
                  <th className="px-3 py-2.5 text-right">Elec</th>
                  <th className="px-3 py-2.5 text-right">Debit</th>
                  <th className="px-3 py-2.5 text-right">Credit</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.flatLedger.map((r, i) => (
                  <tr key={`${r.reference}-${i}`} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5">{formatDateIST(r.sortDate)}</td>
                    <td className="px-3 py-2.5">{r.buildingName} • {r.unitNumber}</td>
                    <td className="px-3 py-2.5">{r.entryType}</td>
                    <td className="px-3 py-2.5 font-mono">{r.reference}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.maintenancePaise)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.electricityPaise)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(r.debitPaise)}</td>
                    <td className="px-3 py-2.5 text-right text-emerald-700">{formatINR(r.creditPaise)}</td>
                    <td className="px-3 py-2.5 text-right font-bold">{formatINR(r.runningBalancePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
