import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { todayIST } from "@/lib/dates";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_SCREENSHOTS_PER_COLLECTION,
  MAX_SCREENSHOT_BYTES,
  type PaymentScreenshotMeta,
  type UpsertPaymentScreenshotInput,
  insertPaymentScreenshots,
  isScreenshotAllowedMode,
  isScreenshotDbConfigured,
  listScreenshotsMapByCollectionIds,
} from "@/lib/db/screenshotDb";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const unitId = searchParams.get("unitId");
  const buildingId = searchParams.get("buildingId");

  let query = auth.supabase
    .from("collections")
    .select(
      `
      *,
      building:buildings(id, name, code),
      unit:units(id, unit_number),
      allocations:collection_allocations(
        *,
        bill:bills(id, bill_number, billing_period, past_reading, current_reading, units_consumed),
        opening_balance:opening_balances(id, source_period)
      )
    `
    )
    .order("collection_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);

  if (unitId) query = query.eq("unit_id", unitId);
  if (buildingId) query = query.eq("building_id", buildingId);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const collections = data ?? [];
  let screenshotsMap: Record<string, PaymentScreenshotMeta[]> = {};
  if (isScreenshotDbConfigured() && collections.length > 0) {
    try {
      screenshotsMap = await listScreenshotsMapByCollectionIds(
        collections.map((c) => c.id)
      );
    } catch {
      screenshotsMap = {};
    }
  }

  const enriched = collections.map((c) => {
    const list = screenshotsMap[c.id] ?? [];
    return {
      ...c,
      screenshot: list[0] ?? null,
      screenshots: list,
    };
  });

  return NextResponse.json({
    collections: enriched,
    screenshotDbConfigured: isScreenshotDbConfigured(),
  });
}

const allocationSchema = z.object({
  bill_id: z.string().uuid().optional().nullable(),
  opening_balance_id: z.string().uuid().optional().nullable(),
  charge_head: z.enum(["maintenance", "electricity", "adjustment", "prior_dues"]),
  amount_paise: z.number().int().positive(),
});

const createCollectionSchema = z.object({
  idempotencyKey: z.string().trim().min(8),
  buildingId: z.string().uuid(),
  unitId: z.string().uuid(),
  collectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(todayIST()),
  amountPaise: z.number().int().positive(),
  paymentMode: z.enum(["cash", "upi", "bank_transfer", "cheque"]),
  referenceNumber: z.string().trim().optional().nullable(),
  collectedByName: z.string().trim().min(1).optional(),
  notes: z.string().trim().optional().nullable(),
  allocations: z.array(allocationSchema).min(1),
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
        return NextResponse.json({ error: "Missing collection payload" }, { status: 400 });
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

    const body = createCollectionSchema.parse(rawPayload);

    // Mandatory screenshot validation for UPI, Bank Transfer, and Cheque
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
              "At least one payment screenshot is mandatory for UPI, Bank Transfer, and Cheque collections.",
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
              "Screenshot database is not configured in this environment. Connect SCREENSHOT_DATA_DATABASE_URL / SCREENSHOT_DATA_POSTGRES_URL.",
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
            { error: `"${file.name}" exceeds the 5 MB size limit.` },
            { status: 400 }
          );
        }
        const mime = (file.type || "image/png").toLowerCase();
        if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
          return NextResponse.json(
            { error: `"${file.name}" has an unsupported format. Upload PNG, JPG, WEBP, GIF, or HEIC.` },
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

    const { data, error } = await auth.supabase.rpc("record_collection", {
      p_idempotency_key: body.idempotencyKey,
      p_building_id: body.buildingId,
      p_unit_id: body.unitId,
      p_collection_date: body.collectionDate,
      p_amount_paise: body.amountPaise,
      p_payment_mode: body.paymentMode,
      p_reference_number: body.referenceNumber ?? null,
      p_collector_id: auth.profile.id,
      p_collected_by_name: body.collectedByName || auth.profile.full_name,
      p_notes: body.notes ?? null,
      p_allocations: body.allocations,
    });

    if (error || !data || !data[0]) {
      return NextResponse.json(
        { error: error?.message ?? "Failed to record collection" },
        { status: 400 }
      );
    }

    const res = data[0];
    let savedScreenshots: PaymentScreenshotMeta[] = [];

    if (
      requiresScreenshot &&
      preparedFiles.length > 0 &&
      isScreenshotAllowedMode(body.paymentMode)
    ) {
      const mode = body.paymentMode;
      const inputs: UpsertPaymentScreenshotInput[] = preparedFiles.map((f, idx) => ({
        collectionId: res.collection_id,
        receiptNumber: res.receipt_number,
        paymentMode: mode,
        fileName: f.fileName || `${res.receipt_number}-${idx + 1}.png`,
        mimeType: f.mimeType,
        sizeBytes: f.buffer.length,
        imageData: f.buffer,
        uploadedById: auth.profile.id,
        uploadedByName: body.collectedByName || auth.profile.full_name,
      }));

      try {
        savedScreenshots = await insertPaymentScreenshots(inputs);
      } catch (ssErr) {
        if (!res.already_existed) {
          try {
            const adminSb = createAdminSupabaseClient();
            await adminSb.rpc("reverse_collection", {
              p_collection_id: res.collection_id,
              p_actor_id: auth.profile.id,
              p_reason: "Automatic rollback: mandatory payment screenshot upload failed",
            });
          } catch {
            // Best-effort rollback
          }
        }
        const ssMsg = ssErr instanceof Error ? ssErr.message : "Failed to store screenshots";
        return NextResponse.json(
          { error: `Collection aborted because screenshot storage failed: ${ssMsg}` },
          { status: 500 }
        );
      }
    }

    return NextResponse.json(
      {
        collectionId: res.collection_id,
        receiptNumber: res.receipt_number,
        alreadyExisted: res.already_existed,
        screenshot: savedScreenshots[0] ?? null,
        screenshots: savedScreenshots,
      },
      { status: res.already_existed ? 200 : 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid collection payload";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
