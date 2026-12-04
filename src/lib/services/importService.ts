import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BuildingCode, ParsedImportEntry, WorkbookImportPreview } from "@/types/domain";

export function computeBatchKey(preview: WorkbookImportPreview): string {
  const keys = preview.buildings
    .flatMap((b) => b.entries.map((e) => `${e.sourceKey}:${e.printedTotalPaise}`))
    .sort()
    .join("|");
  return createHash("sha256").update(`${preview.billingPeriod}:${keys}`).digest("hex");
}

function deriveInitialSetup(buildingCode: BuildingCode, entry: ParsedImportEntry) {
  if (buildingCode === "KAILASHA") {
    // Kailasha workbook does not establish maintenance terms
    return {
      billing_mode: "electricity_only",
      maintenance_eligible: false,
      maintenance_rate_paise: 0,
      electricity_eligible: true,
      electricity_rate_paise: entry.ratePaise ?? 1000,
      due_day: 7,
      late_penalty_per_day_paise: 20000,
    };
  }
  if (buildingCode === "RYHAN_C") {
    return {
      billing_mode: entry.classification === "combined" ? "combined" : "maintenance_only",
      maintenance_eligible: true,
      maintenance_rate_paise: 200000,
      electricity_eligible: entry.classification === "combined",
      electricity_rate_paise: entry.ratePaise ?? 1000,
      due_day: 7,
      late_penalty_per_day_paise: 20000,
    };
  }
  if (buildingCode === "SQUARE_A") {
    const isShop = entry.unitTypeHint === "shop";
    const defaultMaint = isShop ? 100000 : 150000;
    return {
      billing_mode: entry.classification === "waived" ? "waived" : entry.classification,
      maintenance_eligible: entry.classification !== "electricity_only" && entry.classification !== "waived",
      maintenance_rate_paise: entry.maintenanceAmountPaise > 0 ? entry.maintenanceAmountPaise : defaultMaint,
      electricity_eligible: entry.classification === "combined" || entry.classification === "electricity_only",
      electricity_rate_paise: entry.ratePaise ?? 800,
      due_day: 7,
      late_penalty_per_day_paise: 20000,
    };
  }
  if (buildingCode === "B_SQUARE") {
    return {
      billing_mode: entry.classification === "combined" ? "combined" : "maintenance_only",
      maintenance_eligible: true,
      maintenance_rate_paise: 200000,
      electricity_eligible: entry.classification === "combined",
      electricity_rate_paise: entry.ratePaise ?? 1000,
      due_day: 7,
      late_penalty_per_day_paise: 20000,
    };
  }
  // LONDON_3: Keep TF-1 electricity configurable even though Nov 2026 was maintenance_only
  return {
    billing_mode: "combined",
    maintenance_eligible: true,
    maintenance_rate_paise: entry.maintenanceAmountPaise > 0 ? entry.maintenanceAmountPaise : 200000,
    electricity_eligible: true,
    electricity_rate_paise: entry.ratePaise ?? 1000,
    due_day: 9,
    late_penalty_per_day_paise: 20000,
  };
}

export async function confirmImportBatch(
  supabase: SupabaseClient,
  preview: WorkbookImportPreview,
  actorId: string
): Promise<{
  batchId: string;
  alreadyConfirmed: boolean;
  billsCreated: number;
  openingBalancesCreated: number;
  reviewQueueCount: number;
}> {
  const batchKey = computeBatchKey(preview);

  // Idempotency check on batchKey
  const { data: existingBatch } = await supabase
    .from("import_batches")
    .select("id, status, summary_json")
    .eq("batch_key", batchKey)
    .maybeSingle();

  if (existingBatch && existingBatch.status !== "preview") {
    const summary = (existingBatch.summary_json ?? {}) as Record<string, number>;
    return {
      batchId: existingBatch.id,
      alreadyConfirmed: true,
      billsCreated: summary.billsCreated ?? 0,
      openingBalancesCreated: summary.openingBalancesCreated ?? 0,
      reviewQueueCount: summary.reviewQueueCount ?? 0,
    };
  }

  // Load building IDs
  const { data: buildingsRows, error: bErr } = await supabase
    .from("buildings")
    .select("id, code, name");
  if (bErr || !buildingsRows) {
    throw new Error(`Failed to load buildings: ${bErr?.message}`);
  }
  const buildingIdByCode = new Map<string, string>(
    buildingsRows.map((b) => [b.code, b.id])
  );

  // Create or reuse batch row
  let batchId = existingBatch?.id;
  if (!batchId) {
    const { data: insertedBatch, error: batchErr } = await supabase
      .from("import_batches")
      .insert({
        batch_key: batchKey,
        billing_period: preview.billingPeriod,
        status: "preview",
        uploaded_by: actorId,
        summary_json: preview.reconciliation,
      })
      .select("id")
      .single();
    if (batchErr || !insertedBatch) {
      throw new Error(`Failed to create import batch: ${batchErr?.message}`);
    }
    batchId = insertedBatch.id;
  }

  let billsCreated = 0;
  let openingBalancesCreated = 0;
  let reviewQueueCount = 0;
  let billCounter = 1;

  // Query current max bill number suffix for deterministic batch numbering
  const { count: existingBillCount } = await supabase
    .from("bills")
    .select("id", { count: "exact", head: true });
  billCounter = (existingBillCount ?? 0) + 1;

  for (const bPreview of preview.buildings) {
    const buildingId = buildingIdByCode.get(bPreview.buildingCode);
    if (!buildingId) {
      throw new Error(`Building ${bPreview.buildingCode} is missing from database seed`);
    }

    for (const entry of bPreview.entries) {
      const requiresUnitMapping =
        !entry.normalizedUnitNumber || entry.normalizedUnitNumber === "4th,4,5";

      // Check if source_key was already imported (idempotent re-import)
      const { data: existingEntry } = await supabase
        .from("import_entries")
        .select("id, resolved_unit_id, resolution_status")
        .eq("source_key", entry.sourceKey)
        .maybeSingle();

      let entryId = existingEntry?.id;
      let resolvedUnitId: string | null = existingEntry?.resolved_unit_id ?? null;

      if (!requiresUnitMapping && entry.normalizedUnitNumber && !resolvedUnitId) {
        // Ensure unit exists
        const { data: existingUnit } = await supabase
          .from("units")
          .select("id, is_vacant, meter_note, last_approved_reading")
          .eq("building_id", buildingId)
          .eq("unit_number", entry.normalizedUnitNumber)
          .maybeSingle();

        if (existingUnit) {
          resolvedUnitId = existingUnit.id;
          // Update vacancy/meter_note/last_approved_reading carefully without overwriting newer state
          const updates: Record<string, unknown> = {};
          if (entry.isVacantHint && !existingUnit.is_vacant) updates.is_vacant = true;
          if (entry.meterNote && !existingUnit.meter_note) updates.meter_note = entry.meterNote;
          if (
            !entry.hasArithmeticMismatch &&
            entry.presentReading !== null &&
            existingUnit.last_approved_reading === null
          ) {
            updates.last_approved_reading = entry.presentReading;
            updates.last_reading_date = "2026-11-30";
          }
          if (Object.keys(updates).length > 0) {
            await supabase.from("units").update(updates).eq("id", existingUnit.id);
          }
        } else {
          const { data: newUnit, error: uErr } = await supabase
            .from("units")
            .insert({
              building_id: buildingId,
              unit_number: entry.normalizedUnitNumber,
              unit_type: entry.unitTypeHint,
              is_vacant: entry.isVacantHint,
              meter_note: entry.meterNote,
              last_approved_reading:
                !entry.hasArithmeticMismatch && entry.presentReading !== null
                  ? entry.presentReading
                  : null,
              last_reading_date:
                !entry.hasArithmeticMismatch && entry.presentReading !== null
                  ? "2026-11-30"
                  : null,
            })
            .select("id")
            .single();
          if (uErr || !newUnit) {
            throw new Error(`Failed to create unit ${entry.normalizedUnitNumber}: ${uErr?.message}`);
          }
          resolvedUnitId = newUnit.id;

          // Record 1: Ongoing billing setup (created only if unit has no setup yet)
          const setup = deriveInitialSetup(bPreview.buildingCode, entry);
          await supabase.from("unit_billing_setups").upsert(
            {
              unit_id: resolvedUnitId,
              ...setup,
              updated_by: actorId,
            },
            { onConflict: "unit_id", ignoreDuplicates: true }
          );
        }

        // Save occupant name hint as contact if provided (e.g. London 3 Shop -> Rakesh ji)
        if (entry.occupantNameHint && resolvedUnitId) {
          const { data: existingOcc } = await supabase
            .from("unit_occupancies")
            .select("id")
            .eq("unit_id", resolvedUnitId)
            .eq("is_current", true)
            .maybeSingle();

          if (!existingOcc) {
            const { data: newContact } = await supabase
              .from("contacts")
              .insert({
                full_name: entry.occupantNameHint,
                notes: "Imported from Nov 2026 workbook",
              })
              .select("id")
              .single();
            if (newContact) {
              await supabase.from("unit_occupancies").insert({
                unit_id: resolvedUnitId,
                contact_id: newContact.id,
                role: "tenant",
                is_current: true,
                is_bill_recipient: true,
              });
            }
          }
        }
      }

      if (!entryId) {
        const { data: insertedEntry, error: ieErr } = await supabase
          .from("import_entries")
          .insert({
            batch_id: batchId,
            building_id: buildingId,
            source_key: entry.sourceKey,
            source_file_name: entry.sourceFileName,
            sheet_name: entry.sheetName,
            layout_type: entry.layoutType,
            raw_unit_label: entry.rawUnitLabel,
            normalized_unit_number: entry.normalizedUnitNumber,
            resolved_unit_id: resolvedUnitId,
            classification: entry.classification,
            is_vacant_hint: entry.isVacantHint,
            occupant_name_hint: entry.occupantNameHint,
            meter_note: entry.meterNote,
            past_reading: entry.pastReading,
            present_reading: entry.presentReading,
            printed_units: entry.printedUnits,
            computed_units: entry.computedUnits,
            rate_paise: entry.ratePaise,
            electricity_amount_paise: entry.electricityAmountPaise,
            maintenance_amount_paise: entry.maintenanceAmountPaise,
            prior_dues_paise: entry.priorDuesPaise,
            printed_total_paise: entry.printedTotalPaise,
            due_date: entry.dueDate,
            late_penalty_per_day_paise: entry.latePenaltyPerDayPaise,
            received_raw: entry.receivedRaw,
            cell_refs_json: entry.cellRefs,
            validation_messages_json: entry.validationMessages,
            has_arithmetic_mismatch: entry.hasArithmeticMismatch,
            resolution_status: entry.resolutionStatus,
            raw_payload_json: entry.rawPayload,
          })
          .select("id")
          .single();
        if (ieErr || !insertedEntry) {
          throw new Error(`Failed to insert import entry ${entry.sourceKey}: ${ieErr?.message}`);
        }
        entryId = insertedEntry.id;
      }

      if (requiresUnitMapping || !resolvedUnitId) {
        reviewQueueCount++;
        continue;
      }

      if (entry.hasArithmeticMismatch) {
        reviewQueueCount++;
      }

      // Opening Balance for prior-period dues (never double-imported for same unit + 2026-10)
      if (entry.priorDuesPaise > 0) {
        const { data: existingOb } = await supabase
          .from("opening_balances")
          .select("id")
          .eq("unit_id", resolvedUnitId)
          .eq("source_period", "2026-10")
          .eq("charge_head", "prior_dues")
          .maybeSingle();

        if (!existingOb) {
          const { error: obErr } = await supabase.from("opening_balances").insert({
            building_id: buildingId,
            unit_id: resolvedUnitId,
            source_period: "2026-10",
            charge_head: "prior_dues",
            amount_paise: entry.priorDuesPaise,
            verification_status: "unverified",
            source_import_entry_id: entryId,
            notes: `Imported from ${entry.sourceFileName} (${entry.cellRefs.priorDues ?? "Oct Pending"})`,
          });
          if (!obErr) openingBalancesCreated++;
        }
      }

      // Record 2: Monthly Bill (idempotent via unit_id + billing_period)
      const { data: existingBill } = await supabase
        .from("bills")
        .select("id")
        .eq("unit_id", resolvedUnitId)
        .eq("billing_period", preview.billingPeriod)
        .eq("bill_kind", "regular")
        .neq("status", "void")
        .maybeSingle();

      if (!existingBill) {
        const totalCurrent = entry.electricityAmountPaise + entry.maintenanceAmountPaise;
        const billNumber = `INV-202611-${String(billCounter++).padStart(4, "0")}`;
        const mismatchNotes = entry.validationMessages
          .filter((m) => m.level === "warning" || m.level === "error")
          .map((m) => m.message)
          .join(" | ");

        const { error: billErr } = await supabase.from("bills").insert({
          bill_number: billNumber,
          building_id: buildingId,
          unit_id: resolvedUnitId,
          billing_period: preview.billingPeriod,
          bill_kind: "regular",
          classification: entry.classification,
          status: entry.hasArithmeticMismatch
            ? "needs_review"
            : totalCurrent === 0
              ? "paid"
              : "issued",
          past_reading: entry.pastReading,
          current_reading: entry.presentReading,
          units_consumed: entry.printedUnits ?? entry.computedUnits,
          electricity_rate_paise: entry.ratePaise ?? 0,
          electricity_amount_paise: entry.electricityAmountPaise,
          maintenance_amount_paise: entry.maintenanceAmountPaise,
          adjustment_amount_paise: 0,
          prior_dues_paise: entry.priorDuesPaise,
          total_current_paise: totalCurrent,
          printed_total_paise: entry.printedTotalPaise,
          due_date: entry.dueDate,
          late_penalty_per_day_paise: entry.latePenaltyPerDayPaise ?? 20000,
          maintenance_waived:
            entry.classification === "waived" ||
            (entry.classification === "electricity_only" &&
              entry.validationMessages.some((m) => m.code === "MAINTENANCE_WAIVED")),
          electricity_waived: entry.classification === "waived",
          waiver_reason:
            entry.classification === "waived"
              ? "Both electricity & maintenance marked Free in Nov 2026 workbook"
              : null,
          source_import_entry_id: entryId,
          has_arithmetic_mismatch: entry.hasArithmeticMismatch,
          mismatch_details: mismatchNotes || null,
          review_status: entry.hasArithmeticMismatch ? "needs_review" : "ok",
          receipt_verification_status: entry.receivedRaw ? "verified" : "unverified",
          issued_by: actorId,
        });

        if (billErr) {
          throw new Error(`Failed to create bill for ${entry.normalizedUnitNumber}: ${billErr.message}`);
        }
        billsCreated++;
      }
    }
  }

  await supabase
    .from("import_batches")
    .update({
      status: reviewQueueCount > 0 ? "partially_resolved" : "confirmed",
      confirmed_by: actorId,
      confirmed_at: new Date().toISOString(),
      summary_json: {
        ...preview.reconciliation,
        billsCreated,
        openingBalancesCreated,
        reviewQueueCount,
      },
    })
    .eq("id", batchId);

  return {
    batchId,
    alreadyConfirmed: false,
    billsCreated,
    openingBalancesCreated,
    reviewQueueCount,
  };
}
