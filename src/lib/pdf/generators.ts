import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatDateIST, formatPeriodLabel } from "@/lib/dates";
import { paiseToRupees } from "@/lib/money";

function formatPdfINR(paise: number): string {
  const rupees = paiseToRupees(paise);
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: rupees % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
  return `Rs. ${formatted}`;
}

function drawLine(page: PDFPage, x1: number, y1: number, x2: number, y2: number, thickness = 0.75) {
  page.drawLine({
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    thickness,
    color: rgb(0.82, 0.85, 0.89),
  });
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

export interface BillPdfInput {
  billNumber: string;
  buildingName: string;
  buildingAddress?: string | null;
  unitNumber: string;
  unitType: string;
  billingPeriod: string;
  classification: string;
  status: string;
  issuedAt: string;
  dueDate: string | null;
  latePenaltyPerDayPaise: number;
  pastReading: number | null;
  currentReading: number | null;
  unitsConsumed: number | null;
  freeUnitsApplied?: number;
  chargeableUnits?: number | null;
  slabBreakdown?: Array<{
    label: string;
    units: number;
    ratePaise: number;
    amountPaise: number;
  }> | null;
  electricityRatePaise: number;
  electricityAmountPaise: number;
  maintenanceAmountPaise: number;
  adjustmentAmountPaise: number;
  priorDuesPaise: number;
  totalCurrentPaise: number;
  electricityPaidPaise: number;
  maintenancePaidPaise: number;
  adjustmentPaidPaise: number;
  maintenanceWaived: boolean;
  electricityWaived: boolean;
  waiverReason?: string | null;
  recipientName?: string | null;
  recipientRole?: string | null;
  recipientWhatsapp?: string | null;
  paymentInstructions: string;
  meterNote?: string | null;
  hasMismatch?: boolean;
  mismatchDetails?: string | null;
}

export async function generateBillPdf(input: BillPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // Exact A4 portrait
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const margin = 46;
  const width = 595.28 - margin * 2;
  let y = 795;

  // Header band
  page.drawRectangle({
    x: margin,
    y: y - 54,
    width,
    height: 62,
    color: rgb(0.06, 0.14, 0.24),
  });

  page.drawText("BUILDING BILLING & COLLECTIONS", {
    x: margin + 16,
    y: y - 16,
    size: 10,
    font: fontBold,
    color: rgb(0.65, 0.82, 0.98),
  });
  page.drawText(input.buildingName.toUpperCase(), {
    x: margin + 16,
    y: y - 38,
    size: 16,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  const invLabel = `BILL # ${input.billNumber}`;
  const invWidth = fontBold.widthOfTextAtSize(invLabel, 11);
  page.drawText(invLabel, {
    x: margin + width - invWidth - 16,
    y: y - 22,
    size: 11,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  const periodLabel = `Period: ${formatPeriodLabel(input.billingPeriod)}`;
  const periodW = fontRegular.widthOfTextAtSize(periodLabel, 10);
  page.drawText(periodLabel, {
    x: margin + width - periodW - 16,
    y: y - 40,
    size: 10,
    font: fontRegular,
    color: rgb(0.84, 0.9, 0.96),
  });

  y -= 82;

  // Unit & Recipient Summary Box
  page.drawRectangle({
    x: margin,
    y: y - 84,
    width,
    height: 84,
    borderColor: rgb(0.82, 0.85, 0.89),
    borderWidth: 1,
    color: rgb(0.97, 0.98, 0.99),
  });

  page.drawText("UNIT DETAILS", { x: margin + 14, y: y - 18, size: 8.5, font: fontBold, color: rgb(0.4, 0.45, 0.52) });
  page.drawText(`Unit: ${input.unitNumber} (${input.unitType.toUpperCase()})`, { x: margin + 14, y: y - 35, size: 12, font: fontBold, color: rgb(0.08, 0.12, 0.18) });
  page.drawText(`Issued: ${formatDateIST(input.issuedAt)}`, { x: margin + 14, y: y - 52, size: 9.5, font: fontRegular, color: rgb(0.25, 0.3, 0.38) });
  page.drawText(`Due Date: ${input.dueDate ? formatDateIST(input.dueDate) : "On Receipt"}`, { x: margin + 14, y: y - 68, size: 9.5, font: fontBold, color: rgb(0.7, 0.2, 0.12) });

  const rightColX = margin + width / 2 + 10;
  page.drawText("BILL RECIPIENT", { x: rightColX, y: y - 18, size: 8.5, font: fontBold, color: rgb(0.4, 0.45, 0.52) });
  page.drawText(
    input.recipientName ? `${input.recipientName} (${(input.recipientRole ?? "owner").toUpperCase()})` : "Resident / Owner",
    { x: rightColX, y: y - 35, size: 11, font: fontBold, color: rgb(0.08, 0.12, 0.18) }
  );
  page.drawText(`WhatsApp: ${input.recipientWhatsapp || "Not on file"}`, { x: rightColX, y: y - 52, size: 9.5, font: fontRegular, color: rgb(0.25, 0.3, 0.38) });
  page.drawText(`Status: ${input.status.replace(/_/g, " ").toUpperCase()}`, { x: rightColX, y: y - 68, size: 9.5, font: fontBold, color: rgb(0.1, 0.38, 0.62) });

  y -= 108;

  // Meter reading details if applicable
  if (input.pastReading !== null || input.currentReading !== null || input.meterNote) {
    page.drawText("ELECTRICITY METER READING", { x: margin, y, size: 9.5, font: fontBold, color: rgb(0.32, 0.38, 0.46) });
    y -= 18;
    page.drawRectangle({
      x: margin,
      y: y - 36,
      width,
      height: 36,
      borderColor: rgb(0.84, 0.87, 0.91),
      borderWidth: 0.75,
    });
    const totalUnits = input.unitsConsumed ?? input.currentReading! - input.pastReading!;
    const freeUnits = input.freeUnitsApplied ?? 0;
    const chgUnits = input.chargeableUnits ?? Math.max(0, totalUnits - freeUnits);
    const meterSummary =
      input.pastReading !== null && input.currentReading !== null
        ? freeUnits > 0
          ? `Prev: ${input.pastReading} | Curr: ${input.currentReading} | Used: ${totalUnits} (Free: ${freeUnits}, Chg: ${chgUnits}) | ${formatPdfINR(input.electricityRatePaise)}/unit`
          : `Previous: ${input.pastReading}   |   Current: ${input.currentReading}   |   Units: ${totalUnits}   |   Rate: ${formatPdfINR(input.electricityRatePaise)}/unit`
        : `Meter Note: ${input.meterNote ?? "No reading required"}`;
    page.drawText(meterSummary, { x: margin + 12, y: y - 22, size: 10, font: fontRegular, color: rgb(0.12, 0.16, 0.22) });
    y -= 58;
  }

  // Charge Breakdown Table
  page.drawText("CHARGE BREAKDOWN", { x: margin, y, size: 9.5, font: fontBold, color: rgb(0.32, 0.38, 0.46) });
  y -= 12;

  // Table header
  page.drawRectangle({ x: margin, y: y - 26, width, height: 26, color: rgb(0.93, 0.95, 0.97) });
  page.drawText("Particulars", { x: margin + 12, y: y - 17, size: 9.5, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
  page.drawText("Billed", { x: margin + 290, y: y - 17, size: 9.5, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
  page.drawText("Paid", { x: margin + 375, y: y - 17, size: 9.5, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
  page.drawText("Balance", { x: margin + 445, y: y - 17, size: 9.5, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
  y -= 26;

  const rows: Array<{ label: string; billed: number; paid: number; note?: string }> = [];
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

  for (const row of rows) {
    y -= 28;
    drawLine(page, margin, y, margin + width, y);
    page.drawText(row.label, { x: margin + 12, y: y + 9, size: 10, font: fontRegular, color: rgb(0.1, 0.14, 0.2) });
    page.drawText(formatPdfINR(row.billed), { x: margin + 290, y: y + 9, size: 10, font: fontRegular, color: rgb(0.1, 0.14, 0.2) });
    page.drawText(formatPdfINR(row.paid), { x: margin + 375, y: y + 9, size: 10, font: fontRegular, color: rgb(0.1, 0.45, 0.25) });
    page.drawText(formatPdfINR(Math.max(0, row.billed - row.paid)), { x: margin + 445, y: y + 9, size: 10, font: fontBold, color: rgb(0.1, 0.14, 0.2) });
  }

  const currentPaid = input.electricityPaidPaise + input.maintenancePaidPaise + input.adjustmentPaidPaise;
  const currentRemaining = Math.max(0, input.totalCurrentPaise - currentPaid);

  y -= 34;
  page.drawRectangle({ x: margin, y, width, height: 32, color: rgb(0.95, 0.97, 1) });
  page.drawText("Current Month Total", { x: margin + 12, y: y + 11, size: 10.5, font: fontBold, color: rgb(0.06, 0.14, 0.24) });
  page.drawText(formatPdfINR(input.totalCurrentPaise), { x: margin + 290, y: y + 11, size: 10.5, font: fontBold, color: rgb(0.06, 0.14, 0.24) });
  page.drawText(formatPdfINR(currentPaid), { x: margin + 375, y: y + 11, size: 10.5, font: fontBold, color: rgb(0.1, 0.45, 0.25) });
  page.drawText(formatPdfINR(currentRemaining), { x: margin + 445, y: y + 11, size: 10.5, font: fontBold, color: rgb(0.06, 0.14, 0.24) });

  if (input.priorDuesPaise > 0) {
    y -= 28;
    page.drawText(
      `Note: Separate Prior-Period Opening Dues on record: ${formatPdfINR(input.priorDuesPaise)} (unverified imported balance).`,
      { x: margin + 12, y: y + 8, size: 9, font: fontRegular, color: rgb(0.6, 0.35, 0.05) }
    );
  }

  if (input.waiverReason) {
    y -= 22;
    page.drawText(`Waiver Note: ${input.waiverReason}`, {
      x: margin + 12,
      y: y + 6,
      size: 9,
      font: fontRegular,
      color: rgb(0.3, 0.35, 0.42),
    });
  }

  if (input.hasMismatch && input.mismatchDetails) {
    y -= 28;
    const lines = wrapText(`Audit Note: ${input.mismatchDetails}`, fontRegular, 8.5, width - 24);
    for (const ln of lines) {
      page.drawText(ln, { x: margin + 12, y: y + 6, size: 8.5, font: fontRegular, color: rgb(0.65, 0.25, 0.1) });
      y -= 12;
    }
  }

  // Payment instructions & penalty terms
  y -= 36;
  page.drawText("PAYMENT INSTRUCTIONS & TERMS", { x: margin, y, size: 9.5, font: fontBold, color: rgb(0.32, 0.38, 0.46) });
  y -= 16;
  const instrLines = wrapText(input.paymentInstructions, fontRegular, 9.5, width - 16);
  for (const ln of instrLines) {
    page.drawText(ln, { x: margin, y, size: 9.5, font: fontRegular, color: rgb(0.2, 0.24, 0.3) });
    y -= 14;
  }
  if (input.latePenaltyPerDayPaise > 0) {
    page.drawText(
      `Late payment penalty: ${formatPdfINR(input.latePenaltyPerDayPaise)} per day after due date.`,
      { x: margin, y: y - 4, size: 9, font: fontBold, color: rgb(0.5, 0.2, 0.15) }
    );
  }

  // Footer
  drawLine(page, margin, 60, margin + width, 60);
  page.drawText("Computer-generated invoice from Building Billing & Collections. All amounts in INR (Asia/Kolkata).", {
    x: margin,
    y: 44,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.45, 0.5, 0.56),
  });

  return doc.save();
}

export interface ReceiptPdfInput {
  receiptNumber: string;
  buildingName: string;
  unitNumber: string;
  collectionDate: string;
  amountPaise: number;
  paymentMode: string;
  referenceNumber?: string | null;
  collectedByName: string;
  status: string;
  reversalReason?: string | null;
  notes?: string | null;
  allocations: Array<{
    label: string;
    chargeHead: string;
    amountPaise: number;
  }>;
  remainingBreakdown: {
    maintenanceRemainingPaise: number;
    electricityRemainingPaise: number;
    adjustmentRemainingPaise: number;
    priorDuesRemainingPaise: number;
    totalRemainingPaise: number;
  };
}

export async function generateReceiptPdf(input: ReceiptPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const margin = 46;
  const width = 595.28 - margin * 2;
  let y = 795;

  // Header
  page.drawRectangle({
    x: margin,
    y: y - 54,
    width,
    height: 62,
    color: input.status === "reversed" ? rgb(0.55, 0.12, 0.12) : rgb(0.06, 0.32, 0.24),
  });

  page.drawText("PAYMENT RECEIPT", {
    x: margin + 16,
    y: y - 16,
    size: 10,
    font: fontBold,
    color: rgb(0.75, 0.95, 0.85),
  });
  page.drawText(input.buildingName.toUpperCase(), {
    x: margin + 16,
    y: y - 38,
    size: 16,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  const rcpLabel = `RECEIPT # ${input.receiptNumber}`;
  const rcpW = fontBold.widthOfTextAtSize(rcpLabel, 11);
  page.drawText(rcpLabel, {
    x: margin + width - rcpW - 16,
    y: y - 22,
    size: 11,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  const dtLabel = `Date: ${formatDateIST(input.collectionDate)}`;
  const dtW = fontRegular.widthOfTextAtSize(dtLabel, 10);
  page.drawText(dtLabel, {
    x: margin + width - dtW - 16,
    y: y - 40,
    size: 10,
    font: fontRegular,
    color: rgb(0.9, 0.97, 0.93),
  });

  y -= 84;

  // Summary card
  page.drawRectangle({
    x: margin,
    y: y - 92,
    width,
    height: 92,
    borderColor: rgb(0.82, 0.85, 0.89),
    borderWidth: 1,
    color: rgb(0.97, 0.99, 0.98),
  });

  page.drawText(`Unit: ${input.unitNumber}`, { x: margin + 14, y: y - 24, size: 13, font: fontBold, color: rgb(0.08, 0.12, 0.18) });
  page.drawText(`Received Amount: ${formatPdfINR(input.amountPaise)}`, { x: margin + 14, y: y - 46, size: 12, font: fontBold, color: rgb(0.05, 0.35, 0.22) });
  page.drawText(`Payment Mode: ${input.paymentMode.replace(/_/g, " ").toUpperCase()}`, { x: margin + 14, y: y - 66, size: 9.5, font: fontRegular, color: rgb(0.25, 0.3, 0.38) });
  page.drawText(`Reference: ${input.referenceNumber || "—"}`, { x: margin + 14, y: y - 82, size: 9.5, font: fontRegular, color: rgb(0.25, 0.3, 0.38) });

  const rightX = margin + width / 2 + 12;
  page.drawText(`Collector: ${input.collectedByName}`, { x: rightX, y: y - 24, size: 10, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
  page.drawText(`Receipt Status: ${input.status.toUpperCase()}`, { x: rightX, y: y - 46, size: 10, font: fontBold, color: input.status === "reversed" ? rgb(0.7, 0.12, 0.12) : rgb(0.06, 0.35, 0.22) });
  if (input.reversalReason) {
    page.drawText(`Reversal Reason: ${input.reversalReason}`, { x: rightX, y: y - 66, size: 9, font: fontRegular, color: rgb(0.7, 0.12, 0.12) });
  }

  y -= 116;

  // Allocation table
  page.drawText("PAYMENT ALLOCATION", { x: margin, y, size: 9.5, font: fontBold, color: rgb(0.32, 0.38, 0.46) });
  y -= 12;

  page.drawRectangle({ x: margin, y: y - 26, width, height: 26, color: rgb(0.93, 0.95, 0.97) });
  page.drawText("Target Bill / Period", { x: margin + 12, y: y - 17, size: 9.5, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
  page.drawText("Charge Head", { x: margin + 250, y: y - 17, size: 9.5, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
  page.drawText("Allocated", { x: margin + 410, y: y - 17, size: 9.5, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
  y -= 26;

  for (const alloc of input.allocations) {
    y -= 28;
    drawLine(page, margin, y, margin + width, y);
    page.drawText(alloc.label, { x: margin + 12, y: y + 9, size: 10, font: fontRegular, color: rgb(0.1, 0.14, 0.2) });
    page.drawText(alloc.chargeHead.replace(/_/g, " ").toUpperCase(), { x: margin + 250, y: y + 9, size: 9.5, font: fontBold, color: rgb(0.2, 0.26, 0.34) });
    page.drawText(formatPdfINR(alloc.amountPaise), { x: margin + 410, y: y + 9, size: 10, font: fontBold, color: rgb(0.06, 0.35, 0.22) });
  }

  y -= 44;

  // Remaining balance after this receipt
  page.drawText("REMAINING BALANCE ON UNIT", { x: margin, y, size: 9.5, font: fontBold, color: rgb(0.32, 0.38, 0.46) });
  y -= 14;
  page.drawRectangle({
    x: margin,
    y: y - 94,
    width,
    height: 94,
    borderColor: rgb(0.82, 0.85, 0.89),
    borderWidth: 1,
    color: rgb(0.98, 0.98, 0.99),
  });

  page.drawText(`Maintenance Outstanding: ${formatPdfINR(input.remainingBreakdown.maintenanceRemainingPaise)}`, { x: margin + 14, y: y - 22, size: 10, font: fontRegular, color: rgb(0.15, 0.2, 0.28) });
  page.drawText(`Electricity Outstanding: ${formatPdfINR(input.remainingBreakdown.electricityRemainingPaise)}`, { x: margin + 14, y: y - 40, size: 10, font: fontRegular, color: rgb(0.15, 0.2, 0.28) });
  page.drawText(`Adjustments / Prior Dues Outstanding: ${formatPdfINR(input.remainingBreakdown.adjustmentRemainingPaise + input.remainingBreakdown.priorDuesRemainingPaise)}`, { x: margin + 14, y: y - 58, size: 10, font: fontRegular, color: rgb(0.15, 0.2, 0.28) });
  page.drawText(`Total Confirmed Remaining Balance: ${formatPdfINR(input.remainingBreakdown.totalRemainingPaise)}`, { x: margin + 14, y: y - 80, size: 11.5, font: fontBold, color: rgb(0.06, 0.14, 0.24) });

  if (input.notes) {
    y -= 120;
    page.drawText(`Notes: ${input.notes}`, { x: margin, y, size: 9, font: fontRegular, color: rgb(0.35, 0.4, 0.48) });
  }

  drawLine(page, margin, 60, margin + width, 60);
  page.drawText("Official collection receipt - Building Billing & Collections (INR / Asia/Kolkata).", {
    x: margin,
    y: 44,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.45, 0.5, 0.56),
  });

  return doc.save();
}
