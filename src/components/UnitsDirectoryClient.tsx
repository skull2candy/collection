"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Search, X } from "lucide-react";
import { PageHeader, StatusBadge } from "@/components/ui";
import { usePersistedState } from "@/lib/hooks/usePersistedState";
import { formatINR } from "@/lib/money";
import { compareUnitNumbers } from "@/lib/units/unitOrder";

interface UnitListItem {
  id: string;
  building_id: string;
  unit_number: string;
  unit_type: "flat" | "shop" | "combined";
  is_vacant: boolean;
  last_approved_reading: number | null;
  building: { id: string; name: string; code: string };
  billing_setup:
    | Array<{
        billing_mode: string;
        maintenance_eligible: boolean;
        maintenance_rate_paise: number;
        electricity_eligible: boolean;
        electricity_rate_paise: number;
        free_electricity_units?: number;
      }>
    | {
        billing_mode: string;
        maintenance_eligible: boolean;
        maintenance_rate_paise: number;
        electricity_eligible: boolean;
        electricity_rate_paise: number;
        free_electricity_units?: number;
      }
    | null;
  occupancies: Array<{
    role: string;
    is_current: boolean;
    is_bill_recipient: boolean;
    contact: { full_name: string; whatsapp_number: string | null } | null;
  }>;
}

export function UnitsDirectoryClient({
  buildings,
  units,
  canEdit,
}: {
  buildings: Array<{ id: string; name: string; code: string }>;
  units: UnitListItem[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [buildingFilter, setBuildingFilter] = usePersistedState("units_dir_building", "all");
  const [search, setSearch] = usePersistedState("units_dir_search", "");
  const [showAddUnit, setShowAddUnit] = useState(false);

  const [newUnitBuildingId, setNewUnitBuildingId] = useState(buildings[0]?.id ?? "");
  const [newUnitNumber, setNewUnitNumber] = useState("");
  const [newUnitType, setNewUnitType] = useState<"flat" | "shop" | "combined">("flat");
  const [newBillingMode, setNewBillingMode] = useState<
    "combined" | "maintenance_only" | "electricity_only" | "waived"
  >("combined");
  const [newMaintRupees, setNewMaintRupees] = useState("2000");
  const [newElecRateRupees, setNewElecRateRupees] = useState("10");
  const [newFreeElecUnits, setNewFreeElecUnits] = useState("0");
  const [newIsVacant, setNewIsVacant] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return units
      .filter((u) => {
        if (buildingFilter !== "all" && u.building_id !== buildingFilter) return false;
        if (!q) return true;
        const occMatch = (u.occupancies ?? []).some((o) =>
          o.contact?.full_name.toLowerCase().includes(q)
        );
        return (
          u.unit_number.toLowerCase().includes(q) ||
          u.building.name.toLowerCase().includes(q) ||
          occMatch
        );
      })
      .sort((a, b) => {
        const bCmp = a.building.name.localeCompare(b.building.name);
        return bCmp !== 0 ? bCmp : compareUnitNumbers(a.unit_number, b.unit_number, a.building.name);
      });
  }, [units, buildingFilter, search]);

  async function handleCreateUnit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const res = await fetch("/api/units", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        building_id: newUnitBuildingId,
        unit_number: newUnitNumber.trim(),
        unit_type: newUnitType,
        is_vacant: newIsVacant,
        billing_mode: newBillingMode,
        maintenance_eligible:
          newBillingMode !== "electricity_only" && newBillingMode !== "waived",
        maintenance_rate_paise: Math.round(Number(newMaintRupees || 0) * 100),
        electricity_eligible:
          newBillingMode !== "maintenance_only" && newBillingMode !== "waived",
        electricity_rate_paise: Math.round(Number(newElecRateRupees || 0) * 100),
        free_electricity_units: Math.max(0, Math.round(Number(newFreeElecUnits || 0))),
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error || "Failed to add unit");
      return;
    }
    setShowAddUnit(false);
    setNewUnitNumber("");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Property Portfolio"
        title={`Buildings & Units (${filtered.length})`}
        description="Manage flat & shop profiles, electricity slabs, vacancy status, and owner/tenant WhatsApp contacts."
        actions={
            canEdit ? (
              <button
                type="button"
                onClick={() => setShowAddUnit(true)}
                className="min-h-9 px-4 py-2 rounded-lg bg-[#16856B] hover:bg-[#126D58] text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
              >
                <Plus className="w-4 h-4" />
                Add Unit
              </button>
            ) : undefined
        }
      />

      {/* Building Overview Directory Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {buildings.map((b) => {
          const bUnits = units.filter((u) => u.building_id === b.id);
          const occCount = bUnits.filter((u) => !u.is_vacant).length;
          const vacCount = bUnits.filter((u) => u.is_vacant).length;
          const active = buildingFilter === b.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => setBuildingFilter(active ? "all" : b.id)}
              className={`text-left rounded-xl border p-3.5 transition-colors ${
                active
                  ? "border-[#16856B] bg-[#16856B]/5 ring-1 ring-[#16856B]"
                  : "border-[#E5EAF0] bg-white hover:border-[#64748B]/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#16856B]">
                  {b.code}
                </span>
                <span className="text-xs font-bold text-[#172033] tabular-nums">
                  {bUnits.length} units
                </span>
              </div>
              <p className="mt-1 font-display text-sm font-bold text-[#172033] truncate">
                {b.name}
              </p>
              <p className="mt-1 text-[11px] text-[#718096] tabular-nums">
                {occCount} occ • {vacCount} vacant
              </p>
            </button>
          );
        })}
      </div>

      <div className="rounded-xl border border-[#E5EAF0] bg-white p-4 sm:p-5 shadow-xs space-y-4">
        {/* Scrollable Quick Building Chips */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => setBuildingFilter("all")}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              buildingFilter === "all"
                ? "bg-[#101B2D] text-white"
                : "border border-[#E5EAF0] bg-[#F5F7FA] text-[#718096] hover:border-[#64748B]/40 hover:text-[#172033]"
            }`}
          >
            All ({units.length})
          </button>
          {buildings.map((b) => {
            const count = units.filter((u) => u.building_id === b.id).length;
            const active = buildingFilter === b.id;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => setBuildingFilter(active ? "all" : b.id)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-[#16856B] text-white"
                    : "border border-[#E5EAF0] bg-white text-[#718096] hover:border-[#16856B]/40 hover:text-[#16856B]"
                }`}
              >
                {b.name} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search unit #, building, or contact name..."
              className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-200 text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-2.5 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <StatusBadge
              label={`${filtered.filter((u) => !u.is_vacant).length} Occupied`}
              tone="emerald"
              dot
            />
            <StatusBadge
              label={`${filtered.filter((u) => u.is_vacant).length} Vacant`}
              tone="amber"
            />
            <StatusBadge
              label={`${filtered.filter((u) => u.unit_type === "shop").length} Shops`}
              tone="indigo"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((u) => {
          const setup = Array.isArray(u.billing_setup) ? u.billing_setup[0] : u.billing_setup;
          const recipient =
            u.occupancies?.find((o) => o.is_current && o.is_bill_recipient) ??
            u.occupancies?.find((o) => o.is_current);

          return (
            <div
              key={u.id}
              className="group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4.5 shadow-xs hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md transition-all flex flex-col justify-between gap-3.5"
            >
              <div
                className={`absolute inset-x-0 top-0 h-1 ${
                  u.is_vacant
                    ? "bg-amber-400"
                    : u.unit_type === "shop"
                      ? "bg-indigo-500"
                      : "bg-teal-600"
                }`}
              />
              <div className="space-y-2.5 pt-0.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-teal-700">
                      {u.building.name}
                    </p>
                    <Link
                      href={`/units/${u.id}`}
                      className="font-display text-lg font-extrabold text-slate-900 hover:text-teal-700 transition-colors"
                    >
                      {u.unit_number}
                    </Link>
                  </div>
                  <div className="flex flex-wrap gap-1 justify-end">
                    <span className="px-2 py-0.5 rounded-full border border-slate-200 bg-slate-50 text-slate-700 text-[10px] font-semibold uppercase">
                      {u.unit_type}
                    </span>
                    {u.is_vacant && (
                      <span className="px-2 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-800 text-[10px] font-semibold uppercase">
                        Vacant
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50/80 border border-slate-100 p-3 text-xs text-slate-600 space-y-1 tabular-nums">
                  <p>
                    Mode:{" "}
                    <strong className="uppercase text-slate-800">
                      {(setup?.billing_mode ?? "combined").replace(/_/g, " ")}
                    </strong>
                    {setup?.maintenance_eligible
                      ? ` • Maint ${formatINR(setup.maintenance_rate_paise)}`
                      : " • No Maint"}
                    {(setup?.free_electricity_units ?? 0) > 0
                      ? ` • ${setup?.free_electricity_units} free units`
                      : ""}
                  </p>
                  <p>
                    Last Meter Reading:{" "}
                    <strong className="text-slate-900">{u.last_approved_reading ?? "—"}</strong>
                  </p>
                  <p className="truncate">
                    Recipient:{" "}
                    <strong className="text-slate-900">
                      {recipient?.contact?.full_name ?? "Not assigned"}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  href={`/units/${u.id}`}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Profile &amp; Ledger
                </Link>
                {canEdit && (
                  <Link
                    href={`/bill?unitId=${u.id}`}
                    className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors"
                  >
                    Bill
                  </Link>
                )}
                <Link
                  href={`/collect?buildingId=${u.building_id}&unitId=${u.id}`}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
                >
                  Collect
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      {showAddUnit && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateUnit}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3.5 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">Add Unit</h3>
            {error && (
              <p className="text-xs text-rose-700 bg-rose-50 p-2 rounded">{error}</p>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Building
              </label>
              <select
                value={newUnitBuildingId}
                onChange={(e) => setNewUnitBuildingId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              >
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Unit Number
                </label>
                <input
                  type="text"
                  required
                  value={newUnitNumber}
                  onChange={(e) => setNewUnitNumber(e.target.value)}
                  placeholder="e.g., 304"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Unit Type
                </label>
                <select
                  value={newUnitType}
                  onChange={(e) =>
                    setNewUnitType(e.target.value as "flat" | "shop" | "combined")
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="flat">Flat</option>
                  <option value="shop">Shop</option>
                  <option value="combined">Combined</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Mode
                </label>
                <select
                  value={newBillingMode}
                  onChange={(e) =>
                    setNewBillingMode(
                      e.target.value as
                        | "combined"
                        | "maintenance_only"
                        | "electricity_only"
                        | "waived"
                    )
                  }
                  className="w-full px-2 py-2 rounded-lg border border-slate-300 text-xs"
                >
                  <option value="combined">Combined</option>
                  <option value="maintenance_only">Maint. Only</option>
                  <option value="electricity_only">Elec. Only</option>
                  <option value="waived">Waived</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Maint (₹)
                </label>
                <input
                  type="number"
                  value={newMaintRupees}
                  onChange={(e) => setNewMaintRupees(e.target.value)}
                  className="w-full px-2 py-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Elec/unit (₹)
                </label>
                <input
                  type="number"
                  value={newElecRateRupees}
                  onChange={(e) => setNewElecRateRupees(e.target.value)}
                  className="w-full px-2 py-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Free Electricity Units Slab (0 = no free slab)
              </label>
              <input
                type="number"
                min={0}
                value={newFreeElecUnits}
                onChange={(e) => setNewFreeElecUnits(e.target.value)}
                placeholder="e.g. 200"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={newIsVacant}
                onChange={(e) => setNewIsVacant(e.target.checked)}
              />
              Mark as Vacant
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddUnit(false)}
                className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-semibold"
              >
                {saving ? "Saving..." : "Create Unit"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
