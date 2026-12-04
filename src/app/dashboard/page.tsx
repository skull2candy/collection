import { AppShell } from "@/components/AppShell";
import { DashboardClient } from "@/components/DashboardClient";
import { requirePageAuth } from "@/lib/auth";
import { fetchDashboardAndReports } from "@/lib/services/reportService";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const profile = await requirePageAuth();
  const supabase = await createServerSupabaseClient();
  const initialData = await fetchDashboardAndReports(supabase, {});

  return (
    <AppShell profile={profile}>
      <DashboardClient initialData={initialData} />
    </AppShell>
  );
}
