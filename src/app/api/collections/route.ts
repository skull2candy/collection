import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { todayIST } from "@/lib/dates";
import {
  isScreenshotDbConfigured,
  listScreenshotMetadataByCollectionIds,
} from "@/lib/db/screenshotDb";

export async function GET(request: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const unitId = searchParams.get("unitId");
  const buildingId = searchParams.get("buildingId");

  let query = auth.supabase
    .from("collections")
    .select(
      `
      *,
      building:buildings(id, name, code),
      unit:units(id, unit_number),
      allocations:collection_allocations(
        *,
        bill:bills(id, bill_number, billing_period, past_reading, current_reading, units_consumed),
        opening_balance:opening_balances(id, source_period)
      )
    `
    )
    .order("collection_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);

  if (unitId) query = query.eq("unit_id", unitId);
  if (buildingId) query = query.eq("building_id", buildingId);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const collections = data ?? [];
  let screenshotMap: Record<string, unknown> = {};
  if (isScreenshotDbConfigured() && collections.length > 0) {
    try {
      screenshotMap = await listScreenshotMetadataByCollectionIds(
        collections.map((c) => c.id)
      );
    } catch {
      // Do not fail Supabase collection listing if screenshot DB is temporarily unreachable
      screenshotMap = {};
    }
  }

  const enriched = collections.map((c) => ({
    ...c,
    screenshot: screenshotMap[c.id] ?? null,
  }));

  return NextResponse.json({
    collections: enriched,
    screenshotDbConfigured: isScreenshotDbConfigured(),
  });
}

const allocationSchema = z.object({
  bill_id: z.string().uuid().optional().nullable(),
  opening_balance_id: z.string().uuid().optional().nullable(),
  charge_head: z.enum(["maintenance", "electricity", "adjustment", "prior_dues"]),
  amount_paise: z.number().int().positive(),
});

const createCollectionSchema = z.object({
  idempotencyKey: z.string().trim().min(8),
  buildingId: z.string().uuid(),
  unitId: z.string().uuid(),
  collectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(todayIST()),
  amountPaise: z.number().int().positive(),
  paymentMode: z.enum(["cash", "upi", "bank_transfer", "cheque"]),
  referenceNumber: z.string().trim().optional().nullable(),
  collectedByName: z.string().trim().min(1).optional(),
  notes: z.string().trim().optional().nullable(),
  allocations: z.array(allocationSchema).min(1),
});

export async function POST(request: Request) {
  const auth = await requireApiAuth(["admin", "billing_staff", "collector"]);
  if (!auth.ok) return auth.response;

  try {
    const body = createCollectionSchema.parse(await request.json());

    const { data, error } = await auth.supabase.rpc("record_collection", {
      p_idempotency_key: body.idempotencyKey,
      p_building_id: body.buildingId,
      p_unit_id: body.unitId,
      p_collection_date: body.collectionDate,
      p_amount_paise: body.amountPaise,
      p_payment_mode: body.paymentMode,
      p_reference_number: body.referenceNumber ?? null,
      p_collector_id: auth.profile.id,
      p_collected_by_name: body.collectedByName || auth.profile.full_name,
      p_notes: body.notes ?? null,
      p_allocations: body.allocations,
    });

    if (error || !data || !data[0]) {
      return NextResponse.json(
        { error: error?.message ?? "Failed to record collection" },
        { status: 400 }
      );
    }

    const res = data[0];
    return NextResponse.json(
      {
        collectionId: res.collection_id,
        receiptNumber: res.receipt_number,
        alreadyExisted: res.already_existed,
      },
      { status: res.already_existed ? 200 : 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid collection payload";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
