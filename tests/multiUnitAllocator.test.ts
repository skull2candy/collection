import { describe, expect, it } from "vitest";
import {
  allocateLumpSumFIFO,
  findSameTenantGroups,
} from "../src/lib/collections/multiUnitAllocator";
import type { PendingPayerItem } from "../src/lib/services/collectionService";

describe("Multi-Month & Multi-Unit Payment Allocator", () => {
  it("distributes lump-sum payments FIFO from oldest month/prior dues across multiple units", () => {
    const openings = [
      {
        id: "ob-1",
        unitId: "u1",
        buildingId: "b1",
        buildingName: "RYHAN SQUARE A BLOCK",
        unitNumber: "GF-1",
        sourcePeriod: "2026-10",
        verificationStatus: "verified",
        rem: 100000, // ₹1,000
      },
    ];
    const bills = [
      {
        id: "bill-dec-u1",
        unitId: "u1",
        buildingId: "b1",
        buildingName: "RYHAN SQUARE A BLOCK",
        unitNumber: "GF-1",
        billNumber: "INV-202612-0002",
        billingPeriod: "2026-12",
        maintRem: 200000,
        elecRem: 150000,
        adjRem: 0,
        totalRem: 350000,
      },
      {
        id: "bill-nov-u2",
        unitId: "u2",
        buildingId: "b1",
        buildingName: "RYHAN SQUARE A BLOCK",
        unitNumber: "GF-2",
        billNumber: "INV-202611-0001",
        billingPeriod: "2026-11",
        maintRem: 200000,
        elecRem: 50000,
        adjRem: 0,
        totalRem: 250000,
      },
    ];

    // ₹4,500 lump sum: ₹1,000 prior (2026-10) -> ₹2,500 Nov U2 (2026-11) -> ₹1,000 partial Dec U1 Maint (2026-12)
    const res = allocateLumpSumFIFO({
      bills,
      openings,
      lumpSumPaise: 450000,
      priority: "oldest_first",
    });

    expect(res.allocatedPaise).toBe(450000);
    expect(res.unallocatedPaise).toBe(0);
    expect(res.inputs["ob:ob-1"]).toBe("1000");
    expect(res.inputs["bill:bill-nov-u2:maintenance"]).toBe("2000");
    expect(res.inputs["bill:bill-nov-u2:electricity"]).toBe("500");
    expect(res.inputs["bill:bill-dec-u1:maintenance"]).toBe("1000");
    expect(res.inputs["bill:bill-dec-u1:electricity"]).toBeUndefined();
  });

  it("detects tenants or owners owing across multiple units in 1 group", () => {
    const mockPending: PendingPayerItem[] = [
      {
        unitId: "u1",
        buildingId: "b1",
        buildingName: "RYHAN SQUARE A BLOCK",
        unitNumber: "GF-1",
        unitType: "flat",
        isVacant: false,
        owner: null,
        tenant: { name: "Ramesh Kumar", whatsapp: "9876543210" },
        recipientRole: "tenant",
        maintenanceDuePaise: 200000,
        electricityDuePaise: 0,
        adjustmentDuePaise: 0,
        priorDuesPaise: 0,
        totalDuePaise: 200000,
        unpaidBillsCount: 1,
        earliestDueDate: null,
        isOverdue: false,
        hasUnverifiedImported: false,
        meterReading: null,
      },
      {
        unitId: "u2",
        buildingId: "b2",
        buildingName: "LONDON HOUSE 3",
        unitNumber: "Shop 1",
        unitType: "shop",
        isVacant: false,
        owner: null,
        tenant: { name: "ramesh   kumar", whatsapp: "+91 98765 43210" },
        recipientRole: "tenant",
        maintenanceDuePaise: 300000,
        electricityDuePaise: 50000,
        adjustmentDuePaise: 0,
        priorDuesPaise: 0,
        totalDuePaise: 350000,
        unpaidBillsCount: 2,
        earliestDueDate: null,
        isOverdue: false,
        hasUnverifiedImported: false,
        meterReading: null,
      },
    ];

    const groups = findSameTenantGroups(mockPending);
    expect(groups).toHaveLength(1);
    expect(groups[0].unitIds).toEqual(["u1", "u2"]);
    expect(groups[0].totalDuePaise).toBe(550000);
  });
});
