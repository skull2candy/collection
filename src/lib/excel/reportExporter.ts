import ExcelJS from "exceljs";
import { todayIST } from "@/lib/dates";
import { paiseToRupees } from "@/lib/money";

export type ReportColumnType = "text" | "inr" | "date" | "integer" | "percent" | "boolean";

export interface ReportColumn {
  key: string;
  header: string;
  type: ReportColumnType;
  width?: number;
  sumTotal?: boolean;
}

export interface ReportExportPayload {
  sheetName: string;
  title: string;
  subtitle?: string;
  columns: ReportColumn[];
  rows: Array<Record<string, string | number | boolean | null | undefined>>;
}

function toExcelDate(isoDate: string): Date | string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function colLetter(colIdx: number): string {
  let s = "";
  let n = colIdx;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFE2E8F0" } },
  left: { style: "thin", color: { argb: "FFE2E8F0" } },
  bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
  right: { style: "thin", color: { argb: "FFE2E8F0" } },
};

export function addFormattedReportSheet(
  wb: ExcelJS.Workbook,
  payload: ReportExportPayload
): ExcelJS.Worksheet {
  const safeSheetName = payload.sheetName.slice(0, 31);
  const ws = wb.addWorksheet(safeSheetName);
  const colCount = Math.max(1, payload.columns.length);

  // Title Row
  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = payload.title;
  titleCell.font = { bold: true, size: 14, color: { argb: "FF0F243E" } };
  ws.getRow(1).height = 24;

  let headerRowNum = 3;
  if (payload.subtitle) {
    ws.mergeCells(2, 1, 2, colCount);
    const subCell = ws.getCell(2, 1);
    subCell.value = payload.subtitle;
    subCell.font = { size: 10, color: { argb: "FF475569" } };
    headerRowNum = 4;
  }

  // Header row
  const headerRow = ws.getRow(headerRowNum);
  payload.columns.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = col.header;
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF0F243E" },
    };
    cell.alignment = {
      horizontal:
        col.type === "inr" || col.type === "integer" || col.type === "percent"
          ? "right"
          : "left",
      vertical: "middle",
    };
    cell.border = THIN_BORDER;
    ws.getColumn(i + 1).width = col.width ?? 18;
  });
  headerRow.height = 24;

  ws.views = [{ state: "frozen", ySplit: headerRowNum }];
  ws.autoFilter = {
    from: { row: headerRowNum, column: 1 },
    to: { row: headerRowNum, column: colCount },
  };

  const firstDataRow = headerRowNum + 1;

  // Data rows
  payload.rows.forEach((row, idx) => {
    const r = ws.getRow(firstDataRow + idx);
    const isEven = idx % 2 === 1;
    payload.columns.forEach((col, cIdx) => {
      const cell = r.getCell(cIdx + 1);
      const val = row[col.key];
      cell.border = THIN_BORDER;
      if (isEven) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF8FAFC" },
        };
      }

      if (val === null || val === undefined || val === "") {
        cell.value = null;
      } else if (col.type === "inr") {
        cell.value = paiseToRupees(Number(val));
        cell.numFmt = "₹#,##0.00";
        cell.alignment = { horizontal: "right" };
      } else if (col.type === "integer") {
        cell.value = Number(val);
        cell.numFmt = "#,##0";
        cell.alignment = { horizontal: "right" };
      } else if (col.type === "percent") {
        // Expect percentage like 42.5 -> store 0.425 with 0.0% format
        cell.value = Number(val) / 100;
        cell.numFmt = "0.0%";
        cell.alignment = { horizontal: "right" };
      } else if (col.type === "boolean") {
        cell.value = Boolean(val) ? "Yes" : "No";
      } else if (col.type === "date") {
        cell.value = toExcelDate(String(val));
        cell.numFmt = "dd-mmm-yyyy";
      } else {
        cell.value = String(val);
      }
    });
  });

  // Totals row using real Excel SUM formulas
  if (payload.rows.length > 0 && payload.columns.some((c) => c.sumTotal)) {
    const lastDataRow = firstDataRow + payload.rows.length - 1;
    const totalRow = ws.getRow(lastDataRow + 1);
    totalRow.height = 22;
    payload.columns.forEach((col, cIdx) => {
      const cell = totalRow.getCell(cIdx + 1);
      cell.font = { bold: true, size: 10 };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE2E8F0" },
      };
      cell.border = THIN_BORDER;
      if (cIdx === 0) {
        cell.value = "TOTAL";
      } else if (col.sumTotal) {
        const letter = colLetter(cIdx + 1);
        cell.value = { formula: `SUM(${letter}${firstDataRow}:${letter}${lastDataRow})` };
        cell.numFmt = col.type === "inr" ? "₹#,##0.00" : "#,##0";
        cell.alignment = { horizontal: "right" };
      }
    });
  }

  return ws;
}

/**
 * Generate a single-sheet .xlsx workbook.
 */
export async function generateReportXlsx(payload: ReportExportPayload): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Building Billing & Collections";
  wb.created = new Date();
  addFormattedReportSheet(wb, payload);
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf);
}

export interface InDepthWorkbookInput {
  filterSummary: string;
  cards: {
    totalBilledPaise: number;
    billedMaintenancePaise: number;
    billedElectricityPaise: number;
    totalCollectedPaise: number;
    collectedMaintenancePaise: number;
    collectedElectricityPaise: number;
    confirmedOutstandingPaise: number;
    confirmedMaintDuePaise: number;
    confirmedElecDuePaise: number;
    unreconciledImportedPaise: number;
    collectionRatePct: number;
    overduePaise: number;
    overdueBillsCount: number;
    reviewBillsCount: number;
    unitsCount: number;
    vacantUnitsCount: number;
  };
  paymentModeBreakdown: {
    cashPaise: number;
    upiPaise: number;
    bankTransferPaise: number;
    chequePaise: number;
  };
  monthlyChart: Array<{
    month: string;
    billedPaise: number;
    collectedPaise: number;
  }>;
  sheets: ReportExportPayload[];
}

/**
 * Generate an in-depth multi-sheet executive .xlsx workbook with Executive Summary,
 * Building Summary, Tenant & Owner Need-to-Pay list, Bills Register, Collections, and Ledger.
 */
export async function generateInDepthWorkbookXlsx(
  input: InDepthWorkbookInput
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Building Billing & Collections";
  wb.created = new Date();

  const exec = wb.addWorksheet("Executive Summary");
  exec.getColumn(1).width = 34;
  exec.getColumn(2).width = 22;
  exec.getColumn(3).width = 22;
  exec.getColumn(4).width = 20;

  exec.mergeCells("A1:D1");
  exec.getCell("A1").value = "Building Billing & Collections — In-Depth Management Report";
  exec.getCell("A1").font = { bold: true, size: 15, color: { argb: "FF0F243E" } };
  exec.getRow(1).height = 26;

  exec.mergeCells("A2:D2");
  exec.getCell("A2").value = `Generated (Asia/Kolkata): ${todayIST()}   |   Filters: ${input.filterSummary}`;
  exec.getCell("A2").font = { size: 10, color: { argb: "FF475569" } };

  // Section 1: Financial KPI Scorecard
  const kpiHeader = exec.getRow(4);
  ["Financial KPI", "Amount (₹) / Count", "Maintenance / Detail", "Electricity / Note"].forEach(
    (h, idx) => {
      const c = kpiHeader.getCell(idx + 1);
      c.value = h;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F243E" } };
      c.border = THIN_BORDER;
    }
  );
  kpiHeader.height = 22;

  const kpiRows: Array<{
    label: string;
    val: number | { formula: string };
    type: "inr" | "integer" | "percent";
    col3: number | string | null;
    col4: number | string | null;
  }> = [
    {
      label: "Total Billed",
      val: paiseToRupees(input.cards.totalBilledPaise),
      type: "inr",
      col3: paiseToRupees(input.cards.billedMaintenancePaise),
      col4: paiseToRupees(input.cards.billedElectricityPaise),
    },
    {
      label: "Total Collected",
      val: paiseToRupees(input.cards.totalCollectedPaise),
      type: "inr",
      col3: paiseToRupees(input.cards.collectedMaintenancePaise),
      col4: paiseToRupees(input.cards.collectedElectricityPaise),
    },
    {
      label: "Collection Rate %",
      val: { formula: "IFERROR(B6/B5,0)" },
      type: "percent",
      col3: "Collected / Billed",
      col4: "",
    },
    {
      label: "Confirmed Outstanding",
      val: paiseToRupees(input.cards.confirmedOutstandingPaise),
      type: "inr",
      col3: paiseToRupees(input.cards.confirmedMaintDuePaise),
      col4: paiseToRupees(input.cards.confirmedElecDuePaise),
    },
    {
      label: "Imported Awaiting Reconciliation",
      val: paiseToRupees(input.cards.unreconciledImportedPaise),
      type: "inr",
      col3: "Unverified Excel balances",
      col4: "",
    },
    {
      label: "Overdue Past Due Date",
      val: paiseToRupees(input.cards.overduePaise),
      type: "inr",
      col3: `${input.cards.overdueBillsCount} overdue bills`,
      col4: "",
    },
    {
      label: "Total Units Tracked",
      val: input.cards.unitsCount,
      type: "integer",
      col3: `${input.cards.vacantUnitsCount} vacant`,
      col4: `${input.cards.reviewBillsCount} need review`,
    },
  ];

  kpiRows.forEach((kr, idx) => {
    const r = exec.getRow(5 + idx);
    r.getCell(1).value = kr.label;
    r.getCell(1).font = { bold: true };
    r.getCell(2).value = kr.val;
    r.getCell(2).numFmt =
      kr.type === "inr" ? "₹#,##0.00" : kr.type === "percent" ? "0.0%" : "#,##0";
    r.getCell(2).alignment = { horizontal: "right" };
    r.getCell(3).value = kr.col3;
    if (typeof kr.col3 === "number") {
      r.getCell(3).numFmt = "₹#,##0.00";
      r.getCell(3).alignment = { horizontal: "right" };
    }
    r.getCell(4).value = kr.col4;
    if (typeof kr.col4 === "number") {
      r.getCell(4).numFmt = "₹#,##0.00";
      r.getCell(4).alignment = { horizontal: "right" };
    }
    for (let c = 1; c <= 4; c++) r.getCell(c).border = THIN_BORDER;
  });

  // Section 2: Payment Mode Breakdown
  const modeStart = 14;
  const modeHeader = exec.getRow(modeStart);
  ["Payment Mode", "Collected (₹)", "Share %", ""].forEach((h, idx) => {
    const c = modeHeader.getCell(idx + 1);
    c.value = h;
    if (h) {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F243E" } };
      c.border = THIN_BORDER;
    }
  });
  const modes = [
    ["UPI", paiseToRupees(input.paymentModeBreakdown.upiPaise)],
    ["Cash", paiseToRupees(input.paymentModeBreakdown.cashPaise)],
    ["Bank Transfer", paiseToRupees(input.paymentModeBreakdown.bankTransferPaise)],
    ["Cheque", paiseToRupees(input.paymentModeBreakdown.chequePaise)],
  ] as const;

  const modeTotalRow = modeStart + 1 + modes.length;
  modes.forEach(([label, amt], idx) => {
    const rowNum = modeStart + 1 + idx;
    const r = exec.getRow(rowNum);
    r.getCell(1).value = label;
    r.getCell(2).value = amt;
    r.getCell(2).numFmt = "₹#,##0.00";
    r.getCell(2).alignment = { horizontal: "right" };
    r.getCell(3).value = { formula: `IFERROR(B${rowNum}/$B$${modeTotalRow},0)` };
    r.getCell(3).numFmt = "0.0%";
    r.getCell(3).alignment = { horizontal: "right" };
    for (let c = 1; c <= 3; c++) r.getCell(c).border = THIN_BORDER;
  });
  const mTot = exec.getRow(modeTotalRow);
  mTot.getCell(1).value = "TOTAL COLLECTED";
  mTot.getCell(1).font = { bold: true };
  mTot.getCell(2).value = { formula: `SUM(B${modeStart + 1}:B${modeTotalRow - 1})` };
  mTot.getCell(2).numFmt = "₹#,##0.00";
  mTot.getCell(2).font = { bold: true };
  mTot.getCell(3).value = { formula: `SUM(C${modeStart + 1}:C${modeTotalRow - 1})` };
  mTot.getCell(3).numFmt = "0.0%";
  mTot.getCell(3).font = { bold: true };
  for (let c = 1; c <= 3; c++) {
    mTot.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    mTot.getCell(c).border = THIN_BORDER;
  }

  // Section 3: Monthly Billed vs Collected
  const mStart = modeTotalRow + 3;
  const mHeader = exec.getRow(mStart);
  ["Billing Month", "Billed (₹)", "Collected (₹)", "Collection %"].forEach((h, idx) => {
    const c = mHeader.getCell(idx + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F243E" } };
    c.border = THIN_BORDER;
  });
  input.monthlyChart.forEach((m, idx) => {
    const rowNum = mStart + 1 + idx;
    const r = exec.getRow(rowNum);
    r.getCell(1).value = m.month;
    r.getCell(2).value = paiseToRupees(m.billedPaise);
    r.getCell(2).numFmt = "₹#,##0.00";
    r.getCell(3).value = paiseToRupees(m.collectedPaise);
    r.getCell(3).numFmt = "₹#,##0.00";
    r.getCell(4).value = { formula: `IFERROR(C${rowNum}/B${rowNum},0)` };
    r.getCell(4).numFmt = "0.0%";
    for (let c = 1; c <= 4; c++) r.getCell(c).border = THIN_BORDER;
  });

  // Add all detailed report sheets
  for (const sheet of input.sheets) {
    addFormattedReportSheet(wb, sheet);
  }

  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf);
}
