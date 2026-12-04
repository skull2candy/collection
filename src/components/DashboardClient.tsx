"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, Filter, RefreshCw } from "lucide-react";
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
  };
  charts: {
    monthlyChart: Array<{
      month: string;
      billedPaise: number;
      collectedPaise: number;
    }>;
    buildingDuesChart: Array<{
      buildingId: string;
      buildingName: string;
      confirmedOutstandingPaise: number;
      unreconciledImportedPaise: number;
    }>;
  };
  reports: {
    buildingSummary: Array<{
      buildingId: string;
      buildingName: string;
      billsCount: number;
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
  };
}

const REPORT_TABS: Array<{ id: ReportType; label: string }> = [
  { id: "building_summary", label: "Building Summary" },
  { id: "outstanding_dues", label: "Outstanding Dues" },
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

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-sky-600" />
              Management Dashboard & Reports
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              INR ledger totals with Maintenance & Electricity breakout (Asia/Kolkata).
            </p>
          </div>
          <div className="flex gap-2">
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
              Export .xlsx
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

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Total Collected
          </p>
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
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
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
                      Billed {formatINR(m.billedPaise)} / Collected{" "}
                      {formatINR(m.collectedPaise)}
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
              Building-wise Dues (Click bar to drill down)
            </h2>
            {buildingId && (
              <button
                type="button"
                onClick={() => setBuildingId("")}
                className="text-xs font-semibold text-sky-700 hover:underline"
              >
                Clear Drill-down
              </button>
            )}
          </div>
          <div className="space-y-3">
            {data.charts.buildingDuesChart.map((b) => {
              const total =
                b.confirmedOutstandingPaise + b.unreconciledImportedPaise;
              const selected = buildingId === b.buildingId;
              return (
                <button
                  key={b.buildingId}
                  type="button"
                  onClick={() =>
                    setBuildingId(selected ? "" : b.buildingId)
                  }
                  className={`w-full text-left p-2 rounded-xl transition ${
                    selected ? "bg-sky-50 ring-1 ring-sky-300" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-slate-800">{b.buildingName}</span>
                    <span className="text-slate-700">
                      Confirmed {formatINR(b.confirmedOutstandingPaise)} • Unreconciled{" "}
                      {formatINR(b.unreconciledImportedPaise)}
                    </span>
                  </div>
                  <div className="h-3 rounded-full bg-slate-100 overflow-hidden flex">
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
      </div>

      {/* 5 Reports Tabs & Table */}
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
                    <td className="px-3 py-2.5">{r.billNumber}</td>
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
