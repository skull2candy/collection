import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import {
  PAYMENT_SCREENSHOTS_DDL,
  type SqlExecutor,
  adminDeleteScreenshotById,
  deletePaymentScreenshot,
  getPaymentScreenshot,
  getScreenshotStorageStats,
  insertPaymentScreenshots,
  listScreenshotsForCollection,
  listScreenshotsMapByCollectionIds,
  upsertPaymentScreenshot,
} from "../src/lib/db/screenshotDb";

describe("Payment Screenshot Database Storage", () => {
  it("stores multiple screenshots per collection, replaces one, lists, and selectively deletes proofs", async () => {
    const db = new PGlite();
    await db.exec(PAYMENT_SCREENSHOTS_DDL);

    const executor: SqlExecutor = {
      query: (text, params) => db.query(text, params),
    };

    const upiId = randomUUID();
    const bankId = randomUUID();
    const samplePng1 = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
    const samplePng2 = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 5, 6, 7, 8]);
    const replacementJpg = Buffer.from([255, 216, 255, 224, 9, 8, 7]);

    // Upload 2 screenshots for the same UPI receipt
    const inserted = await insertPaymentScreenshots(
      [
        {
          collectionId: upiId,
          receiptNumber: "RCP-202612-0001",
          paymentMode: "upi",
          fileName: "gpay-1.png",
          mimeType: "image/png",
          sizeBytes: samplePng1.length,
          imageData: samplePng1,
          uploadedByName: "Collector Demo",
        },
        {
          collectionId: upiId,
          receiptNumber: "RCP-202612-0001",
          paymentMode: "upi",
          fileName: "gpay-2.png",
          mimeType: "image/png",
          sizeBytes: samplePng2.length,
          imageData: samplePng2,
          uploadedByName: "Collector Demo",
        },
      ],
      executor
    );
    expect(inserted).toHaveLength(2);

    await upsertPaymentScreenshot(
      {
        collectionId: bankId,
        receiptNumber: "RCP-202612-0002",
        paymentMode: "bank_transfer",
        fileName: "neft.png",
        mimeType: "image/png",
        sizeBytes: samplePng1.length,
        imageData: samplePng1,
      },
      executor
    );

    // Cash mode must be rejected
    await expect(
      upsertPaymentScreenshot(
        {
          collectionId: randomUUID(),
          receiptNumber: "RCP-202612-0004",
          // @ts-expect-error testing invalid mode rejection
          paymentMode: "cash",
          fileName: "cash.png",
          mimeType: "image/png",
          sizeBytes: samplePng1.length,
          imageData: samplePng1,
        },
        executor
      )
    ).rejects.toThrow();

    // Verify grouped map returns all screenshots per collection
    const grouped = await listScreenshotsMapByCollectionIds([upiId, bankId], executor);
    expect(grouped[upiId]).toHaveLength(2);
    expect(grouped[bankId]).toHaveLength(1);

    // Replace the second UPI screenshot specifically by screenshotId
    const secondId = inserted[1].id;
    await upsertPaymentScreenshot(
      {
        screenshotId: secondId,
        collectionId: upiId,
        receiptNumber: "RCP-202612-0001",
        paymentMode: "upi",
        fileName: "phonepe-updated.jpg",
        mimeType: "image/jpeg",
        sizeBytes: replacementJpg.length,
        imageData: replacementJpg,
      },
      executor
    );

    const fetchedSecond = await getPaymentScreenshot(upiId, secondId, executor);
    expect(fetchedSecond).not.toBeNull();
    expect(fetchedSecond?.fileName).toBe("phonepe-updated.jpg");
    expect(Buffer.compare(fetchedSecond!.imageData, replacementJpg)).toBe(0);

    // Selectively delete only the first screenshot -> second remains intact
    const deletedFirst = await deletePaymentScreenshot(upiId, inserted[0].id, executor);
    expect(deletedFirst).toBe(true);
    const remaining = await listScreenshotsForCollection(upiId, executor);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe(secondId);

    // Inspect storage statistics across screenshots (1 UPI + 1 Bank Transfer) & admin delete cleanup
    const statsBeforeDelete = await getScreenshotStorageStats(executor);
    expect(statsBeforeDelete.configured).toBe(true);
    expect(statsBeforeDelete.databaseBytes).toBeGreaterThan(0);
    expect(statsBeforeDelete.totalCount).toBe(2);
    expect(statsBeforeDelete.rawImagesBytes).toBe(replacementJpg.length + samplePng1.length);
    expect(statsBeforeDelete.byMode).toHaveLength(2);
    expect(statsBeforeDelete.largestFiles).toHaveLength(2);
    // Largest file first: bank_transfer (12 bytes) before upi replacementJpg (7 bytes)
    expect(statsBeforeDelete.largestFiles[0].paymentMode).toBe("bank_transfer");

    const adminDeleted = await adminDeleteScreenshotById(secondId, executor);
    expect(adminDeleted).toBe(true);
    const statsAfterDelete = await getScreenshotStorageStats(executor);
    expect(statsAfterDelete.totalCount).toBe(1);
    expect(statsAfterDelete.rawImagesBytes).toBe(samplePng1.length);
  });
});
