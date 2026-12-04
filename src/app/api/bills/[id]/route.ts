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

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(["admin"]);
  if (!auth.ok) return auth.response;
  const { id } = await context.params;

  const { data, error } = await auth.supabase.rpc("void_or_delete_bill", {
    p_bill_id: id,
    p_actor_id: auth.profile.id,
    p_action: "delete",
    p_reason: null,
  });

  if (error || !data || !data[0]) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to delete bill" },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    billNumber: data[0].bill_number,
    action: data[0].action_taken,
  });
}
