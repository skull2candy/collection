import { AppShell } from "@/components/AppShell";
import { BillGeneratorClient } from "@/components/BillGeneratorClient";
import { requirePageAuth } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function GenerateBillPage({
  searchParams,
}: {
  searchParams: Promise<{ unitId?: string }>;
}) {
  const profile = await requirePageAuth(["admin", "billing_staff"]);
  const { unitId } = await searchParams;
  const supabase = await createServerSupabaseClient();

  const [{ data: buildings }, { data: units }] = await Promise.all([
    supabase.from("buildings").select("id, name, code").order("name"),
    supabase
      .from("units")
      .select(
        `
        id, building_id, unit_number, unit_type, is_vacant, last_approved_reading, meter_note,
        building:buildings(id, name, code, default_electricity_rate_paise, default_maintenance_rate_paise),
        billing_setup:unit_billing_setups(billing_mode, maintenance_eligible, maintenance_rate_paise, electricity_eligible, electricity_rate_paise),
        occupancies:unit_occupancies(role, is_current, is_bill_recipient, contact:contacts(full_name, whatsapp_number))
      `
      )
      .order("unit_number"),
  ]);

  return (
    <AppShell profile={profile}>
      <BillGeneratorClient
        buildings={buildings ?? []}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        units={(units ?? []) as any}
        initialUnitId={unitId}
      />
    </AppShell>
  );
}
