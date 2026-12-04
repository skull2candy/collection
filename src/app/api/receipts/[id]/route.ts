import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { fetchReceiptPayload } from "@/lib/services/receiptService";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;

  const res = await fetchReceiptPayload(auth.supabase, id);
  if (!res) {
    return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
  }

  return NextResponse.json({ receipt: res.payload });
}
