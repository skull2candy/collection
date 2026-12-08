import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { fetchCashBookOverview } from "@/lib/services/expenseService";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const reverseSchema = z.object({
  reason: z.string().trim().min(3, "Please provide a void reason (min 3 characters)."),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(["admin", "billing_staff"]);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "Invalid entry ID" }, { status: 400 });
  }

  try {
    const body = reverseSchema.parse(await request.json());
    const { error } = await auth.supabase.rpc("reverse_cash_outflow", {
      p_entry_id: id,
      p_actor_id: auth.profile.id,
      p_reason: body.reason,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const overview = await fetchCashBookOverview(auth.supabase);
    return NextResponse.json({ ok: true, overview });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to reverse entry" },
      { status: 400 }
    );
  }
}
