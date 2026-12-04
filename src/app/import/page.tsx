import { AppShell } from "@/components/AppShell";
import { ImportClient } from "@/components/ImportClient";
import { requirePageAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const profile = await requirePageAuth(["admin", "billing_staff"]);

  return (
    <AppShell profile={profile}>
      <ImportClient />
    </AppShell>
  );
}
