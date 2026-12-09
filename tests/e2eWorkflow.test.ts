import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { generateInDepthWorkbookXlsx, generateReportXlsx } from "../src/lib/excel/reportExporter";
import { generateBillPdf, generateReceiptPdf } from "../src/lib/pdf/generators";
import { calculateElectricityWithSlabs, computeBillDraft } from "../src/lib/services/billingService";
import { computeSuppliesBillLineItems } from "../src/lib/services/expenseService";
import { buildRegularWhatsAppChatUrl, normalizeWhatsAppNumber } from "../src/lib/whatsapp";

async function setupPgWithMigrations() {
  const db = new PGlite();

  // Stub Supabase auth schema so production migrations run verbatim in PGlite
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE IF NOT EXISTS auth.users (
      id uuid PRIMARY KEY,
      email text,
      raw_user_meta_data jsonb DEFAULT '{}'::jsonb
    );
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$ LANGUAGE sql STABLE;
  `);

  const m1 = readFileSync(path.resolve("supabase/migrations/0001_initial_schema.sql"), "utf8");
  const m2 = readFileSync(path.resolve("supabase/migrations/0002_rpc_and_rls.sql"), "utf8");
  const m3 = readFileSync(path.resolve("supabase/migrations/0003_seed_buildings.sql"), "utf8");
  const m4 = readFileSync(path.resolve("supabase/migrations/0004_bill_void_and_delete.sql"), "utf8");
  const m5 = readFileSync(path.resolve("supabase/migrations/0005_electricity_free_units_slab.sql"), "utf8");
  const m6 = readFileSync(path.resolve("supabase/migrations/0006_edit_bill.sql"), "utf8");
  const m7 = readFileSync(path.resolve("supabase/migrations/0007_seed_b_square.sql"), "utf8");
  const m8 = readFileSync(path.resolve("supabase/migrations/0008_admin_storage_stats.sql"), "utf8");
  const m9 = readFileSync(path.resolve("supabase/migrations/0009_rename_buildings.sql"), "utf8");
  const m10 = readFileSync(path.resolve("supabase/migrations/0010_cash_outflows.sql"), "utf8");
  const m11 = readFileSync(path.resolve("supabase/migrations/0011_multi_unit_batch.sql"), "utf8");
  const m12 = readFileSync(path.resolve("supabase/migrations/0012_expense_line_items.sql"), "utf8");

  await db.exec(m1);
  await db.exec(m2);
  await db.exec(m3);
  await db.exec(m4);
  await db.exec(m5);
  await db.exec(m6);
  await db.exec(m7);
  await db.exec(m8);
  await db.exec(m9);
  await db.exec(m10);
  await db.exec(m11);
  await db.exec(m12);

  // Create an admin user in auth.users (trigger auto-creates profile)
  const adminId = "11111111-1111-4111-8111-111111111111";
  await db.query(
    `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3)`,
    [adminId, "admin@test.local", JSON.stringify({ full_name: "Test Admin" })]
  );
  await db.query(`UPDATE profiles SET role = 'admin' WHERE id = $1`, [adminId]);

  return { db, adminId };
}

describe("End-to-End Billing, Partial Payment Allocation, PDF, WhatsApp & XLSX Export", () => {
  it("runs production Postgres migrations, issues ₹1,500 maint + ₹1,160 elec invoice, collects ₹1,500 maint leaving ₹1,160 elec, and generates PDF & XLSX", async () => {
    const { db, adminId } = await setupPgWithMigrations();

    // 1. Verify 5 buildings seeded & renamed (including RYHAN SQUARE B BLOCK / B_SQUARE with 19 units)
    const bldRes = await db.query<{ id: string; code: string; name: string }>(`SELECT id, code, name FROM buildings ORDER BY code`);
    expect(bldRes.rows.map((r) => r.code)).toEqual(["B_SQUARE", "KAILASHA", "LONDON_3", "RYHAN_C", "SQUARE_A"]);
    expect(bldRes.rows.map((r) => r.name)).toEqual([
      "RYHAN SQUARE B BLOCK",
      "KAILASHA",
      "LONDON HOUSE 3",
      "RYHAN SQUARE C BLOCK",
      "RYHAN SQUARE A BLOCK",
    ]);
    const bSquareId = bldRes.rows.find((r) => r.code === "B_SQUARE")!.id;
    const bSqUnits = await db.query<{ unit_number: string }>(`SELECT unit_number FROM units WHERE building_id = $1`, [bSquareId]);
    expect(bSqUnits.rows.length).toBe(19);
    const bSq5th3 = await db.query<{ status: string; has_arithmetic_mismatch: boolean }>(
      `SELECT b.status, b.has_arithmetic_mismatch FROM bills b JOIN units u ON u.id = b.unit_id WHERE b.building_id = $1 AND u.unit_number = '5th3'`,
      [bSquareId]
    );
    expect(bSq5th3.rows[0].status).toBe("needs_review");
    expect(bSq5th3.rows[0].has_arithmetic_mismatch).toBe(true);
    const squareAId = bldRes.rows.find((r) => r.code === "SQUARE_A")!.id;

    // 2. Create unit & ongoing billing setup (₹1,500 maint, ₹8/unit elec)
    const unitRes = await db.query<{ id: string }>(
      `INSERT INTO units (building_id, unit_number, unit_type, last_approved_reading)
       VALUES ($1, 'TEST-101', 'flat', 1000) RETURNING id`,
      [squareAId]
    );
    const unitId = unitRes.rows[0].id;

    await db.query(
      `INSERT INTO unit_billing_setups (unit_id, billing_mode, maintenance_eligible, maintenance_rate_paise, electricity_eligible, electricity_rate_paise)
       VALUES ($1, 'combined', true, 150000, true, 800)`,
      [unitId]
    );

    // 3. Verify live calculation: 1000 -> 1145 = 145 units * ₹8 = ₹1,160 + ₹1,500 maint = ₹2,660
    const draft = computeBillDraft({
      billingMode: "combined",
      maintenanceEligible: true,
      maintenanceRatePaise: 150000,
      electricityEligible: true,
      electricityRatePaise: 800,
      pastReading: 1000,
      currentReading: 1145,
      maintenanceWaived: false,
      electricityWaived: false,
      adjustmentPaise: 0,
      unresolvedOpeningBalancePaise: 0,
    });
    expect(draft.unitsConsumed).toBe(145);
    expect(draft.electricityAmountPaise).toBe(116000);
    expect(draft.maintenanceAmountPaise).toBe(150000);
    expect(draft.totalCurrentPaise).toBe(266000);

    // 4. Issue bill via PostgreSQL RPC
    const issue1 = await db.query<{ bill_id: string; bill_number: string; already_existed: boolean }>(
      `SELECT * FROM public.issue_bill($1, '2026-12', 1000, 1145, 145, 800, 116000, 150000, 0, 0, '2027-01-07', 20000, false, false, NULL, 'combined', false, NULL, $2, 'regular', NULL)`,
      [unitId, adminId]
    );
    expect(issue1.rows[0].already_existed).toBe(false);
    const billId = issue1.rows[0].bill_id;
    const billNumber = issue1.rows[0].bill_number;

    // 5. Repeat tap opens existing bill without creating duplicate
    const issue2 = await db.query<{ bill_id: string; bill_number: string; already_existed: boolean }>(
      `SELECT * FROM public.issue_bill($1, '2026-12', 1000, 1145, 145, 800, 116000, 150000, 0, 0, '2027-01-07', 20000, false, false, NULL, 'combined', false, NULL, $2, 'regular', NULL)`,
      [unitId, adminId]
    );
    expect(issue2.rows[0].already_existed).toBe(true);
    expect(issue2.rows[0].bill_id).toBe(billId);

    // 6. Collect ₹1,500 against maintenance ONLY
    const allocJson = JSON.stringify([
      { bill_id: billId, charge_head: "maintenance", amount_paise: 150000 },
    ]);
    const col1 = await db.query<{ collection_id: string; receipt_number: string; already_existed: boolean }>(
      `SELECT * FROM public.record_collection('idem-key-1', $1, $2, '2026-12-04', 150000, 'upi', 'UTR-123', $3, 'Test Collector', NULL, $4::jsonb)`,
      [squareAId, unitId, adminId, allocJson]
    );
    expect(col1.rows[0].already_existed).toBe(false);

    // Retry with same idempotency key prevents duplicate receipt
    const colRetry = await db.query<{ collection_id: string; receipt_number: string; already_existed: boolean }>(
      `SELECT * FROM public.record_collection('idem-key-1', $1, $2, '2026-12-04', 150000, 'upi', 'UTR-123', $3, 'Test Collector', NULL, $4::jsonb)`,
      [squareAId, unitId, adminId, allocJson]
    );
    expect(colRetry.rows[0].already_existed).toBe(true);
    expect(colRetry.rows[0].collection_id).toBe(col1.rows[0].collection_id);

    // 7. Verify bill now has ₹0 maintenance remaining and ₹1,160 electricity outstanding!
    const billCheck = await db.query<{
      status: string;
      maintenance_amount_paise: string;
      maintenance_paid_paise: string;
      electricity_amount_paise: string;
      electricity_paid_paise: string;
    }>(`SELECT status, maintenance_amount_paise, maintenance_paid_paise, electricity_amount_paise, electricity_paid_paise FROM bills WHERE id = $1`, [billId]);
    const row = billCheck.rows[0];
    expect(row.status).toBe("partially_paid");
    expect(Number(row.maintenance_amount_paise) - Number(row.maintenance_paid_paise)).toBe(0);
    expect(Number(row.electricity_amount_paise) - Number(row.electricity_paid_paise)).toBe(116000);

    // 8. Generate Bill PDF & Receipt PDF
    const billPdf = await generateBillPdf({
      billNumber,
      buildingName: "Square A",
      unitNumber: "TEST-101",
      unitType: "flat",
      billingPeriod: "2026-12",
      classification: "combined",
      status: "partially_paid",
      issuedAt: "2026-12-04",
      dueDate: "2027-01-07",
      latePenaltyPerDayPaise: 20000,
      pastReading: 1000,
      currentReading: 1145,
      unitsConsumed: 145,
      electricityRatePaise: 800,
      electricityAmountPaise: 116000,
      maintenanceAmountPaise: 150000,
      adjustmentAmountPaise: 0,
      priorDuesPaise: 0,
      totalCurrentPaise: 266000,
      electricityPaidPaise: 0,
      maintenancePaidPaise: 150000,
      adjustmentPaidPaise: 0,
      maintenanceWaived: false,
      electricityWaived: false,
      paymentInstructions: "Pay via UPI",
    });
    expect(Buffer.from(billPdf).subarray(0, 5).toString()).toBe("%PDF-");

    const receiptPdf = await generateReceiptPdf({
      receiptNumber: col1.rows[0].receipt_number,
      buildingName: "Square A",
      unitNumber: "TEST-101",
      collectionDate: "2026-12-04",
      amountPaise: 150000,
      paymentMode: "upi",
      referenceNumber: "UTR-123",
      collectedByName: "Test Collector",
      status: "posted",
      allocations: [{ label: `${billNumber} (Dec 2026)`, chargeHead: "maintenance", amountPaise: 150000 }],
      remainingBreakdown: {
        maintenanceRemainingPaise: 0,
        electricityRemainingPaise: 116000,
        adjustmentRemainingPaise: 0,
        priorDuesRemainingPaise: 0,
        totalRemainingPaise: 116000,
      },
    });
    expect(Buffer.from(receiptPdf).subarray(0, 5).toString()).toBe("%PDF-");

    // 9. Verify real XLSX export with numeric amounts, date cells, and SUM formula
    const xlsxBytes = await generateReportXlsx({
      sheetName: "Outstanding Dues",
      title: "Outstanding Dues",
      columns: [
        { key: "unit", header: "Unit", type: "text" },
        { key: "dueDate", header: "Due Date", type: "date" },
        { key: "maintDue", header: "Maint Due", type: "inr", sumTotal: true },
        { key: "elecDue", header: "Elec Due", type: "inr", sumTotal: true },
      ],
      rows: [{ unit: "TEST-101", dueDate: "2027-01-07", maintDue: 0, elecDue: 116000 }],
    });
    const wbCheck = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wbCheck.xlsx.load(xlsxBytes as any);
    const ws = wbCheck.getWorksheet("Outstanding Dues")!;
    expect(ws.getCell(4, 3).value).toBe(0);
    expect(ws.getCell(4, 4).value).toBe(1160);
    expect(ws.getCell(4, 2).value).toBeInstanceOf(Date);
    expect((ws.getCell(5, 4).value as { formula: string }).formula).toContain("SUM(");

    // 9b. Verify in-depth multi-sheet executive .xlsx workbook
    const multiXlsx = await generateInDepthWorkbookXlsx({
      filterSummary: "Building: All",
      cards: {
        totalBilledPaise: 266000,
        billedMaintenancePaise: 150000,
        billedElectricityPaise: 116000,
        totalCollectedPaise: 150000,
        collectedMaintenancePaise: 150000,
        collectedElectricityPaise: 0,
        confirmedOutstandingPaise: 116000,
        confirmedMaintDuePaise: 0,
        confirmedElecDuePaise: 116000,
        unreconciledImportedPaise: 0,
        collectionRatePct: 56.4,
        overduePaise: 116000,
        overdueBillsCount: 1,
        reviewBillsCount: 0,
        unitsCount: 1,
        vacantUnitsCount: 0,
      },
      paymentModeBreakdown: { cashPaise: 0, upiPaise: 150000, bankTransferPaise: 0, chequePaise: 0 },
      monthlyChart: [{ month: "2026-12", billedPaise: 266000, collectedPaise: 150000 }],
      sheets: [
        {
          sheetName: "Building Summary",
          title: "Building Summary",
          columns: [
            { key: "name", header: "Building", type: "text" },
            { key: "rate", header: "Rate %", type: "percent" },
            { key: "due", header: "Due", type: "inr", sumTotal: true },
          ],
          rows: [{ name: "Square A", rate: 56.4, due: 116000 }],
        },
      ],
    });
    const wbMulti = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wbMulti.xlsx.load(multiXlsx as any);
    expect(wbMulti.worksheets.map((w) => w.name)).toEqual([
      "Executive Summary",
      "Building Summary",
    ]);
    const execSheet = wbMulti.getWorksheet("Executive Summary")!;
    expect(execSheet.getCell("B5").value).toBe(2660);
    expect(execSheet.getCell("B6").value).toBe(1500);
    expect((execSheet.getCell("B7").value as { formula: string }).formula).toBe("IFERROR(B6/B5,0)");

    // 10. Test regular WhatsApp chat links with updated phone numbers
    expect(normalizeWhatsAppNumber("9876543210")).toBe("919876543210");
    expect(buildRegularWhatsAppChatUrl("9876543210")).toBe("https://wa.me/919876543210");
    expect(buildRegularWhatsAppChatUrl("+91 98111 22333")).toBe("https://wa.me/919811122333");
    expect(buildRegularWhatsAppChatUrl("123")).toBeNull();

    // 11. Test authorized collection reversal
    await db.query(`SELECT public.reverse_collection($1, $2, 'Test reversal')`, [
      col1.rows[0].collection_id,
      adminId,
    ]);
    const afterRev = await db.query<{ status: string; maintenance_paid_paise: string }>(
      `SELECT status, maintenance_paid_paise FROM bills WHERE id = $1`,
      [billId]
    );
    expect(afterRev.rows[0].status).toBe("issued");
    expect(Number(afterRev.rows[0].maintenance_paid_paise)).toBe(0);

    // 12. Test voiding the unpaid bill restores last_approved_reading (1145 -> 1000) and allows re-issuing
    await db.query(`SELECT * FROM public.void_or_delete_bill($1, $2, 'void', 'Wrong reading test')`, [
      billId,
      adminId,
    ]);
    const voidedCheck = await db.query<{ status: string }>(`SELECT status FROM bills WHERE id = $1`, [billId]);
    expect(voidedCheck.rows[0].status).toBe("void");
    const unitRestored = await db.query<{ last_approved_reading: number }>(
      `SELECT last_approved_reading FROM units WHERE id = $1`,
      [unitId]
    );
    expect(unitRestored.rows[0].last_approved_reading).toBe(1000);

    // 13. Issue a fresh bill for 2027-01 and permanently delete it
    const fresh = await db.query<{ bill_id: string }>(
      `SELECT bill_id FROM public.issue_bill($1, '2027-01', 1000, 1100, 100, 800, 80000, 150000, 0, 0, '2027-02-07', 20000, false, false, NULL, 'combined', false, NULL, $2, 'regular', NULL)`,
      [unitId, adminId]
    );
    const freshId = fresh.rows[0].bill_id;
    await db.query(`SELECT * FROM public.void_or_delete_bill($1, $2, 'delete', NULL)`, [
      freshId,
      adminId,
    ]);
    const deletedCheck = await db.query(`SELECT id FROM bills WHERE id = $1`, [freshId]);
    expect(deletedCheck.rows.length).toBe(0);
    const unitRestoredAgain = await db.query<{ last_approved_reading: number }>(
      `SELECT last_approved_reading FROM units WHERE id = $1`,
      [unitId]
    );
    expect(unitRestoredAgain.rows[0].last_approved_reading).toBe(1000);

    // 14. Test electricity free-units slab & multi-tier slab math + DB persistence
    const underFree = computeBillDraft({
      billingMode: "combined",
      maintenanceEligible: true,
      maintenanceRatePaise: 150000,
      electricityEligible: true,
      electricityRatePaise: 1000,
      freeElectricityUnits: 200,
      pastReading: 1000,
      currentReading: 1150,
      maintenanceWaived: false,
      electricityWaived: false,
      adjustmentPaise: 0,
      unresolvedOpeningBalancePaise: 0,
    });
    expect(underFree.unitsConsumed).toBe(150);
    expect(underFree.freeUnitsApplied).toBe(150);
    expect(underFree.chargeableUnits).toBe(0);
    expect(underFree.electricityAmountPaise).toBe(0);
    expect(underFree.totalCurrentPaise).toBe(150000);

    const overFree = computeBillDraft({
      billingMode: "combined",
      maintenanceEligible: true,
      maintenanceRatePaise: 150000,
      electricityEligible: true,
      electricityRatePaise: 1000,
      freeElectricityUnits: 200,
      pastReading: 1000,
      currentReading: 1250,
      maintenanceWaived: false,
      electricityWaived: false,
      adjustmentPaise: 0,
      unresolvedOpeningBalancePaise: 0,
    });
    expect(overFree.unitsConsumed).toBe(250);
    expect(overFree.freeUnitsApplied).toBe(200);
    expect(overFree.chargeableUnits).toBe(50);
    expect(overFree.electricityAmountPaise).toBe(50000);
    expect(overFree.totalCurrentPaise).toBe(200000);

    const tiered = calculateElectricityWithSlabs(300, 1000, 0, [
      { upToUnits: 100, ratePaise: 0 },
      { upToUnits: 250, ratePaise: 800 },
      { upToUnits: null, ratePaise: 1000 },
    ]);
    expect(tiered.freeUnitsApplied).toBe(100);
    expect(tiered.chargeableUnits).toBe(200);
    expect(tiered.electricityAmountPaise).toBe(170000);

    const slabBill = await db.query<{ bill_id: string }>(
      `SELECT bill_id FROM public.issue_bill($1, '2027-02', 1000, 1250, 250, 1000, 50000, 150000, 0, 0, '2027-03-07', 20000, false, false, NULL, 'combined', false, NULL, $2, 'regular', NULL, 200, 50, $3::jsonb)`,
      [unitId, adminId, JSON.stringify(overFree.slabBreakdown)]
    );
    const slabRow = await db.query<{
      free_units_applied: number;
      chargeable_units: number;
      electricity_amount_paise: string;
    }>(`SELECT free_units_applied, chargeable_units, electricity_amount_paise FROM bills WHERE id = $1`, [
      slabBill.rows[0].bill_id,
    ]);
    expect(slabRow.rows[0].free_units_applied).toBe(200);
    expect(slabRow.rows[0].chargeable_units).toBe(50);
    expect(Number(slabRow.rows[0].electricity_amount_paise)).toBe(50000);

    // 15. Test edit_bill transactional RPC + audit log + unit reading sync
    const edited = await db.query<{ total_current_paise: string; status: string }>(
      `SELECT total_current_paise, status FROM public.edit_bill($1, $2, 1000, 1280, 280, 200, 80, 1000, 80000, 160000, 0, '2027-03-10', 20000, false, false, NULL, 'Corrected reading to 1280')`,
      [slabBill.rows[0].bill_id, adminId]
    );
    expect(Number(edited.rows[0].total_current_paise)).toBe(240000);
    expect(edited.rows[0].status).toBe("issued");
    const unitAfterEdit = await db.query<{ last_approved_reading: number }>(
      `SELECT last_approved_reading FROM units WHERE id = $1`,
      [unitId]
    );
    expect(unitAfterEdit.rows[0].last_approved_reading).toBe(1280);
    const editLogs = await db.query<{ action: string; reason: string }>(
      `SELECT action, reason FROM bill_audit_logs WHERE bill_id = $1 AND action = 'edited'`,
      [slabBill.rows[0].bill_id]
    );
    expect(editLogs.rows.length).toBe(1);
    expect(editLogs.rows[0].reason).toBe("Corrected reading to 1280");

    // 16. Test get_admin_database_storage_stats RPC
    const storageStats = await db.query<{
      stats: {
        databaseBytes: number;
        tables: Array<{ tableName: string; totalBytes: number }>;
      };
    }>(`SELECT public.get_admin_database_storage_stats() AS stats`);
    expect(Number(storageStats.rows[0].stats.databaseBytes)).toBeGreaterThan(0);
    const billsStat = storageStats.rows[0].stats.tables.find(
      (t) => t.tableName === "bills"
    );
    expect(billsStat).toBeDefined();
    expect(Number(billsStat?.totalBytes)).toBeGreaterThan(0);

    // 17. Test isolated Cash Book (Cash Main Balance, Expenses, Handovers & Dashboard isolation)
    await db.query(
      `SELECT * FROM public.record_collection($1, $2, $3, '2027-03-08', 100000, 'cash', NULL, $4, 'Test Collector', NULL, $5::jsonb)`,
      [
        "cash-receipt-1",
        squareAId,
        unitId,
        adminId,
        JSON.stringify([{ bill_id: slabBill.rows[0].bill_id, charge_head: "maintenance", amount_paise: 100000 }]),
      ]
    );
    await db.query(
      `SELECT * FROM public.record_collection($1, $2, $3, '2027-03-08', 50000, 'upi', 'UTR-500', $4, 'Test Collector', NULL, $5::jsonb)`,
      [
        "upi-receipt-1",
        squareAId,
        unitId,
        adminId,
        JSON.stringify([{ bill_id: slabBill.rows[0].bill_id, charge_head: "maintenance", amount_paise: 50000 }]),
      ]
    );

    const dashboardSnapshotBefore = await db.query<{ posted_total: string }>(
      `SELECT COALESCE(SUM(amount_paise), 0) AS posted_total FROM collections WHERE status = 'posted'`
    );
    const billsSnapshotBefore = await db.query<{ total_billed: string }>(
      `SELECT COALESCE(SUM(total_current_paise), 0) AS total_billed FROM bills WHERE status <> 'void'`
    );

    const expRes = await db.query<{ entry_id: string; entry_number: string; already_existed: boolean }>(
      `SELECT * FROM public.record_cash_outflow('exp-key-1', 'expense', '2027-03-09', 30000, $1, 'Cleaning', 'Staircase cleaning', 'Ramesh', 'Paid in cash', $2, 'Test Admin')`,
      [squareAId, adminId]
    );
    expect(expRes.rows[0].entry_number.startsWith("EXP-202703-")).toBe(true);
    expect(expRes.rows[0].already_existed).toBe(false);

    // Idempotent repeat check on expense
    const expDup = await db.query<{ entry_id: string; already_existed: boolean }>(
      `SELECT entry_id, already_existed FROM public.record_cash_outflow('exp-key-1', 'expense', '2027-03-09', 30000, $1, 'Cleaning', 'Staircase cleaning', 'Ramesh', 'Paid in cash', $2, 'Test Admin')`,
      [squareAId, adminId]
    );
    expect(expDup.rows[0].already_existed).toBe(true);

    const hndRes = await db.query<{ entry_id: string; entry_number: string }>(
      `SELECT entry_id, entry_number FROM public.record_cash_outflow('hnd-key-1', 'handover', '2027-03-09', 45000, NULL, 'Owner Handover', 'Weekly cash handover to Owner', 'Owner', NULL, $1, 'Test Admin')`,
      [adminId]
    );
    expect(hndRes.rows[0].entry_number.startsWith("HND-202703-")).toBe(true);

    // Verify Cash Main Balance = 100000 (cash only, NOT UPI) - 30000 (expense) - 45000 (handover) = 25000
    const cashSummary = await db.query<{
      cash_in: string;
      exp_out: string;
      hnd_out: string;
    }>(`
      SELECT
        (SELECT COALESCE(SUM(amount_paise), 0) FROM collections WHERE payment_mode = 'cash' AND status = 'posted') AS cash_in,
        (SELECT COALESCE(SUM(amount_paise), 0) FROM cash_outflows WHERE entry_type = 'expense' AND status = 'active') AS exp_out,
        (SELECT COALESCE(SUM(amount_paise), 0) FROM cash_outflows WHERE entry_type = 'handover' AND status = 'active') AS hnd_out
    `);
    const cashBalance =
      Number(cashSummary.rows[0].cash_in) -
      Number(cashSummary.rows[0].exp_out) -
      Number(cashSummary.rows[0].hnd_out);
    expect(Number(cashSummary.rows[0].cash_in)).toBe(100000);
    expect(cashBalance).toBe(25000);

    // Verify Dashboard collections & bills are 100% untouched by expenses & handovers
    const dashboardSnapshotAfter = await db.query<{ posted_total: string }>(
      `SELECT COALESCE(SUM(amount_paise), 0) AS posted_total FROM collections WHERE status = 'posted'`
    );
    const billsSnapshotAfter = await db.query<{ total_billed: string }>(
      `SELECT COALESCE(SUM(total_current_paise), 0) AS total_billed FROM bills WHERE status <> 'void'`
    );
    expect(dashboardSnapshotAfter.rows[0].posted_total).toBe(dashboardSnapshotBefore.rows[0].posted_total);
    expect(billsSnapshotAfter.rows[0].total_billed).toBe(billsSnapshotBefore.rows[0].total_billed);

    // Void the expense and verify Main Cash Balance restores to 55000 (100000 - 45000)
    await db.query(
      `SELECT public.reverse_cash_outflow($1, $2, 'Entered duplicate cleaning voucher')`,
      [expRes.rows[0].entry_id, adminId]
    );
    const cashAfterVoid = await db.query<{ exp_out: string }>(
      `SELECT COALESCE(SUM(amount_paise), 0) AS exp_out FROM cash_outflows WHERE entry_type = 'expense' AND status = 'active'`
    );
    expect(Number(cashAfterVoid.rows[0].exp_out)).toBe(0);
    expect(100000 - Number(cashAfterVoid.rows[0].exp_out) - 45000).toBe(55000);

    // 18. Test Multi-Unit & Multi-Month Batch Collection RPC (record_batch_collection)
    const unit2Res = await db.query<{ id: string }>(
      `INSERT INTO units (building_id, unit_number, unit_type, last_approved_reading)
       VALUES ($1, 'TEST-102', 'flat', 500) RETURNING id`,
      [squareAId]
    );
    const unit2Id = unit2Res.rows[0].id;
    const u2Nov = await db.query<{ bill_id: string }>(
      `SELECT bill_id FROM public.issue_bill($1, '2027-01', 500, 500, 0, 1000, 0, 100000, 0, 0, '2027-02-07', 20000, false, false, NULL, 'maintenance_only', false, NULL, $2, 'regular', NULL)`,
      [unit2Id, adminId]
    );
    const u2Dec = await db.query<{ bill_id: string }>(
      `SELECT bill_id FROM public.issue_bill($1, '2027-02', 500, 500, 0, 1000, 0, 100000, 0, 0, '2027-03-07', 20000, false, false, NULL, 'maintenance_only', false, NULL, $2, 'regular', NULL)`,
      [unit2Id, adminId]
    );
    // Remaining balance on slabBill (unitId) is ₹2,400 total (160000 maint + 80000 elec) minus 150000 paid = 90000 (10000 maint + 80000 elec)
    const batchId = "22222222-2222-4222-8222-222222222222";
    const unitPaymentsPayload = [
      {
        building_id: squareAId,
        unit_id: unitId,
        amount_paise: 90000,
        allocations: [
          { bill_id: slabBill.rows[0].bill_id, charge_head: "maintenance", amount_paise: 10000 },
          { bill_id: slabBill.rows[0].bill_id, charge_head: "electricity", amount_paise: 80000 },
        ],
      },
      {
        building_id: squareAId,
        unit_id: unit2Id,
        amount_paise: 200000,
        allocations: [
          { bill_id: u2Nov.rows[0].bill_id, charge_head: "maintenance", amount_paise: 100000 },
          { bill_id: u2Dec.rows[0].bill_id, charge_head: "maintenance", amount_paise: 100000 },
        ],
      },
    ];
    const batchRes = await db.query<{
      collection_id: string;
      receipt_number: string;
      unit_id: string;
      amount_paise: string;
      already_existed: boolean;
    }>(
      `SELECT * FROM public.record_batch_collection($1::uuid, 'batch-idem-1', '2027-03-10', 'upi', 'UTR-MULTI-99', $2, 'Test Collector', 'Multi-unit batch', $3::jsonb)`,
      [batchId, adminId, JSON.stringify(unitPaymentsPayload)]
    );
    expect(batchRes.rows).toHaveLength(2);
    expect(batchRes.rows.every((r) => !r.already_existed)).toBe(true);
    const linkedBatch = await db.query<{ batch_id: string }>(
      `SELECT batch_id FROM collections WHERE batch_id = $1`,
      [batchId]
    );
    expect(linkedBatch.rows).toHaveLength(2);

    const paidCheck = await db.query<{ status: string }>(
      `SELECT status FROM bills WHERE id = ANY($1::uuid[])`,
      [[slabBill.rows[0].bill_id, u2Nov.rows[0].bill_id, u2Dec.rows[0].bill_id]]
    );
    expect(paidCheck.rows.every((r) => r.status === "paid")).toBe(true);

    // Retry batch idempotently
    const batchRetry = await db.query<{ already_existed: boolean }>(
      `SELECT already_existed FROM public.record_batch_collection($1::uuid, 'batch-idem-1', '2027-03-10', 'upi', 'UTR-MULTI-99', $2, 'Test Collector', 'Multi-unit batch', $3::jsonb)`,
      [batchId, adminId, JSON.stringify(unitPaymentsPayload)]
    );
    expect(batchRetry.rows.every((r) => r.already_existed)).toBe(true);

    // 19. Test itemized Supplies bill calculation & line_items JSONB persistence
    const suppliesCalc = computeSuppliesBillLineItems([
      { productName: "LED Bulb 12W", quantity: 2, unit: "pcs", unitPricePaise: 25000 },
      { productName: "Floor Cleaner", quantity: 1.5, unit: "ltr", unitPricePaise: 40000 },
    ]);
    expect(suppliesCalc.items).toHaveLength(2);
    expect(suppliesCalc.items[0].amountPaise).toBe(50000);
    expect(suppliesCalc.items[1].amountPaise).toBe(60000);
    expect(suppliesCalc.totalPaise).toBe(110000);

    const supRes = await db.query<{ entry_id: string }>(
      `SELECT entry_id FROM public.record_cash_outflow('sup-key-1', 'expense', '2027-03-11', $1, $2, 'Supplies', 'Monthly Cleaning & Lights', 'Hardware Mart', NULL, $3, 'Test Admin', $4::jsonb)`,
      [suppliesCalc.totalPaise, squareAId, adminId, JSON.stringify(suppliesCalc.items)]
    );
    const savedSup = await db.query<{ amount_paise: string; line_items: typeof suppliesCalc.items }>(
      `SELECT amount_paise, line_items FROM cash_outflows WHERE id = $1`,
      [supRes.rows[0].entry_id]
    );
    expect(Number(savedSup.rows[0].amount_paise)).toBe(110000);
    expect(savedSup.rows[0].line_items).toHaveLength(2);
    expect(savedSup.rows[0].line_items[1].productName).toBe("Floor Cleaner");
  });
});
