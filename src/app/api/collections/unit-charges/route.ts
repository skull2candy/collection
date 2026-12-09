import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import type {
  AllocatableBill,
  AllocatableOpening,
} from "@/lib/collections/multiUnitAllocator";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawIds = searchParams.get("unitIds") ?? "";
  const unitIds = Array.from(
    new Set(
      rawIds
        .split(",")
        .map((s) => s.trim())
        .filter((s) => UUID_REGEX.test(s))
    )
  ).slice(0, 25);

  if (unitIds.length === 0) {
    return NextResponse.json({ bills: [], openings: [] });
  }

  const [unitsRes, billsRes, openingsRes] = await Promise.all([
    auth.supabase
      .from("units")
      .select("id, building_id, unit_number, building:buildings(id, name)")
      .in("id", unitIds),
    auth.supabase
      .from("bills")
      .select(
        "id, unit_id, building_id, bill_number, billing_period, status, electricity_amount_paise, electricity_paid_paise, maintenance_amount_paise, maintenance_paid_paise, adjustment_amount_paise, adjustment_paid_paise"
      )
      .in("unit_id", unitIds)
      .neq("status", "void")
      .neq("status", "paid")
      .order("billing_period", { ascending: true }),
    auth.supabase
      .from("opening_balances")
      .select("id, unit_id, building_id, source_period, amount_paise, paid_paise, verification_status")
      .in("unit_id", unitIds)
      .order("source_period", { ascending: true }),
  ]);

  if (unitsRes.error || billsRes.error || openingsRes.error) {
    return NextResponse.json(
      {
        error:
          unitsRes.error?.message ||
          billsRes.error?.message ||
          openingsRes.error?.message ||
          "Failed to load multi-unit dues",
      },
      { status: 500 }
    );
  }

  const unitMeta = new Map<
    string,
    { buildingId: string; buildingName: string; unitNumber: string }
  >();
  for (const u of unitsRes.data ?? []) {
    const bld = Array.isArray(u.building) ? u.building[0] : u.building;
    unitMeta.set(u.id, {
      buildingId: u.building_id,
      buildingName: bld?.name ?? "Building",
      unitNumber: u.unit_number,
    });
  }

  const bills: AllocatableBill[] = [];
  for (const b of billsRes.data ?? []) {
    const maintRem = Math.max(
      0,
      Number(b.maintenance_amount_paise) - Number(b.maintenance_paid_paise)
    );
    const elecRem = Math.max(
      0,
      Number(b.electricity_amount_paise) - Number(b.electricity_paid_paise)
    );
    const adjRem = Math.max(
      0,
      Number(b.adjustment_amount_paise) - Number(b.adjustment_paid_paise)
    );
    const totalRem = maintRem + elecRem + adjRem;
    if (totalRem <= 0) continue;
    const meta = unitMeta.get(b.unit_id);
    bills.push({
      id: b.id,
      unitId: b.unit_id,
      buildingId: meta?.buildingId ?? b.building_id,
      buildingName: meta?.buildingName ?? "Building",
      unitNumber: meta?.unitNumber ?? "—",
      billNumber: b.bill_number,
      billingPeriod: b.billing_period,
      maintRem,
      elecRem,
      adjRem,
      totalRem,
    });
  }

  const openings: AllocatableOpening[] = [];
  for (const ob of openingsRes.data ?? []) {
    const rem = Math.max(0, Number(ob.amount_paise) - Number(ob.paid_paise));
    if (rem <= 0) continue;
    const meta = unitMeta.get(ob.unit_id);
    openings.push({
      id: ob.id,
      unitId: ob.unit_id,
      buildingId: meta?.buildingId ?? ob.building_id,
      buildingName: meta?.buildingName ?? "Building",
      unitNumber: meta?.unitNumber ?? "—",
      sourcePeriod: ob.source_period,
      verificationStatus: ob.verification_status,
      rem,
    });
  }

  return NextResponse.json({ bills, openings });
}
