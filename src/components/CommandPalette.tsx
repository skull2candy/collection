"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Building2,
  CornerDownLeft,
  Search,
  Sparkles,
  X,
} from "lucide-react";

export interface CommandRouteItem {
  href: string;
  label: string;
  group: string;
  keywords?: string;
}

interface PaletteUnitItem {
  id: string;
  unit_number: string;
  unit_type: string;
  is_vacant: boolean;
  building: { name: string } | null;
  occupancies: Array<{
    is_current: boolean;
    contact: { full_name: string } | null;
  }>;
}

export function CommandPalette({
  routes,
  open,
  onOpen,
  onClose,
}: {
  routes: CommandRouteItem[];
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [units, setUnits] = useState<PaletteUnitItem[] | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const fetchingUnitsRef = useRef(false);
  const loadingUnits = open && units === null;

  // Keyboard shortcut Cmd+K / Ctrl+K
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) {
          onClose();
        } else {
          onOpen();
        }
      } else if (open && e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Focus input and lazily fetch units once when palette opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = setTimeout(() => {
      inputRef.current?.focus();
    }, 20);

    if (units === null && !fetchingUnitsRef.current) {
      fetchingUnitsRef.current = true;
      fetch("/api/units")
        .then((res) => (res.ok ? res.json() : { units: [] }))
        .then((data) => {
          if (!cancelled) setUnits(data.units ?? []);
        })
        .catch(() => {
          if (!cancelled) setUnits([]);
        })
        .finally(() => {
          fetchingUnitsRef.current = false;
        });
    }

    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, units]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedRoutes = routes
      .filter((r) => {
        if (!q) return true;
        return (
          r.label.toLowerCase().includes(q) ||
          r.group.toLowerCase().includes(q) ||
          (r.keywords?.toLowerCase().includes(q) ?? false)
        );
      })
      .map((r) => ({
        id: `route:${r.href}`,
        href: r.href,
        title: r.label,
        subtitle: r.group,
        badge: "Page",
      }));

    const matchedUnits = (units ?? [])
      .filter((u) => {
        if (!q) return false;
        const occNames = (u.occupancies ?? [])
          .filter((o) => o.is_current && o.contact?.full_name)
          .map((o) => o.contact!.full_name.toLowerCase())
          .join(" ");
        return (
          u.unit_number.toLowerCase().includes(q) ||
          (u.building?.name.toLowerCase().includes(q) ?? false) ||
          occNames.includes(q)
        );
      })
      .slice(0, 8)
      .map((u) => {
        const resident = (u.occupancies ?? []).find(
          (o) => o.is_current && o.contact?.full_name
        )?.contact?.full_name;
        return {
          id: `unit:${u.id}`,
          href: `/units/${u.id}`,
          title: `${u.unit_number} — ${u.building?.name ?? "Building"}`,
          subtitle: resident
            ? `${resident}${u.is_vacant ? " • Vacant" : ""}`
            : u.is_vacant
              ? "Vacant unit"
              : `${u.unit_type.toUpperCase()} unit`,
          badge: "Unit",
        };
      });

    return [...matchedRoutes, ...matchedUnits];
  }, [query, routes, units]);

  function navigateTo(href: string) {
    setQuery("");
    setSelectedIndex(0);
    onClose();
    router.push(href);
  }

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = results[selectedIndex] ?? results[0];
      if (chosen) navigateTo(chosen.href);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-[10vh] backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      aria-label="Quick navigation search"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-modal-in w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5">
          <Search className="h-4.5 w-4.5 shrink-0 text-teal-600" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder="Jump to page, unit # (e.g. UG-1, 403), building, or resident..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close quick jump"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[56vh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {loadingUnits
                ? "Loading units..."
                : `No pages or units matching "${query}".`}
            </div>
          ) : (
            <div className="space-y-1">
              {results.map((item, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => navigateTo(item.href)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                      isSelected
                        ? "bg-teal-50 text-teal-950"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          item.badge === "Unit"
                            ? "bg-indigo-50 text-indigo-700"
                            : "bg-teal-50 text-teal-700"
                        }`}
                      >
                        {item.badge === "Unit" ? (
                          <Building2 className="h-4 w-4" />
                        ) : (
                          <Sparkles className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{item.title}</p>
                        <p className="truncate text-[11px] text-slate-500">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                        {item.badge}
                      </span>
                      {isSelected ? (
                        <CornerDownLeft className="h-3.5 w-3.5 text-teal-700" />
                      ) : (
                        <ArrowRight className="h-3.5 w-3.5 text-slate-300" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/80 px-4 py-2 text-[11px] text-slate-500">
          <span>
            {query.trim()
              ? `${results.length} matching result${results.length === 1 ? "" : "s"}`
              : "Type a unit number or contact name to search across all buildings"}
          </span>
          <span className="hidden sm:inline font-mono text-[10px] text-slate-400">
            ↑↓ Move • Enter Open • Esc Close
          </span>
        </div>
      </div>
    </div>
  );
}
