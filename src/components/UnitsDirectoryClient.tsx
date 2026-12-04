"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Plus, Search } from "lucide-react";
import { formatINR } from "@/lib/money";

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
  const [buildingFilter, setBuildingFilter] = useState("all");
  const [search, setSearch] = useState("");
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
    return units.filter((u) => {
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
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-sky-600" />
              Buildings & Units ({filtered.length})
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Manage flat/shop profiles, vacancy vs maintenance eligibility, and owner/tenant WhatsApp contacts.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowAddUnit(true)}
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Add Unit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select
            value={buildingFilter}
            onChange={(e) => setBuildingFilter(e.target.value)}
            className="px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium"
          >
            <option value="all">All Buildings ({buildings.length})</option>
            {buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search unit #, building, or contact name..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {filtered.map((u) => {
          const setup = Array.isArray(u.billing_setup) ? u.billing_setup[0] : u.billing_setup;
          const recipient =
            u.occupancies?.find((o) => o.is_current && o.is_bill_recipient) ??
            u.occupancies?.find((o) => o.is_current);

          return (
            <div
              key={u.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {u.building.name}
                    </p>
                    <Link
                      href={`/units/${u.id}`}
                      className="text-lg font-bold text-slate-900 hover:text-sky-700"
                    >
                      {u.unit_number}
                    </Link>
                  </div>
                  <div className="flex flex-wrap gap-1 justify-end">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold uppercase">
                      {u.unit_type}
                    </span>
                    {u.is_vacant && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold uppercase">
                        Vacant
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-xs text-slate-600 space-y-1">
                  <p>
                    Setup:{" "}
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
                    <strong>{u.last_approved_reading ?? "—"}</strong>
                  </p>
                  <p>
                    Recipient:{" "}
                    <strong>
                      {recipient?.contact?.full_name ?? "Not assigned"}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                <Link
                  href={`/units/${u.id}`}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Profile & Ledger
                </Link>
                {canEdit && (
                  <Link
                    href={`/bill?unitId=${u.id}`}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700"
                  >
                    Bill
                  </Link>
                )}
                <Link
                  href={`/collect?buildingId=${u.building_id}&unitId=${u.id}`}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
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
