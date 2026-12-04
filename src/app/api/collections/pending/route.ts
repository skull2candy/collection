import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { fetchPendingPayers } from "@/lib/services/collectionService";

export async function GET(request: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const buildingId = searchParams.get("buildingId") || undefined;
  const items = await fetchPendingPayers(auth.supabase, buildingId);

  return NextResponse.json({ pendingPayers: items });
}
