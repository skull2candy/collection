import { randomUUID } from "node:crypto";
import { Pool } from "pg";

export type ScreenshotPaymentMode = "upi" | "bank_transfer" | "cheque";

export const SCREENSHOT_ALLOWED_MODES = new Set<ScreenshotPaymentMode>([
  "upi",
  "bank_transfer",
  "cheque",
]);

export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024; // 5 MB per file
export const MAX_SCREENSHOTS_PER_COLLECTION = 10;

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
    collection_id UUID NOT NULL,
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
  ALTER TABLE payment_screenshots
    DROP CONSTRAINT IF EXISTS payment_screenshots_collection_id_key;
  CREATE INDEX IF NOT EXISTS idx_payment_screenshots_collection_id
    ON payment_screenshots (collection_id, created_at);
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
  screenshotId?: string;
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapRowToMeta(row: any): PaymentScreenshotMeta {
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

/**
 * Inserts a new screenshot row (or replaces an existing row if `input.screenshotId` is provided).
 */
export async function upsertPaymentScreenshot(
  input: UpsertPaymentScreenshotInput,
  executor?: SqlExecutor
): Promise<PaymentScreenshotMeta> {
  if (!isScreenshotAllowedMode(input.paymentMode)) {
    throw new Error("Payment screenshots are only allowed for UPI, Bank Transfer, or Cheque.");
  }
  const db = executor ?? (await getPoolAndEnsureSchema());
  const id = input.screenshotId || randomUUID();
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
    ON CONFLICT (id) DO UPDATE SET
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

  return mapRowToMeta(rows[0]);
}

export async function insertPaymentScreenshots(
  inputs: UpsertPaymentScreenshotInput[],
  executor?: SqlExecutor
): Promise<PaymentScreenshotMeta[]> {
  const results: PaymentScreenshotMeta[] = [];
  for (const input of inputs) {
    results.push(await upsertPaymentScreenshot(input, executor));
  }
  return results;
}

export async function getPaymentScreenshot(
  collectionId: string,
  screenshotIdOrExecutor?: string | SqlExecutor,
  maybeExecutor?: SqlExecutor
): Promise<PaymentScreenshotRecord | null> {
  const screenshotId =
    typeof screenshotIdOrExecutor === "string" ? screenshotIdOrExecutor : undefined;
  const executor =
    typeof screenshotIdOrExecutor === "string" ? maybeExecutor : screenshotIdOrExecutor;

  const db = executor ?? (await getPoolAndEnsureSchema());
  const { rows } = screenshotId
    ? await db.query(
        `
        SELECT
          id, collection_id, receipt_number, payment_mode, file_name,
          mime_type, size_bytes, image_data, uploaded_by_name, created_at, updated_at
        FROM payment_screenshots
        WHERE collection_id = $1::uuid AND id = $2
        LIMIT 1
        `,
        [collectionId, screenshotId]
      )
    : await db.query(
        `
        SELECT
          id, collection_id, receipt_number, payment_mode, file_name,
          mime_type, size_bytes, image_data, uploaded_by_name, created_at, updated_at
        FROM payment_screenshots
        WHERE collection_id = $1::uuid
        ORDER BY created_at ASC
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
    ...mapRowToMeta(row),
    imageData,
  };
}

export async function listScreenshotsForCollection(
  collectionId: string,
  executor?: SqlExecutor
): Promise<PaymentScreenshotMeta[]> {
  const db = executor ?? (await getPoolAndEnsureSchema());
  const { rows } = await db.query(
    `
    SELECT
      id, collection_id, receipt_number, payment_mode, file_name,
      mime_type, size_bytes, uploaded_by_name, created_at, updated_at
    FROM payment_screenshots
    WHERE collection_id = $1::uuid
    ORDER BY created_at ASC
    `,
    [collectionId]
  );
  return rows.map(mapRowToMeta);
}

export async function listScreenshotsMapByCollectionIds(
  collectionIds: string[],
  executor?: SqlExecutor
): Promise<Record<string, PaymentScreenshotMeta[]>> {
  if (collectionIds.length === 0) return {};
  const db = executor ?? (await getPoolAndEnsureSchema());
  const { rows } = await db.query(
    `
    SELECT
      id, collection_id, receipt_number, payment_mode, file_name,
      mime_type, size_bytes, uploaded_by_name, created_at, updated_at
    FROM payment_screenshots
    WHERE collection_id = ANY($1::uuid[])
    ORDER BY created_at ASC
    `,
    [collectionIds]
  );

  const map: Record<string, PaymentScreenshotMeta[]> = {};
  for (const row of rows) {
    const meta = mapRowToMeta(row);
    if (!map[meta.collectionId]) map[meta.collectionId] = [];
    map[meta.collectionId].push(meta);
  }
  return map;
}

export async function listScreenshotMetadataByCollectionIds(
  collectionIds: string[],
  executor?: SqlExecutor
): Promise<Record<string, PaymentScreenshotMeta>> {
  const grouped = await listScreenshotsMapByCollectionIds(collectionIds, executor);
  const map: Record<string, PaymentScreenshotMeta> = {};
  for (const [cid, list] of Object.entries(grouped)) {
    if (list.length > 0) map[cid] = list[0];
  }
  return map;
}

export async function deletePaymentScreenshot(
  collectionId: string,
  screenshotIdOrExecutor?: string | SqlExecutor,
  maybeExecutor?: SqlExecutor
): Promise<boolean> {
  const screenshotId =
    typeof screenshotIdOrExecutor === "string" ? screenshotIdOrExecutor : undefined;
  const executor =
    typeof screenshotIdOrExecutor === "string" ? maybeExecutor : screenshotIdOrExecutor;

  const db = executor ?? (await getPoolAndEnsureSchema());
  const { rows } = screenshotId
    ? await db.query(
        `DELETE FROM payment_screenshots WHERE collection_id = $1::uuid AND id = $2 RETURNING id`,
        [collectionId, screenshotId]
      )
    : await db.query(
        `DELETE FROM payment_screenshots WHERE collection_id = $1::uuid RETURNING id`,
        [collectionId]
      );
  return rows.length > 0;
}

export interface ScreenshotStorageStats {
  configured: boolean;
  databaseBytes: number;
  tableAndIndexesBytes: number;
  tableBytes: number;
  indexBytes: number;
  rawImagesBytes: number;
  totalCount: number;
  byMode: Array<{
    paymentMode: string;
    count: number;
    rawBytes: number;
  }>;
  largestFiles: PaymentScreenshotMeta[];
}

export async function getScreenshotStorageStats(
  executor?: SqlExecutor
): Promise<ScreenshotStorageStats> {
  if (!executor && !isScreenshotDbConfigured()) {
    return {
      configured: false,
      databaseBytes: 0,
      tableAndIndexesBytes: 0,
      tableBytes: 0,
      indexBytes: 0,
      rawImagesBytes: 0,
      totalCount: 0,
      byMode: [],
      largestFiles: [],
    };
  }

  const db = executor ?? (await getPoolAndEnsureSchema());

  const [summaryRes, modesRes, largestRes] = await Promise.all([
    db.query(`
      SELECT
        COUNT(*)::int AS total_count,
        COALESCE(SUM(size_bytes), 0)::bigint AS raw_bytes,
        pg_total_relation_size('payment_screenshots')::bigint AS table_and_indexes_bytes,
        pg_relation_size('payment_screenshots')::bigint AS table_bytes,
        pg_database_size(current_database())::bigint AS database_bytes
      FROM payment_screenshots
    `),
    db.query(`
      SELECT
        payment_mode,
        COUNT(*)::int AS count,
        COALESCE(SUM(size_bytes), 0)::bigint AS raw_bytes
      FROM payment_screenshots
      GROUP BY payment_mode
      ORDER BY raw_bytes DESC
    `),
    db.query(`
      SELECT
        id, collection_id, receipt_number, payment_mode, file_name,
        mime_type, size_bytes, uploaded_by_name, created_at, updated_at
      FROM payment_screenshots
      ORDER BY size_bytes DESC, created_at DESC
      LIMIT 30
    `),
  ]);

  const s = summaryRes.rows[0] ?? {};
  const tableAndIndexesBytes = Number(s.table_and_indexes_bytes ?? 0);
  const tableBytes = Number(s.table_bytes ?? 0);

  return {
    configured: true,
    databaseBytes: Number(s.database_bytes ?? 0),
    tableAndIndexesBytes,
    tableBytes,
    indexBytes: Math.max(0, tableAndIndexesBytes - tableBytes),
    rawImagesBytes: Number(s.raw_bytes ?? 0),
    totalCount: Number(s.total_count ?? 0),
    byMode: modesRes.rows.map((r) => ({
      paymentMode: String(r.payment_mode),
      count: Number(r.count ?? 0),
      rawBytes: Number(r.raw_bytes ?? 0),
    })),
    largestFiles: largestRes.rows.map(mapRowToMeta),
  };
}

export async function adminDeleteScreenshotById(
  screenshotId: string,
  executor?: SqlExecutor
): Promise<boolean> {
  const db = executor ?? (await getPoolAndEnsureSchema());
  const { rows } = await db.query(
    `DELETE FROM payment_screenshots WHERE id = $1 RETURNING id`,
    [screenshotId]
  );
  return rows.length > 0;
}
