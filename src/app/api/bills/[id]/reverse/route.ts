import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";

const reverseBillSchema = z.object({
  reason: z.string().trim().min(3, "Please provide a reason for reversing/voiding this bill."),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(["admin", "billing_staff"]);
  if (!auth.ok) return auth.response;
  const { id } = await context.params;

  try {
    const body = reverseBillSchema.parse(await request.json());
    const { data, error } = await auth.supabase.rpc("void_or_delete_bill", {
      p_bill_id: id,
      p_actor_id: auth.profile.id,
      p_action: "void",
      p_reason: body.reason,
    });

    if (error || !data || !data[0]) {
      return NextResponse.json(
        { error: error?.message ?? "Failed to reverse/void bill" },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      billNumber: data[0].bill_number,
      action: data[0].action_taken,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid request" },
      { status: 400 }
    );
  }
}
