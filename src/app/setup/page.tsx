import Link from "next/link";
import { ArrowRight, Database, KeyRound } from "lucide-react";

export default function SetupPage() {
  return (
    <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center p-4 sm:p-6">
      <div className="animate-fade-up max-w-xl w-full overflow-hidden rounded-2xl border border-[#E5EAF0] bg-white p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E5A13A]/10 border border-[#E5A13A]/30 text-[#9A6312] text-[11px] font-bold uppercase tracking-wider">
              <KeyRound className="w-3.5 h-3.5" />
              Supabase Setup Required
            </span>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#172033]">
              Connect Auth &amp; PostgreSQL
            </h1>
          </div>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#16856B] text-white shadow-xs">
            <Database className="w-5 h-5" />
          </div>
        </div>

        <p className="text-sm text-[#718096] leading-relaxed">
          Add your Supabase credentials to{" "}
          <code className="rounded bg-[#F5F7FA] px-1.5 py-0.5 font-mono text-xs text-[#172033]">
            .env.local
          </code>{" "}
          and apply the SQL migrations in{" "}
          <code className="rounded bg-[#F5F7FA] px-1.5 py-0.5 font-mono text-xs text-[#172033]">
            supabase/migrations/
          </code>{" "}
          to launch the workspace.
        </p>

        <ol className="space-y-2.5 text-sm text-[#172033]">
          {[
            "Copy .env.example to .env.local and fill in NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.",
            "Apply migrations inside Supabase SQL Editor.",
            "Create your first Admin account in Supabase Auth and assign profiles.role = 'admin'.",
          ].map((step, i) => (
            <li
              key={i}
              className="flex items-start gap-3 rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-3.5 text-xs sm:text-sm"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#101B2D] text-[11px] font-bold text-white">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{step}</span>
            </li>
          ))}
        </ol>

        <Link
          href="/login"
          className="inline-flex w-full min-h-11 items-center justify-center gap-2 rounded-lg bg-[#16856B] hover:bg-[#126D58] px-5 py-2.5 text-sm font-semibold text-white transition-colors"
        >
          Proceed to Staff Sign In
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  );
}
