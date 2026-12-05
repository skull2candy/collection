import { formatDateIST, formatPeriodLabel } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import type { BillPdfInput, ReceiptPdfInput } from "@/lib/pdf/generators";
import { compareUnitNumbers } from "@/lib/units/unitOrder";

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill?: string,
  stroke?: string,
  lineWidth = 2
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error("Failed to render PNG image"));
      else resolve(blob);
    }, "image/png");
  });
}

const FONT_FAMILY =
  'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export async function renderBillPngBlob(input: BillPdfInput): Promise<Blob> {
  const width = 1080;
  const margin = 56;
  const contentW = width - margin * 2;

  // Measure dynamic rows to compute exact height
  const rows: Array<{ label: string; billed: number; paid: number }> = [];
  if (input.electricityAmountPaise > 0 || input.electricityWaived || input.pastReading !== null) {
    rows.push({
      label: input.electricityWaived ? "Electricity Charges (Waived)" : "Electricity Charges",
      billed: input.electricityAmountPaise,
      paid: input.electricityPaidPaise,
    });
  }
  if (input.maintenanceAmountPaise > 0 || input.maintenanceWaived) {
    rows.push({
      label: input.maintenanceWaived ? "Monthly Maintenance (Waived)" : "Monthly Maintenance",
      billed: input.maintenanceAmountPaise,
      paid: input.maintenancePaidPaise,
    });
  }
  if (input.adjustmentAmountPaise !== 0) {
    rows.push({
      label: "Adjustments",
      billed: input.adjustmentAmountPaise,
      paid: input.adjustmentPaidPaise,
    });
  }

  const hasMeter =
    input.pastReading !== null || input.currentReading !== null || Boolean(input.meterNote);
  const height =
    980 +
    (hasMeter ? 130 : 0) +
    rows.length * 64 +
    (input.priorDuesPaise > 0 ? 74 : 0) +
    (input.waiverReason ? 52 : 0);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // Background
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(0, 0, width, height);

  // Top Header Card
  drawRoundedRect(ctx, margin, 48, contentW, 144, 20, "#0F243E");
  ctx.fillStyle = "#7DD3FC";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText("BUILDING BILLING & COLLECTIONS", margin + 32, 92);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 36px ${FONT_FAMILY}`;
  ctx.fillText(input.buildingName.toUpperCase(), margin + 32, 146);

  ctx.textAlign = "right";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 24px ${FONT_FAMILY}`;
  ctx.fillText(`BILL # ${input.billNumber}`, width - margin - 32, 96);
  ctx.fillStyle = "#CBD5E1";
  ctx.font = `600 22px ${FONT_FAMILY}`;
  ctx.fillText(`Period: ${formatPeriodLabel(input.billingPeriod)}`, width - margin - 32, 142);
  ctx.textAlign = "left";

  let y = 224;

  // Unit & Recipient Summary Box
  drawRoundedRect(ctx, margin, y, contentW, 196, 18, "#FFFFFF", "#CBD5E1", 2);

  ctx.fillStyle = "#64748B";
  ctx.font = `700 18px ${FONT_FAMILY}`;
  ctx.fillText("UNIT DETAILS", margin + 28, y + 38);

  ctx.fillStyle = "#0F172A";
  ctx.font = `800 30px ${FONT_FAMILY}`;
  ctx.fillText(`Unit ${input.unitNumber} (${input.unitType.toUpperCase()})`, margin + 28, y + 82);

  ctx.fillStyle = "#334155";
  ctx.font = `500 21px ${FONT_FAMILY}`;
  ctx.fillText(`Issued: ${formatDateIST(input.issuedAt)}`, margin + 28, y + 122);

  ctx.fillStyle = "#B91C1C";
  ctx.font = `700 22px ${FONT_FAMILY}`;
  ctx.fillText(
    `Due Date: ${input.dueDate ? formatDateIST(input.dueDate) : "On Receipt"}`,
    margin + 28,
    y + 162
  );

  const midX = margin + contentW / 2 + 16;
  ctx.fillStyle = "#64748B";
  ctx.font = `700 18px ${FONT_FAMILY}`;
  ctx.fillText("BILL RECIPIENT", midX, y + 38);

  ctx.fillStyle = "#0F172A";
  ctx.font = `700 26px ${FONT_FAMILY}`;
  const recLabel = input.recipientName
    ? `${input.recipientName} (${(input.recipientRole ?? "owner").toUpperCase()})`
    : "Resident / Owner";
  ctx.fillText(recLabel.slice(0, 30), midX, y + 82);

  ctx.fillStyle = "#334155";
  ctx.font = `500 21px ${FONT_FAMILY}`;
  ctx.fillText(`WhatsApp: ${input.recipientWhatsapp || "Not on file"}`, midX, y + 122);

  ctx.fillStyle = input.status === "paid" ? "#047857" : "#0369A1";
  ctx.font = `700 21px ${FONT_FAMILY}`;
  ctx.fillText(`Status: ${input.status.replace(/_/g, " ").toUpperCase()}`, midX, y + 162);

  y += 226;

  // Meter Reading Card
  if (hasMeter) {
    ctx.fillStyle = "#475569";
    ctx.font = `700 19px ${FONT_FAMILY}`;
    ctx.fillText("ELECTRICITY METER READING", margin, y);
    y += 18;
    drawRoundedRect(ctx, margin, y, contentW, 82, 14, "#EFF6FF", "#BFDBFE", 2);
    ctx.fillStyle = "#1E293B";
    ctx.font = `600 22px ${FONT_FAMILY}`;
    const totalUnits = input.unitsConsumed ?? (input.currentReading! - input.pastReading!);
    const freeUnits = input.freeUnitsApplied ?? 0;
    const chgUnits = input.chargeableUnits ?? Math.max(0, totalUnits - freeUnits);
    const meterText =
      input.pastReading !== null && input.currentReading !== null
        ? freeUnits > 0
          ? `Prev: ${input.pastReading} | Curr: ${input.currentReading} | Used: ${totalUnits} (Free: ${freeUnits}, Chg: ${chgUnits}) | ${formatINR(input.electricityRatePaise)}/u`
          : `Previous: ${input.pastReading}   |   Current: ${input.currentReading}   |   Units: ${totalUnits}   |   Rate: ${formatINR(input.electricityRatePaise)}/unit`
        : `Meter Note: ${input.meterNote ?? "No reading required"}`;
    ctx.fillText(meterText, margin + 24, y + 50);
    y += 112;
  }

  // Charge Breakdown Table
  ctx.fillStyle = "#475569";
  ctx.font = `700 19px ${FONT_FAMILY}`;
  ctx.fillText("CHARGE BREAKDOWN", margin, y);
  y += 18;

  const tableH = 60 + rows.length * 64 + 80;
  drawRoundedRect(ctx, margin, y, contentW, tableH, 16, "#FFFFFF", "#CBD5E1", 2);

  // Table Header
  drawRoundedRect(ctx, margin + 2, y + 2, contentW - 4, 58, 14, "#E2E8F0");
  ctx.fillStyle = "#1E293B";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText("Particulars", margin + 24, y + 38);
  ctx.textAlign = "right";
  ctx.fillText("Billed", width - margin - 290, y + 38);
  ctx.fillText("Paid", width - margin - 160, y + 38);
  ctx.fillText("Balance", width - margin - 24, y + 38);
  ctx.textAlign = "left";

  let rowY = y + 60;
  for (const row of rows) {
    ctx.fillStyle = "#0F172A";
    ctx.font = `600 22px ${FONT_FAMILY}`;
    ctx.fillText(row.label, margin + 24, rowY + 40);

    ctx.textAlign = "right";
    ctx.fillStyle = "#334155";
    ctx.font = `500 22px ${FONT_FAMILY}`;
    ctx.fillText(formatINR(row.billed), width - margin - 290, rowY + 40);

    ctx.fillStyle = "#047857";
    ctx.fillText(formatINR(row.paid), width - margin - 160, rowY + 40);

    ctx.fillStyle = "#0F172A";
    ctx.font = `700 22px ${FONT_FAMILY}`;
    ctx.fillText(formatINR(Math.max(0, row.billed - row.paid)), width - margin - 24, rowY + 40);
    ctx.textAlign = "left";

    rowY += 64;
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(margin + 16, rowY);
    ctx.lineTo(width - margin - 16, rowY);
    ctx.stroke();
  }

  // Total Row inside Table
  const currentPaid = input.electricityPaidPaise + input.maintenancePaidPaise + input.adjustmentPaidPaise;
  const currentRemaining = Math.max(0, input.totalCurrentPaise - currentPaid);

  drawRoundedRect(ctx, margin + 8, rowY + 8, contentW - 16, 64, 12, "#EFF6FF");
  ctx.fillStyle = "#0F243E";
  ctx.font = `800 24px ${FONT_FAMILY}`;
  ctx.fillText("Current Month Total", margin + 24, rowY + 48);

  ctx.textAlign = "right";
  ctx.fillText(formatINR(input.totalCurrentPaise), width - margin - 290, rowY + 48);
  ctx.fillStyle = "#047857";
  ctx.fillText(formatINR(currentPaid), width - margin - 160, rowY + 48);
  ctx.fillStyle = "#0F243E";
  ctx.fillText(formatINR(currentRemaining), width - margin - 24, rowY + 48);
  ctx.textAlign = "left";

  y += tableH + 24;

  if (input.priorDuesPaise > 0) {
    drawRoundedRect(ctx, margin, y, contentW, 56, 12, "#FFFBEB", "#FCD34D", 1.5);
    ctx.fillStyle = "#92400E";
    ctx.font = `600 20px ${FONT_FAMILY}`;
    ctx.fillText(
      `Note: Separate Prior-Period Opening Dues on record: ${formatINR(input.priorDuesPaise)} (unverified).`,
      margin + 20,
      y + 35
    );
    y += 74;
  }

  if (input.waiverReason) {
    ctx.fillStyle = "#475569";
    ctx.font = `500 20px ${FONT_FAMILY}`;
    ctx.fillText(`Waiver Note: ${input.waiverReason}`, margin + 8, y + 24);
    y += 46;
  }

  // Payment Instructions
  ctx.fillStyle = "#475569";
  ctx.font = `700 19px ${FONT_FAMILY}`;
  ctx.fillText("PAYMENT INSTRUCTIONS & TERMS", margin, y + 18);
  y += 44;

  ctx.fillStyle = "#334155";
  ctx.font = `500 20px ${FONT_FAMILY}`;
  for (const ln of wrapCanvasText(ctx, input.paymentInstructions, contentW)) {
    ctx.fillText(ln, margin, y);
    y += 28;
  }

  if (input.latePenaltyPerDayPaise > 0) {
    ctx.fillStyle = "#991B1B";
    ctx.font = `700 20px ${FONT_FAMILY}`;
    ctx.fillText(
      `Late payment penalty: ${formatINR(input.latePenaltyPerDayPaise)} per day after due date.`,
      margin,
      y + 12
    );
  }

  // Footer
  ctx.fillStyle = "#64748B";
  ctx.font = `500 18px ${FONT_FAMILY}`;
  ctx.fillText(
    "Building Billing & Collections • All amounts in INR (Asia/Kolkata)",
    margin,
    height - 34
  );

  return canvasToPngBlob(canvas);
}

export async function renderReceiptPngBlob(input: ReceiptPdfInput): Promise<Blob> {
  const width = 1080;
  const margin = 56;
  const contentW = width - margin * 2;
  const height = 920 + input.allocations.length * 64 + (input.notes ? 48 : 0);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(0, 0, width, height);

  const headerColor = input.status === "reversed" ? "#881337" : "#065F46";
  drawRoundedRect(ctx, margin, 48, contentW, 144, 20, headerColor);

  ctx.fillStyle = "#A7F3D0";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText("PAYMENT RECEIPT", margin + 32, 92);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 36px ${FONT_FAMILY}`;
  ctx.fillText(input.buildingName.toUpperCase(), margin + 32, 146);

  ctx.textAlign = "right";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 24px ${FONT_FAMILY}`;
  ctx.fillText(`RECEIPT # ${input.receiptNumber}`, width - margin - 32, 96);
  ctx.fillStyle = "#D1FAE5";
  ctx.font = `600 22px ${FONT_FAMILY}`;
  ctx.fillText(`Date: ${formatDateIST(input.collectionDate)}`, width - margin - 32, 142);
  ctx.textAlign = "left";

  let y = 224;
  drawRoundedRect(ctx, margin, y, contentW, 194, 18, "#FFFFFF", "#CBD5E1", 2);

  ctx.fillStyle = "#0F172A";
  ctx.font = `800 30px ${FONT_FAMILY}`;
  ctx.fillText(`Unit ${input.unitNumber}`, margin + 28, y + 52);

  ctx.fillStyle = "#047857";
  ctx.font = `800 30px ${FONT_FAMILY}`;
  ctx.fillText(`Received: ${formatINR(input.amountPaise)}`, margin + 28, y + 98);

  ctx.fillStyle = "#334155";
  ctx.font = `500 21px ${FONT_FAMILY}`;
  ctx.fillText(
    `Mode: ${input.paymentMode.replace(/_/g, " ").toUpperCase()}   •   Ref: ${input.referenceNumber || "—"}`,
    margin + 28,
    y + 144
  );

  const midX = margin + contentW / 2 + 30;
  ctx.fillStyle = "#1E293B";
  ctx.font = `700 22px ${FONT_FAMILY}`;
  ctx.fillText(`Collector: ${input.collectedByName}`, midX, y + 52);
  ctx.fillStyle = input.status === "reversed" ? "#B91C1C" : "#047857";
  ctx.fillText(`Status: ${input.status.toUpperCase()}`, midX, y + 98);
  if (input.reversalReason) {
    ctx.fillStyle = "#B91C1C";
    ctx.font = `500 19px ${FONT_FAMILY}`;
    ctx.fillText(`Reversed: ${input.reversalReason}`, midX, y + 144);
  }

  y += 226;

  // Allocation table
  ctx.fillStyle = "#475569";
  ctx.font = `700 19px ${FONT_FAMILY}`;
  ctx.fillText("PAYMENT ALLOCATION", margin, y);
  y += 18;

  const allocH = 60 + input.allocations.length * 64;
  drawRoundedRect(ctx, margin, y, contentW, allocH, 16, "#FFFFFF", "#CBD5E1", 2);
  drawRoundedRect(ctx, margin + 2, y + 2, contentW - 4, 56, 14, "#E2E8F0");
  ctx.fillStyle = "#1E293B";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText("Target Bill / Period", margin + 24, y + 36);
  ctx.fillText("Charge Head", margin + 480, y + 36);
  ctx.textAlign = "right";
  ctx.fillText("Allocated", width - margin - 24, y + 36);
  ctx.textAlign = "left";

  let ay = y + 60;
  for (const alloc of input.allocations) {
    ctx.fillStyle = "#0F172A";
    ctx.font = `600 21px ${FONT_FAMILY}`;
    ctx.fillText(alloc.label, margin + 24, ay + 40);
    ctx.fillStyle = "#334155";
    ctx.fillText(alloc.chargeHead.replace(/_/g, " ").toUpperCase(), margin + 480, ay + 40);
    ctx.textAlign = "right";
    ctx.fillStyle = "#047857";
    ctx.font = `700 22px ${FONT_FAMILY}`;
    ctx.fillText(formatINR(alloc.amountPaise), width - margin - 24, ay + 40);
    ctx.textAlign = "left";
    ay += 64;
  }

  y += allocH + 28;

  // Remaining balance summary
  ctx.fillStyle = "#475569";
  ctx.font = `700 19px ${FONT_FAMILY}`;
  ctx.fillText("REMAINING BALANCE ON UNIT", margin, y);
  y += 18;

  drawRoundedRect(ctx, margin, y, contentW, 204, 18, "#FFFFFF", "#CBD5E1", 2);
  ctx.fillStyle = "#334155";
  ctx.font = `600 22px ${FONT_FAMILY}`;
  ctx.fillText(
    `Maintenance Outstanding: ${formatINR(input.remainingBreakdown.maintenanceRemainingPaise)}`,
    margin + 28,
    y + 48
  );
  ctx.fillText(
    `Electricity Outstanding: ${formatINR(input.remainingBreakdown.electricityRemainingPaise)}`,
    margin + 28,
    y + 88
  );
  ctx.fillText(
    `Adjustments / Prior Dues Outstanding: ${formatINR(
      input.remainingBreakdown.adjustmentRemainingPaise +
        input.remainingBreakdown.priorDuesRemainingPaise
    )}`,
    margin + 28,
    y + 128
  );
  ctx.fillStyle = "#0F243E";
  ctx.font = `800 26px ${FONT_FAMILY}`;
  ctx.fillText(
    `Total Confirmed Remaining Balance: ${formatINR(
      input.remainingBreakdown.totalRemainingPaise
    )}`,
    margin + 28,
    y + 176
  );

  if (input.notes) {
    ctx.fillStyle = "#475569";
    ctx.font = `500 20px ${FONT_FAMILY}`;
    ctx.fillText(`Notes: ${input.notes}`, margin, y + 236);
  }

  ctx.fillStyle = "#64748B";
  ctx.font = `500 18px ${FONT_FAMILY}`;
  ctx.fillText(
    "Official payment receipt • Building Billing & Collections (INR / Asia/Kolkata)",
    margin,
    height - 34
  );

  return canvasToPngBlob(canvas);
}

export function formatMeterReadingLabel(
  pastReading: number | null | undefined,
  currentReading: number | null | undefined,
  unitsConsumed?: number | null
): string | null {
  if (pastReading === null || pastReading === undefined) {
    if (currentReading === null || currentReading === undefined) return null;
    return `Curr: ${currentReading}`;
  }
  if (currentReading === null || currentReading === undefined) {
    return `Prev: ${pastReading}`;
  }
  const units = unitsConsumed ?? Math.max(0, Number(currentReading) - Number(pastReading));
  return `${units} u • ${pastReading} | ${currentReading}`;
}

export interface BuildingPendingPngRow {
  buildingId: string;
  buildingName: string;
  unitNumber: string;
  payerLabel: string;
  meterReading?: string | null;
  isOverdue?: boolean;
  isVacant?: boolean;
  maintenanceDuePaise: number;
  electricityDuePaise: number;
  priorDuePaise: number;
  totalDuePaise: number;
}

export interface BuildingPendingPngInput {
  scopeLabel: string;
  generatedDateLabel: string;
  rows: BuildingPendingPngRow[];
}

export interface BuildingCollectedPngRow {
  buildingId: string;
  buildingName: string;
  unitNumber: string;
  receiptNumber: string;
  collectionDate: string;
  paymentMode: string;
  collectorName: string;
  referenceNumber?: string | null;
  meterReading?: string | null;
  maintenancePaidPaise: number;
  electricityPaidPaise: number;
  otherPaidPaise: number;
  totalPaidPaise: number;
}

export interface BuildingCollectedPngInput {
  scopeLabel: string;
  generatedDateLabel: string;
  rows: BuildingCollectedPngRow[];
}

function groupByBuilding<T extends { buildingId: string; buildingName: string; unitNumber: string }>(
  rows: T[]
): Array<{ buildingId: string; buildingName: string; items: T[] }> {
  const map = new Map<string, { buildingId: string; buildingName: string; items: T[] }>();
  for (const row of rows) {
    const key = row.buildingId || row.buildingName;
    let group = map.get(key);
    if (!group) {
      group = {
        buildingId: row.buildingId,
        buildingName: row.buildingName || "Building",
        items: [],
      };
      map.set(key, group);
    }
    group.items.push(row);
  }
  const groups = Array.from(map.values()).sort((a, b) =>
    a.buildingName.localeCompare(b.buildingName)
  );
  for (const g of groups) {
    g.items.sort((a, b) => compareUnitNumbers(a.unitNumber, b.unitNumber, g.buildingName));
  }
  return groups;
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let truncated = text;
  while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}…`;
}

export async function renderBuildingPendingPngBlob(
  input: BuildingPendingPngInput
): Promise<Blob> {
  const width = 1200;
  const margin = 48;
  const contentW = width - margin * 2;
  const groups = groupByBuilding(input.rows);

  const totalMaint = input.rows.reduce((s, r) => s + r.maintenanceDuePaise, 0);
  const totalElec = input.rows.reduce((s, r) => s + r.electricityDuePaise, 0);
  const totalPrior = input.rows.reduce((s, r) => s + r.priorDuePaise, 0);
  const totalDue = input.rows.reduce((s, r) => s + r.totalDuePaise, 0);

  const rowHeight = 52;
  const groupHeaderHeight = 54;
  const groupTableHeaderHeight = 42;
  const groupFooterHeight = 48;
  const groupGap = 24;

  const groupsTotalHeight =
    groups.length === 0
      ? 160
      : groups.reduce(
          (h, g) =>
            h +
            groupHeaderHeight +
            groupTableHeaderHeight +
            g.items.length * rowHeight +
            groupFooterHeight +
            groupGap,
          0
        );

  const height = 380 + groupsTotalHeight + 70;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // Background
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(0, 0, width, height);

  // Header Banner
  drawRoundedRect(ctx, margin, 40, contentW, 136, 20, "#0F243E");
  ctx.fillStyle = "#5EEAD4";
  ctx.font = `700 18px ${FONT_FAMILY}`;
  ctx.fillText("BUILDING BILLING & COLLECTIONS • OUTSTANDING REPORT", margin + 28, 80);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 32px ${FONT_FAMILY}`;
  ctx.fillText("BUILDING-WISE PENDING PAYMENTS", margin + 28, 128);

  ctx.textAlign = "right";
  ctx.fillStyle = "#E2E8F0";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText(truncateText(ctx, input.scopeLabel, 360), width - margin - 28, 86);
  ctx.fillStyle = "#94A3B8";
  ctx.font = `500 18px ${FONT_FAMILY}`;
  ctx.fillText(`As of ${input.generatedDateLabel}`, width - margin - 28, 124);
  ctx.textAlign = "left";

  // 3 Summary Stat Cards
  const cardGap = 18;
  const cardW = (contentW - cardGap * 2) / 3;
  const cardY = 198;
  const cardH = 110;

  drawRoundedRect(ctx, margin, cardY, cardW, cardH, 16, "#FFFFFF", "#CBD5E1", 1.5);
  ctx.fillStyle = "#64748B";
  ctx.font = `700 16px ${FONT_FAMILY}`;
  ctx.fillText("PENDING UNITS", margin + 22, cardY + 34);
  ctx.fillStyle = "#0F172A";
  ctx.font = `800 32px ${FONT_FAMILY}`;
  ctx.fillText(`${input.rows.length} Units`, margin + 22, cardY + 78);
  ctx.fillStyle = "#475569";
  ctx.font = `500 16px ${FONT_FAMILY}`;
  ctx.fillText(`Across ${groups.length} building${groups.length === 1 ? "" : "s"}`, margin + 22, cardY + 100);

  const c2X = margin + cardW + cardGap;
  drawRoundedRect(ctx, c2X, cardY, cardW, cardH, 16, "#FFFFFF", "#CBD5E1", 1.5);
  ctx.fillStyle = "#64748B";
  ctx.font = `700 16px ${FONT_FAMILY}`;
  ctx.fillText("CHARGE BREAKDOWN", c2X + 22, cardY + 34);
  ctx.fillStyle = "#0F172A";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText(`Maint: ${formatINR(totalMaint)}`, c2X + 22, cardY + 68);
  ctx.fillStyle = "#0F766E";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText(
    totalPrior > 0
      ? `Elec: ${formatINR(totalElec)} • Prior: ${formatINR(totalPrior)}`
      : `Elec: ${formatINR(totalElec)}`,
    c2X + 22,
    cardY + 96
  );

  const c3X = margin + (cardW + cardGap) * 2;
  drawRoundedRect(ctx, c3X, cardY, cardW, cardH, 16, "#FFF1F2", "#FECDD3", 2);
  ctx.fillStyle = "#9F1239";
  ctx.font = `700 16px ${FONT_FAMILY}`;
  ctx.fillText("TOTAL PENDING DUE", c3X + 22, cardY + 34);
  ctx.fillStyle = "#BE123C";
  ctx.font = `800 32px ${FONT_FAMILY}`;
  ctx.fillText(formatINR(totalDue), c3X + 22, cardY + 80);

  let y = 336;

  if (groups.length === 0) {
    drawRoundedRect(ctx, margin, y, contentW, 120, 16, "#FFFFFF", "#CBD5E1", 1.5);
    ctx.fillStyle = "#047857";
    ctx.font = `700 24px ${FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.fillText("All units are settled — no pending payments!", width / 2, y + 68);
    ctx.textAlign = "left";
  } else {
    const colUnitX = margin + 18;
    const colPayerX = margin + 125;
    const colReadingX = margin + 395;
    const colMaintX = width - margin - 365;
    const colElecX = width - margin - 255;
    const colPriorX = width - margin - 145;
    const colTotalX = width - margin - 18;

    for (const group of groups) {
      const boxH =
        groupHeaderHeight +
        groupTableHeaderHeight +
        group.items.length * rowHeight +
        groupFooterHeight;

      drawRoundedRect(ctx, margin, y, contentW, boxH, 16, "#FFFFFF", "#CBD5E1", 1.5);

      // Building Header
      drawRoundedRect(ctx, margin + 1, y + 1, contentW - 2, groupHeaderHeight, 14, "#0F243E");
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `800 22px ${FONT_FAMILY}`;
      ctx.fillText(group.buildingName, margin + 20, y + 35);

      const gTotal = group.items.reduce((s, r) => s + r.totalDuePaise, 0);
      ctx.textAlign = "right";
      ctx.fillStyle = "#5EEAD4";
      ctx.font = `700 20px ${FONT_FAMILY}`;
      ctx.fillText(
        `${group.items.length} unit${group.items.length === 1 ? "" : "s"} • Due ${formatINR(gTotal)}`,
        width - margin - 20,
        y + 35
      );
      ctx.textAlign = "left";

      let curY = y + groupHeaderHeight;

      // Table Header
      ctx.fillStyle = "#F1F5F9";
      ctx.fillRect(margin + 1, curY, contentW - 2, groupTableHeaderHeight);
      ctx.fillStyle = "#475569";
      ctx.font = `700 14px ${FONT_FAMILY}`;
      ctx.fillText("UNIT", colUnitX, curY + 27);
      ctx.fillText("TENANT / OWNER", colPayerX, curY + 27);
      ctx.fillText("UNITS (PREV | CURR)", colReadingX, curY + 27);
      ctx.textAlign = "right";
      ctx.fillText("MAINT", colMaintX, curY + 27);
      ctx.fillText("ELEC", colElecX, curY + 27);
      ctx.fillText("PRIOR", colPriorX, curY + 27);
      ctx.fillText("TOTAL DUE", colTotalX, curY + 27);
      ctx.textAlign = "left";
      curY += groupTableHeaderHeight;

      group.items.forEach((row, idx) => {
        if (idx % 2 === 1) {
          ctx.fillStyle = "#F8FAFC";
          ctx.fillRect(margin + 1, curY, contentW - 2, rowHeight);
        }

        ctx.fillStyle = "#0F172A";
        ctx.font = `700 17px ${FONT_FAMILY}`;
        const unitLabel = `${row.unitNumber}${row.isOverdue ? " !" : ""}`;
        ctx.fillText(truncateText(ctx, unitLabel, 98), colUnitX, curY + 32);

        ctx.fillStyle = row.isOverdue ? "#BE123C" : "#334155";
        ctx.font = `500 16px ${FONT_FAMILY}`;
        ctx.fillText(truncateText(ctx, row.payerLabel || "Resident / Owner", 255), colPayerX, curY + 32);

        ctx.fillStyle = row.meterReading ? "#0F766E" : "#94A3B8";
        ctx.font = `600 15px ${FONT_FAMILY}`;
        ctx.fillText(
          truncateText(ctx, row.meterReading || "—", 220),
          colReadingX,
          curY + 32
        );

        ctx.textAlign = "right";
        ctx.fillStyle = "#334155";
        ctx.font = `500 16px ${FONT_FAMILY}`;
        ctx.fillText(formatINR(row.maintenanceDuePaise), colMaintX, curY + 32);
        ctx.fillText(formatINR(row.electricityDuePaise), colElecX, curY + 32);
        ctx.fillStyle = row.priorDuePaise > 0 ? "#B45309" : "#94A3B8";
        ctx.fillText(row.priorDuePaise > 0 ? formatINR(row.priorDuePaise) : "—", colPriorX, curY + 32);
        ctx.fillStyle = "#0F172A";
        ctx.font = `800 17px ${FONT_FAMILY}`;
        ctx.fillText(formatINR(row.totalDuePaise), colTotalX, curY + 32);
        ctx.textAlign = "left";

        curY += rowHeight;
        ctx.strokeStyle = "#E2E8F0";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(margin + 12, curY);
        ctx.lineTo(width - margin - 12, curY);
        ctx.stroke();
      });

      // Building Subtotal Footer
      const gMaint = group.items.reduce((s, r) => s + r.maintenanceDuePaise, 0);
      const gElec = group.items.reduce((s, r) => s + r.electricityDuePaise, 0);
      const gPrior = group.items.reduce((s, r) => s + r.priorDuePaise, 0);

      ctx.fillStyle = "#F0FDFA";
      ctx.fillRect(margin + 1, curY, contentW - 2, groupFooterHeight - 2);
      ctx.fillStyle = "#0F766E";
      ctx.font = `800 17px ${FONT_FAMILY}`;
      ctx.fillText(`${group.buildingName} Subtotal`, colUnitX, curY + 30);

      ctx.textAlign = "right";
      ctx.fillText(formatINR(gMaint), colMaintX, curY + 30);
      ctx.fillText(formatINR(gElec), colElecX, curY + 30);
      ctx.fillText(gPrior > 0 ? formatINR(gPrior) : "—", colPriorX, curY + 30);
      ctx.fillStyle = "#BE123C";
      ctx.font = `800 19px ${FONT_FAMILY}`;
      ctx.fillText(formatINR(gTotal), colTotalX, curY + 30);
      ctx.textAlign = "left";

      y += boxH + groupGap;
    }
  }

  ctx.fillStyle = "#64748B";
  ctx.font = `500 16px ${FONT_FAMILY}`;
  ctx.fillText(
    "Building Billing & Collections • Pending Payments Summary (INR / Asia/Kolkata)",
    margin,
    height - 26
  );

  return canvasToPngBlob(canvas);
}

export async function renderBuildingCollectedPngBlob(
  input: BuildingCollectedPngInput
): Promise<Blob> {
  const width = 1200;
  const margin = 48;
  const contentW = width - margin * 2;
  const groups = groupByBuilding(input.rows);

  const totalMaint = input.rows.reduce((s, r) => s + r.maintenancePaidPaise, 0);
  const totalElec = input.rows.reduce((s, r) => s + r.electricityPaidPaise, 0);
  const totalOther = input.rows.reduce((s, r) => s + r.otherPaidPaise, 0);
  const totalCollected = input.rows.reduce((s, r) => s + r.totalPaidPaise, 0);

  const rowHeight = 52;
  const groupHeaderHeight = 54;
  const groupTableHeaderHeight = 42;
  const groupFooterHeight = 48;
  const groupGap = 24;

  const groupsTotalHeight =
    groups.length === 0
      ? 160
      : groups.reduce(
          (h, g) =>
            h +
            groupHeaderHeight +
            groupTableHeaderHeight +
            g.items.length * rowHeight +
            groupFooterHeight +
            groupGap,
          0
        );

  const height = 380 + groupsTotalHeight + 70;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // Background
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(0, 0, width, height);

  // Header Banner
  drawRoundedRect(ctx, margin, 40, contentW, 136, 20, "#064E3B");
  ctx.fillStyle = "#A7F3D0";
  ctx.font = `700 18px ${FONT_FAMILY}`;
  ctx.fillText("BUILDING BILLING & COLLECTIONS • RECEIPT LEDGER", margin + 28, 80);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 32px ${FONT_FAMILY}`;
  ctx.fillText("BUILDING-WISE COLLECTED PAYMENTS", margin + 28, 128);

  ctx.textAlign = "right";
  ctx.fillStyle = "#ECFDF5";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText(truncateText(ctx, input.scopeLabel, 360), width - margin - 28, 86);
  ctx.fillStyle = "#6EE7B7";
  ctx.font = `500 18px ${FONT_FAMILY}`;
  ctx.fillText(`Generated ${input.generatedDateLabel}`, width - margin - 28, 124);
  ctx.textAlign = "left";

  // 3 Summary Cards
  const cardGap = 18;
  const cardW = (contentW - cardGap * 2) / 3;
  const cardY = 198;
  const cardH = 110;

  drawRoundedRect(ctx, margin, cardY, cardW, cardH, 16, "#FFFFFF", "#CBD5E1", 1.5);
  ctx.fillStyle = "#64748B";
  ctx.font = `700 16px ${FONT_FAMILY}`;
  ctx.fillText("POSTED RECEIPTS", margin + 22, cardY + 34);
  ctx.fillStyle = "#0F172A";
  ctx.font = `800 32px ${FONT_FAMILY}`;
  ctx.fillText(`${input.rows.length} Receipts`, margin + 22, cardY + 78);
  ctx.fillStyle = "#475569";
  ctx.font = `500 16px ${FONT_FAMILY}`;
  ctx.fillText(`Across ${groups.length} building${groups.length === 1 ? "" : "s"}`, margin + 22, cardY + 100);

  const c2X = margin + cardW + cardGap;
  drawRoundedRect(ctx, c2X, cardY, cardW, cardH, 16, "#FFFFFF", "#CBD5E1", 1.5);
  ctx.fillStyle = "#64748B";
  ctx.font = `700 16px ${FONT_FAMILY}`;
  ctx.fillText("HEAD BREAKDOWN", c2X + 22, cardY + 34);
  ctx.fillStyle = "#0F172A";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText(`Maint: ${formatINR(totalMaint)}`, c2X + 22, cardY + 68);
  ctx.fillStyle = "#047857";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText(
    totalOther > 0
      ? `Elec: ${formatINR(totalElec)} • Other: ${formatINR(totalOther)}`
      : `Elec: ${formatINR(totalElec)}`,
    c2X + 22,
    cardY + 96
  );

  const c3X = margin + (cardW + cardGap) * 2;
  drawRoundedRect(ctx, c3X, cardY, cardW, cardH, 16, "#ECFDF5", "#A7F3D0", 2);
  ctx.fillStyle = "#065F46";
  ctx.font = `700 16px ${FONT_FAMILY}`;
  ctx.fillText("TOTAL COLLECTED", c3X + 22, cardY + 34);
  ctx.fillStyle = "#047857";
  ctx.font = `800 32px ${FONT_FAMILY}`;
  ctx.fillText(formatINR(totalCollected), c3X + 22, cardY + 80);

  let y = 336;

  if (groups.length === 0) {
    drawRoundedRect(ctx, margin, y, contentW, 120, 16, "#FFFFFF", "#CBD5E1", 1.5);
    ctx.fillStyle = "#64748B";
    ctx.font = `700 24px ${FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.fillText("No collected receipts found for the selected filter.", width / 2, y + 68);
    ctx.textAlign = "left";
  } else {
    const colReceiptX = margin + 18;
    const colUnitX = margin + 235;
    const colReadingX = margin + 335;
    const colModeX = margin + 560;
    const colMaintX = width - margin - 255;
    const colElecX = width - margin - 140;
    const colTotalX = width - margin - 18;

    for (const group of groups) {
      const boxH =
        groupHeaderHeight +
        groupTableHeaderHeight +
        group.items.length * rowHeight +
        groupFooterHeight;

      drawRoundedRect(ctx, margin, y, contentW, boxH, 16, "#FFFFFF", "#CBD5E1", 1.5);

      // Building Header
      drawRoundedRect(ctx, margin + 1, y + 1, contentW - 2, groupHeaderHeight, 14, "#064E3B");
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `800 22px ${FONT_FAMILY}`;
      ctx.fillText(group.buildingName, margin + 20, y + 35);

      const gTotal = group.items.reduce((s, r) => s + r.totalPaidPaise, 0);
      ctx.textAlign = "right";
      ctx.fillStyle = "#A7F3D0";
      ctx.font = `700 20px ${FONT_FAMILY}`;
      ctx.fillText(
        `${group.items.length} receipt${group.items.length === 1 ? "" : "s"} • ${formatINR(gTotal)}`,
        width - margin - 20,
        y + 35
      );
      ctx.textAlign = "left";

      let curY = y + groupHeaderHeight;

      // Table Header
      ctx.fillStyle = "#F1F5F9";
      ctx.fillRect(margin + 1, curY, contentW - 2, groupTableHeaderHeight);
      ctx.fillStyle = "#475569";
      ctx.font = `700 14px ${FONT_FAMILY}`;
      ctx.fillText("RECEIPT & DATE", colReceiptX, curY + 27);
      ctx.fillText("UNIT", colUnitX, curY + 27);
      ctx.fillText("UNITS (PREV | CURR)", colReadingX, curY + 27);
      ctx.fillText("MODE & COLLECTOR", colModeX, curY + 27);
      ctx.textAlign = "right";
      ctx.fillText("MAINT", colMaintX, curY + 27);
      ctx.fillText("ELEC", colElecX, curY + 27);
      ctx.fillText("TOTAL PAID", colTotalX, curY + 27);
      ctx.textAlign = "left";
      curY += groupTableHeaderHeight;

      group.items.forEach((row, idx) => {
        if (idx % 2 === 1) {
          ctx.fillStyle = "#F8FAFC";
          ctx.fillRect(margin + 1, curY, contentW - 2, rowHeight);
        }

        ctx.fillStyle = "#0F172A";
        ctx.font = `700 15px ${FONT_FAMILY}`;
        ctx.fillText(
          truncateText(ctx, `${row.receiptNumber} • ${formatDateIST(row.collectionDate)}`, 208),
          colReceiptX,
          curY + 32
        );

        ctx.fillStyle = "#0F172A";
        ctx.font = `700 16px ${FONT_FAMILY}`;
        ctx.fillText(truncateText(ctx, row.unitNumber, 92), colUnitX, curY + 32);

        ctx.fillStyle = row.meterReading ? "#0F766E" : "#94A3B8";
        ctx.font = `600 15px ${FONT_FAMILY}`;
        ctx.fillText(
          truncateText(ctx, row.meterReading || "—", 215),
          colReadingX,
          curY + 32
        );

        ctx.fillStyle = "#334155";
        ctx.font = `500 15px ${FONT_FAMILY}`;
        const modeText = `${row.paymentMode.replace(/_/g, " ").toUpperCase()} • ${row.collectorName}${
          row.referenceNumber ? ` (${row.referenceNumber})` : ""
        }`;
        ctx.fillText(truncateText(ctx, modeText, 185), colModeX, curY + 32);

        ctx.textAlign = "right";
        ctx.fillStyle = "#334155";
        ctx.font = `500 16px ${FONT_FAMILY}`;
        ctx.fillText(formatINR(row.maintenancePaidPaise), colMaintX, curY + 32);
        ctx.fillText(formatINR(row.electricityPaidPaise), colElecX, curY + 32);
        ctx.fillStyle = "#047857";
        ctx.font = `800 17px ${FONT_FAMILY}`;
        ctx.fillText(formatINR(row.totalPaidPaise), colTotalX, curY + 32);
        ctx.textAlign = "left";

        curY += rowHeight;
        ctx.strokeStyle = "#E2E8F0";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(margin + 12, curY);
        ctx.lineTo(width - margin - 12, curY);
        ctx.stroke();
      });

      // Building Subtotal Footer
      const gMaint = group.items.reduce((s, r) => s + r.maintenancePaidPaise, 0);
      const gElec = group.items.reduce((s, r) => s + r.electricityPaidPaise, 0);

      ctx.fillStyle = "#ECFDF5";
      ctx.fillRect(margin + 1, curY, contentW - 2, groupFooterHeight - 2);
      ctx.fillStyle = "#065F46";
      ctx.font = `800 17px ${FONT_FAMILY}`;
      ctx.fillText(`${group.buildingName} Subtotal`, colReceiptX, curY + 30);

      ctx.textAlign = "right";
      ctx.fillText(formatINR(gMaint), colMaintX, curY + 30);
      ctx.fillText(formatINR(gElec), colElecX, curY + 30);
      ctx.fillStyle = "#047857";
      ctx.font = `800 19px ${FONT_FAMILY}`;
      ctx.fillText(formatINR(gTotal), colTotalX, curY + 30);
      ctx.textAlign = "left";

      y += boxH + groupGap;
    }
  }

  ctx.fillStyle = "#64748B";
  ctx.font = `500 16px ${FONT_FAMILY}`;
  ctx.fillText(
    "Building Billing & Collections • Collected Payments Summary (INR / Asia/Kolkata)",
    margin,
    height - 26
  );

  return canvasToPngBlob(canvas);
}

export function downloadPngBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Trigger native OS share sheet with an image/png File (for WhatsApp),
 * or fall back to downloading the PNG file on desktop/unsupported browsers.
 */
export async function shareOrDownloadPngBlob(
  blob: Blob,
  fileName: string,
  shareTitle: string
): Promise<"shared" | "downloaded" | "cancelled"> {
  const pngFile = new File([blob], fileName, { type: "image/png" });

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    (!navigator.canShare || navigator.canShare({ files: [pngFile] }))
  ) {
    try {
      await navigator.share({
        title: shareTitle,
        files: [pngFile],
      });
      return "shared";
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return "cancelled";
      }
      // Fall through to download fallback if Web Share throws on an unsupported environment
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return "downloaded";
}
