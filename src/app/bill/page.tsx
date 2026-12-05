import { AppShell } from "@/components/AppShell";
import { BillPageTabsClient } from "@/components/BillPageTabsClient";
import type { GeneratedBillListItem } from "@/components/BillsListClient";
import { requirePageAuth } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function GenerateBillPage({
  searchParams,
}: {
  searchParams: Promise<{ unitId?: string; tab?: string }>;
}) {
  const profile = await requirePageAuth(["admin", "billing_staff"]);
  const { unitId, tab } = await searchParams;
  const supabase = await createServerSupabaseClient();

  const [{ data: buildings }, { data: units }, { data: bills }] = await Promise.all([
    supabase.from("buildings").select("id, name, code").order("name"),
    supabase
      .from("units")
      .select(
        `
        id, building_id, unit_number, unit_type, is_vacant, last_approved_reading, meter_note,
        building:buildings(id, name, code, default_electricity_rate_paise, default_maintenance_rate_paise),
        billing_setup:unit_billing_setups(billing_mode, maintenance_eligible, maintenance_rate_paise, electricity_eligible, electricity_rate_paise, free_electricity_units, electricity_slabs_json),
        occupancies:unit_occupancies(role, is_current, is_bill_recipient, contact:contacts(full_name, whatsapp_number))
      `
      )
      .order("unit_number"),
    supabase
      .from("bills")
      .select(
        `
        *,
        building:buildings(id, code, name, payment_instructions),
        unit:units(
          id, unit_number, unit_type, meter_note,
          occupancies:unit_occupancies(
            role, is_current, is_bill_recipient,
            contact:contacts(full_name, whatsapp_number)
          )
        )
      `
      )
      .order("billing_period", { ascending: false })
      .order("issued_at", { ascending: false })
      .limit(500),
  ]);

  return (
    <AppShell profile={profile}>
      <BillPageTabsClient
        buildings={buildings ?? []}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        units={(units ?? []) as any}
        bills={(bills ?? []) as unknown as GeneratedBillListItem[]}
        initialUnitId={unitId}
        explicitTab={tab === "all" ? "all" : tab === "generate" ? "generate" : unitId ? "generate" : undefined}
        initialTab={tab === "all" ? "all" : "generate"}
      />
    </AppShell>
  );
}
