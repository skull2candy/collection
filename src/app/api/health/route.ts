import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/auth";

export async function GET() {
  return NextResponse.json({
    ok: true,
    supabaseConfigured: isSupabaseConfigured(),
    timezone: "Asia/Kolkata",
  });
}
