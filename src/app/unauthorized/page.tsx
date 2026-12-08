import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";

export default function UnauthorizedPage() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-950 flex items-center justify-center p-4 sm:p-6">
      <div className="pointer-events-none absolute -top-32 left-1/3 h-80 w-80 rounded-full bg-rose-500/15 blur-3xl" />
      <div className="animate-fade-up relative max-w-md w-full overflow-hidden rounded-3xl border border-slate-800 bg-white p-7 sm:p-8 text-center shadow-2xl space-y-5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-200">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-rose-600">
            Access Restricted
          </p>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">
            Permission Required
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Your current staff role does not allow opening this workspace. Ask an Admin to upgrade your permissions under Staff Roles.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-teal-700 to-teal-600 hover:from-teal-800 hover:to-teal-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-all"
        >
          <ArrowLeft className="h-4 w-4" />
          Return to Dashboard
        </Link>
      </div>
    </div>
  );
}
