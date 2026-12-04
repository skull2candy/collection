import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";

const reverseSchema = z.object({
  reason: z.string().trim().min(3, "Please provide a reversal reason (min 3 characters)."),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(["admin", "billing_staff"]);
  if (!auth.ok) return auth.response;
  const { id } = await context.params;

  try {
    const body = reverseSchema.parse(await request.json());
    const { error } = await auth.supabase.rpc("reverse_collection", {
      p_collection_id: id,
      p_actor_id: auth.profile.id,
      p_reason: body.reason,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to reverse collection";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
