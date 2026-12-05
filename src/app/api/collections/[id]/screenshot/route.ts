import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_SCREENSHOT_BYTES,
  deletePaymentScreenshot,
  getPaymentScreenshot,
  isScreenshotAllowedMode,
  isScreenshotDbConfigured,
  upsertPaymentScreenshot,
} from "@/lib/db/screenshotDb";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "Invalid collection ID" }, { status: 400 });
  }

  if (!isScreenshotDbConfigured()) {
    return NextResponse.json(
      { error: "Screenshot database is not configured in environment variables." },
      { status: 503 }
    );
  }

  try {
    const record = await getPaymentScreenshot(id);
    if (!record) {
      return NextResponse.json({ error: "Screenshot not found" }, { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const isDownload = searchParams.get("download") === "1";

    return new NextResponse(new Uint8Array(record.imageData), {
      status: 200,
      headers: {
        "Content-Type": record.mimeType || "image/png",
        "Content-Length": String(record.imageData.length),
        "Content-Disposition": `${isDownload ? "attachment" : "inline"}; filename="${record.fileName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load screenshot";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(["admin", "billing_staff", "collector"]);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "Invalid collection ID" }, { status: 400 });
  }

  if (!isScreenshotDbConfigured()) {
    return NextResponse.json(
      {
        error:
          "Screenshot database is not configured. Ensure SCREENSHOT_DATA_DATABASE_URL or SCREENSHOT_DATA_POSTGRES_URL is set.",
      },
      { status: 503 }
    );
  }

  // Verify collection exists and its mode supports screenshot upload
  const { data: collection, error: colErr } = await auth.supabase
    .from("collections")
    .select("id, receipt_number, payment_mode")
    .eq("id", id)
    .maybeSingle();

  if (colErr) {
    return NextResponse.json({ error: colErr.message }, { status: 500 });
  }
  if (!collection) {
    return NextResponse.json({ error: "Collection not found" }, { status: 404 });
  }
  if (!isScreenshotAllowedMode(collection.payment_mode)) {
    return NextResponse.json(
      {
        error:
          "Payment screenshots can only be uploaded for UPI, Bank Transfer, or Cheque payments.",
      },
      { status: 400 }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No image file provided" }, { status: 400 });
    }
    if (file.size <= 0) {
      return NextResponse.json({ error: "Uploaded file is empty" }, { status: 400 });
    }
    if (file.size > MAX_SCREENSHOT_BYTES) {
      return NextResponse.json(
        { error: "Screenshot exceeds 5 MB size limit. Please upload a smaller image." },
        { status: 400 }
      );
    }

    const mimeType = (file.type || "image/png").toLowerCase();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        {
          error:
            "Unsupported file type. Upload a PNG, JPG, WEBP, GIF, or HEIC screenshot image.",
        },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const saved = await upsertPaymentScreenshot({
      collectionId: collection.id,
      receiptNumber: collection.receipt_number,
      paymentMode: collection.payment_mode,
      fileName: file.name || `${collection.receipt_number}.png`,
      mimeType,
      sizeBytes: buffer.length,
      imageData: buffer,
      uploadedById: auth.profile.id,
      uploadedByName: auth.profile.full_name,
    });

    return NextResponse.json({ screenshot: saved }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save screenshot";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(["admin", "billing_staff", "collector"]);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "Invalid collection ID" }, { status: 400 });
  }

  if (!isScreenshotDbConfigured()) {
    return NextResponse.json(
      { error: "Screenshot database is not configured." },
      { status: 503 }
    );
  }

  try {
    const deleted = await deletePaymentScreenshot(id);
    return NextResponse.json({ deleted });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete screenshot";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
