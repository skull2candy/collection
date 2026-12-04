import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { UnitProfileClient } from "@/components/UnitProfileClient";
import { requirePageAuth } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function UnitProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const profile = await requirePageAuth();
  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  const [{ data: unit }, { data: bills }, { data: openingBalances }, { data: collections }] =
    await Promise.all([
      supabase
        .from("units")
        .select(
          `
          *,
          building:buildings(*),
          billing_setup:unit_billing_setups(*),
          occupancies:unit_occupancies(*, contact:contacts(*))
        `
        )
        .eq("id", id)
        .single(),
      supabase
        .from("bills")
        .select("*")
        .eq("unit_id", id)
        .order("billing_period", { ascending: false }),
      supabase
        .from("opening_balances")
        .select("*")
        .eq("unit_id", id)
        .order("source_period", { ascending: false }),
      supabase
        .from("collections")
        .select("*")
        .eq("unit_id", id)
        .order("collection_date", { ascending: false }),
    ]);

  if (!unit) notFound();

  return (
    <AppShell profile={profile}>
      <UnitProfileClient
        unit={unit}
        bills={bills ?? []}
        openingBalances={openingBalances ?? []}
        collections={collections ?? []}
        canEditSetup={profile.role === "admin" || profile.role === "billing_staff"}
      />
    </AppShell>
  );
}
