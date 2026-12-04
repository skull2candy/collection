import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { BillDetailClient } from "@/components/BillDetailClient";
import { requirePageAuth } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function BillDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; existing?: string }>;
}) {
  const profile = await requirePageAuth();
  const { id } = await params;
  const query = await searchParams;

  const supabase = await createServerSupabaseClient();
  const { data: bill } = await supabase
    .from("bills")
    .select(
      `
      *,
      building:buildings(*),
      unit:units(
        *,
        occupancies:unit_occupancies(
          id, role, is_current, is_bill_recipient,
          contact:contacts(id, full_name, whatsapp_number, email)
        )
      ),
      audit_logs:bill_audit_logs(*)
    `
    )
    .eq("id", id)
    .single();

  if (!bill) notFound();

  const banner = query.created
    ? `Bill ${bill.bill_number} issued and ready to print or share via WhatsApp.`
    : query.existing
      ? `Opened existing bill ${bill.bill_number} for this unit and billing period (duplicate prevented).`
      : null;

  return (
    <AppShell profile={profile}>
      <BillDetailClient
        bill={bill}
        banner={banner}
        canEditBill={profile.role === "admin" || profile.role === "billing_staff"}
        isAdmin={profile.role === "admin"}
      />
    </AppShell>
  );
}
