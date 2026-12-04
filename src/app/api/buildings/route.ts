import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { data: buildings, error } = await auth.supabase
    .from("buildings")
    .select("*, units(id)")
    .order("name", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    buildings: (buildings ?? []).map((b) => ({
      ...b,
      unitCount: Array.isArray(b.units) ? b.units.length : 0,
    })),
  });
}

const createBuildingSchema = z.object({
  code: z.string().trim().min(2).max(24),
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().optional(),
  default_electricity_rate_paise: z.number().int().min(0).default(1000),
  default_maintenance_rate_paise: z.number().int().min(0).default(200000),
  default_shop_maintenance_rate_paise: z.number().int().min(0).default(100000),
  default_due_day: z.number().int().min(1).max(28).default(7),
  late_penalty_per_day_paise: z.number().int().min(0).default(20000),
  payment_instructions: z.string().trim().optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiAuth(["admin", "billing_staff"]);
  if (!auth.ok) return auth.response;

  try {
    const body = createBuildingSchema.parse(await request.json());
    const { data, error } = await auth.supabase
      .from("buildings")
      .insert({
        ...body,
        code: body.code.toUpperCase().replace(/\s+/g, "_"),
      })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ building: data }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid request";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
