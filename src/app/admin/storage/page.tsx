import { requirePageAuth } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { AdminStorageClient } from "@/components/AdminStorageClient";
import { fetchAdminStorageOverview } from "@/lib/services/storageService";

export const dynamic = "force-dynamic";

export default async function AdminStoragePage() {
  const profile = await requirePageAuth(["admin"]);
  const overview = await fetchAdminStorageOverview();

  return (
    <AppShell profile={profile}>
      <AdminStorageClient initialOverview={overview} />
    </AppShell>
  );
}
