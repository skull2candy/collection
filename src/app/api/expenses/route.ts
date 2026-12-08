import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { todayIST } from "@/lib/dates";
import { fetchCashBookOverview } from "@/lib/services/expenseService";

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  try {
    const overview = await fetchCashBookOverview(auth.supabase);
    return NextResponse.json(overview);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load cash book" },
      { status: 500 }
    );
  }
}

const createOutflowSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(120).optional(),
  entryType: z.enum(["expense", "handover"]),
  entryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)")
    .optional(),
  amountPaise: z.number().int().positive("Amount must be greater than zero"),
  buildingId: z.string().uuid().nullable().optional(),
  category: z.string().trim().min(1).max(80),
  title: z.string().trim().min(2, "Enter a short description (min 2 chars)").max(200),
  recipientName: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiAuth(["admin", "billing_staff", "collector"]);
  if (!auth.ok) return auth.response;

  try {
    const body = createOutflowSchema.parse(await request.json());

    const { data, error } = await auth.supabase.rpc("record_cash_outflow", {
      p_idempotency_key: body.idempotencyKey ?? null,
      p_entry_type: body.entryType,
      p_entry_date: body.entryDate || todayIST(),
      p_amount_paise: body.amountPaise,
      p_building_id: body.buildingId ?? null,
      p_category: body.category,
      p_title: body.title,
      p_recipient_name: body.recipientName ?? null,
      p_notes: body.notes ?? null,
      p_actor_id: auth.profile.id,
      p_actor_name: auth.profile.full_name,
    });

    if (error) {
      const hint = error.message.includes("record_cash_outflow")
        ? "Run migration supabase/migrations/0010_cash_outflows.sql in Supabase SQL Editor first."
        : error.message;
      return NextResponse.json({ error: hint }, { status: 400 });
    }

    const row = Array.isArray(data) ? data[0] : data;
    const overview = await fetchCashBookOverview(auth.supabase);

    return NextResponse.json(
      {
        entryId: row?.entry_id,
        entryNumber: row?.entry_number,
        alreadyExisted: Boolean(row?.already_existed),
        overview,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid cash outflow request" },
      { status: 400 }
    );
  }
}
