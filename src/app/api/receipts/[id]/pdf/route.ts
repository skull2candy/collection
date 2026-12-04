import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { generateReceiptPdf } from "@/lib/pdf/generators";
import { fetchReceiptPayload } from "@/lib/services/receiptService";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;

  const res = await fetchReceiptPayload(auth.supabase, id);
  if (!res) {
    return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
  }

  const pdfBytes = await generateReceiptPdf(res.payload);
  const { searchParams } = new URL(request.url);
  const download = searchParams.get("download") === "1";
  const safeName = `${res.payload.receiptNumber}-${res.unitNumber}.pdf`.replace(
    /[^a-zA-Z0-9._-]/g,
    "_"
  );

  return new NextResponse(Buffer.from(pdfBytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}
