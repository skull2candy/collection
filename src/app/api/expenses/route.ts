import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { todayIST } from "@/lib/dates";
import {
  computeSuppliesBillLineItems,
  fetchCashBookOverview,
} from "@/lib/services/expenseService";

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

const lineItemSchema = z.object({
  productName: z.string().trim().min(1, "Product name is required").max(120),
  quantity: z.number().positive("Quantity must be positive"),
  unit: z.string().trim().max(24).nullable().optional(),
  unitPricePaise: z.number().int().positive("Price must be greater than zero"),
});

const createOutflowSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(120).optional(),
  entryType: z.enum(["expense", "handover"]),
  entryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)")
    .optional(),
  amountPaise: z.number().int().positive("Amount must be greater than zero").optional(),
  buildingId: z.string().uuid().nullable().optional(),
  category: z.string().trim().min(1).max(80),
  title: z.string().trim().max(200).optional(),
  recipientName: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  lineItems: z.array(lineItemSchema).max(50).optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiAuth(["admin", "billing_staff", "collector"]);
  if (!auth.ok) return auth.response;

  try {
    const body = createOutflowSchema.parse(await request.json());

    let finalAmountPaise = body.amountPaise ?? 0;
    let computedLineItems = null;
    let finalTitle = body.title?.trim() ?? "";

    if (body.lineItems && body.lineItems.length > 0) {
      const calc = computeSuppliesBillLineItems(body.lineItems);
      if (calc.items.length === 0 || calc.totalPaise <= 0) {
        return NextResponse.json(
          { error: "Add at least one valid product row with quantity and price." },
          { status: 400 }
        );
      }
      computedLineItems = calc.items;
      finalAmountPaise = calc.totalPaise;
      if (!finalTitle) {
        finalTitle =
          calc.items.length === 1
            ? `${calc.items[0].productName} (${calc.items[0].quantity}${calc.items[0].unit ? ` ${calc.items[0].unit}` : ""})`
            : `${body.category}: ${calc.items[0].productName} + ${calc.items.length - 1} more item${calc.items.length > 2 ? "s" : ""}`;
      }
    }

    if (finalAmountPaise <= 0) {
      return NextResponse.json(
        { error: "Amount must be greater than zero." },
        { status: 400 }
      );
    }

    if (finalTitle.length < 2) {
      return NextResponse.json(
        { error: "Enter a short description (min 2 chars)." },
        { status: 400 }
      );
    }

    const { data, error } = await auth.supabase.rpc("record_cash_outflow", {
      p_idempotency_key: body.idempotencyKey ?? null,
      p_entry_type: body.entryType,
      p_entry_date: body.entryDate || todayIST(),
      p_amount_paise: finalAmountPaise,
      p_building_id: body.buildingId ?? null,
      p_category: body.category,
      p_title: finalTitle,
      p_recipient_name: body.recipientName ?? null,
      p_notes: body.notes ?? null,
      p_actor_id: auth.profile.id,
      p_actor_name: auth.profile.full_name,
      p_line_items: computedLineItems,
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
