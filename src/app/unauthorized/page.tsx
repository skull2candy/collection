import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";

export default function UnauthorizedPage() {
  return (
    <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center p-4 sm:p-6">
      <div className="animate-fade-up max-w-md w-full overflow-hidden rounded-2xl border border-[#E5EAF0] bg-white p-7 sm:p-8 text-center shadow-sm space-y-5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-[#DC5252]/10 text-[#DC5252]">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#DC5252]">
            Access Restricted
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#172033]">
            Permission Required
          </h1>
          <p className="text-sm text-[#718096] leading-relaxed">
            Your current staff role does not allow opening this workspace. Ask an Admin to upgrade your permissions under Staff Roles.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="inline-flex w-full min-h-11 items-center justify-center gap-2 rounded-lg bg-[#16856B] hover:bg-[#126D58] px-5 py-2.5 text-sm font-semibold text-white transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Return to Dashboard
        </Link>
      </div>
    </div>
  );
}
