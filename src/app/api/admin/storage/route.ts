import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import {
  adminDeleteScreenshotById,
  isScreenshotDbConfigured,
} from "@/lib/db/screenshotDb";
import { fetchAdminStorageOverview } from "@/lib/services/storageService";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET() {
  const auth = await requireApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  try {
    const overview = await fetchAdminStorageOverview();
    return NextResponse.json(overview);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load storage metrics" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const screenshotId = searchParams.get("screenshotId")?.trim() ?? "";

  if (!UUID_REGEX.test(screenshotId)) {
    return NextResponse.json({ error: "Invalid screenshotId" }, { status: 400 });
  }

  if (!isScreenshotDbConfigured()) {
    return NextResponse.json(
      { error: "Screenshot database is not configured in this environment." },
      { status: 503 }
    );
  }

  try {
    const deleted = await adminDeleteScreenshotById(screenshotId);
    if (!deleted) {
      return NextResponse.json({ error: "Screenshot not found" }, { status: 404 });
    }

    const overview = await fetchAdminStorageOverview();
    return NextResponse.json({ deleted: true, overview });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete screenshot" },
      { status: 500 }
    );
  }
}
