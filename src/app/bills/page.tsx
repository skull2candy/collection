import { AppShell } from "@/components/AppShell";
import { BillsListClient, type GeneratedBillListItem } from "@/components/BillsListClient";
import { requirePageAuth } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AllBillsPage() {
  const profile = await requirePageAuth();
  const supabase = await createServerSupabaseClient();

  const [{ data: buildings }, { data: bills }] = await Promise.all([
    supabase.from("buildings").select("id, name").order("name"),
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
      <BillsListClient
        buildings={buildings ?? []}
        bills={(bills ?? []) as unknown as GeneratedBillListItem[]}
      />
    </AppShell>
  );
}
