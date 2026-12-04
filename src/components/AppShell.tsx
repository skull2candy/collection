"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Building2,
  FileSpreadsheet,
  Files,
  IndianRupee,
  LogOut,
  ReceiptText,
  ShieldCheck,
} from "lucide-react";
import type { Profile } from "@/types/domain";

interface AppShellProps {
  profile: Profile;
  children: React.ReactNode;
}

export function AppShell({ profile, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const canBillOrImport = profile.role === "admin" || profile.role === "billing_staff";
  const isAdmin = profile.role === "admin";

  const navItems = [
    { href: "/dashboard", label: "Dashboard", shortLabel: "Reports", icon: BarChart3, show: true },
    { href: "/bill", label: "Generate Bill", shortLabel: "Bill", icon: ReceiptText, show: canBillOrImport },
    { href: "/bills", label: "All Bills", shortLabel: "Bills", icon: Files, show: true },
    { href: "/collect", label: "Collect Payment", shortLabel: "Collect", icon: IndianRupee, show: true },
    { href: "/units", label: "Buildings & Units", shortLabel: "Units", icon: Building2, show: true },
    { href: "/import", label: "Excel Import & Review", shortLabel: "Import", icon: FileSpreadsheet, show: canBillOrImport },
    { href: "/admin/users", label: "Staff Roles", shortLabel: "Users", icon: ShieldCheck, show: isAdmin },
  ].filter((item) => item.show);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-slate-950 text-slate-100 border-r border-slate-800">
        <div className="px-5 py-5 border-b border-slate-800">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-sky-400">
            INR • Asia/Kolkata
          </p>
          <h1 className="text-lg font-bold tracking-tight text-white mt-0.5">
            Building Billing
          </h1>
          <p className="text-xs text-slate-400">Collections & Ledger</p>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                  active
                    ? "bg-sky-600 text-white shadow-sm"
                    : "text-slate-300 hover:bg-slate-900 hover:text-white"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 bg-slate-900/60">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">{profile.full_name}</p>
              <p className="text-[11px] uppercase tracking-wider text-sky-300 font-medium">
                {profile.role.replace(/_/g, " ")}
              </p>
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 bg-slate-950 text-white px-4 py-3 flex items-center justify-between border-b border-slate-800">
        <div>
          <h1 className="text-base font-bold leading-tight">Building Billing</h1>
          <p className="text-[11px] text-sky-300 uppercase tracking-wider">
            {profile.full_name} • {profile.role.replace(/_/g, " ")}
          </p>
        </div>
        <button
          onClick={handleLogout}
          className="px-2.5 py-1.5 rounded-md bg-slate-800 text-xs font-medium text-slate-200 flex items-center gap-1.5"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 md:pl-64 pb-24 md:pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-7">
          {children}
        </div>
      </main>

      {/* Mobile Sticky Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 flex items-center justify-around px-1 py-1.5 shadow-lg">
        {navItems.slice(0, 5).map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center min-w-[60px] py-1.5 px-2 rounded-lg text-[11px] font-medium ${
                active ? "text-sky-700 bg-sky-50 font-semibold" : "text-slate-600"
              }`}
            >
              <Icon className="w-5 h-5 mb-0.5" />
              <span>{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
