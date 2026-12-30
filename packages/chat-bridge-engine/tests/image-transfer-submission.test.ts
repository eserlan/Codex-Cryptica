import { describe, expect, it } from "bun:test";
import { MAX_IMAGE_TRANSFER_STORED_BYTES } from "schema";
import { InMemoryTransferSessionStore } from "../src/image-transfers";
import { submitTransferBytes } from "../src/image-transfer-submission";
import { computeSha256Hex } from "../src/image-validation";

function fixture() {
  const store = new InMemoryTransferSessionStore();
  const record = store.create(
    { sessionKey: "s", vaultId: "v", entityId: "e", intent: "add" },
    0,
  )!;
  const bytes = new Uint8Array(40);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, 2);
  view.setUint32(20, 3);
  return { store, record, bytes };
}

describe("image transfer submission", () => {
  it("stages original metadata and hashes converted bytes with fallback dimensions", async () => {
    const { store, record, bytes } = fixture();
    const converted = new Uint8Array([1, 2]);
    const result = await submitTransferBytes(store, record.transferId, bytes, {
      now: 1,
      verifyPrepared: async () => ({
        ok: true,
        prepared: { bytes: converted, mimeType: "image/webp", width: 1 },
      }),
    });
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(result.record.asset).toEqual({
        mimeType: "image/webp",
        width: 1,
        height: 3,
        bytes: 2,
        sourceSha256: await computeSha256Hex(converted),
      });
    const original = fixture();
    const staged = await submitTransferBytes(
      original.store,
      original.record.transferId,
      original.bytes,
      { now: 1 },
    );
    expect(staged.ok && staged.record.asset?.bytes).toBe(40);
  });

  it("rejects oversized converted bytes and cancellation before committing", async () => {
    const { store, record, bytes } = fixture();
    const result = await submitTransferBytes(store, record.transferId, bytes, {
      now: 1,
      verifyPrepared: async () => ({
        ok: true,
        prepared: {
          bytes: new Uint8Array(MAX_IMAGE_TRANSFER_STORED_BYTES + 1),
        },
      }),
    });
    expect(result).toMatchObject({
      ok: false,
      errorCode: "converted_exceeds_backup_limit",
    });
    expect(store.get(record.transferId, 1)?.hasStagedBytes).toBe(false);
    const cancelled = fixture();
    const signal = AbortSignal.abort();
    expect(
      await submitTransferBytes(
        cancelled.store,
        cancelled.record.transferId,
        cancelled.bytes,
        { now: 1, signal },
      ),
    ).toMatchObject({ ok: false, errorCode: "unavailable" });
    expect(cancelled.store.get(cancelled.record.transferId, 1)?.state).toBe(
      "awaiting_upload",
    );
  });
});
