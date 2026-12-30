import { describe, expect, it } from "bun:test";
import { InMemoryTransferSessionStore } from "../src/image-transfer-store";
import {
  createTransferId,
  pickBinding,
  toRecord,
  type InternalEntry,
} from "../src/image-transfer-records";
import { TransferRequestIndex } from "../src/image-transfer-request-index";

const binding = {
  sessionKey: "s",
  vaultId: "v",
  entityId: "e",
  intent: "add" as const,
};
const asset = {
  mimeType: "image/png" as const,
  bytes: 1,
  width: 1,
  height: 1,
  sourceSha256: "hash",
};

describe("transfer records and request identity", () => {
  it("projects private bytes away and copies asset metadata and binding fields", () => {
    const entry: InternalEntry = {
      ...binding,
      transferId: createTransferId(),
      state: "ready",
      createdAt: 0,
      expiresAt: 10,
      stagedBytes: new Uint8Array([1]),
      asset: { ...asset },
    };
    const record = toRecord(entry);
    expect(record.transferId).toMatch(/^tr_[0-9a-f]{32}$/);
    expect(record.hasStagedBytes).toBe(true);
    expect(record).not.toHaveProperty("stagedBytes");
    record.asset!.width = 3;
    expect(entry.asset?.width).toBe(1);
    expect(pickBinding(entry)).toEqual(binding);
  });

  it("retains snapshots without entries, rejects active collisions, and purges matching scopes", () => {
    const entries = new Map<string, InternalEntry>();
    const index = new TransferRequestIndex(entries, () => false);
    const record = {
      ...binding,
      transferId: "tr_a",
      state: "awaiting_upload" as const,
      createdAt: 0,
      expiresAt: 10,
      hasStagedBytes: false,
    };
    index.indexRequest("r", "payload", record, 0);
    expect(index.findByRequestId("s", "v", "r", 1)).toEqual({
      record,
      requestPayload: "payload",
    });
    expect(index.hasActiveRequestConflict("s", "v", "r", "tr_b", 1)).toBe(true);
    expect(index.hasActiveRequestConflict("s", "v", "r", "tr_a", 1)).toBe(
      false,
    );
    index.purgeScope({ sessionKey: "other" });
    expect(index.findByRequestId("s", "v", "r", 1)).not.toBeNull();
    index.purgeScope({ vaultId: "v" });
    expect(index.findByRequestId("s", "v", "r", 1)).toBeNull();
  });
});

describe("transfer store scope purging", () => {
  it("purges active bytes and request ids only in scope, and leaves terminal state intact", () => {
    const store = new InMemoryTransferSessionStore();
    const ready = store.create({ ...binding, requestId: "r" }, 0)!;
    store.markReady(ready.transferId, asset, new Uint8Array([1]), 1);
    const other = store.create({ ...binding, vaultId: "other" }, 0)!;
    expect(store.purgeScope({ vaultId: "v" }, "expired", 2)).toBe(1);
    expect(store.get(ready.transferId, 2)).toMatchObject({
      state: "expired",
      hasStagedBytes: false,
    });
    expect(store.findByRequestId("s", "v", "r", 2)).toBeNull();
    expect(store.get(other.transferId, 2)?.state).toBe("awaiting_upload");
    expect(store.purgeScope({ vaultId: "v" })).toBe(0);
    expect(store.get(ready.transferId, 2)?.state).toBe("expired");
  });
});
