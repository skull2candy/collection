import { AppShell } from "@/components/AppShell";
import { AdminUsersClient } from "@/components/AdminUsersClient";
import { requirePageAuth } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage() {
  const profile = await requirePageAuth(["admin"]);
  const supabase = await createServerSupabaseClient();
  const { data: users } = await supabase
    .from("profiles")
    .select("*")
    .order("created_at", { ascending: true });

  return (
    <AppShell profile={profile}>
      <AdminUsersClient initialUsers={users ?? []} />
    </AppShell>
  );
}
