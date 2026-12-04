import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;

  const { data: bill, error } = await auth.supabase
    .from("bills")
    .select(
      `
      *,
      building:buildings(*),
      unit:units(
        *,
        occupancies:unit_occupancies(
          id, role, is_current, is_bill_recipient,
          contact:contacts(id, full_name, whatsapp_number, email)
        )
      ),
      audit_logs:bill_audit_logs(*)
    `
    )
    .eq("id", id)
    .single();

  if (error || !bill) {
    return NextResponse.json({ error: "Bill not found" }, { status: 404 });
  }

  return NextResponse.json({ bill });
}
