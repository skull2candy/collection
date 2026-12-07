import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import {
  isScreenshotDbConfigured,
  listScreenshotsMapByCollectionIds,
} from "@/lib/db/screenshotDb";
import { generateInDepthWorkbookXlsx } from "@/lib/excel/reportExporter";
import { fetchPendingPayers } from "@/lib/services/collectionService";
import {
  buildInDepthExportInput,
  fetchDashboardAndReports,
  type ReportType,
} from "@/lib/services/reportService";

export async function GET(request: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const { searchParams, origin } = url;
  const reportType = (searchParams.get("reportType") || "building_summary") as ReportType;
  const filters = {
    billPeriod: searchParams.get("billPeriod") || undefined,
    buildingId: searchParams.get("buildingId") || undefined,
    unitId: searchParams.get("unitId") || undefined,
    fromDate: searchParams.get("fromDate") || undefined,
    toDate: searchParams.get("toDate") || undefined,
    collectorName: searchParams.get("collectorName") || undefined,
    paymentMode: searchParams.get("paymentMode") || undefined,
  };

  const [data, pendingPayers] = await Promise.all([
    fetchDashboardAndReports(auth.supabase, filters),
    fetchPendingPayers(auth.supabase, filters.buildingId),
  ]);

  const screenshotUrlMap: Record<string, string> = {};
  const collectionIds = data.reports.dailyCollections.map((c) => c.collectionId);
  if (isScreenshotDbConfigured() && collectionIds.length > 0) {
    try {
      const grouped = await listScreenshotsMapByCollectionIds(collectionIds);
      for (const [cid, list] of Object.entries(grouped)) {
        if (list.length > 1) {
          screenshotUrlMap[cid] = `${origin}/api/collections/${cid}/screenshot?gallery=1`;
        } else if (list.length === 1) {
          screenshotUrlMap[cid] = `${origin}/api/collections/${cid}/screenshot`;
        }
      }
    } catch {
      // Do not fail Excel export if screenshot DB is temporarily unavailable
    }
  }

  const input = buildInDepthExportInput(data, pendingPayers, filters, reportType, {
    screenshotUrlMap,
  });
  const bytes = await generateInDepthWorkbookXlsx(input);

  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="building-billing-in-depth-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
