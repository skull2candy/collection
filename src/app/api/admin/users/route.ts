import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from("profiles")
    .select("*")
    .order("created_at", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ users: data ?? [] });
}

const updateUserSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(["admin", "billing_staff", "collector"]).optional(),
  is_active: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  const auth = await requireApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  try {
    const body = updateUserSchema.parse(await request.json());
    const updates: Record<string, unknown> = {};
    if (body.role !== undefined) updates.role = body.role;
    if (body.is_active !== undefined) updates.is_active = body.is_active;

    const { error } = await auth.supabase
      .from("profiles")
      .update(updates)
      .eq("id", body.userId);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid request" },
      { status: 400 }
    );
  }
}

const createStaffSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  fullName: z.string().trim().min(2),
  role: z.enum(["admin", "billing_staff", "collector"]),
  phone: z.string().trim().optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  try {
    const body = createStaffSchema.parse(await request.json());
    const admin = createAdminSupabaseClient();
    const { data, error } = await admin.auth.admin.createUser({
      email: body.email,
      password: body.password,
      email_confirm: true,
      user_metadata: { full_name: body.fullName },
    });
    if (error || !data.user) {
      return NextResponse.json({ error: error?.message ?? "Failed to create user" }, { status: 400 });
    }

    await admin
      .from("profiles")
      .update({
        full_name: body.fullName,
        role: body.role,
        phone: body.phone || null,
        is_active: true,
      })
      .eq("id", data.user.id);

    return NextResponse.json({ userId: data.user.id }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create staff user" },
      { status: 400 }
    );
  }
}
