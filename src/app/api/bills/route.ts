import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";

export async function GET(request: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const buildingId = searchParams.get("buildingId");
  const billingPeriod = searchParams.get("billingPeriod");
  const status = searchParams.get("status");

  let query = auth.supabase
    .from("bills")
    .select(
      `
      *,
      building:buildings(id, code, name, payment_instructions),
      unit:units(
        id, unit_number, unit_type, meter_note,
        occupancies:unit_occupancies(
          role, is_current, is_bill_recipient,
          contact:contacts(id, full_name, whatsapp_number)
        )
      )
    `
    )
    .order("billing_period", { ascending: false })
    .order("issued_at", { ascending: false })
    .limit(500);

  if (buildingId) query = query.eq("building_id", buildingId);
  if (billingPeriod) query = query.eq("billing_period", billingPeriod);
  if (status && status !== "all") query = query.eq("status", status);

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ bills: data ?? [] });
}
