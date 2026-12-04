import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { confirmImportBatch } from "@/lib/services/importService";
import type { WorkbookImportPreview } from "@/types/domain";

export async function POST(request: Request) {
  const auth = await requireApiAuth(["admin", "billing_staff"]);
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json()) as { preview: WorkbookImportPreview };
    if (!body?.preview?.buildings) {
      return NextResponse.json({ error: "Missing import preview payload" }, { status: 400 });
    }

    const result = await confirmImportBatch(auth.supabase, body.preview, auth.profile.id);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to confirm import batch";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
