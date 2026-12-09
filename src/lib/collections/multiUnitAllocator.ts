import type { PendingPayerItem } from "@/lib/services/collectionService";

export type AllocationPriority = "oldest_first" | "maint_first" | "elec_first";

export interface AllocatableBill {
  id: string;
  unitId: string;
  buildingId: string;
  buildingName: string;
  unitNumber: string;
  billNumber: string;
  billingPeriod: string;
  maintRem: number;
  elecRem: number;
  adjRem: number;
  totalRem: number;
}

export interface AllocatableOpening {
  id: string;
  unitId: string;
  buildingId: string;
  buildingName: string;
  unitNumber: string;
  sourcePeriod: string;
  verificationStatus: string;
  rem: number;
}

export interface SameTenantUnitGroup {
  key: string;
  label: string;
  roleLabel: "Tenant" | "Owner" | "Phone";
  unitIds: string[];
  unitLabels: string[];
  totalDuePaise: number;
}

function paiseToInputString(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
}

/**
 * Automatically splits a lump-sum payment across multiple months and/or multiple units
 * deterministically according to the selected priority (oldest month first by default).
 */
export function allocateLumpSumFIFO({
  bills,
  openings,
  lumpSumPaise,
  priority = "oldest_first",
}: {
  bills: AllocatableBill[];
  openings: AllocatableOpening[];
  lumpSumPaise: number;
  priority?: AllocationPriority;
}): {
  inputs: Record<string, string>;
  allocatedPaise: number;
  unallocatedPaise: number;
} {
  let remainingBudget = Math.max(0, Math.round(lumpSumPaise));
  const inputs: Record<string, string> = {};

  if (remainingBudget <= 0) {
    return { inputs, allocatedPaise: 0, unallocatedPaise: 0 };
  }

  const sortedOpenings = [...openings]
    .filter((o) => o.rem > 0)
    .sort((a, b) => {
      const p = a.sourcePeriod.localeCompare(b.sourcePeriod);
      if (p !== 0) return p;
      return `${a.buildingName}:${a.unitNumber}`.localeCompare(
        `${b.buildingName}:${b.unitNumber}`
      );
    });

  const sortedBills = [...bills]
    .filter((b) => b.totalRem > 0)
    .sort((a, b) => {
      const p = a.billingPeriod.localeCompare(b.billingPeriod);
      if (p !== 0) return p;
      return `${a.buildingName}:${a.unitNumber}`.localeCompare(
        `${b.buildingName}:${b.unitNumber}`
      );
    });

  const take = (key: string, maxPaise: number) => {
    if (remainingBudget <= 0 || maxPaise <= 0) return;
    const takeAmt = Math.min(remainingBudget, maxPaise);
    if (takeAmt > 0) {
      inputs[key] = paiseToInputString(takeAmt);
      remainingBudget -= takeAmt;
    }
  };

  if (priority === "maint_first") {
    for (const b of sortedBills) take(`bill:${b.id}:maintenance`, b.maintRem);
    for (const ob of sortedOpenings) take(`ob:${ob.id}`, ob.rem);
    for (const b of sortedBills) take(`bill:${b.id}:electricity`, b.elecRem);
    for (const b of sortedBills) take(`bill:${b.id}:adjustment`, b.adjRem);
  } else if (priority === "elec_first") {
    for (const b of sortedBills) take(`bill:${b.id}:electricity`, b.elecRem);
    for (const b of sortedBills) take(`bill:${b.id}:maintenance`, b.maintRem);
    for (const ob of sortedOpenings) take(`ob:${ob.id}`, ob.rem);
    for (const b of sortedBills) take(`bill:${b.id}:adjustment`, b.adjRem);
  } else {
    // Default "oldest_first": oldest prior opening balances -> oldest bill month -> newer months
    for (const ob of sortedOpenings) take(`ob:${ob.id}`, ob.rem);
    for (const b of sortedBills) {
      take(`bill:${b.id}:maintenance`, b.maintRem);
      take(`bill:${b.id}:electricity`, b.elecRem);
      take(`bill:${b.id}:adjustment`, b.adjRem);
    }
  }

  const allocatedPaise = lumpSumPaise - remainingBudget;
  return {
    inputs,
    allocatedPaise,
    unallocatedPaise: remainingBudget,
  };
}

/**
 * Finds tenants/owners/phones who have dues across 2+ units so a collector can
 * select all of a single tenant's units in one tap.
 */
export function findSameTenantGroups(
  pendingPayers: PendingPayerItem[]
): SameTenantUnitGroup[] {
  const buckets = new Map<
    string,
    { label: string; roleLabel: "Tenant" | "Owner" | "Phone"; items: PendingPayerItem[] }
  >();

  for (const item of pendingPayers) {
    if (item.tenant?.name) {
      const norm = item.tenant.name.trim().toLowerCase().replace(/\s+/g, " ");
      if (norm.length >= 2) {
        const key = `tenant:${norm}`;
        const existing = buckets.get(key) ?? {
          label: item.tenant.name.trim(),
          roleLabel: "Tenant" as const,
          items: [],
        };
        existing.items.push(item);
        buckets.set(key, existing);
      }
    }
    if (item.owner?.name) {
      const norm = item.owner.name.trim().toLowerCase().replace(/\s+/g, " ");
      if (norm.length >= 2) {
        const key = `owner:${norm}`;
        const existing = buckets.get(key) ?? {
          label: item.owner.name.trim(),
          roleLabel: "Owner" as const,
          items: [],
        };
        existing.items.push(item);
        buckets.set(key, existing);
      }
    }
    const phoneDigits =
      (item.tenant?.whatsapp || item.owner?.whatsapp || "")
        .replace(/\D/g, "")
        .slice(-10);
    if (phoneDigits.length === 10) {
      const key = `phone:${phoneDigits}`;
      const existing = buckets.get(key) ?? {
        label: item.tenant?.name || item.owner?.name || phoneDigits,
        roleLabel: "Phone" as const,
        items: [],
      };
      if (!existing.items.some((i) => i.unitId === item.unitId)) {
        existing.items.push(item);
      }
      buckets.set(key, existing);
    }
  }

  const seenUnitSignatures = new Set<string>();
  const groups: SameTenantUnitGroup[] = [];

  for (const [key, bucket] of buckets.entries()) {
    const uniqueUnitsMap = new Map<string, PendingPayerItem>();
    for (const p of bucket.items) uniqueUnitsMap.set(p.unitId, p);
    const uniqueItems = Array.from(uniqueUnitsMap.values());
    if (uniqueItems.length < 2) continue;

    const unitIds = uniqueItems.map((u) => u.unitId).sort();
    const signature = unitIds.join(",");
    if (seenUnitSignatures.has(signature)) continue;
    seenUnitSignatures.add(signature);

    groups.push({
      key,
      label: bucket.label,
      roleLabel: bucket.roleLabel,
      unitIds,
      unitLabels: uniqueItems.map((u) => `${u.buildingName} • ${u.unitNumber}`),
      totalDuePaise: uniqueItems.reduce((s, u) => s + u.totalDuePaise, 0),
    });
  }

  return groups.sort(
    (a, b) => b.unitIds.length - a.unitIds.length || b.totalDuePaise - a.totalDuePaise
  );
}
