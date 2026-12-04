import { redirect } from "next/navigation";
import { getCurrentProfile, isSupabaseConfigured } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (!isSupabaseConfigured()) {
    redirect("/setup");
  }
  const profile = await getCurrentProfile();
  if (!profile) {
    redirect("/login");
  }
  redirect(profile.role === "collector" ? "/collect" : "/dashboard");
}
