"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Database,
  Download,
  Eye,
  HardDrive,
  Image as ImageIcon,
  Info,
  Layers,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  PageHeader,
  SectionCard,
  StatCard,
  StatusBadge,
} from "@/components/ui";
import { useToast } from "@/components/ToastProvider";
import type { PaymentScreenshotMeta } from "@/lib/db/screenshotDb";
import type { AdminStorageOverview } from "@/lib/services/storageService";

const SUPABASE_FREE_REF_BYTES = 500 * 1024 * 1024; // 500 MB reference
const SCREENSHOT_PG_REF_BYTES = 512 * 1024 * 1024; // 512 MB reference

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return "—";
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const decimals = idx === 0 ? 0 : value >= 100 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[idx]}`;
}

function formatPct(part: number, total: number): string {
  if (total <= 0 || part <= 0) return "0%";
  const pct = (part / total) * 100;
  return pct < 0.1 ? "<0.1%" : `${pct.toFixed(1)}%`;
}

function formatModeLabel(mode: string): string {
  if (mode === "bank_transfer") return "Bank Transfer";
  if (mode === "upi") return "UPI";
  if (mode === "cheque") return "Cheque";
  return mode.toUpperCase();
}

function modeTone(mode: string): "teal" | "indigo" | "amber" | "slate" {
  if (mode === "upi") return "teal";
  if (mode === "bank_transfer") return "indigo";
  if (mode === "cheque") return "amber";
  return "slate";
}

export function AdminStorageClient({
  initialOverview,
}: {
  initialOverview: AdminStorageOverview;
}) {
  const [overview, setOverview] = useState<AdminStorageOverview>(initialOverview);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<PaymentScreenshotMeta | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PaymentScreenshotMeta | null>(
    null
  );
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const { pushToast } = useToast();

  async function handleRefresh() {
    setRefreshing(true);
    setActionError(null);
    try {
      const res = await fetch("/api/admin/storage", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || "Failed to refresh storage usage.");
        return;
      }
      setOverview(data);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to refresh storage usage."
      );
    } finally {
      setRefreshing(false);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setDeletingId(target.id);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/admin/storage?screenshotId=${encodeURIComponent(target.id)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || "Failed to delete screenshot.");
        return;
      }
      if (data.overview) {
        setOverview(data.overview);
      } else {
        await handleRefresh();
      }
      setConfirmDelete(null);
      if (previewItem?.id === target.id) {
        setPreviewItem(null);
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to delete screenshot."
      );
    } finally {
      setDeletingId(null);
    }
  }

  const { mainDb, screenshotDb } = overview;
  const mainBytes = mainDb.databaseBytes ?? 0;
  const screenshotBytes = screenshotDb.configured ? screenshotDb.databaseBytes : 0;
  const avgImageBytes =
    screenshotDb.totalCount > 0
      ? Math.round(screenshotDb.rawImagesBytes / screenshotDb.totalCount)
      : 0;

  const mainPctOfCombined =
    overview.combinedBytes > 0
      ? Math.min(100, (mainBytes / overview.combinedBytes) * 100)
      : 0;
  const screenshotPctOfCombined =
    overview.combinedBytes > 0
      ? Math.min(100, (screenshotBytes / overview.combinedBytes) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin • System Diagnostics"
        title="Space Management"
        description="Live storage footprint across the Main Supabase PostgreSQL database and the Screenshot PostgreSQL database."
        actions={
          <>
            <Link
              href="/admin/users"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
            >
              Staff Roles
            </Link>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16856B] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#126D58] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              {refreshing ? "Refreshing..." : "Refresh Usage"}
            </button>
          </>
        }
      />

      {actionError && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{actionError}</span>
        </div>
      )}

      {mainDb.notice && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Partial Main DB byte metrics</p>
            <p className="mt-0.5 text-amber-800">{mainDb.notice}</p>
          </div>
        </div>
      )}

      {overview.screenshotError && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div>
            <p className="font-semibold">Screenshot Database Connection Issue</p>
            <p className="mt-0.5">{overview.screenshotError}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Combined Storage"
          value={
            overview.combinedBytes > 0 || !overview.hasPartialSizing
              ? formatBytes(overview.combinedBytes)
              : "Partial"
          }
          hint={
            overview.hasPartialSizing
              ? "Reflects available exact database totals"
              : "Main DB + Screenshot DB combined"
          }
          icon={<HardDrive className="h-4.5 w-4.5" />}
          tone="teal"
        />
        <StatCard
          label="Main Supabase DB"
          value={
            mainDb.exactBytesAvailable
              ? formatBytes(mainDb.databaseBytes)
              : `${mainDb.totalRows.toLocaleString()} rows`
          }
          hint={
            mainDb.exactBytesAvailable
              ? `${mainDb.tables.length} tables • ${mainDb.totalRows.toLocaleString()} rows`
              : "Run migration 0008 for exact MB/KB"
          }
          icon={<Database className="h-4.5 w-4.5" />}
          tone="indigo"
        />
        <StatCard
          label="Screenshot DB"
          value={
            !screenshotDb.configured
              ? "Not Configured"
              : overview.screenshotError
                ? "Unavailable"
                : formatBytes(screenshotDb.databaseBytes)
          }
          hint={
            !screenshotDb.configured
              ? "Connected on Vercel deployment only"
              : `${screenshotDb.totalCount.toLocaleString()} files • ${formatBytes(screenshotDb.rawImagesBytes)} raw images`
          }
          icon={<ImageIcon className="h-4.5 w-4.5" />}
          tone="amber"
        />
        <StatCard
          label="Records & Files"
          value={`${mainDb.totalRows.toLocaleString()} / ${screenshotDb.totalCount.toLocaleString()}`}
          hint={`DB rows / Screenshots • Avg image ${avgImageBytes > 0 ? formatBytes(avgImageBytes) : "—"}`}
          icon={<Layers className="h-4.5 w-4.5" />}
          tone="emerald"
        />
      </div>

      {/* Combined Storage Split & Quota Reference */}
      <SectionCard
        title="Storage Distribution & Capacity Reference"
        subtitle={`Last checked: ${new Date(overview.fetchedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}`}
      >
        <div className="space-y-5">
          {overview.combinedBytes > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-700">
                <span>Combined Footprint Split ({formatBytes(overview.combinedBytes)})</span>
                <div className="flex items-center gap-4 text-[11px]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-600" />
                    Main DB ({formatBytes(mainBytes)} •{" "}
                    {formatPct(mainBytes, overview.combinedBytes)})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                    Screenshot DB ({formatBytes(screenshotBytes)} •{" "}
                    {formatPct(screenshotBytes, overview.combinedBytes)})
                  </span>
                </div>
              </div>
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="bg-indigo-600 transition-all"
                  style={{ width: `${mainPctOfCombined}%` }}
                />
                <div
                  className="bg-amber-500 transition-all"
                  style={{ width: `${screenshotPctOfCombined}%` }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                <span>Main Supabase PostgreSQL</span>
                <span className="tabular-nums text-indigo-700">
                  {mainDb.exactBytesAvailable
                    ? `${formatBytes(mainDb.databaseBytes)} / 500 MB ref`
                    : `${mainDb.totalRows.toLocaleString()} rows`}
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all"
                  style={{
                    width: `${
                      mainDb.exactBytesAvailable
                        ? Math.min(100, (mainBytes / SUPABASE_FREE_REF_BYTES) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                {mainDb.exactBytesAvailable
                  ? `${formatPct(mainBytes, SUPABASE_FREE_REF_BYTES)} of 500 MB free-tier benchmark (table data + indexes: ${formatBytes(mainDb.tablesBytesTotal)}).`
                  : "Apply 0008_admin_storage_stats.sql in Supabase SQL Editor to measure exact DB & index bytes."}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                <span>Screenshot PostgreSQL DB</span>
                <span className="tabular-nums text-amber-700">
                  {screenshotDb.configured && !overview.screenshotError
                    ? `${formatBytes(screenshotDb.databaseBytes)} / 512 MB ref`
                    : "Not connected"}
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-amber-500 transition-all"
                  style={{
                    width: `${
                      screenshotDb.configured && !overview.screenshotError
                        ? Math.min(
                            100,
                            (screenshotBytes / SCREENSHOT_PG_REF_BYTES) * 100
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                {!screenshotDb.configured
                  ? "SCREENSHOT_DATA_DATABASE_URL is not present in this local environment."
                  : overview.screenshotError
                    ? "Could not query Screenshot DB."
                    : `${formatPct(screenshotBytes, SCREENSHOT_PG_REF_BYTES)} of 512 MB benchmark • Table ${formatBytes(screenshotDb.tableBytes)} + Indexes ${formatBytes(screenshotDb.indexBytes)}.`}
              </p>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* Screenshot Storage Section */}
      <SectionCard
        title="Screenshot Database Breakdown"
        subtitle="Binary payment proofs stored in payment_screenshots (BYTEA + Postgres indexes)"
      >
        {!screenshotDb.configured ? (
          <EmptyState
            icon={<ImageIcon className="h-5 w-5" />}
            title="Screenshot database not configured here"
            description="SCREENSHOT_DATA_DATABASE_URL / SCREENSHOT_DATA_POSTGRES_URL is connected on Vercel. Open this page on your live deployment to see exact screenshot DB consumption and manage large files."
          />
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Total DB Size
                </p>
                <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                  {formatBytes(screenshotDb.databaseBytes)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Table + Indexes
                </p>
                <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                  {formatBytes(screenshotDb.tableAndIndexesBytes)}
                </p>
                <p className="text-[11px] text-slate-500">
                  Data {formatBytes(screenshotDb.tableBytes)} • Idx{" "}
                  {formatBytes(screenshotDb.indexBytes)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Raw Image Payload
                </p>
                <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                  {formatBytes(screenshotDb.rawImagesBytes)}
                </p>
                <p className="text-[11px] text-slate-500">
                  TOAST-compressed in DB
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Total Screenshots
                </p>
                <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                  {screenshotDb.totalCount.toLocaleString()}
                </p>
                <p className="text-[11px] text-slate-500">
                  Avg {avgImageBytes > 0 ? formatBytes(avgImageBytes) : "—"}
                </p>
              </div>
            </div>

            {screenshotDb.byMode.length > 0 && (
              <div>
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  By Payment Mode
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {screenshotDb.byMode.map((m) => (
                    <div
                      key={m.paymentMode}
                      className="flex items-center justify-between rounded-xl border border-slate-200/90 bg-white px-4 py-3"
                    >
                      <div className="space-y-1">
                        <StatusBadge
                          label={formatModeLabel(m.paymentMode)}
                          tone={modeTone(m.paymentMode)}
                        />
                        <p className="text-xs text-slate-500">
                          {m.count.toLocaleString()}{" "}
                          {m.count === 1 ? "file" : "files"}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold tabular-nums text-slate-900">
                          {formatBytes(m.rawBytes)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatPct(m.rawBytes, screenshotDb.rawImagesBytes)} of images
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Largest Stored Screenshots (Top 25)
                </h3>
                <span className="text-[11px] text-slate-400">
                  Admin can preview or remove files to reclaim space
                </span>
              </div>

              {screenshotDb.largestFiles.length === 0 ? (
                <EmptyState
                  icon={<ImageIcon className="h-5 w-5" />}
                  title="No screenshots uploaded yet"
                  description="Payment proofs uploaded from Collect Payment will appear here sorted by file size."
                />
              ) : (
                <>
                  {/* Mobile Screenshot Cards */}
                  <div className="md:hidden divide-y divide-[#E5EAF0] rounded-xl border border-[#E5EAF0] bg-white">
                    {screenshotDb.largestFiles.map((file) => {
                      const imgUrl = `/api/collections/${file.collectionId}/screenshot?screenshotId=${encodeURIComponent(file.id)}`;
                      return (
                        <div key={file.id} className="p-3.5 space-y-2 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-mono font-semibold text-[#172033]">
                                {file.receiptNumber}
                              </p>
                              <p className="text-[#718096] truncate">{file.fileName}</p>
                            </div>
                            <span className="font-bold tabular-nums text-[#172033] shrink-0">
                              {formatBytes(file.sizeBytes)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <StatusBadge
                              label={formatModeLabel(file.paymentMode)}
                              tone={modeTone(file.paymentMode)}
                            />
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewItem(file)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E5EAF0] px-2.5 py-1 text-[11px] font-semibold text-[#172033]"
                              >
                                <Eye className="h-3 w-3" />
                                View
                              </button>
                              <a
                                href={`${imgUrl}&download=1`}
                                className="inline-flex items-center rounded-lg border border-[#E5EAF0] p-1 text-[#718096]"
                                title="Download screenshot"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </a>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(file)}
                                className="inline-flex items-center rounded-lg border border-[#DC5252]/30 bg-[#DC5252]/10 p-1 text-[#DC5252]"
                                title="Delete screenshot"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Screenshot Table */}
                  <div className="hidden md:block overflow-x-auto rounded-xl border border-[#E5EAF0]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F5F7FA] text-[11px] font-semibold uppercase tracking-wider text-[#718096]">
                        <tr>
                          <th className="px-4 py-2.5">Receipt</th>
                          <th className="px-4 py-2.5">Mode</th>
                          <th className="px-4 py-2.5">File</th>
                          <th className="px-4 py-2.5">Uploaded</th>
                          <th className="px-4 py-2.5 text-right">Size</th>
                          <th className="px-4 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5EAF0] bg-white">
                        {screenshotDb.largestFiles.map((file) => {
                          const imgUrl = `/api/collections/${file.collectionId}/screenshot?screenshotId=${encodeURIComponent(file.id)}`;
                          return (
                            <tr key={file.id} className="hover:bg-[#F5F7FA]/80">
                              <td className="px-4 py-3">
                                <p className="font-semibold text-[#172033]">
                                  {file.receiptNumber}
                                </p>
                                <p className="text-[11px] font-mono text-[#718096]">
                                  {file.collectionId.slice(0, 8)}
                                </p>
                              </td>
                              <td className="px-4 py-3">
                                <StatusBadge
                                  label={formatModeLabel(file.paymentMode)}
                                  tone={modeTone(file.paymentMode)}
                                />
                              </td>
                              <td className="px-4 py-3">
                                <p className="max-w-[180px] truncate font-medium text-[#172033]">
                                  {file.fileName}
                                </p>
                                <p className="text-[11px] text-[#718096]">
                                  {file.mimeType}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-[#718096]">
                                <p>{file.uploadedByName || "Staff"}</p>
                                <p className="text-[11px] text-[#718096]/80">
                                  {new Date(file.createdAt).toLocaleDateString("en-IN", {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                  })}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-right font-bold tabular-nums text-[#172033]">
                                {formatBytes(file.sizeBytes)}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setPreviewItem(file)}
                                    title="Preview screenshot"
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5EAF0] px-2.5 py-1.5 text-[11px] font-semibold text-[#172033] hover:bg-[#F5F7FA]"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                    View
                                  </button>
                                  <a
                                    href={`${imgUrl}&download=1`}
                                    title="Download screenshot"
                                    className="inline-flex items-center rounded-lg border border-[#E5EAF0] p-1.5 text-[#718096] hover:bg-[#F5F7FA]"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDelete(file)}
                                    title="Delete screenshot"
                                    className="inline-flex items-center rounded-lg border border-[#DC5252]/30 bg-[#DC5252]/10 p-1.5 text-[#DC5252] hover:bg-[#DC5252]/15"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </SectionCard>

      {/* Main Supabase DB Tables Breakdown */}
      <SectionCard
        title="Main Supabase Database Tables"
        subtitle={
          mainDb.exactBytesAvailable
            ? `Exact PostgreSQL heap + TOAST + index bytes (${formatBytes(mainDb.tablesBytesTotal)} across ${mainDb.tables.length} tables)`
            : "Live table row counts across core schema tables"
        }
        noPadding
      >
        {mainDb.tables.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<Database className="h-5 w-5" />}
              title="No table statistics available"
              description={
                overview.mainError ||
                "Unable to inspect Main Supabase database tables in this environment."
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Table Name</th>
                  <th className="px-5 py-3 text-right">Rows</th>
                  <th className="px-5 py-3 text-right">Table Data</th>
                  <th className="px-5 py-3 text-right">Indexes</th>
                  <th className="px-5 py-3 text-right">Total Size</th>
                  <th className="px-5 py-3 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {mainDb.tables.map((t) => {
                  const shareBase = mainDb.tablesBytesTotal || mainDb.totalRows || 1;
                  const shareVal = mainDb.exactBytesAvailable
                    ? (t.totalBytes ?? 0)
                    : t.rowCount;
                  return (
                    <tr key={t.tableName} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-800">
                        {t.tableName}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums text-slate-700">
                        {t.rowCount.toLocaleString()}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums text-slate-600">
                        {formatBytes(t.tableBytes)}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums text-slate-600">
                        {formatBytes(t.indexBytes)}
                      </td>
                      <td className="px-5 py-3 text-right font-bold tabular-nums text-slate-900">
                        {formatBytes(t.totalBytes)}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums text-slate-500">
                        {formatPct(shareVal, shareBase)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Preview Modal */}
      {previewItem && (
        <Modal
          title={`Receipt ${previewItem.receiptNumber}`}
          subtitle={`${previewItem.fileName} • ${formatBytes(previewItem.sizeBytes)}`}
          onClose={() => setPreviewItem(null)}
          maxWidth="max-w-2xl"
        >
          <div className="space-y-4">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950/5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/collections/${previewItem.collectionId}/screenshot?screenshotId=${encodeURIComponent(previewItem.id)}`}
                alt={previewItem.fileName}
                className="max-h-[65vh] w-full object-contain"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <span>
                {previewItem.fileName} ({previewItem.mimeType})
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={`/api/collections/${previewItem.collectionId}/screenshot?screenshotId=${encodeURIComponent(previewItem.id)}&download=1`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(previewItem)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 font-semibold text-white hover:bg-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete File
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Admin Delete Confirmation Dialog */}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete Payment Screenshot?"
          description={`This permanently removes ${confirmDelete.fileName} (${formatBytes(
            confirmDelete.sizeBytes
          )}) from Screenshot PostgreSQL for Receipt ${confirmDelete.receiptNumber}. Your Supabase collection & receipt record stays untouched.`}
          confirmLabel={deletingId === confirmDelete.id ? "Deleting..." : "Permanently Delete"}
          confirmVariant="danger"
          busy={Boolean(deletingId)}
          onConfirm={() => {
            pushToast({ title: "Deleting screenshot...", tone: "info" });
            void handleConfirmDelete();
          }}
          onCancel={() => (deletingId ? null : setConfirmDelete(null))}
        />
      )}
    </div>
  );
}
