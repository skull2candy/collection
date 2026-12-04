import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseNovemberWorkbooks } from "../src/lib/excel/novemberImporter";

const SAMPLE_DIR = path.resolve(process.cwd(), "sample-workbooks");

function loadSample(name: string) {
  return {
    fileName: name,
    buffer: readFileSync(path.join(SAMPLE_DIR, name)),
  };
}

describe("November 2026 Excel Workbook Importer", () => {
  it("parses and reconciles all 116 November source entries across 4 buildings", async () => {
    const preview = await parseNovemberWorkbooks([
      loadSample("54 A Kailasha Electricity.xlsx"),
      loadSample("Ryhan Square C Block.xlsx"),
      loadSample("Square A Maintenance.xlsx"),
      loadSample("London 3.xlsx"),
    ]);

    expect(preview.reconciliation.totalEntries).toBe(116);
    expect(preview.reconciliation.combined).toBe(35);
    expect(preview.reconciliation.maintenance_only).toBe(51);
    expect(preview.reconciliation.electricity_only).toBe(29);
    expect(preview.reconciliation.waived).toBe(1);

    const kailasha = preview.buildings.find((b) => b.buildingCode === "KAILASHA")!;
    expect(kailasha.counts.total).toBe(28);
    expect(kailasha.counts.electricity_only).toBe(28);
    expect(kailasha.totals.electricityPaise).toBe(3558000);
    expect(kailasha.totals.priorDuesPaise).toBe(837000);

    const kailashaA2 = kailasha.entries.find((e) => e.normalizedUnitNumber === "A2")!;
    expect(kailashaA2.classification).toBe("electricity_only");
    expect(kailashaA2.printedUnits).toBe(0);
    expect(kailashaA2.electricityAmountPaise).toBe(0);

    const kailashaF1 = kailasha.entries.find((e) => e.normalizedUnitNumber === "F1")!;
    expect(kailashaF1.pastReading).toBe(671);
    expect(kailashaF1.presentReading).toBe(858);
    expect(kailashaF1.computedUnits).toBe(187);
    expect(kailashaF1.printedUnits).toBe(671);
    expect(kailashaF1.electricityAmountPaise).toBe(671000);
    expect(kailashaF1.hasArithmeticMismatch).toBe(true);
    expect(kailashaF1.resolutionStatus).toBe("needs_review");

    const ryhan = preview.buildings.find((b) => b.buildingCode === "RYHAN_C")!;
    expect(ryhan.counts.total).toBe(43);
    expect(ryhan.counts.combined).toBe(4);
    expect(ryhan.counts.maintenance_only).toBe(39);
    expect(ryhan.missingUnitsNotice.some((m) => m.includes("304"))).toBe(true);
    const ryhan403 = ryhan.entries.find((e) => e.normalizedUnitNumber === "403")!;
    expect(ryhan403.isVacantHint).toBe(true);
    expect(ryhan403.classification).toBe("maintenance_only");
    expect(ryhan403.maintenanceAmountPaise).toBe(200000);
    expect(ryhan403.dueDate).toBe("2026-12-07");

    const squareA = preview.buildings.find((b) => b.buildingCode === "SQUARE_A")!;
    expect(squareA.counts.total).toBe(20);
    expect(squareA.counts.combined).toBe(7);
    expect(squareA.counts.maintenance_only).toBe(11);
    expect(squareA.counts.electricity_only).toBe(1);
    expect(squareA.counts.waived).toBe(1);
    const sq4th2 = squareA.entries.find((e) => e.normalizedUnitNumber === "4th2")!;
    expect(sq4th2.classification).toBe("electricity_only");
    expect(sq4th2.electricityAmountPaise).toBe(107000);
    expect(sq4th2.maintenanceAmountPaise).toBe(0);
    const sqUg1 = squareA.entries.find((e) => e.normalizedUnitNumber === "UG-1")!;
    expect(sqUg1.classification).toBe("waived");
    expect(sqUg1.pastReading).toBe(6469);
    expect(sqUg1.presentReading).toBe(6614);
    expect(sqUg1.printedTotalPaise).toBe(0);

    const london = preview.buildings.find((b) => b.buildingCode === "LONDON_3")!;
    expect(london.counts.total).toBe(25);
    expect(london.counts.combined).toBe(24);
    expect(london.counts.maintenance_only).toBe(1);
    const londonTf1 = london.entries.find((e) => e.normalizedUnitNumber === "TF-1")!;
    expect(londonTf1.classification).toBe("maintenance_only");
    expect(londonTf1.maintenanceAmountPaise).toBe(200000);
    expect(londonTf1.electricityAmountPaise).toBe(0);
    expect(londonTf1.meterNote).toContain("8704 Units Paid");
    const london4th45 = london.entries.find((e) => e.normalizedUnitNumber === "4th,4,5")!;
    expect(london4th45.resolutionStatus).toBe("needs_review");
    const londonUnnumbered = london.entries.find((e) => e.normalizedUnitNumber === null)!;
    expect(londonUnnumbered.occupantNameHint).toBe("bhupender ji");
    expect(londonUnnumbered.resolutionStatus).toBe("needs_review");
  });
});
