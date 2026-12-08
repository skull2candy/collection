import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  renderBuildingComparisonChartPng,
  renderModeAndMonthlyChartPng,
} from "../src/lib/excel/chartRenderer";
import { generateInDepthWorkbookXlsx } from "../src/lib/excel/reportExporter";

describe("In-Depth Excel Export with Charts, Combined Sheets & Screenshot Links", () => {
  it("renders valid PNG chart images and embeds Charts & Visuals plus clickable screenshot hyperlinks in .xlsx", async () => {
    const bChart = renderBuildingComparisonChartPng([
      {
        buildingName: "RYHAN SQUARE B BLOCK",
        totalBilledPaise: 5110000,
        totalCollectedPaise: 2400000,
        confirmedOutstandingPaise: 2710000,
        unreconciledImportedPaise: 0,
        collectionRatePct: 47,
      },
      {
        buildingName: "RYHAN SQUARE A BLOCK",
        totalBilledPaise: 3200000,
        totalCollectedPaise: 2800000,
        confirmedOutstandingPaise: 400000,
        unreconciledImportedPaise: 0,
        collectionRatePct: 87.5,
      },
    ]);
    const mChart = renderModeAndMonthlyChartPng(
      {
        upiPaise: 3000000,
        cashPaise: 1200000,
        bankTransferPaise: 800000,
        chequePaise: 200000,
      },
      [{ month: "2026-11", billedPaise: 8310000, collectedPaise: 5200000 }]
    );

    // Valid PNG magic bytes
    expect(bChart.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71]))).toBe(true);
    expect(mChart.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71]))).toBe(true);

    const xlsxBytes = await generateInDepthWorkbookXlsx({
      filterSummary: "Building: All",
      cards: {
        totalBilledPaise: 8310000,
        billedMaintenancePaise: 4000000,
        billedElectricityPaise: 4310000,
        totalCollectedPaise: 5200000,
        collectedMaintenancePaise: 3000000,
        collectedElectricityPaise: 2200000,
        confirmedOutstandingPaise: 3110000,
        confirmedMaintDuePaise: 1000000,
        confirmedElecDuePaise: 2110000,
        unreconciledImportedPaise: 0,
        collectionRatePct: 62.6,
        overduePaise: 1200000,
        overdueBillsCount: 4,
        reviewBillsCount: 0,
        unitsCount: 40,
        vacantUnitsCount: 1,
      },
      paymentModeBreakdown: {
        upiPaise: 3000000,
        cashPaise: 1200000,
        bankTransferPaise: 800000,
        chequePaise: 200000,
      },
      monthlyChart: [{ month: "2026-11", billedPaise: 8310000, collectedPaise: 5200000 }],
      buildingChart: [
        {
          buildingName: "RYHAN SQUARE B BLOCK",
          totalBilledPaise: 5110000,
          totalCollectedPaise: 2400000,
          confirmedOutstandingPaise: 2710000,
          unreconciledImportedPaise: 0,
          collectionRatePct: 47,
        },
      ],
      sheets: [
        {
          sheetName: "Combined All Buildings",
          title: "Combined Master",
          columns: [
            { key: "buildingName", header: "Building", type: "text" },
            { key: "unitNumber", header: "Unit", type: "text" },
            { key: "totalPaidPaise", header: "Paid (₹)", type: "inr", sumTotal: true },
            { key: "screenshotUrl", header: "Screenshot Link", type: "link" },
          ],
          rows: [
            {
              buildingName: "RYHAN SQUARE B BLOCK",
              unitNumber: "UG-1",
              totalPaidPaise: 200000,
              screenshotUrl: "https://example.com/api/collections/11111111-1111-1111-1111-111111111111/screenshot",
            },
          ],
        },
      ],
    });

    const wb = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb.xlsx.load(xlsxBytes as any);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Executive Summary",
      "Charts & Visuals",
      "Combined All Buildings",
    ]);

    const combined = wb.getWorksheet("Combined All Buildings")!;
    const linkVal = combined.getCell(4, 4).value as { text: string; hyperlink: string };
    expect(linkVal.text).toBe("View Screenshot");
    expect(linkVal.hyperlink).toContain("/api/collections/");
    expect(wb.getWorksheet("Charts & Visuals")!.getImages().length).toBeGreaterThanOrEqual(2);
  });
});
