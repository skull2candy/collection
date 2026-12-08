import { AppShell } from "@/components/AppShell";
import { ExpensesClient } from "@/components/ExpensesClient";
import { requirePageAuth } from "@/lib/auth";
import { fetchCashBookOverview } from "@/lib/services/expenseService";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ExpensesPage() {
  const profile = await requirePageAuth();
  const supabase = await createServerSupabaseClient();
  const overview = await fetchCashBookOverview(supabase);

  return (
    <AppShell profile={profile}>
      <ExpensesClient initialOverview={overview} userRole={profile.role} />
    </AppShell>
  );
}
