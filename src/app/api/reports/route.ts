import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { fetchDashboardAndReports } from "@/lib/services/reportService";

export async function GET(request: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const data = await fetchDashboardAndReports(auth.supabase, {
    billPeriod: searchParams.get("billPeriod") || undefined,
    buildingId: searchParams.get("buildingId") || undefined,
    unitId: searchParams.get("unitId") || undefined,
    fromDate: searchParams.get("fromDate") || undefined,
    toDate: searchParams.get("toDate") || undefined,
    collectorName: searchParams.get("collectorName") || undefined,
    paymentMode: searchParams.get("paymentMode") || undefined,
  });

  return NextResponse.json(data);
}
