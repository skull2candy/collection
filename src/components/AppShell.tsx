"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Building2,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Files,
  HardDrive,
  IndianRupee,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { CommandPalette } from "@/components/CommandPalette";
import { Breadcrumbs, StatusBadge } from "@/components/ui";
import { usePersistedState } from "@/lib/hooks/usePersistedState";
import type { Profile } from "@/types/domain";

interface AppShellProps {
  profile: Profile;
  children: React.ReactNode;
}

type NavGroup =
  | "OPERATIONS"
  | "EXPENSES & HANDOVER"
  | "PORTFOLIO & DATA"
  | "ADMINISTRATION";

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  group: NavGroup;
  icon: typeof BarChart3;
  show: boolean;
}

function getBreadcrumbsForPath(pathname: string) {
  const crumbs: Array<{ label: string; href?: string }> = [
    { label: "Workspace", href: "/dashboard" },
  ];
  if (pathname.startsWith("/dashboard")) {
    crumbs.push({ label: "Dashboard" });
  } else if (pathname.startsWith("/collect")) {
    crumbs.push({ label: "Collect Payment" });
  } else if (pathname.startsWith("/expenses")) {
    crumbs.push({ label: "Expenses & Handovers" });
  } else if (pathname.startsWith("/bill/")) {
    crumbs.push({ label: "Generate Bill" });
  } else if (pathname === "/bill") {
    crumbs.push({ label: "Generate Bill" });
  } else if (pathname.startsWith("/bills/")) {
    crumbs.push({ label: "All Bills", href: "/bills" });
    crumbs.push({ label: "Bill Details" });
  } else if (pathname.startsWith("/bills")) {
    crumbs.push({ label: "All Bills" });
  } else if (pathname.startsWith("/units/")) {
    crumbs.push({ label: "Buildings & Units", href: "/units" });
    crumbs.push({ label: "Unit Profile" });
  } else if (pathname.startsWith("/units")) {
    crumbs.push({ label: "Buildings & Units" });
  } else if (pathname.startsWith("/import")) {
    crumbs.push({ label: "Excel Import & Review" });
  } else if (pathname.startsWith("/admin/users")) {
    crumbs.push({ label: "Administration" });
    crumbs.push({ label: "Staff Roles" });
  } else if (pathname.startsWith("/admin/storage")) {
    crumbs.push({ label: "Administration" });
    crumbs.push({ label: "Space Management" });
  }
  return crumbs;
}

export function AppShell({ profile, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = usePersistedState<boolean>(
    "app_sidebar_collapsed",
    false
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<{
    href: string;
    fromPath: string;
  } | null>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const canBillOrImport =
    profile.role === "admin" || profile.role === "billing_staff";
  const isAdmin = profile.role === "admin";

  const rawNavItems: NavItem[] = [
    {
      href: "/dashboard",
      label: "Dashboard",
      shortLabel: "Dashboard",
      group: "OPERATIONS",
      icon: BarChart3,
      show: true,
    },
    {
      href: "/collect",
      label: "Collect Payment",
      shortLabel: "Collect",
      group: "OPERATIONS",
      icon: IndianRupee,
      show: true,
    },
    {
      href: "/bill",
      label: "Generate Bill",
      shortLabel: "Bill",
      group: "EXPENSES & HANDOVER",
      icon: ReceiptText,
      show: canBillOrImport,
    },
    {
      href: "/bills",
      label: "All Bills",
      shortLabel: "Bills",
      group: "EXPENSES & HANDOVER",
      icon: Files,
      show: true,
    },
    {
      href: "/expenses",
      label: "Expenses & Handovers",
      shortLabel: "Expenses",
      group: "EXPENSES & HANDOVER",
      icon: Wallet,
      show: true,
    },
    {
      href: "/units",
      label: "Buildings & Units",
      shortLabel: "Units",
      group: "PORTFOLIO & DATA",
      icon: Building2,
      show: true,
    },
    {
      href: "/import",
      label: "Excel Import & Review",
      shortLabel: "Import",
      group: "PORTFOLIO & DATA",
      icon: FileSpreadsheet,
      show: canBillOrImport,
    },
    {
      href: "/admin/users",
      label: "Staff Roles",
      shortLabel: "Roles",
      group: "ADMINISTRATION",
      icon: ShieldCheck,
      show: isAdmin,
    },
    {
      href: "/admin/storage",
      label: "Space Management",
      shortLabel: "Storage",
      group: "ADMINISTRATION",
      icon: HardDrive,
      show: isAdmin,
    },
  ];
  const navItems = rawNavItems.filter((item) => item.show);

  const groups: NavGroup[] = [
    "OPERATIONS",
    "EXPENSES & HANDOVER",
    "PORTFOLIO & DATA",
    "ADMINISTRATION",
  ];

  // Mobile bottom nav prioritizes 5 core daily routes
  const mobileBottomItems = [
    navItems.find((i) => i.href === "/dashboard"),
    navItems.find((i) => i.href === "/collect"),
    navItems.find((i) => i.href === "/expenses"),
    navItems.find((i) => i.href === "/bill") ?? navItems.find((i) => i.href === "/bills"),
    navItems.find((i) => i.href === "/units"),
  ].filter((x): x is NavItem => Boolean(x));

  const mobileBottomHrefs = mobileBottomItems.map((i) => i.href).join("|");
  useEffect(() => {
    for (const href of mobileBottomHrefs.split("|")) {
      if (href) router.prefetch(href);
    }
  }, [mobileBottomHrefs, router]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (
        profileRef.current &&
        !profileRef.current.contains(e.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    }
    if (profileMenuOpen) {
      document.addEventListener("mousedown", handleOutside);
    }
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [profileMenuOpen]);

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

  const breadcrumbs = getBreadcrumbsForPath(pathname);

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-[#172033] flex flex-col">
      {/* Desktop & Laptop Collapsible Sidebar (1024px+) */}
      <aside
        aria-label="Primary Sidebar"
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 z-30 bg-[#101B2D] text-slate-100 border-r border-slate-800/80 transition-[width] duration-200 ${
          sidebarCollapsed ? "lg:w-[72px]" : "lg:w-64"
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
          <Link
            href="/dashboard"
            className="flex items-center gap-3 min-w-0"
            title="Building Billing"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#16856B] text-white shadow-xs">
              <Building2 className="w-5 h-5" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <span className="block font-display text-sm font-bold tracking-tight text-white truncate">
                  Building Billing
                </span>
                <span className="block text-[11px] font-medium text-emerald-300/90">
                  INR • Property Ops
                </span>
              </div>
            )}
          </Link>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
          {groups.map((groupName) => {
            const items = navItems.filter((item) => item.group === groupName);
            if (items.length === 0) return null;
            return (
              <div key={groupName}>
                {!sidebarCollapsed ? (
                  <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    {groupName}
                  </p>
                ) : (
                  <div className="my-2 mx-2 border-t border-white/10" />
                )}
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const active =
                      effectivePath === item.href ||
                      effectivePath.startsWith(`${item.href}/`);
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        title={sidebarCollapsed ? item.label : undefined}
                        onClick={() => {
                          if (pathname !== item.href) {
                            setPendingNav({ href: item.href, fromPath: pathname });
                          }
                        }}
                        className={`group relative flex items-center ${
                          sidebarCollapsed
                            ? "justify-center px-2 py-2.5"
                            : "justify-between gap-2.5 px-3 py-2"
                        } rounded-lg text-[13px] font-medium transition-colors ${
                          active
                            ? "bg-[#16856B] text-white shadow-xs"
                            : "text-slate-300 hover:bg-white/8 hover:text-white"
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              active
                                ? "text-white"
                                : "text-slate-400 group-hover:text-slate-200"
                            }`}
                          />
                          {!sidebarCollapsed && (
                            <span className="truncate">{item.label}</span>
                          )}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer Account Card */}
        <div className="p-3 border-t border-white/10 shrink-0">
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <LogOut className="w-4 h-4" />
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2.5 py-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#16856B]/25 border border-[#16856B]/40 text-[11px] font-bold text-emerald-200">
                  {initials || "ST"}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">
                    {profile.full_name}
                  </p>
                  <p className="text-[10px] uppercase tracking-wider text-slate-400 truncate">
                    {profile.role.replace(/_/g, " ")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
                className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Content Area with Adaptive Left Offset */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ${
          sidebarCollapsed ? "lg:pl-[72px]" : "lg:pl-64"
        }`}
      >
        {/* Unified Top Navigation Bar (Desktop, Laptop, Tablet, Mobile) */}
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-[#E5EAF0] px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {/* Tablet/Mobile Drawer Toggle (<1024px) */}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E5EAF0] bg-white text-[#172033] hover:bg-[#F5F7FA]"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Desktop/Laptop Sidebar Collapse Toggle (>=1024px) */}
            <button
              type="button"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden lg:flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E5EAF0] bg-white text-[#64748B] hover:bg-[#F5F7FA] hover:text-[#172033]"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>

            {/* Mobile Brand Lockup (<640px) / Breadcrumbs (>=640px) */}
            <div className="sm:hidden flex items-center gap-2 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#16856B] text-white">
                <Building2 className="w-4 h-4" />
              </div>
              <span className="font-display text-sm font-bold text-[#172033] truncate">
                {breadcrumbs[breadcrumbs.length - 1]?.label ?? "Workspace"}
              </span>
            </div>

            <div className="hidden sm:block min-w-0">
              <Breadcrumbs items={breadcrumbs} />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Quick Search Button */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open quick search"
              className="flex items-center gap-2 h-9 px-2.5 sm:px-3.5 rounded-lg border border-[#E5EAF0] bg-[#F5F7FA] text-xs text-[#718096] hover:border-[#CBD5E1] hover:text-[#172033] transition-colors"
            >
              <Search className="w-3.5 h-3.5 text-[#16856B]" />
              <span className="hidden md:inline">Search units, bills, pages...</span>
              <span className="hidden sm:inline md:hidden">Search...</span>
              <kbd className="hidden md:inline rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#64748B] border border-[#E5EAF0]">
                ⌘K
              </kbd>
            </button>

            {/* Profile Dropdown */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((o) => !o)}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                className="flex items-center gap-2 h-9 pl-1.5 pr-2.5 rounded-lg border border-[#E5EAF0] bg-white hover:bg-[#F5F7FA] transition-colors"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#101B2D] text-[10px] font-bold text-white">
                  {initials || "ST"}
                </span>
                <span className="hidden sm:inline text-xs font-semibold text-[#172033] max-w-[120px] truncate">
                  {profile.full_name}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#718096]" />
              </button>

              {profileMenuOpen && (
                <div
                  role="menu"
                  className="animate-modal-in absolute right-0 mt-2 w-60 rounded-xl border border-[#E5EAF0] bg-white p-2 shadow-[0_12px_32px_-8px_rgba(16,27,45,0.18)] z-40"
                >
                  <div className="px-3 py-2 border-b border-[#E5EAF0] space-y-1">
                    <p className="text-xs font-bold text-[#172033] truncate">
                      {profile.full_name}
                    </p>
                    <p className="text-[11px] text-[#718096] truncate">
                      {profile.email}
                    </p>
                    <div className="pt-0.5">
                      <StatusBadge
                        label={profile.role.replace(/_/g, " ").toUpperCase()}
                        tone="teal"
                      />
                    </div>
                  </div>
                  <div className="pt-1.5 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setPaletteOpen(true);
                      }}
                      className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#172033] hover:bg-[#F5F7FA]"
                    >
                      <Search className="w-3.5 h-3.5 text-[#64748B]" />
                      Quick Command Search
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-[#DC5252] hover:bg-[#DC5252]/8"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Viewport Canvas */}
        <main className="flex-1 pb-24 md:pb-10">
          <div className="animate-fade-up max-w-[1440px] mx-auto px-3 sm:px-5 lg:px-8 py-4 sm:py-6">
            {children}
          </div>
        </main>
      </div>

      {/* Tablet & Mobile Slide-Over Navigation Drawer (<1024px) */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex bg-[#101B2D]/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation Drawer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="w-72 max-w-[85vw] bg-[#101B2D] text-white h-full flex flex-col shadow-2xl">
            <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#16856B]">
                  <Building2 className="w-4 h-4 text-white" />
                </div>
                <div>
                  <p className="font-display text-sm font-bold text-white">
                    Building Billing
                  </p>
                  <p className="text-[10px] text-emerald-300 uppercase tracking-wider">
                    {profile.role.replace(/_/g, " ")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
              {groups.map((groupName) => {
                const items = navItems.filter((item) => item.group === groupName);
                if (items.length === 0) return null;
                return (
                  <div key={groupName}>
                    <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      {groupName}
                    </p>
                    <div className="space-y-1">
                      {items.map((item) => {
                        const active =
                          effectivePath === item.href ||
                          effectivePath.startsWith(`${item.href}/`);
                        const Icon = item.icon;
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => {
                              if (pathname !== item.href) {
                                setPendingNav({
                                  href: item.href,
                                  fromPath: pathname,
                                });
                              }
                              setDrawerOpen(false);
                            }}
                            className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                              active
                                ? "bg-[#16856B] text-white"
                                : "text-slate-200 hover:bg-white/8"
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <Icon className="w-4 h-4" />
                              <span>{item.label}</span>
                            </span>
                            <ChevronRight className="w-4 h-4 opacity-50" />
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </nav>

            <div className="p-4 border-t border-white/10">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-white/10 hover:bg-white/15 px-3.5 py-2.5 text-xs font-semibold text-rose-200"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar (<768px — evenly distributed down to 320px) */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-[#E5EAF0] flex items-center justify-between px-1 pt-1 pb-[max(0.375rem,env(safe-area-inset-bottom))] shadow-[0_-2px_10px_rgba(16,27,45,0.06)] select-none"
      >
        {mobileBottomItems.map((item) => {
          const active =
            effectivePath === item.href ||
            effectivePath.startsWith(`${item.href}/`);
          const isPendingTarget =
            isNavigating && pendingNav?.href === item.href;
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
              className={`relative flex-1 min-w-0 flex flex-col items-center justify-center py-1 px-0.5 rounded-lg text-[10px] sm:text-[11px] font-medium active:scale-95 transition-transform ${
                active
                  ? "text-[#16856B] bg-[#16856B]/8 font-semibold"
                  : "text-[#64748B] active:bg-[#F5F7FA]"
              }`}
            >
              {active ? (
                <span className="absolute -top-1 left-2 right-2 h-0.5 rounded-full bg-[#16856B]" />
              ) : null}
              <Icon
                className={`w-[18px] h-[18px] mb-0.5 ${
                  isPendingTarget ? "animate-pulse text-[#16856B]" : ""
                }`}
              />
              <span className="truncate max-w-full">{item.shortLabel}</span>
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
            group: "OPERATIONS",
            keywords: "pending dues overdue whatsapp",
          },
        ]}
      />
    </div>
  );
}
