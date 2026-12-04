import ExcelJS from "exceljs";
import { paiseToRupees } from "@/lib/money";

export type ReportColumnType = "text" | "inr" | "date" | "integer";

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

/**
 * Generate a real .xlsx workbook with typed numeric INR cells, real Excel date cells, and SUM totals.
 */
export async function generateReportXlsx(payload: ReportExportPayload): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Building Billing & Collections";
  wb.created = new Date();

  const ws = wb.addWorksheet(payload.sheetName.slice(0, 31));
  const colCount = payload.columns.length;

  // Title Row
  ws.mergeCells(1, 1, 1, Math.max(1, colCount));
  const titleCell = ws.getCell(1, 1);
  titleCell.value = payload.title;
  titleCell.font = { bold: true, size: 14, color: { argb: "FF0F243E" } };

  let headerRowNum = 3;
  if (payload.subtitle) {
    ws.mergeCells(2, 1, 2, Math.max(1, colCount));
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
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF0F243E" },
    };
    cell.alignment = {
      horizontal: col.type === "inr" || col.type === "integer" ? "right" : "left",
      vertical: "middle",
    };
    ws.getColumn(i + 1).width = col.width ?? 18;
  });
  headerRow.height = 24;

  const firstDataRow = headerRowNum + 1;

  // Data rows
  payload.rows.forEach((row, idx) => {
    const r = ws.getRow(firstDataRow + idx);
    payload.columns.forEach((col, cIdx) => {
      const cell = r.getCell(cIdx + 1);
      const val = row[col.key];
      if (val === null || val === undefined || val === "") {
        cell.value = null;
      } else if (col.type === "inr") {
        // Expect input in paise -> export exact numeric rupees
        cell.value = paiseToRupees(Number(val));
        cell.numFmt = "₹#,##0.00";
        cell.alignment = { horizontal: "right" };
      } else if (col.type === "integer") {
        cell.value = Number(val);
        cell.numFmt = "#,##0";
        cell.alignment = { horizontal: "right" };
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
    payload.columns.forEach((col, cIdx) => {
      const cell = totalRow.getCell(cIdx + 1);
      cell.font = { bold: true };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE2E8F0" },
      };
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

  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf);
}
