import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  type ScreenshotStorageStats,
  getScreenshotStorageStats,
} from "@/lib/db/screenshotDb";

export interface MainDbTableStat {
  tableName: string;
  rowCount: number;
  totalBytes: number | null;
  tableBytes: number | null;
  indexBytes: number | null;
}

export interface MainDbStorageStats {
  configured: boolean;
  exactBytesAvailable: boolean;
  databaseBytes: number | null;
  tablesBytesTotal: number | null;
  totalRows: number;
  tables: MainDbTableStat[];
  notice?: string;
}

export interface AdminStorageOverview {
  fetchedAt: string;
  mainDb: MainDbStorageStats;
  screenshotDb: ScreenshotStorageStats;
  combinedBytes: number;
  hasPartialSizing: boolean;
  mainError?: string;
  screenshotError?: string;
}

const CORE_TABLES = [
  "buildings",
  "units",
  "unit_billing_setups",
  "contacts",
  "unit_occupancies",
  "bills",
  "opening_balances",
  "collections",
  "collection_allocations",
  "cash_outflows",
  "import_batches",
  "import_entries",
  "audit_logs",
  "profiles",
] as const;

interface RpcStoragePayload {
  databaseBytes?: number | string | null;
  tables?: Array<{
    tableName?: string;
    rowCount?: number | string | null;
    totalBytes?: number | string | null;
    tableBytes?: number | string | null;
    indexBytes?: number | string | null;
  }>;
}

export async function getMainDbStorageStats(): Promise<{
  stats: MainDbStorageStats;
  error?: string;
}> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return {
      stats: {
        configured: false,
        exactBytesAvailable: false,
        databaseBytes: null,
        tablesBytesTotal: null,
        totalRows: 0,
        tables: [],
        notice: "Supabase service credentials are not configured in this environment.",
      },
    };
  }

  try {
    const adminSupabase = createAdminSupabaseClient();
    const { data: rpcData, error: rpcError } = await adminSupabase.rpc(
      "get_admin_database_storage_stats"
    );

    if (!rpcError && rpcData && typeof rpcData === "object") {
      const payload = rpcData as RpcStoragePayload;
      const parsedTables: MainDbTableStat[] = (payload.tables ?? []).map((t) => ({
        tableName: String(t.tableName ?? "unknown"),
        rowCount: Number(t.rowCount ?? 0),
        totalBytes: t.totalBytes != null ? Number(t.totalBytes) : 0,
        tableBytes: t.tableBytes != null ? Number(t.tableBytes) : 0,
        indexBytes: t.indexBytes != null ? Number(t.indexBytes) : 0,
      }));

      const tablesBytesTotal = parsedTables.reduce(
        (sum, t) => sum + (t.totalBytes ?? 0),
        0
      );
      const totalRows = parsedTables.reduce((sum, t) => sum + t.rowCount, 0);
      const databaseBytes =
        payload.databaseBytes != null ? Number(payload.databaseBytes) : tablesBytesTotal;

      return {
        stats: {
          configured: true,
          exactBytesAvailable: true,
          databaseBytes,
          tablesBytesTotal,
          totalRows,
          tables: parsedTables,
        },
      };
    }

    // Fallback when migration 0008_admin_storage_stats.sql has not been applied yet
    const fallbackTables: MainDbTableStat[] = await Promise.all(
      CORE_TABLES.map(async (tableName) => {
        const { count } = await adminSupabase
          .from(tableName)
          .select("*", { count: "exact", head: true });
        return {
          tableName,
          rowCount: count ?? 0,
          totalBytes: null,
          tableBytes: null,
          indexBytes: null,
        };
      })
    );

    fallbackTables.sort((a, b) => b.rowCount - a.rowCount);
    const totalRows = fallbackTables.reduce((sum, t) => sum + t.rowCount, 0);

    return {
      stats: {
        configured: true,
        exactBytesAvailable: false,
        databaseBytes: null,
        tablesBytesTotal: null,
        totalRows,
        tables: fallbackTables,
        notice:
          "Exact database and index byte sizes require applying migration 0008_admin_storage_stats.sql on Supabase SQL Editor. Showing live row counts as fallback.",
      },
      error: rpcError?.message,
    };
  } catch (err) {
    return {
      stats: {
        configured: true,
        exactBytesAvailable: false,
        databaseBytes: null,
        tablesBytesTotal: null,
        totalRows: 0,
        tables: [],
      },
      error: err instanceof Error ? err.message : "Failed to inspect main Supabase DB",
    };
  }
}

export async function fetchAdminStorageOverview(): Promise<AdminStorageOverview> {
  const [mainResult, screenshotResult] = await Promise.all([
    getMainDbStorageStats(),
    getScreenshotStorageStats()
      .then((stats) => ({ stats, error: undefined as string | undefined }))
      .catch((err) => ({
        stats: {
          configured: true,
          databaseBytes: 0,
          tableAndIndexesBytes: 0,
          tableBytes: 0,
          indexBytes: 0,
          rawImagesBytes: 0,
          totalCount: 0,
          byMode: [],
          largestFiles: [],
        } satisfies ScreenshotStorageStats,
        error:
          err instanceof Error ? err.message : "Failed to inspect screenshot PostgreSQL DB",
      })),
  ]);

  const mainBytes = mainResult.stats.databaseBytes ?? 0;
  const screenshotBytes = screenshotResult.stats.configured
    ? screenshotResult.stats.databaseBytes
    : 0;

  return {
    fetchedAt: new Date().toISOString(),
    mainDb: mainResult.stats,
    screenshotDb: screenshotResult.stats,
    combinedBytes: mainBytes + screenshotBytes,
    hasPartialSizing:
      !mainResult.stats.exactBytesAvailable ||
      !screenshotResult.stats.configured ||
      Boolean(screenshotResult.error),
    mainError: mainResult.error,
    screenshotError: screenshotResult.error,
  };
}
