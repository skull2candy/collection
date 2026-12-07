import { cache } from "react";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Profile, UserRole } from "@/types/domain";

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  if (!isSupabaseConfigured()) return null;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, phone, is_active")
    .eq("id", user.id)
    .single();

  if (!profile || !profile.is_active) return null;
  return profile as Profile;
});

export async function requirePageAuth(allowedRoles?: UserRole[]): Promise<Profile> {
  if (!isSupabaseConfigured()) {
    redirect("/setup");
  }
  const profile = await getCurrentProfile();
  if (!profile) {
    redirect("/login");
  }
  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    redirect("/unauthorized");
  }
  return profile;
}

export async function requireApiAuth(
  allowedRoles?: UserRole[]
): Promise<
  | { ok: true; profile: Profile; supabase: Awaited<ReturnType<typeof createServerSupabaseClient>> }
  | { ok: false; response: NextResponse }
> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Supabase environment variables are not configured" },
        { status: 503 }
      ),
    };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, phone, is_active")
    .eq("id", user.id)
    .single();

  if (!profile || !profile.is_active) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Forbidden: inactive profile" }, { status: 403 }),
    };
  }

  if (allowedRoles && !allowedRoles.includes(profile.role as UserRole)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Forbidden: requires role ${allowedRoles.join(" or ")}` },
        { status: 403 }
      ),
    };
  }

  return { ok: true, profile: profile as Profile, supabase };
}
