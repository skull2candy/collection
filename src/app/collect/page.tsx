import { AppShell } from "@/components/AppShell";
import { CollectorClient } from "@/components/CollectorClient";
import { requirePageAuth } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function CollectPage({
  searchParams,
}: {
  searchParams: Promise<{ buildingId?: string; unitId?: string }>;
}) {
  const profile = await requirePageAuth();
  const { buildingId, unitId } = await searchParams;
  const supabase = await createServerSupabaseClient();

  const [{ data: buildings }, { data: units }] = await Promise.all([
    supabase.from("buildings").select("id, name").order("name"),
    supabase.from("units").select("id, building_id, unit_number").order("unit_number"),
  ]);

  return (
    <AppShell profile={profile}>
      <CollectorClient
        buildings={buildings ?? []}
        units={units ?? []}
        collectorName={profile.full_name}
        userRole={profile.role}
        initialBuildingId={buildingId}
        initialUnitId={unitId}
      />
    </AppShell>
  );
}
