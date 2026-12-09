import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { todayIST } from "@/lib/dates";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_SCREENSHOTS_PER_COLLECTION,
  MAX_SCREENSHOT_BYTES,
  type UpsertPaymentScreenshotInput,
  insertPaymentScreenshots,
  isScreenshotAllowedMode,
  isScreenshotDbConfigured,
} from "@/lib/db/screenshotDb";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const allocationSchema = z.object({
  bill_id: z.string().uuid().optional().nullable(),
  opening_balance_id: z.string().uuid().optional().nullable(),
  charge_head: z.enum(["maintenance", "electricity", "adjustment", "prior_dues"]),
  amount_paise: z.number().int().positive(),
});

const unitPaymentSchema = z.object({
  buildingId: z.string().uuid(),
  unitId: z.string().uuid(),
  amountPaise: z.number().int().positive(),
  allocations: z.array(allocationSchema).min(1),
});

const batchCollectionSchema = z.object({
  idempotencyKey: z.string().trim().min(8),
  collectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(todayIST()),
  paymentMode: z.enum(["cash", "upi", "bank_transfer", "cheque"]),
  referenceNumber: z.string().trim().optional().nullable(),
  collectedByName: z.string().trim().min(1).optional(),
  notes: z.string().trim().optional().nullable(),
  unitPayments: z.array(unitPaymentSchema).min(1).max(25),
});

export async function POST(request: Request) {
  const auth = await requireApiAuth(["admin", "billing_staff", "collector"]);
  if (!auth.ok) return auth.response;

  try {
    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    let rawPayload: unknown;
    const uploadedFiles: File[] = [];

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const payloadRaw = formData.get("payload");
      if (typeof payloadRaw !== "string") {
        return NextResponse.json({ error: "Missing batch collection payload" }, { status: 400 });
      }
      rawPayload = JSON.parse(payloadRaw);
      for (const part of [...formData.getAll("file"), ...formData.getAll("files")]) {
        if (part instanceof File && part.size > 0) {
          uploadedFiles.push(part);
        }
      }
    } else {
      rawPayload = await request.json();
    }

    const body = batchCollectionSchema.parse(rawPayload);

    // Enforce sum consistency per unit
    for (const up of body.unitPayments) {
      const sum = up.allocations.reduce((s, a) => s + a.amount_paise, 0);
      if (sum !== up.amountPaise) {
        return NextResponse.json(
          { error: "Unit allocation sum does not match unit payment amount." },
          { status: 400 }
        );
      }
    }

    const requiresScreenshot = isScreenshotAllowedMode(body.paymentMode);
    const preparedFiles: Array<{
      fileName: string;
      mimeType: string;
      buffer: Buffer;
    }> = [];

    if (requiresScreenshot) {
      if (uploadedFiles.length === 0) {
        return NextResponse.json(
          {
            error:
              "At least one payment screenshot is mandatory for UPI, Bank Transfer, and Cheque payments.",
          },
          { status: 400 }
        );
      }
      if (uploadedFiles.length > MAX_SCREENSHOTS_PER_COLLECTION) {
        return NextResponse.json(
          {
            error: `You can upload up to ${MAX_SCREENSHOTS_PER_COLLECTION} screenshots per payment.`,
          },
          { status: 400 }
        );
      }
      if (!isScreenshotDbConfigured()) {
        return NextResponse.json(
          {
            error:
              "Screenshot database is not configured in this environment.",
          },
          { status: 503 }
        );
      }
      for (const file of uploadedFiles) {
        if (file.size <= 0) {
          return NextResponse.json(
            { error: "One of the uploaded screenshots is empty." },
            { status: 400 }
          );
        }
        if (file.size > MAX_SCREENSHOT_BYTES) {
          return NextResponse.json(
            { error: `"${file.name}" exceeds the 5 MB limit.` },
            { status: 400 }
          );
        }
        const mime = (file.type || "image/png").toLowerCase();
        if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
          return NextResponse.json(
            { error: `"${file.name}" has unsupported format. Upload PNG, JPG, WEBP, GIF, or HEIC.` },
            { status: 400 }
          );
        }
        preparedFiles.push({
          fileName: file.name || "proof.png",
          mimeType: mime,
          buffer: Buffer.from(await file.arrayBuffer()),
        });
      }
    }

    const batchId = randomUUID();
    const rpcUnitPayments = body.unitPayments.map((up) => ({
      building_id: up.buildingId,
      unit_id: up.unitId,
      amount_paise: up.amountPaise,
      allocations: up.allocations,
    }));

    const batchNotePrefix =
      body.unitPayments.length > 1
        ? `[Combined Multi-Unit Payment • ${body.unitPayments.length} units]`
        : null;
    const combinedNotes = [batchNotePrefix, body.notes?.trim() || null]
      .filter(Boolean)
      .join(" ");

    const { data, error } = await auth.supabase.rpc("record_batch_collection", {
      p_batch_id: batchId,
      p_idempotency_key: body.idempotencyKey,
      p_collection_date: body.collectionDate,
      p_payment_mode: body.paymentMode,
      p_reference_number: body.referenceNumber ?? null,
      p_collector_id: auth.profile.id,
      p_collected_by_name: body.collectedByName || auth.profile.full_name,
      p_notes: combinedNotes || null,
      p_unit_payments: rpcUnitPayments,
    });

    if (error || !data || !Array.isArray(data) || data.length === 0) {
      return NextResponse.json(
        { error: error?.message ?? "Failed to record batch collection" },
        { status: 400 }
      );
    }

    const createdRows = data as Array<{
      collection_id: string;
      receipt_number: string;
      building_id: string;
      unit_id: string;
      amount_paise: number;
      already_existed: boolean;
    }>;

    let screenshotsCount = 0;
    if (
      requiresScreenshot &&
      preparedFiles.length > 0 &&
      isScreenshotAllowedMode(body.paymentMode)
    ) {
      const mode = body.paymentMode;
      const freshRows = createdRows.filter((r) => !r.already_existed);
      const targets = freshRows.length > 0 ? freshRows : createdRows;

      const inputs: UpsertPaymentScreenshotInput[] = [];
      for (const row of targets) {
        preparedFiles.forEach((f, idx) => {
          inputs.push({
            collectionId: row.collection_id,
            receiptNumber: row.receipt_number,
            paymentMode: mode,
            fileName: f.fileName || `${row.receipt_number}-${idx + 1}.png`,
            mimeType: f.mimeType,
            sizeBytes: f.buffer.length,
            imageData: f.buffer,
            uploadedById: auth.profile.id,
            uploadedByName: body.collectedByName || auth.profile.full_name,
          });
        });
      }

      try {
        const saved = await insertPaymentScreenshots(inputs);
        screenshotsCount = saved.length;
      } catch (ssErr) {
        const adminSb = createAdminSupabaseClient();
        for (const row of freshRows) {
          try {
            await adminSb.rpc("reverse_collection", {
              p_collection_id: row.collection_id,
              p_actor_id: auth.profile.id,
              p_reason: "Automatic rollback: batch mandatory payment screenshot upload failed",
            });
          } catch {
            // Best-effort rollback
          }
        }
        const ssMsg = ssErr instanceof Error ? ssErr.message : "Failed to store screenshots";
        return NextResponse.json(
          { error: `Batch payment aborted because screenshot storage failed: ${ssMsg}` },
          { status: 500 }
        );
      }
    }

    return NextResponse.json(
      {
        batchId,
        totalAmountPaise: createdRows.reduce((s, r) => s + Number(r.amount_paise), 0),
        collections: createdRows.map((r) => ({
          collectionId: r.collection_id,
          receiptNumber: r.receipt_number,
          buildingId: r.building_id,
          unitId: r.unit_id,
          amountPaise: Number(r.amount_paise),
          alreadyExisted: r.already_existed,
        })),
        screenshotsCount,
      },
      { status: createdRows.some((r) => !r.already_existed) ? 201 : 200 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid batch collection payload" },
      { status: 400 }
    );
  }
}
