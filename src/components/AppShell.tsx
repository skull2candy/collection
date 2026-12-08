"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Building2,
  ChevronRight,
  FileSpreadsheet,
  Files,
  HardDrive,
  IndianRupee,
  LogOut,
  Menu,
  ReceiptText,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { CommandPalette } from "@/components/CommandPalette";
import type { Profile } from "@/types/domain";

interface AppShellProps {
  profile: Profile;
  children: React.ReactNode;
}

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  group: "Operations" | "Portfolio & Data" | "Admin";
  icon: typeof BarChart3;
  show: boolean;
}

export function AppShell({ profile, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<{ href: string; fromPath: string } | null>(
    null
  );

  const canBillOrImport = profile.role === "admin" || profile.role === "billing_staff";
  const isAdmin = profile.role === "admin";

  const rawNavItems: NavItem[] = [
    {
      href: "/dashboard",
      label: "Dashboard",
      shortLabel: "Reports",
      group: "Operations",
      icon: BarChart3,
      show: true,
    },
    {
      href: "/collect",
      label: "Collect Payment",
      shortLabel: "Collect",
      group: "Operations",
      icon: IndianRupee,
      show: true,
    },
    {
      href: "/expenses",
      label: "Expenses & Handover",
      shortLabel: "Expenses",
      group: "Operations",
      icon: Wallet,
      show: true,
    },
    {
      href: "/bill",
      label: "Generate Bill",
      shortLabel: "Bill",
      group: "Operations",
      icon: ReceiptText,
      show: canBillOrImport,
    },
    {
      href: "/units",
      label: "Buildings & Units",
      shortLabel: "Units",
      group: "Portfolio & Data",
      icon: Building2,
      show: true,
    },
    {
      href: "/bills",
      label: "All Bills",
      shortLabel: "Bills",
      group: "Operations",
      icon: Files,
      show: true,
    },
    {
      href: "/import",
      label: "Excel Import & Review",
      shortLabel: "Import",
      group: "Portfolio & Data",
      icon: FileSpreadsheet,
      show: canBillOrImport,
    },
    {
      href: "/admin/users",
      label: "Staff Roles",
      shortLabel: "Users",
      group: "Admin",
      icon: ShieldCheck,
      show: isAdmin,
    },
    {
      href: "/admin/storage",
      label: "Space Management",
      shortLabel: "Space",
      group: "Admin",
      icon: HardDrive,
      show: isAdmin,
    },
  ];
  const navItems = rawNavItems.filter((item) => item.show);

  const groups: NavItem["group"][] = ["Operations", "Portfolio & Data", "Admin"];

  // Pre-warm primary mobile routes so bottom navigation responds instantaneously
  const mobileBottomHrefs = navItems
    .slice(0, 5)
    .map((item) => item.href)
    .join("|");
  useEffect(() => {
    for (const href of mobileBottomHrefs.split("|")) {
      if (href) router.prefetch(href);
    }
  }, [mobileBottomHrefs, router]);

  const effectivePath =
    pendingNav && pendingNav.fromPath === pathname ? pendingNav.href : pathname;
  const isNavigating = Boolean(pendingNav && pendingNav.fromPath === pathname);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const initials = profile.full_name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");

  return (
    <div className="min-h-screen text-slate-900 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-68 md:flex-col md:fixed md:inset-y-0 bg-slate-950 text-slate-100 border-r border-slate-800/90 shadow-xl">
        <div className="px-5 py-5 border-b border-slate-800/80 space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 via-teal-600 to-emerald-700 text-white shadow-[0_4px_14px_rgba(20,184,166,0.35)] ring-1 ring-white/15">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-base font-extrabold tracking-tight text-white truncate">
                Building Billing
              </h1>
              <p className="text-[11px] font-medium text-teal-300/90 flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                INR • Asia/Kolkata
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="w-full flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs text-slate-400 hover:border-teal-500/40 hover:bg-slate-900 hover:text-slate-200 transition-colors"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <span className="truncate">Quick search unit or page...</span>
            </span>
            <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 border border-slate-700">
              ⌘K
            </kbd>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3.5 py-5 space-y-5">
          {groups.map((groupName) => {
            const items = navItems.filter((item) => item.group === groupName);
            if (items.length === 0) return null;
            return (
              <div key={groupName}>
                <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                  {groupName}
                </p>
                <div className="space-y-1">
                  {items.map((item) => {
                    const active =
                      effectivePath === item.href || effectivePath.startsWith(`${item.href}/`);
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => {
                          if (pathname !== item.href) {
                            setPendingNav({ href: item.href, fromPath: pathname });
                          }
                        }}
                        className={`group relative flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                          active
                            ? "bg-gradient-to-r from-teal-600/25 to-teal-500/10 text-white ring-1 ring-teal-500/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                            : "text-slate-300 hover:bg-slate-900 hover:text-white"
                        }`}
                      >
                        {active ? (
                          <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-teal-400" />
                        ) : null}
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              active
                                ? "text-teal-300"
                                : "text-slate-400 group-hover:text-slate-200"
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {active ? (
                          <span className="h-1.5 w-1.5 rounded-full bg-teal-400 shrink-0" />
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/90 bg-slate-900/50">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 border border-slate-700 text-xs font-bold text-teal-300">
                {initials || "ST"}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">
                  {profile.full_name}
                </p>
                <p className="text-[10px] uppercase tracking-wider text-teal-300/90 font-semibold">
                  {profile.role.replace(/_/g, " ")}
                </p>
              </div>
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 bg-slate-950 text-white px-4 py-3 flex items-center justify-between border-b border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white">
            <Building2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold leading-tight truncate">
              Building Billing
            </h1>
            <p className="text-[10px] text-teal-300 uppercase tracking-wider truncate">
              {profile.full_name} • {profile.role.replace(/_/g, " ")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Quick search"
            className="h-9 w-9 rounded-lg bg-slate-900 border border-slate-800 text-teal-300 flex items-center justify-center active:scale-95 transition-transform"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="h-9 px-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-medium text-slate-200 flex items-center gap-1.5"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            <span>Menu</span>
          </button>
        </div>
      </header>

      {/* Mobile Expanded Navigation Drawer */}
      {mobileMenuOpen ? (
        <div className="md:hidden fixed inset-x-0 top-[57px] z-30 border-b border-slate-800 bg-slate-950 px-4 py-4 shadow-xl">
          <div className="space-y-1.5">
            {navItems.map((item) => {
              const active =
                effectivePath === item.href || effectivePath.startsWith(`${item.href}/`);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => {
                    if (pathname !== item.href) {
                      setPendingNav({ href: item.href, fromPath: pathname });
                    }
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium active:scale-[0.98] transition-transform ${
                    active
                      ? "bg-teal-600 text-white"
                      : "bg-slate-900/70 text-slate-200 hover:bg-slate-900"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 opacity-60" />
                </Link>
              );
            })}
            <button
              type="button"
              onClick={handleLogout}
              className="mt-2 w-full flex items-center justify-center gap-2 rounded-xl bg-slate-800 px-3.5 py-2.5 text-xs font-semibold text-rose-200"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      <main className="flex-1 md:pl-68 pb-24 md:pb-10">
        <div className="animate-fade-up max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-8">
          {children}
        </div>
      </main>

      {/* Mobile Sticky Bottom Navigation (solid opaque bg for 60fps mobile compositing) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 flex items-center justify-around px-1 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_-6px_rgba(15,23,42,0.12)] select-none">
        {navItems.slice(0, 5).map((item) => {
          const active =
            effectivePath === item.href || effectivePath.startsWith(`${item.href}/`);
          const isPendingTarget = isNavigating && pendingNav?.href === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch
              onClick={() => {
                if (pathname !== item.href) {
                  setPendingNav({ href: item.href, fromPath: pathname });
                }
              }}
              className={`relative flex flex-col items-center justify-center min-w-[60px] min-h-[46px] py-1 px-2 rounded-xl text-[11px] font-medium active:scale-95 transition-transform duration-100 ${
                active
                  ? "text-teal-800 bg-teal-50/90 font-semibold"
                  : "text-slate-500 active:bg-slate-100"
              }`}
            >
              {active ? (
                <span className="absolute -top-1.5 left-3 right-3 h-0.5 rounded-full bg-teal-600" />
              ) : null}
              <Icon
                className={`w-5 h-5 mb-0.5 ${
                  isPendingTarget
                    ? "text-teal-600 animate-pulse"
                    : active
                      ? "text-teal-700"
                      : ""
                }`}
              />
              <span>{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>

      <CommandPalette
        open={paletteOpen}
        onOpen={() => setPaletteOpen(true)}
        onClose={() => setPaletteOpen(false)}
        routes={[
          ...navItems.map((n) => ({
            href: n.href,
            label: n.label,
            group: n.group,
            keywords: n.shortLabel,
          })),
          {
            href: "/collect?tab=pending",
            label: "Who Needs to Pay (Pending Watchlist)",
            group: "Operations",
            keywords: "pending dues overdue whatsapp",
          },
        ]}
      />
    </div>
  );
}
