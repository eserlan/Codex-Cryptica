import { describe, expect, it } from "bun:test";
import {
  formatOpenedTransferReply,
  formatReadyTransferReply,
  formatStoredTransferRequestReply,
  formatTransferStatusReply,
  failedIngestReply,
} from "../src/image-transfer-replies";
import type { TransferSessionRecord } from "../src/image-transfer-types";

const record: TransferSessionRecord = {
  sessionKey: "secret",
  vaultId: "v",
  entityId: "e",
  intent: "add",
  transferId: "tr_1",
  state: "ready",
  createdAt: 0,
  expiresAt: 10,
  hasStagedBytes: true,
  asset: {
    mimeType: "image/png",
    bytes: 3,
    width: 1,
    height: 2,
    sourceSha256: "hash",
  },
};

describe("image transfer replies", () => {
  it("keeps stored and opened handoff limits and encodes ready metadata", () => {
    const stored = JSON.parse(
      formatStoredTransferRequestReply({
        ...record,
        appOrigin: "https://example.com/",
      }),
    );
    const opened = JSON.parse(
      formatOpenedTransferReply(record, "https://example.com/"),
    );
    expect(stored.status).toBe("stored");
    expect(opened.status).toBe("saved");
    expect(opened.handoffUrl).toBe(stored.handoffUrl);
    expect(opened.maxInputBytes).toBe(stored.maxInputBytes);
    expect(JSON.parse(formatReadyTransferReply(record))).toMatchObject({
      status: "ready",
      byteLength: 3,
      sourceSha256: "hash",
    });
    expect(formatOpenedTransferReply(record)).not.toContain("secret");
  });

  it("omits assets for failed sessions and optional transfer ids for early errors", () => {
    const failed = JSON.parse(
      formatTransferStatusReply({
        ...record,
        state: "failed",
        errorCode: "too_large",
      }),
    );
    expect(failed.asset).toBeUndefined();
    expect(failed.message).toBe("Image validation failed.");
    expect(JSON.parse(failedIngestReply("invalid", "invalid", "bad"))).toEqual({
      status: "invalid",
      transferState: "failed",
      errorCode: "invalid",
      message: "bad",
    });
  });
});
