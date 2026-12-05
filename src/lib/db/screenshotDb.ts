import { randomUUID } from "node:crypto";
import { Pool } from "pg";

export type ScreenshotPaymentMode = "upi" | "bank_transfer" | "cheque";

export const SCREENSHOT_ALLOWED_MODES = new Set<ScreenshotPaymentMode>([
  "upi",
  "bank_transfer",
  "cheque",
]);

export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
]);

export function isScreenshotAllowedMode(mode: string): mode is ScreenshotPaymentMode {
  return SCREENSHOT_ALLOWED_MODES.has(mode as ScreenshotPaymentMode);
}

export function getScreenshotDatabaseUrl(): string | null {
  const candidates = [
    process.env.SCREENSHOT_DATA_DATABASE_URL_POOLED,
    process.env.SCREENSHOT_DATA_DATABASE_URL,
    process.env.SCREENSHOT_DATA_POSTGRES_URL,
    process.env.SCREENSHOT_DATA_PRISMA_DATABASE_URL,
  ];
  for (const raw of candidates) {
    const val = raw?.trim();
    if (!val || /^\*+$/.test(val)) continue;
    if (val.startsWith("postgres://") || val.startsWith("postgresql://")) {
      return val;
    }
  }
  return null;
}

export function isScreenshotDbConfigured(): boolean {
  return getScreenshotDatabaseUrl() !== null;
}

export interface SqlExecutor {
  query: (
    text: string,
    params?: unknown[]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ) => Promise<{ rows: any[] }>;
}

const globalForScreenshotDb = globalThis as unknown as {
  __screenshotPool?: Pool;
  __screenshotPoolUrl?: string;
  __screenshotSchemaPromise?: Promise<void>;
};

export const PAYMENT_SCREENSHOTS_DDL = `
  CREATE TABLE IF NOT EXISTS payment_screenshots (
    id TEXT PRIMARY KEY,
    collection_id UUID NOT NULL UNIQUE,
    receipt_number TEXT NOT NULL,
    payment_mode TEXT NOT NULL CHECK (payment_mode IN ('upi', 'bank_transfer', 'cheque')),
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    image_data BYTEA NOT NULL,
    uploaded_by_id UUID,
    uploaded_by_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_payment_screenshots_collection_id
    ON payment_screenshots (collection_id);
`;

function shouldUseSsl(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    return host !== "localhost" && host !== "127.0.0.1" && host !== "::1";
  } catch {
    return true;
  }
}

async function getPoolAndEnsureSchema(): Promise<Pool> {
  const url = getScreenshotDatabaseUrl();
  if (!url) {
    throw new Error(
      "Screenshot database is not configured. Connect SCREENSHOT_DATA_DATABASE_URL or SCREENSHOT_DATA_POSTGRES_URL in Vercel / .env.local."
    );
  }

  if (!globalForScreenshotDb.__screenshotPool || globalForScreenshotDb.__screenshotPoolUrl !== url) {
    if (globalForScreenshotDb.__screenshotPool) {
      await globalForScreenshotDb.__screenshotPool.end().catch(() => {});
    }
    globalForScreenshotDb.__screenshotPool = new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
      ssl: shouldUseSsl(url) ? { rejectUnauthorized: false } : false,
    });
    globalForScreenshotDb.__screenshotPoolUrl = url;
    globalForScreenshotDb.__screenshotSchemaPromise = undefined;
  }

  const pool = globalForScreenshotDb.__screenshotPool;
  if (!globalForScreenshotDb.__screenshotSchemaPromise) {
    globalForScreenshotDb.__screenshotSchemaPromise = pool
      .query(PAYMENT_SCREENSHOTS_DDL)
      .then(() => undefined)
      .catch((err) => {
        globalForScreenshotDb.__screenshotSchemaPromise = undefined;
        throw err;
      });
  }

  await globalForScreenshotDb.__screenshotSchemaPromise;
  return pool;
}

export interface UpsertPaymentScreenshotInput {
  collectionId: string;
  receiptNumber: string;
  paymentMode: ScreenshotPaymentMode;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  imageData: Buffer;
  uploadedById?: string | null;
  uploadedByName?: string | null;
}

export interface PaymentScreenshotMeta {
  id: string;
  collectionId: string;
  receiptNumber: string;
  paymentMode: ScreenshotPaymentMode;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentScreenshotRecord extends PaymentScreenshotMeta {
  imageData: Buffer;
}

export async function upsertPaymentScreenshot(
  input: UpsertPaymentScreenshotInput,
  executor?: SqlExecutor
): Promise<PaymentScreenshotMeta> {
  if (!isScreenshotAllowedMode(input.paymentMode)) {
    throw new Error("Payment screenshots are only allowed for UPI, Bank Transfer, or Cheque.");
  }
  const db = executor ?? (await getPoolAndEnsureSchema());
  const id = randomUUID();
  const safeFileName = input.fileName.replace(/[^\w.\-() ]+/g, "_").slice(0, 140) || "proof.png";

  const { rows } = await db.query(
    `
    INSERT INTO payment_screenshots (
      id,
      collection_id,
      receipt_number,
      payment_mode,
      file_name,
      mime_type,
      size_bytes,
      image_data,
      uploaded_by_id,
      uploaded_by_name,
      created_at,
      updated_at
    )
    VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9::uuid, $10, NOW(), NOW())
    ON CONFLICT (collection_id) DO UPDATE SET
      receipt_number = EXCLUDED.receipt_number,
      payment_mode = EXCLUDED.payment_mode,
      file_name = EXCLUDED.file_name,
      mime_type = EXCLUDED.mime_type,
      size_bytes = EXCLUDED.size_bytes,
      image_data = EXCLUDED.image_data,
      uploaded_by_id = EXCLUDED.uploaded_by_id,
      uploaded_by_name = EXCLUDED.uploaded_by_name,
      updated_at = NOW()
    RETURNING
      id,
      collection_id,
      receipt_number,
      payment_mode,
      file_name,
      mime_type,
      size_bytes,
      uploaded_by_name,
      created_at,
      updated_at
    `,
    [
      id,
      input.collectionId,
      input.receiptNumber,
      input.paymentMode,
      safeFileName,
      input.mimeType,
      input.sizeBytes,
      input.imageData,
      input.uploadedById ?? null,
      input.uploadedByName ?? null,
    ]
  );

  const row = rows[0];
  return {
    id: String(row.id),
    collectionId: String(row.collection_id),
    receiptNumber: String(row.receipt_number),
    paymentMode: row.payment_mode as ScreenshotPaymentMode,
    fileName: String(row.file_name),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    uploadedByName: row.uploaded_by_name ? String(row.uploaded_by_name) : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function getPaymentScreenshot(
  collectionId: string,
  executor?: SqlExecutor
): Promise<PaymentScreenshotRecord | null> {
  const db = executor ?? (await getPoolAndEnsureSchema());
  const { rows } = await db.query(
    `
    SELECT
      id,
      collection_id,
      receipt_number,
      payment_mode,
      file_name,
      mime_type,
      size_bytes,
      image_data,
      uploaded_by_name,
      created_at,
      updated_at
    FROM payment_screenshots
    WHERE collection_id = $1::uuid
    LIMIT 1
    `,
    [collectionId]
  );

  if (rows.length === 0) return null;
  const row = rows[0];
  const rawBytes = row.image_data;
  const imageData = Buffer.isBuffer(rawBytes)
    ? rawBytes
    : rawBytes instanceof Uint8Array
      ? Buffer.from(rawBytes)
      : Buffer.from(String(rawBytes));

  return {
    id: String(row.id),
    collectionId: String(row.collection_id),
    receiptNumber: String(row.receipt_number),
    paymentMode: row.payment_mode as ScreenshotPaymentMode,
    fileName: String(row.file_name),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    imageData,
    uploadedByName: row.uploaded_by_name ? String(row.uploaded_by_name) : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listScreenshotMetadataByCollectionIds(
  collectionIds: string[],
  executor?: SqlExecutor
): Promise<Record<string, PaymentScreenshotMeta>> {
  if (collectionIds.length === 0) return {};
  const db = executor ?? (await getPoolAndEnsureSchema());
  const { rows } = await db.query(
    `
    SELECT
      id,
      collection_id,
      receipt_number,
      payment_mode,
      file_name,
      mime_type,
      size_bytes,
      uploaded_by_name,
      created_at,
      updated_at
    FROM payment_screenshots
    WHERE collection_id = ANY($1::uuid[])
    `,
    [collectionIds]
  );

  const map: Record<string, PaymentScreenshotMeta> = {};
  for (const row of rows) {
    const cid = String(row.collection_id);
    map[cid] = {
      id: String(row.id),
      collectionId: cid,
      receiptNumber: String(row.receipt_number),
      paymentMode: row.payment_mode as ScreenshotPaymentMode,
      fileName: String(row.file_name),
      mimeType: String(row.mime_type),
      sizeBytes: Number(row.size_bytes),
      uploadedByName: row.uploaded_by_name ? String(row.uploaded_by_name) : null,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }
  return map;
}

export async function deletePaymentScreenshot(
  collectionId: string,
  executor?: SqlExecutor
): Promise<boolean> {
  const db = executor ?? (await getPoolAndEnsureSchema());
  const { rows } = await db.query(
    `DELETE FROM payment_screenshots WHERE collection_id = $1::uuid RETURNING id`,
    [collectionId]
  );
  return rows.length > 0;
}
