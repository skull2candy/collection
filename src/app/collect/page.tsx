import { AppShell } from "@/components/AppShell";
import { CollectorClient } from "@/components/CollectorClient";
import { requirePageAuth } from "@/lib/auth";
import { fetchPendingPayers } from "@/lib/services/collectionService";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function CollectPage({
  searchParams,
}: {
  searchParams: Promise<{ buildingId?: string; unitId?: string; tab?: string }>;
}) {
  const profile = await requirePageAuth();
  const { buildingId, unitId, tab } = await searchParams;
  const supabase = await createServerSupabaseClient();

  const [{ data: buildings }, { data: units }, pendingPayers, { data: collectedPayments }] =
    await Promise.all([
      supabase.from("buildings").select("id, name").order("name"),
      supabase.from("units").select("id, building_id, unit_number").order("unit_number"),
      fetchPendingPayers(supabase),
      supabase
        .from("collections")
        .select(
          `
          *,
          building:buildings(id, name, code),
          unit:units(id, unit_number),
          allocations:collection_allocations(
            charge_head, amount_paise,
            bill:bills(id, bill_number, billing_period),
            opening_balance:opening_balances(id, source_period)
          )
        `
        )
        .order("collection_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(200),
    ]);

  const initialTab =
    tab === "collected"
      ? "collected"
      : tab === "pending"
        ? "pending"
        : unitId
          ? "collect"
          : "pending";

  return (
    <AppShell profile={profile}>
      <CollectorClient
        buildings={buildings ?? []}
        units={units ?? []}
        initialPendingPayers={pendingPayers}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        initialCollectedPayments={(collectedPayments ?? []) as any}
        collectorName={profile.full_name}
        userRole={profile.role}
        initialBuildingId={buildingId}
        initialUnitId={unitId}
        initialTab={initialTab}
      />
    </AppShell>
  );
}
