import { AppShell } from "@/components/AppShell";
import { UnitsDirectoryClient } from "@/components/UnitsDirectoryClient";
import { requirePageAuth } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function UnitsPage() {
  const profile = await requirePageAuth();
  const supabase = await createServerSupabaseClient();

  const [{ data: buildings }, { data: units }] = await Promise.all([
    supabase.from("buildings").select("id, name, code").order("name"),
    supabase
      .from("units")
      .select(
        `
        id, building_id, unit_number, unit_type, is_vacant, last_approved_reading,
        building:buildings(id, name, code),
        billing_setup:unit_billing_setups(billing_mode, maintenance_eligible, maintenance_rate_paise, electricity_eligible, electricity_rate_paise, free_electricity_units),
        occupancies:unit_occupancies(role, is_current, is_bill_recipient, contact:contacts(full_name, whatsapp_number))
      `
      )
      .order("unit_number"),
  ]);

  return (
    <AppShell profile={profile}>
      <UnitsDirectoryClient
        buildings={buildings ?? []}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        units={(units ?? []) as any}
        canEdit={profile.role === "admin" || profile.role === "billing_staff"}
      />
    </AppShell>
  );
}
