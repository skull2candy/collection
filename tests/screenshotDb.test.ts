import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import {
  PAYMENT_SCREENSHOTS_DDL,
  type SqlExecutor,
  deletePaymentScreenshot,
  getPaymentScreenshot,
  listScreenshotMetadataByCollectionIds,
  upsertPaymentScreenshot,
} from "../src/lib/db/screenshotDb";

describe("Payment Screenshot Database Storage", () => {
  it("stores, replaces, lists, and deletes PNG/JPG proofs for UPI, Bank Transfer, and Cheque only", async () => {
    const db = new PGlite();
    await db.exec(PAYMENT_SCREENSHOTS_DDL);

    const executor: SqlExecutor = {
      query: (text, params) => db.query(text, params),
    };

    const upiId = randomUUID();
    const bankId = randomUUID();
    const chequeId = randomUUID();
    const samplePng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
    const replacementJpg = Buffer.from([255, 216, 255, 224, 9, 8, 7]);

    await upsertPaymentScreenshot(
      {
        collectionId: upiId,
        receiptNumber: "RCP-202612-0001",
        paymentMode: "upi",
        fileName: "gpay-proof.png",
        mimeType: "image/png",
        sizeBytes: samplePng.length,
        imageData: samplePng,
        uploadedByName: "Collector Demo",
      },
      executor
    );

    await upsertPaymentScreenshot(
      {
        collectionId: bankId,
        receiptNumber: "RCP-202612-0002",
        paymentMode: "bank_transfer",
        fileName: "neft.png",
        mimeType: "image/png",
        sizeBytes: samplePng.length,
        imageData: samplePng,
      },
      executor
    );

    await upsertPaymentScreenshot(
      {
        collectionId: chequeId,
        receiptNumber: "RCP-202612-0003",
        paymentMode: "cheque",
        fileName: "cheque.jpg",
        mimeType: "image/jpeg",
        sizeBytes: replacementJpg.length,
        imageData: replacementJpg,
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
          sizeBytes: samplePng.length,
          imageData: samplePng,
        },
        executor
      )
    ).rejects.toThrow();

    // Verify metadata map & binary read-back
    const meta = await listScreenshotMetadataByCollectionIds(
      [upiId, bankId, chequeId],
      executor
    );
    expect(Object.keys(meta)).toHaveLength(3);
    expect(meta[upiId]?.fileName).toBe("gpay-proof.png");

    // Replace existing UPI screenshot via ON CONFLICT DO UPDATE
    await upsertPaymentScreenshot(
      {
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

    const stored = await getPaymentScreenshot(upiId, executor);
    expect(stored).not.toBeNull();
    expect(stored?.fileName).toBe("phonepe-updated.jpg");
    expect(Buffer.compare(stored!.imageData, replacementJpg)).toBe(0);

    // Delete proof
    const deleted = await deletePaymentScreenshot(chequeId, executor);
    expect(deleted).toBe(true);
    const afterDelete = await getPaymentScreenshot(chequeId, executor);
    expect(afterDelete).toBeNull();
  });
});
