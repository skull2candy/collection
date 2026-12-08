import Link from "next/link";
import { ArrowRight, Database, KeyRound } from "lucide-react";

export default function SetupPage() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-950 flex items-center justify-center p-4 sm:p-6">
      <div className="pointer-events-none absolute -top-40 left-1/4 h-96 w-96 rounded-full bg-teal-500/20 blur-3xl" />
      <div className="animate-fade-up relative max-w-xl w-full overflow-hidden rounded-3xl border border-slate-800 bg-white p-6 sm:p-9 shadow-2xl space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold uppercase tracking-wider">
              <KeyRound className="w-3.5 h-3.5" />
              Supabase Setup Required
            </span>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">
              Connect Auth &amp; PostgreSQL
            </h1>
          </div>
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-teal-700 text-white shadow-sm">
            <Database className="w-6 h-6" />
          </div>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed">
          Add your Supabase credentials to{" "}
          <code className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">
            .env.local
          </code>{" "}
          and apply the SQL migrations in{" "}
          <code className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">
            supabase/migrations/
          </code>{" "}
          to launch the workspace.
        </p>

        <ol className="space-y-2.5 text-sm text-slate-700">
          {[
            "Copy .env.example to .env.local and fill in NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.",
            "Apply migrations 0001_initial_schema.sql through 0009_rename_buildings.sql inside Supabase SQL Editor.",
            "Create your first Admin account in Supabase Auth and assign profiles.role = 'admin'.",
          ].map((step, i) => (
            <li
              key={i}
              className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs sm:text-sm"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>

        <Link
          href="/login"
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-teal-700 to-teal-600 hover:from-teal-800 hover:to-teal-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-all"
        >
          Proceed to Staff Sign In
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  );
}
