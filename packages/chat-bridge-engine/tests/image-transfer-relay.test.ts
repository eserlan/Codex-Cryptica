import { describe, expect, it } from "bun:test";
import { TransferReceipts } from "../src/image-transfer-receipts";
import {
  createIngestGuard,
  raceWithAbort,
} from "../src/image-transfer-ingest-guard";
import { RelayTransferIngest } from "../src/image-transfer-relay-ingest";
import { InMemoryTransferSessionStore } from "../src/image-transfer-store";
import type { ImageTransfersDependencies } from "../src/image-transfer-types";

const binding = {
  sessionKey: "s",
  vaultId: "v",
  entityId: "e",
  intent: "add" as const,
};
function fixture() {
  const store = new InMemoryTransferSessionStore();
  const deps: ImageTransfersDependencies = {
    store,
    sessionKey: "s",
    grant: { vaultId: "v", expiresAt: 1000 },
    source: {
      activeVaultId: () => "v",
      readNote: async () => ({
        id: "e",
        title: "Entity",
        type: "note",
        aliases: [],
        labels: [],
        content: "",
        lore: "",
        hidden: false,
      }),
    },
  };
  return {
    store,
    deps,
    receipts: new TransferReceipts(
      deps,
      () => 1,
      () => deps.grant,
    ),
  };
}

describe("transfer receipt replay", () => {
  it("reuses pending work and rejects requestId reuse with different arguments", async () => {
    const { receipts } = fixture();
    let settle!: (reply: string) => void;
    const pending = new Promise<string>((resolve) => {
      settle = resolve;
    });
    receipts.recordTransferReceipt("r", "payload", 10, pending);
    expect(receipts.lookupSharedReceipt("r", "payload", "direct", 20)).toBe(
      pending,
    );
    expect(
      JSON.parse(
        await receipts.lookupSharedReceipt("r", "other", "direct", 1)!,
      ),
    ).toMatchObject({ status: "conflict" });
    settle('{"status":"ready"}');
    await pending;
    expect(
      receipts.lookupSharedReceipt("r", "payload", "direct", 20),
    ).toBeNull();
  });

  it("replays persisted ready sessions and retries failed direct transfers", async () => {
    const { store, receipts } = fixture();
    const record = store.create(
      { ...binding, requestId: "r", requestPayload: "payload" },
      0,
    )!;
    store.markReady(
      record.transferId,
      {
        mimeType: "image/png",
        bytes: 1,
        width: 1,
        height: 1,
        sourceSha256: "hash",
      },
      new Uint8Array([1]),
      1,
    );
    expect(
      JSON.parse(
        await receipts.lookupSharedReceipt("r", "payload", "direct", 1)!,
      ),
    ).toMatchObject({ status: "ready", transferId: record.transferId });
    const failed = store.create(
      { ...binding, requestId: "failed", requestPayload: "payload" },
      0,
    )!;
    store.markFailed(failed.transferId, "decode_failed", "bad", 1);
    expect(
      receipts.lookupSharedReceipt("failed", "payload", "direct", 1),
    ).toBeNull();
    expect(
      JSON.parse(
        await receipts.lookupSharedReceipt("failed", "payload", "handoff", 1)!,
      ),
    ).toMatchObject({ status: "saved", transferState: "failed" });
    expect(
      JSON.parse(
        await receipts.lookupSharedReceipt("r", "other", "direct", 1)!,
      ),
    ).toMatchObject({ status: "conflict" });
  });

  it("discards rejected or unsuccessful receipts", async () => {
    const { receipts } = fixture();
    for (const result of [
      Promise.resolve("invalid JSON"),
      Promise.resolve('{"status":"failed"}'),
      Promise.reject(new Error("failed")),
    ]) {
      await receipts
        .recordTransferReceipt("r", "payload", 10, result)
        .catch(() => undefined);
      expect(
        receipts.lookupSharedReceipt("r", "payload", "direct", 1),
      ).toBeNull();
    }
  });
});

describe("relay ingestion guard", () => {
  it("cancels adopted bytes when consent is revoked and disposes its listener", () => {
    const { store } = fixture();
    let consent = true;
    const external = new AbortController();
    const guard = createIngestGuard(
      () => true,
      {
        relayUrl: "",
        signal: external.signal,
        isConsentAllowed: () => consent,
      },
      store,
      () => 1,
      () => true,
    );
    try {
      const record = store.create(binding, 0)!;
      guard.setAdopted(record.transferId);
      expect(guard.checkAllowed()).toBe(true);
      consent = false;
      expect(guard.checkAllowed()).toBe(false);
      expect(JSON.parse(guard.abortReply())).toMatchObject({
        errorCode: "consent_required",
        transferId: record.transferId,
      });
      expect(store.get(record.transferId, 1)?.state).toBe("cancelled");
    } finally {
      guard.dispose();
    }
    const detached = createIngestGuard(
      () => true,
      { relayUrl: "", signal: external.signal },
      store,
      () => 1,
      () => true,
    );
    detached.dispose();
    external.abort("timeout");
    expect(detached.signal.aborted).toBe(false);
  });

  it("maps external reasons and stops stale shares", () => {
    const { store } = fixture();
    for (const [reason, errorCode] of [
      ["timeout", "fetch_timeout"],
      ["consent_revoked", "consent_required"],
      ["other", "unavailable"],
    ]) {
      const guard = createIngestGuard(
        () => true,
        { relayUrl: "", signal: AbortSignal.abort(reason) },
        store,
        () => 1,
        () => true,
      );
      try {
        expect(JSON.parse(guard.abortReply()).errorCode).toBe(errorCode);
      } finally {
        guard.dispose();
      }
    }
    const guard = createIngestGuard(
      () => true,
      { relayUrl: "" },
      store,
      () => 1,
      () => false,
    );
    try {
      expect(guard.checkAllowed()).toBe(false);
    } finally {
      guard.dispose();
    }
  });

  it("races success, rejection and abort without waiting for late completion", async () => {
    expect(
      await raceWithAbort(Promise.resolve(3), new AbortController().signal),
    ).toEqual({ aborted: false, value: 3 });
    await expect(
      raceWithAbort(
        Promise.reject(new Error("read")),
        new AbortController().signal,
      ),
    ).rejects.toThrow("read");
    const controller = new AbortController();
    const result = raceWithAbort(new Promise(() => {}), controller.signal);
    controller.abort();
    expect(await result).toEqual({ aborted: true });
    expect(
      await raceWithAbort(
        Promise.reject(new Error("late")),
        AbortSignal.abort(),
      ),
    ).toEqual({ aborted: true });
  });
});

describe("relay transfer ingestion", () => {
  it("adopts and stages a valid image, and rejects missing entities before downloading", async () => {
    const { deps, store } = fixture();
    const ingest = new RelayTransferIngest(
      deps,
      () => 1,
      () => deps.grant,
      () => binding,
    );
    const bytes = new Uint8Array(40);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(bytes.buffer);
    view.setUint32(8, 13);
    bytes.set([0x49, 0x48, 0x44, 0x52], 12);
    view.setUint32(16, 2);
    view.setUint32(20, 3);
    const base = { entityId: "e", intent: "add" as const, requestId: "r" };
    const parsed = {
      ...base,
      transferId: "tr_direct",
      relayTransferToken: "token",
    };
    const notifications: string[] = [];
    const reply = await ingest.performRelayIngest(
      parsed,
      base,
      "canonical",
      () => true,
      {
        relayUrl: "https://relay.example",
        fetch: async () => new Response(bytes),
        onTransferReady: (record) => {
          notifications.push(record.transferId);
        },
      },
    );
    expect(JSON.parse(reply)).toMatchObject({
      status: "ready",
      transferId: parsed.transferId,
    });
    expect(store.get(parsed.transferId, 1)?.hasStagedBytes).toBe(true);
    expect(notifications).toEqual([parsed.transferId]);
    deps.source.readNote = async () => null;
    expect(
      JSON.parse(
        await ingest.performRelayIngest(
          { ...parsed, requestId: "other" },
          base,
          "canonical",
          () => true,
          {
            relayUrl: "",
            fetch: async () => {
              throw new Error("must not fetch");
            },
          },
        ),
      ),
    ).toMatchObject({ status: "invalid", errorCode: "invalid" });
  });
});
