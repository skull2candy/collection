import ExcelJS from "exceljs";
import { parseDottedDate } from "@/lib/dates";
import { rupeesToPaise } from "@/lib/money";
import type {
  BillingMode,
  BuildingCode,
  BuildingImportPreview,
  CellRefMap,
  ParsedImportEntry,
  UnitType,
  ValidationMessage,
  WorkbookImportPreview,
} from "@/types/domain";

export interface WorkbookFileInput {
  fileName: string;
  buffer: ArrayBuffer | Buffer | Uint8Array;
}

interface CellRead {
  value: string | number | null;
  formula: string | null;
  text: string;
}

function readCell(ws: ExcelJS.Worksheet, row: number, col: number): CellRead {
  const cell = ws.getCell(row, col);
  const raw = cell.value;
  if (raw === null || raw === undefined) {
    return { value: null, formula: null, text: "" };
  }
  if (typeof raw === "object" && ("formula" in raw || "sharedFormula" in raw || "result" in raw)) {
    const obj = raw as { formula?: string; sharedFormula?: string; result?: unknown };
    const res = obj.result ?? cell.result;
    const val = typeof res === "number" || typeof res === "string" ? res : null;
    return {
      value: val,
      formula: obj.formula ?? obj.sharedFormula ?? null,
      text: val === null ? "" : String(val).trim(),
    };
  }
  if (typeof raw === "object" && "richText" in raw && Array.isArray(raw.richText)) {
    const txt = raw.richText.map((r) => r.text).join("").trim();
    return { value: txt, formula: null, text: txt };
  }
  if (typeof raw === "number") {
    return { value: raw, formula: null, text: String(raw) };
  }
  const str = String(raw).trim();
  return { value: str, formula: null, text: str };
}

function colLetter(col: number): string {
  let s = "";
  let n = col;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function coord(sheet: string, row: number, col: number): string {
  return `${sheet}!${colLetter(col)}${row}`;
}

function parseNumber(val: string | number | null): number | null {
  if (val === null || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  const cleaned = val.replace(/[₹,\s]/g, "");
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function normalizeUnitLabel(buildingCode: BuildingCode, raw: string | null): {
  normalized: string | null;
  unitTypeHint: UnitType;
  changedNote?: string;
} {
  if (!raw) return { normalized: null, unitTypeHint: "flat" };
  const trimmed = raw.trim();
  if (!trimmed) return { normalized: null, unitTypeHint: "flat" };

  if (buildingCode === "KAILASHA") {
    const cleaned = trimmed.replace(/,/g, "").replace(/-/g, "").toUpperCase();
    return {
      normalized: cleaned,
      unitTypeHint: "flat",
      changedNote:
        cleaned !== trimmed
          ? `Normalized source label "${trimmed}" to "${cleaned}"`
          : undefined,
    };
  }

  if (buildingCode === "RYHAN_C") {
    return { normalized: trimmed.toUpperCase(), unitTypeHint: "flat" };
  }

  // Square A & London 3 canonicalization
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("shop")) {
    const numMatch = trimmed.match(/shop\s*(\d+)/i);
    const label = numMatch ? `Shop ${numMatch[1]}` : "Shop";
    return { normalized: label, unitTypeHint: "shop" };
  }

  if (trimmed === "4th,4,5") {
    return { normalized: "4th,4,5", unitTypeHint: "combined" };
  }

  // Normalize GF/UG/FF/SF/TF with canonical hyphen e.g. Ug-1 -> UG-1, ff5 -> FF-5, tf-4 -> TF-4
  const floorPrefixMatch = trimmed.match(/^(gf|ug|ff|sf|tf)\s*-?\s*(\d+)$/i);
  if (floorPrefixMatch) {
    return {
      normalized: `${floorPrefixMatch[1].toUpperCase()}-${floorPrefixMatch[2]}`,
      unitTypeHint: "flat",
    };
  }

  // 4th1, 5th3, 6th1
  const ordinalMatch = trimmed.match(/^(\d+th)\s*-?\s*(\d+)$/i);
  if (ordinalMatch) {
    return {
      normalized: `${ordinalMatch[1].toLowerCase()}${ordinalMatch[2]}`,
      unitTypeHint: "flat",
    };
  }

  return { normalized: trimmed, unitTypeHint: "flat" };
}

function detectWorkbookTarget(fileName: string, sheetNames: string[]): {
  buildingCode: BuildingCode;
  buildingName: string;
  targetSheet: string;
  layoutType: "row_register" | "invoice_block";
} | null {
  const lowerName = fileName.toLowerCase();
  if (lowerName.includes("kailasha")) {
    const sheet = sheetNames.find((s) => s.trim().toLowerCase() === "nov26") ?? "Nov26";
    return {
      buildingCode: "KAILASHA",
      buildingName: "KAILASHA",
      targetSheet: sheet,
      layoutType: "row_register",
    };
  }
  if (
    lowerName.includes("b square") ||
    lowerName.includes("bsquare") ||
    lowerName.includes("square b")
  ) {
    const sheet =
      sheetNames.find((s) => /nov/i.test(s)) ?? sheetNames[0] ?? "Nov 26";
    return {
      buildingCode: "B_SQUARE",
      buildingName: "RYHAN SQUARE B BLOCK",
      targetSheet: sheet,
      layoutType: "invoice_block",
    };
  }
  if (lowerName.includes("square a")) {
    const sheet = sheetNames.find((s) => s.trim().toLowerCase() === "nov 26") ?? "nov 26";
    return {
      buildingCode: "SQUARE_A",
      buildingName: "RYHAN SQUARE A BLOCK",
      targetSheet: sheet,
      layoutType: "invoice_block",
    };
  }
  if (lowerName.includes("ryhan")) {
    const sheet = sheetNames.find((s) => s.trim().toLowerCase() === "nov 26") ?? "Nov 26";
    return {
      buildingCode: "RYHAN_C",
      buildingName: "RYHAN SQUARE C BLOCK",
      targetSheet: sheet,
      layoutType: "invoice_block",
    };
  }
  if (lowerName.includes("london")) {
    const sheet = sheetNames.find((s) => s.trim().toLowerCase() === "nov 26") ?? "Nov 26";
    return {
      buildingCode: "LONDON_3",
      buildingName: "LONDON HOUSE 3",
      targetSheet: sheet,
      layoutType: "invoice_block",
    };
  }
  return null;
}

function parseKailashaSheet(
  ws: ExcelJS.Worksheet,
  fileName: string,
  sheetName: string
): BuildingImportPreview {
  const entries: ParsedImportEntry[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const flatCell = readCell(ws, r, 1);
    if (!flatCell.text) continue;
    // Skip summary rows
    if (/total/i.test(flatCell.text)) continue;

    const pastCell = readCell(ws, r, 2);
    const presentCell = readCell(ws, r, 3);
    const unitsCell = readCell(ws, r, 4);
    const rateCell = readCell(ws, r, 5);
    const amountCell = readCell(ws, r, 6);
    const priorCell = readCell(ws, r, 7);
    const totalCell = readCell(ws, r, 8);
    const receivedCell = readCell(ws, r, 9);

    const pastReading = parseNumber(pastCell.value);
    const presentReading = parseNumber(presentCell.value);
    const printedUnits = parseNumber(unitsCell.value);
    const rateRupees = parseNumber(rateCell.value) ?? 10;
    const ratePaise = rupeesToPaise(rateRupees);
    const elecRupees = parseNumber(amountCell.value) ?? 0;
    const priorRupees = parseNumber(priorCell.value) ?? 0;
    const totalRupees = parseNumber(totalCell.value) ?? elecRupees + priorRupees;

    const computedUnits =
      pastReading !== null && presentReading !== null ? presentReading - pastReading : null;

    const norm = normalizeUnitLabel("KAILASHA", flatCell.text);
    const validationMessages: ValidationMessage[] = [];

    if (norm.changedNote) {
      validationMessages.push({
        level: "info",
        code: "UNIT_NORMALIZED",
        message: norm.changedNote,
        cellRef: coord(sheetName, r, 1),
      });
    }

    let hasMismatch = false;
    if (computedUnits !== null && printedUnits !== null && computedUnits !== printedUnits) {
      hasMismatch = true;
      validationMessages.push({
        level: "warning",
        code: "UNIT_DIFF_MISMATCH",
        message: `Readings ${pastReading} → ${presentReading} imply ${computedUnits} units (${rupeesToPaise(computedUnits * rateRupees) / 100} INR), while workbook lists ${printedUnits} units and ₹${elecRupees.toLocaleString("en-IN")}. Preserved printed values for review.`,
        cellRef: coord(sheetName, r, 4),
      });
    }

    const expectedElecRupees = printedUnits !== null ? printedUnits * rateRupees : elecRupees;
    if (Math.abs(expectedElecRupees - elecRupees) > 0.01) {
      hasMismatch = true;
      validationMessages.push({
        level: "warning",
        code: "AMOUNT_MISMATCH",
        message: `Printed units × rate (${printedUnits} × ₹${rateRupees} = ₹${expectedElecRupees}) differs from printed amount ₹${elecRupees}.`,
        cellRef: coord(sheetName, r, 6),
      });
    }

    if (printedUnits === 0 && elecRupees === 0) {
      validationMessages.push({
        level: "info",
        code: "ZERO_USAGE",
        message: "Zero electricity usage recorded for November.",
        cellRef: coord(sheetName, r, 4),
      });
    }

    if (priorRupees > 0) {
      validationMessages.push({
        level: "info",
        code: "PRIOR_DUES_SEPARATE",
        message: `Prior Oct pending ₹${priorRupees.toLocaleString("en-IN")} stored separately as unverified opening balance (no double import).`,
        cellRef: coord(sheetName, r, 7),
      });
    }

    if (!receivedCell.text) {
      validationMessages.push({
        level: "info",
        code: "RECEIPT_UNVERIFIED",
        message: "Received column is blank — no payment receipt created; balance remains unverified.",
        cellRef: coord(sheetName, r, 9),
      });
    }

    const cellRefs: CellRefMap = {
      unit: coord(sheetName, r, 1),
      past: coord(sheetName, r, 2),
      present: coord(sheetName, r, 3),
      units: coord(sheetName, r, 4),
      rate: coord(sheetName, r, 5),
      electricity: coord(sheetName, r, 6),
      priorDues: coord(sheetName, r, 7),
      total: coord(sheetName, r, 8),
      received: coord(sheetName, r, 9),
      blockRange: `${coord(sheetName, r, 1)}:${colLetter(9)}${r}`,
    };

    entries.push({
      sourceKey: `KAILASHA:2026-11:${sheetName}:R${r}:${norm.normalized}`,
      buildingCode: "KAILASHA",
      buildingName: "KAILASHA",
      sourceFileName: fileName,
      sheetName,
      layoutType: "row_register",
      rawUnitLabel: flatCell.text,
      normalizedUnitNumber: norm.normalized,
      unitTypeHint: "flat",
      classification: "electricity_only",
      isVacantHint: false,
      occupantNameHint: null,
      meterNote: null,
      pastReading,
      presentReading,
      printedUnits,
      computedUnits,
      ratePaise,
      electricityAmountPaise: rupeesToPaise(elecRupees),
      maintenanceAmountPaise: 0,
      priorDuesPaise: rupeesToPaise(priorRupees),
      printedTotalPaise: rupeesToPaise(totalRupees),
      dueDate: null,
      latePenaltyPerDayPaise: null,
      receivedRaw: receivedCell.text || null,
      cellRefs,
      validationMessages,
      hasArithmeticMismatch: hasMismatch,
      resolutionStatus: hasMismatch ? "needs_review" : "ready",
      rawPayload: {
        row: r,
        flat: flatCell.text,
        past: pastReading,
        present: presentReading,
        units: printedUnits,
        rate: rateRupees,
        amount: elecRupees,
        octPending: priorRupees,
        total: totalRupees,
        received: receivedCell.text || null,
      },
    });
  }

  return summarizeBuildingPreview("KAILASHA", "KAILASHA", fileName, sheetName, "row_register", entries, []);
}

function parseReadingRange(raw: string): {
  a: number;
  b: number;
  past: number;
  present: number;
  reversedOrder: boolean;
} | null {
  const match = raw.match(/(\d+)\s*[-–]\s*(\d+)/);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return {
    a,
    b,
    past: Math.min(a, b),
    present: Math.max(a, b),
    reversedOrder: a > b,
  };
}

function parseRateExpression(raw: string): { units: number; rateRupees: number } | null {
  const match = raw.match(/(\d+(?:\.\d+)?)\s*\*\s*(\d+(?:\.\d+)?)/);
  if (!match) return null;
  return { units: Number(match[1]), rateRupees: Number(match[2]) };
}

interface RawRowCells {
  row: number;
  a: CellRead;
  b: CellRead;
  c: CellRead;
  d: CellRead;
}

function parseInvoiceBlockBuilding(
  ws: ExcelJS.Worksheet,
  buildingCode: Exclude<BuildingCode, "KAILASHA">,
  buildingName: string,
  fileName: string,
  sheetName: string
): BuildingImportPreview {
  const rows: RawRowCells[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const a = readCell(ws, r, 1);
    const b = readCell(ws, r, 2);
    const c = readCell(ws, r, 3);
    const d = readCell(ws, r, 4);
    if (a.text || b.text || c.text || d.text) {
      rows.push({ row: r, a, b, c, d });
    }
  }

  // Segment rows into invoice blocks:
  // A new block begins at:
  // - a row containing "Flat no" in col A, OR
  // - a row where col B contains "Last units / Current Units" (Ryhan Square C Block & Square A), OR
  // - a row where col B is "Maintenance" and col A has a unit label (Square A Shop 1 / Shop 2)
  const blocks: RawRowCells[][] = [];
  let current: RawRowCells[] = [];

  for (const rc of rows) {
    const isFlatHeader = /^flat\s*no$/i.test(rc.a.text);
    const isReadingHeader = /last\s*units\s*\/\s*current\s*units/i.test(rc.b.text);
    const isShopMaintStart =
      Boolean(rc.a.text) && /^maintenance$/i.test(rc.b.text) && parseNumber(rc.d.value) !== null;
    const isDirectUnitReadingStart =
      Boolean(rc.a.text) && !isFlatHeader && !/ji$/i.test(rc.a.text) && parseReadingRange(rc.b.text) !== null;

    if (isFlatHeader || isReadingHeader || isShopMaintStart || isDirectUnitReadingStart) {
      // Avoid splitting when a block already has "Flat no" header immediately followed by unit + "Last Units / Current Units"
      const prev = current[current.length - 1];
      const prevWasOnlyFlatHeader =
        current.length === 1 && /^flat\s*no$/i.test(prev.a.text);
      if ((isReadingHeader || isDirectUnitReadingStart) && prevWasOnlyFlatHeader) {
        current.push(rc);
        continue;
      }

      if (current.length > 0) {
        blocks.push(current);
      }
      current = [rc];
    } else {
      current.push(rc);
    }
  }
  if (current.length > 0) {
    blocks.push(current);
  }

  const entries: ParsedImportEntry[] = [];

  for (const block of blocks) {
    const startRow = block[0].row;
    const endRow = block[block.length - 1].row;
    const validationMessages: ValidationMessage[] = [];
    const cellRefs: CellRefMap = {
      blockRange: `${coord(sheetName, startRow, 1)}:${colLetter(4)}${endRow}`,
    };

    let rawUnitLabel: string | null = null;
    let occupantHint: string | null = null;
    let isVacantHint = false;
    let readingPair: ReturnType<typeof parseReadingRange> = null;
    let meterNote: string | null = null;
    let rateExpr: ReturnType<typeof parseRateExpression> = null;
    let electricityFree = false;
    let maintenanceFree = false;
    let electricityAmountRupees: number | null = null;
    let maintenanceAmountRupees: number | null = null;
    let printedTotalRupees: number | null = null;
    let dueDate: string | null = null;
    let latePenaltyRupees: number | null = null;

    for (const rc of block) {
      const aTxt = rc.a.text;
      const bTxt = rc.b.text;
      const cTxt = rc.c.text;
      const dTxt = rc.d.text;
      const dNum = parseNumber(rc.d.value);

      // Detect unit label or occupant hint in col A
      if (aTxt && !/^flat\s*no$/i.test(aTxt)) {
        if (/ji$/i.test(aTxt)) {
          occupantHint = aTxt;
          cellRefs.occupant = coord(sheetName, rc.row, 1);
        } else if (!rawUnitLabel) {
          rawUnitLabel = aTxt;
          cellRefs.unit = coord(sheetName, rc.row, 1);
        }
      }

      // Detect Vacant hint
      if (/^vacant$/i.test(dTxt)) {
        isVacantHint = true;
        cellRefs.vacant = coord(sheetName, rc.row, 4);
      }

      // Detect Total row (col C says Total / total, or final SUM formula row)
      const isTotalRow =
        /^total$/i.test(cTxt) ||
        (rc.d.formula !== null && /sum\(/i.test(rc.d.formula)) ||
        (rc.row === endRow && !/last\s*(payment|date)/i.test(bTxt) && !/maintenance/i.test(bTxt) && !/late/i.test(bTxt) && dNum !== null && !parseReadingRange(bTxt));

      if (isTotalRow && dNum !== null) {
        printedTotalRupees = dNum;
        cellRefs.total = coord(sheetName, rc.row, 4);
        continue;
      }

      // Detect reading range in col B (e.g. "9030-8863" or "11280-11355")
      const parsedRange = parseReadingRange(bTxt);
      if (parsedRange) {
        readingPair = parsedRange;
        cellRefs.readingRange = coord(sheetName, rc.row, 2);
        if (/^free$/i.test(cTxt)) {
          electricityFree = true;
          electricityAmountRupees = dNum ?? 0;
        } else {
          rateExpr = parseRateExpression(cTxt);
          if (rateExpr) {
            cellRefs.rate = coord(sheetName, rc.row, 3);
          }
          electricityAmountRupees = dNum ?? 0;
        }
        cellRefs.electricity = coord(sheetName, rc.row, 4);
        continue;
      }

      // Detect special meter note (e.g., London 3 TF-1: "8704 Units Paid ")
      if (/units\s*paid/i.test(bTxt)) {
        meterNote = bTxt;
        cellRefs.readingRange = coord(sheetName, rc.row, 2);
        rateExpr = parseRateExpression(cTxt);
        electricityAmountRupees = dNum ?? 0;
        cellRefs.electricity = coord(sheetName, rc.row, 4);
        continue;
      }

      // Detect Due Date ("Last Payment Date ..." or "Paymet Last date ...")
      if (/last\s*(payment|date)|paymet\s*last\s*date/i.test(bTxt)) {
        const parsedDate = parseDottedDate(bTxt);
        if (parsedDate) {
          dueDate = parsedDate;
          cellRefs.dueDate = coord(sheetName, rc.row, 2);
        }
        if (/^free$/i.test(cTxt) || /^free$/i.test(dTxt)) {
          maintenanceFree = true;
          maintenanceAmountRupees = 0;
          cellRefs.maintenance = coord(sheetName, rc.row, 4);
        } else if (dNum !== null && maintenanceAmountRupees === null) {
          // Ryhan 107, Square A, London 3 put maintenance amount on the Last Payment Date row!
          maintenanceAmountRupees = dNum;
          cellRefs.maintenance = coord(sheetName, rc.row, 4);
        }
        continue;
      }

      // Detect Maintenance / M. Charge row
      if (/^(maintenance|m\.\s*charge)$/i.test(bTxt)) {
        if (/^free$/i.test(dTxt)) {
          maintenanceFree = true;
          maintenanceAmountRupees = 0;
          cellRefs.maintenance = coord(sheetName, rc.row, 4);
        } else if (dNum !== null) {
          maintenanceAmountRupees = dNum;
          cellRefs.maintenance = coord(sheetName, rc.row, 4);
        }
        continue;
      }

      // Detect Maintenance amount placed on header row (e.g. Ryhan 406: D194=2000)
      if (/last\s*units\s*\/\s*current\s*units/i.test(bTxt) && dNum !== null && maintenanceAmountRupees === null) {
        maintenanceAmountRupees = dNum;
        cellRefs.maintenance = coord(sheetName, rc.row, 4);
        continue;
      }

      // Detect Late Payment Penalty row
      if (/late\s*payment\s*penalty/i.test(bTxt) || /\b200\s*rs\b/i.test(bTxt)) {
        const pMatch = `${bTxt} ${cTxt}`.match(/(\d+)\s*rs/i);
        if (pMatch) {
          latePenaltyRupees = Number(pMatch[1]);
        }
        if (dNum !== null && printedTotalRupees === null && /total/i.test(cTxt)) {
          printedTotalRupees = dNum;
          cellRefs.total = coord(sheetName, rc.row, 4);
        }
        continue;
      }
    }

    const elecRupees = electricityAmountRupees ?? 0;
    const maintRupees = maintenanceAmountRupees ?? 0;
    const totalRupees = printedTotalRupees ?? elecRupees + maintRupees;

    const norm = normalizeUnitLabel(buildingCode, rawUnitLabel);

    // Determine source classification according to workbook semantics
    let classification: BillingMode;
    const hasElecCharge = elecRupees > 0 || (readingPair !== null && !electricityFree);
    const hasMaintCharge = maintRupees > 0;

    if (electricityFree && maintenanceFree && elecRupees === 0 && maintRupees === 0) {
      classification = "waived";
    } else if (hasElecCharge && hasMaintCharge) {
      classification = "combined";
    } else if (hasMaintCharge && !hasElecCharge) {
      classification = "maintenance_only";
    } else if (hasElecCharge && !hasMaintCharge) {
      classification = "electricity_only";
    } else {
      classification = "waived";
    }

    // Special validation & mismatch checks
    let hasMismatch = false;
    let needsReview = false;

    const computedUnits = readingPair ? readingPair.present - readingPair.past : null;
    const printedUnits = rateExpr ? rateExpr.units : null;
    const ratePaise = rateExpr ? rupeesToPaise(rateExpr.rateRupees) : null;

    if (!norm.normalized) {
      needsReview = true;
      validationMessages.push({
        level: "error",
        code: "MISSING_UNIT_NUMBER",
        message: `Unnumbered entry (${occupantHint ? `occupant hint: "${occupantHint}"` : "no unit label"}) — assign a unit in the review queue.`,
        cellRef: cellRefs.blockRange,
      });
    }

    if (norm.normalized === "4th,4,5") {
      needsReview = true;
      validationMessages.push({
        level: "warning",
        code: "COMBINED_UNIT_MAPPING",
        message: `Combined source unit label "4th,4,5" — confirm unit mapping before finalizing.`,
        cellRef: cellRefs.unit,
      });
    }

    if (readingPair && readingPair.reversedOrder) {
      validationMessages.push({
        level: "info",
        code: "REVERSED_READING_PAIR",
        message: `Reading pair ${readingPair.a}-${readingPair.b} has higher number first; normalized past=${readingPair.past}, present=${readingPair.present} (diff ${computedUnits}).`,
        cellRef: cellRefs.readingRange,
      });
    }

    if (readingPair && !electricityFree && computedUnits !== null && printedUnits !== null && computedUnits !== printedUnits) {
      hasMismatch = true;
      needsReview = true;
      validationMessages.push({
        level: "warning",
        code: "UNIT_DIFF_MISMATCH",
        message: `Reading diff (${readingPair.present} - ${readingPair.past} = ${computedUnits} units) differs from printed ${printedUnits} units. Original values preserved.`,
        cellRef: cellRefs.rate ?? cellRefs.readingRange,
      });
    }

    if (rateExpr && !electricityFree) {
      const expectedElec = rateExpr.units * rateExpr.rateRupees;
      if (Math.abs(expectedElec - elecRupees) > 0.01) {
        hasMismatch = true;
        needsReview = true;
        validationMessages.push({
          level: "warning",
          code: "ELECTRICITY_ARITHMETIC_MISMATCH",
          message: `Printed rate expression ${rateExpr.units}*${rateExpr.rateRupees} = ₹${expectedElec}, while printed electricity amount is ₹${elecRupees}. Original ₹${elecRupees} preserved.`,
          cellRef: cellRefs.electricity,
        });
      }
    }

    if (Math.abs(elecRupees + maintRupees - totalRupees) > 0.01) {
      hasMismatch = true;
      needsReview = true;
      validationMessages.push({
        level: "warning",
        code: "TOTAL_MISMATCH",
        message: `Sum of electricity (₹${elecRupees}) + maintenance (₹${maintRupees}) differs from printed total ₹${totalRupees}.`,
        cellRef: cellRefs.total,
      });
    }

    if (buildingCode === "LONDON_3" && norm.normalized === "TF-1" && meterNote) {
      validationMessages.push({
        level: "info",
        code: "METER_NOTE_PRESERVED",
        message: `Preserved meter note "${meterNote}". Classified as maintenance-only for Nov 2026 while keeping future electricity billing configurable.`,
        cellRef: cellRefs.readingRange,
      });
    }

    if (classification === "waived") {
      validationMessages.push({
        level: "info",
        code: "BOTH_CHARGES_WAIVED",
        message: `Both electricity and maintenance marked Free (₹0 bill). Preserved meter reading ${readingPair ? `${readingPair.a}-${readingPair.b}` : ""}.`,
        cellRef: cellRefs.blockRange,
      });
    }

    if (maintenanceFree && classification === "electricity_only") {
      validationMessages.push({
        level: "info",
        code: "MAINTENANCE_WAIVED",
        message: "Maintenance marked Free for November 2026.",
        cellRef: cellRefs.maintenance,
      });
    }

    if (isVacantHint) {
      validationMessages.push({
        level: "info",
        code: "VACANT_UNIT_BILLED",
        message: "Unit marked Vacant in workbook; maintenance charge still applies.",
        cellRef: cellRefs.vacant,
      });
    }

    entries.push({
      sourceKey: `${buildingCode}:2026-11:${sheetName}:R${startRow}-${endRow}:${norm.normalized ?? occupantHint ?? "UNNUMBERED"}`,
      buildingCode,
      buildingName,
      sourceFileName: fileName,
      sheetName,
      layoutType: "invoice_block",
      rawUnitLabel,
      normalizedUnitNumber: norm.normalized,
      unitTypeHint: norm.unitTypeHint,
      classification,
      isVacantHint,
      occupantNameHint: occupantHint,
      meterNote,
      pastReading: readingPair ? readingPair.past : null,
      presentReading: readingPair ? readingPair.present : null,
      printedUnits,
      computedUnits,
      ratePaise,
      electricityAmountPaise: rupeesToPaise(elecRupees),
      maintenanceAmountPaise: rupeesToPaise(maintRupees),
      priorDuesPaise: 0,
      printedTotalPaise: rupeesToPaise(totalRupees),
      dueDate,
      latePenaltyPerDayPaise: latePenaltyRupees !== null ? rupeesToPaise(latePenaltyRupees) : 20000,
      receivedRaw: null,
      cellRefs,
      validationMessages,
      hasArithmeticMismatch: hasMismatch,
      resolutionStatus: needsReview ? "needs_review" : "ready",
      rawPayload: {
        startRow,
        endRow,
        rawUnitLabel,
        occupantHint,
        isVacantHint,
        meterNote,
        readingPair,
        rateExpr,
        electricityAmountRupees: elecRupees,
        maintenanceAmountRupees: maintRupees,
        printedTotalRupees: totalRupees,
        dueDate,
      },
    });
  }

  // Building-level check for Ryhan Square C Block missing flat 304
  const missingUnitsNotice: string[] = [];
  if (buildingCode === "RYHAN_C") {
    const unitSet = new Set(entries.map((e) => e.normalizedUnitNumber));
    if (!unitSet.has("304")) {
      missingUnitsNotice.push("Flat 304 has no November bill entry in RYHAN SQUARE C BLOCK.");
    }
  }

  return summarizeBuildingPreview(
    buildingCode,
    buildingName,
    fileName,
    sheetName,
    "invoice_block",
    entries,
    missingUnitsNotice
  );
}

function summarizeBuildingPreview(
  buildingCode: BuildingCode,
  buildingName: string,
  sourceFileName: string,
  sheetName: string,
  layoutType: "row_register" | "invoice_block",
  entries: ParsedImportEntry[],
  missingUnitsNotice: string[]
): BuildingImportPreview {
  return {
    buildingCode,
    buildingName,
    sourceFileName,
    sheetName,
    layoutType,
    entries,
    missingUnitsNotice,
    counts: {
      total: entries.length,
      combined: entries.filter((e) => e.classification === "combined").length,
      maintenance_only: entries.filter((e) => e.classification === "maintenance_only").length,
      electricity_only: entries.filter((e) => e.classification === "electricity_only").length,
      waived: entries.filter((e) => e.classification === "waived").length,
      needsReview: entries.filter((e) => e.resolutionStatus === "needs_review").length,
      arithmeticMismatches: entries.filter((e) => e.hasArithmeticMismatch).length,
    },
    totals: {
      electricityPaise: entries.reduce((acc, e) => acc + e.electricityAmountPaise, 0),
      maintenancePaise: entries.reduce((acc, e) => acc + e.maintenanceAmountPaise, 0),
      priorDuesPaise: entries.reduce((acc, e) => acc + e.priorDuesPaise, 0),
      printedTotalPaise: entries.reduce((acc, e) => acc + e.printedTotalPaise, 0),
    },
  };
}

export async function parseNovemberWorkbooks(
  files: WorkbookFileInput[],
  billingPeriod = "2026-11"
): Promise<WorkbookImportPreview> {
  const buildings: BuildingImportPreview[] = [];

  for (const file of files) {
    const wb = new ExcelJS.Workbook();
    const rawBytes =
      file.buffer instanceof ArrayBuffer
        ? new Uint8Array(file.buffer)
        : new Uint8Array(file.buffer);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb.xlsx.load(rawBytes as any);

    const sheetNames = wb.worksheets.map((w) => w.name);
    const target = detectWorkbookTarget(file.fileName, sheetNames);
    if (!target) {
      throw new Error(`Unrecognized workbook "${file.fileName}". Expected KAILASHA, RYHAN SQUARE C BLOCK, RYHAN SQUARE A BLOCK, LONDON HOUSE 3, or RYHAN SQUARE B BLOCK.`);
    }

    const ws = wb.getWorksheet(target.targetSheet);
    if (!ws) {
      throw new Error(`Target sheet "${target.targetSheet}" not found in "${file.fileName}".`);
    }

    if (target.buildingCode === "KAILASHA") {
      buildings.push(parseKailashaSheet(ws, file.fileName, target.targetSheet));
    } else {
      buildings.push(
        parseInvoiceBlockBuilding(
          ws,
          target.buildingCode,
          target.buildingName,
          file.fileName,
          target.targetSheet
        )
      );
    }
  }

  // Sort consistently: Kailasha, Ryhan, Square A, London 3, B Square
  const order: Record<BuildingCode, number> = {
    KAILASHA: 1,
    RYHAN_C: 2,
    SQUARE_A: 3,
    LONDON_3: 4,
    B_SQUARE: 5,
  };
  buildings.sort((a, b) => order[a.buildingCode] - order[b.buildingCode]);

  const reconciliation = {
    totalEntries: buildings.reduce((s, b) => s + b.counts.total, 0),
    combined: buildings.reduce((s, b) => s + b.counts.combined, 0),
    maintenance_only: buildings.reduce((s, b) => s + b.counts.maintenance_only, 0),
    electricity_only: buildings.reduce((s, b) => s + b.counts.electricity_only, 0),
    waived: buildings.reduce((s, b) => s + b.counts.waived, 0),
    needsReview: buildings.reduce((s, b) => s + b.counts.needsReview, 0),
    arithmeticMismatches: buildings.reduce((s, b) => s + b.counts.arithmeticMismatches, 0),
    totalElectricityPaise: buildings.reduce((s, b) => s + b.totals.electricityPaise, 0),
    totalMaintenancePaise: buildings.reduce((s, b) => s + b.totals.maintenancePaise, 0),
    totalPriorDuesPaise: buildings.reduce((s, b) => s + b.totals.priorDuesPaise, 0),
    totalPrintedPaise: buildings.reduce((s, b) => s + b.totals.printedTotalPaise, 0),
  };

  return {
    billingPeriod,
    buildings,
    reconciliation,
  };
}
