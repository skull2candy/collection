import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_SCREENSHOTS_PER_COLLECTION,
  MAX_SCREENSHOT_BYTES,
  type UpsertPaymentScreenshotInput,
  deletePaymentScreenshot,
  getPaymentScreenshot,
  insertPaymentScreenshots,
  isScreenshotAllowedMode,
  isScreenshotDbConfigured,
  listScreenshotsForCollection,
  upsertPaymentScreenshot,
} from "@/lib/db/screenshotDb";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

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
    const { searchParams } = new URL(request.url);
    const isGallery = searchParams.get("gallery") === "1";

    if (isGallery) {
      const list = await listScreenshotsForCollection(id);
      if (list.length === 0) {
        return NextResponse.json({ error: "No screenshots found" }, { status: 404 });
      }
      const receiptNo = escapeHtml(list[0].receiptNumber);
      const cards = list
        .map((item, idx) => {
          const imgUrl = `/api/collections/${id}/screenshot?screenshotId=${encodeURIComponent(item.id)}`;
          const dlUrl = `${imgUrl}&download=1`;
          const kb = Math.max(1, Math.round(item.sizeBytes / 1024));
          return `
            <div style="background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;color:#334155;">
                <strong>#${idx + 1} • ${escapeHtml(item.fileName)}</strong>
                <span>${kb} KB</span>
              </div>
              <a href="${imgUrl}" target="_blank" style="display:block;background:#f8fafc;border-radius:10px;padding:8px;text-align:center;">
                <img src="${imgUrl}" alt="${escapeHtml(item.fileName)}" style="max-width:100%;max-height:460px;object-fit:contain;border-radius:8px;" />
              </a>
              <div style="display:flex;gap:10px;">
                <a href="${imgUrl}" target="_blank" style="padding:8px 12px;border:1px solid #cbd5e1;border-radius:8px;text-decoration:none;color:#0f172a;font-size:12px;font-weight:600;">Open Full Image</a>
                <a href="${dlUrl}" style="padding:8px 12px;background:#0f766e;color:#fff;border-radius:8px;text-decoration:none;font-size:12px;font-weight:600;">Download</a>
              </div>
            </div>`;
        })
        .join("");

      const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Payment Screenshots — ${receiptNo}</title></head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;">
  <div style="max-width:960px;margin:0 auto;">
    <h1 style="margin:0 0 4px;font-size:20px;">Payment Screenshots — ${receiptNo}</h1>
    <p style="margin:0 0 20px;font-size:13px;color:#475569;">${list.length} uploaded proof image${list.length === 1 ? "" : "s"} (${escapeHtml(list[0].paymentMode.replace(/_/g, " ").toUpperCase())})</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;">${cards}</div>
  </div>
</body></html>`;

      return new NextResponse(html, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "private, no-store",
        },
      });
    }

    const screenshotId = searchParams.get("screenshotId") || undefined;
    const record = await getPaymentScreenshot(id, screenshotId);
    if (!record) {
      return NextResponse.json({ error: "Screenshot not found" }, { status: 404 });
    }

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
    const { searchParams } = new URL(request.url);
    const replaceId = searchParams.get("replaceId") || undefined;

    const formData = await request.formData();
    const files: File[] = [];
    for (const part of [...formData.getAll("file"), ...formData.getAll("files")]) {
      if (part instanceof File && part.size > 0) {
        files.push(part);
      }
    }
    if (files.length === 0) {
      return NextResponse.json({ error: "No image files provided" }, { status: 400 });
    }

    const existing = await listScreenshotsForCollection(id);
    if (!replaceId && existing.length + files.length > MAX_SCREENSHOTS_PER_COLLECTION) {
      return NextResponse.json(
        {
          error: `Maximum ${MAX_SCREENSHOTS_PER_COLLECTION} screenshots allowed per payment (currently ${existing.length}).`,
        },
        { status: 400 }
      );
    }

    const inputs: UpsertPaymentScreenshotInput[] = [];
    for (const file of files) {
      if (file.size <= 0) {
        return NextResponse.json({ error: "Uploaded file is empty" }, { status: 400 });
      }
      if (file.size > MAX_SCREENSHOT_BYTES) {
        return NextResponse.json(
          { error: `"${file.name}" exceeds 5 MB size limit.` },
          { status: 400 }
        );
      }
      const mimeType = (file.type || "image/png").toLowerCase();
      if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
        return NextResponse.json(
          {
            error:
              "Unsupported file type. Upload PNG, JPG, WEBP, GIF, or HEIC screenshot images.",
          },
          { status: 400 }
        );
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      inputs.push({
        screenshotId: replaceId && files.length === 1 ? replaceId : undefined,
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
    }

    if (replaceId && inputs.length === 1) {
      await upsertPaymentScreenshot(inputs[0]);
    } else {
      await insertPaymentScreenshots(inputs);
    }

    const all = await listScreenshotsForCollection(id);
    return NextResponse.json(
      { screenshot: all[0] ?? null, screenshots: all },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save screenshot";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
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
      { error: "Screenshot database is not configured." },
      { status: 503 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const screenshotId = searchParams.get("screenshotId") || undefined;
    const existing = await listScreenshotsForCollection(id);

    if (existing.length <= 1) {
      return NextResponse.json(
        {
          error:
            "At least one screenshot is mandatory for UPI, Bank Transfer, and Cheque payments. Use Replace instead.",
        },
        { status: 400 }
      );
    }

    const deleted = await deletePaymentScreenshot(id, screenshotId);
    const remaining = await listScreenshotsForCollection(id);
    return NextResponse.json({ deleted, screenshots: remaining });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete screenshot";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
