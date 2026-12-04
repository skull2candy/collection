import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { generateReportXlsx } from "@/lib/excel/reportExporter";
import {
  buildReportExportPayload,
  fetchDashboardAndReports,
  type ReportType,
} from "@/lib/services/reportService";

export async function GET(request: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const reportType = (searchParams.get("reportType") || "building_summary") as ReportType;

  const data = await fetchDashboardAndReports(auth.supabase, {
    billPeriod: searchParams.get("billPeriod") || undefined,
    buildingId: searchParams.get("buildingId") || undefined,
    unitId: searchParams.get("unitId") || undefined,
    fromDate: searchParams.get("fromDate") || undefined,
    toDate: searchParams.get("toDate") || undefined,
    collectorName: searchParams.get("collectorName") || undefined,
    paymentMode: searchParams.get("paymentMode") || undefined,
  });

  const payload = buildReportExportPayload(reportType, data);
  const bytes = await generateReportXlsx(payload);

  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${reportType}-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
