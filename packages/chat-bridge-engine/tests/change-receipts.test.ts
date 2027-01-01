import { describe, expect, it, vi } from "vitest";
import {
  CHANGE_RECEIPT_TTL_MS,
  changeIdentityKey,
  classifyRequestReplay,
  findMatchingReceipt,
  hashChangePayload,
  matchesChangeIdentity,
  MAX_CHANGE_RECEIPTS,
  pruneReceipts,
  upsertReceipt,
  type ChangeReceipt,
} from "../src/change-receipts";
import {
  storeChange,
  type StoredChange,
  type StoredVault,
} from "../src/changes";
import { revisionOf } from "../src/edits";

const DAY_MS = 86_400_000;
const NOW = 1_750_000_000_000;

async function makeReceipt(
  overrides: Partial<ChangeReceipt> & { payloadText?: string } = {},
): Promise<ChangeReceipt> {
  const {
    payloadText = JSON.stringify({ requestId: overrides.requestId ?? "r1" }),
    ...rest
  } = overrides;
  return {
    requestId: "r1",
    payloadHash: await hashChangePayload(payloadText),
    kind: "edit",
    outcome: "applied",
    at: NOW,
    ...rest,
  };
}

describe("change-receipts", () => {
  it("hashes payloads deterministically as lowercase 64-hex SHA-256", async () => {
    const h1 = await hashChangePayload('{"id":"king","requestId":"r1"}');
    const h2 = await hashChangePayload('{"id":"king","requestId":"r1"}');
    const h3 = await hashChangePayload('{"id":"king","requestId":"r2"}');
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it("caps retention at MAX_CHANGE_RECEIPTS (200) keeping newest entries", async () => {
    const items: ChangeReceipt[] = [];
    for (let i = 0; i < MAX_CHANGE_RECEIPTS + 25; i++) {
      items.push(
        await makeReceipt({
          requestId: `req-${i}`,
          at: NOW - (MAX_CHANGE_RECEIPTS + 25 - i) * 1000,
          payloadText: `p-${i}`,
        }),
      );
    }
    const pruned = pruneReceipts(items, NOW);
    expect(pruned).toHaveLength(MAX_CHANGE_RECEIPTS);
    expect(pruned[0].requestId).toBe("req-25");
    expect(pruned.at(-1)?.requestId).toBe(`req-${MAX_CHANGE_RECEIPTS + 24}`);
  });

  it("prunes receipts older than 30 days while keeping exact boundary", async () => {
    const atBoundary = await makeReceipt({
      requestId: "boundary",
      at: NOW - CHANGE_RECEIPT_TTL_MS,
    });
    const expired = await makeReceipt({
      requestId: "expired",
      at: NOW - CHANGE_RECEIPT_TTL_MS - 1,
    });
    const recent = await makeReceipt({
      requestId: "recent",
      at: NOW - 5 * DAY_MS,
    });
    const kept = pruneReceipts([expired, atBoundary, recent], NOW);
    expect(kept.map((r) => r.requestId)).toEqual(["boundary", "recent"]);
  });

  it("degrades safely on corrupt receipt rows without throwing", async () => {
    const valid = await makeReceipt({ requestId: "ok" });
    expect(pruneReceipts(null, NOW)).toEqual([]);
    expect(pruneReceipts("corrupt", NOW)).toEqual([]);
    expect(pruneReceipts({ bad: true }, NOW)).toEqual([]);
    expect(
      pruneReceipts(
        [
          null,
          {
            requestId: "",
            payloadHash: valid.payloadHash,
            kind: "edit",
            outcome: "applied",
            at: NOW,
          },
          {
            requestId: "bad-hash",
            payloadHash: "not-sha256",
            kind: "edit",
            outcome: "applied",
            at: NOW,
          },
          {
            requestId: "bad-outcome",
            payloadHash: valid.payloadHash,
            kind: "edit",
            outcome: "unknown",
            at: NOW,
          },
          {
            requestId: "bad-kind",
            payloadHash: valid.payloadHash,
            kind: "other",
            outcome: "applied",
            at: NOW,
          },
          {
            requestId: "bad-at",
            payloadHash: valid.payloadHash,
            kind: "edit",
            outcome: "applied",
            at: Number.NaN,
          },
          valid,
        ],
        NOW,
      ),
    ).toEqual([valid]);
  });

  it("strips any vault titles, text, lore, keys, or secrets from stored receipts", async () => {
    const hash = await hashChangePayload('{"id":"king","body":"Secret Lore"}');
    const dirty = {
      requestId: "sec-1",
      payloadHash: hash,
      kind: "edit",
      outcome: "applied",
      at: NOW,
      grantId: "g-1",
      title: "Secret King",
      body: "Secret Lore",
      content: "Secret Content",
      gmOnlyLore: "Poisoned his brother",
      sessionKey: "conn-1.secret",
      clientId: "client-secret",
      payload: '{"secret":true}',
    } as unknown as ChangeReceipt;

    const stored = upsertReceipt([], dirty, NOW);
    expect(stored).toHaveLength(1);
    expect(Object.keys(stored[0]).sort()).toEqual([
      "at",
      "grantId",
      "kind",
      "outcome",
      "payloadHash",
      "requestId",
    ]);
    const serialized = JSON.stringify(stored);
    expect(serialized).not.toMatch(
      /Secret|Poisoned|conn-1\.secret|client-secret/,
    );
  });

  it("classifies replay outcomes for queued and persisted receipts", async () => {
    const hash = await hashChangePayload("canon-1");
    const otherHash = await hashChangePayload("canon-2");
    const receipt = await makeReceipt({
      requestId: "r1",
      payloadHash: hash,
      outcome: "applied",
    });

    expect(classifyRequestReplay({ payloadHash: hash })).toEqual({
      state: "new",
    });
    expect(
      classifyRequestReplay({
        payloadHash: hash,
        queuedMatch: { payloadHash: hash },
      }),
    ).toEqual({ state: "pending" });
    expect(
      classifyRequestReplay({
        payloadHash: hash,
        queuedMatch: { payloadHash: hash, problem: "ended" },
      }),
    ).toEqual({ state: "held", problem: "ended" });
    expect(
      classifyRequestReplay({
        payloadHash: otherHash,
        queuedMatch: { payloadHash: hash },
      }),
    ).toEqual({ state: "id_reused" });
    expect(
      classifyRequestReplay({ payloadHash: hash, receiptMatch: receipt }),
    ).toEqual({ state: "applied" });
    expect(
      classifyRequestReplay({ payloadHash: otherHash, receiptMatch: receipt }),
    ).toEqual({ state: "id_reused" });
    expect(
      classifyRequestReplay({
        payloadHash: hash,
        receiptMatch: { ...receipt, outcome: "discarded" },
      }),
    ).toEqual({ state: "discarded" });
    expect(
      classifyRequestReplay({
        payloadHash: hash,
        receiptMatch: { ...receipt, outcome: "failed" },
      }),
    ).toEqual({ state: "failed" });
    expect(
      classifyRequestReplay({
        payloadHash: hash,
        receiptMatch: { ...receipt, outcome: "conflicted" },
      }),
    ).toEqual({ state: "conflicted" });
  });

  it("isolates matching receipts by grantId and keeps legacy unscoped receipts separate", async () => {
    const legacy = await makeReceipt({
      requestId: "r1",
      outcome: "failed",
    });
    const rA = await makeReceipt({
      requestId: "r1",
      grantId: "g-a",
      outcome: "applied",
    });
    const rB = await makeReceipt({
      requestId: "r1",
      grantId: "g-b",
      outcome: "discarded",
    });
    const scopedOnly = upsertReceipt(upsertReceipt([], rA, NOW), rB, NOW);
    expect(findMatchingReceipt(scopedOnly, "r1", "g-a", NOW)?.outcome).toBe(
      "applied",
    );
    expect(findMatchingReceipt(scopedOnly, "r1", "g-b", NOW)?.outcome).toBe(
      "discarded",
    );
    expect(findMatchingReceipt(scopedOnly, "r1", "g-c", NOW)).toBeUndefined();
    expect(
      findMatchingReceipt(scopedOnly, "r1", undefined, NOW),
    ).toBeUndefined();

    const legacyOnly = upsertReceipt([], legacy, NOW);
    expect(findMatchingReceipt(legacyOnly, "r1", undefined, NOW)?.outcome).toBe(
      "failed",
    );
    expect(findMatchingReceipt(legacyOnly, "r1", "g-a", NOW)).toBeUndefined();

    const mixed = upsertReceipt(scopedOnly, legacy, NOW);
    expect(findMatchingReceipt(mixed, "r1", undefined, NOW)?.outcome).toBe(
      "failed",
    );
    expect(findMatchingReceipt(mixed, "r1", "g-a", NOW)?.outcome).toBe(
      "applied",
    );
    expect(findMatchingReceipt(mixed, "r1", "g-b", NOW)?.outcome).toBe(
      "discarded",
    );
  });

  it("resolves replayed storeChange calls from receipts and held queue items", async () => {
    const entry = {
      id: "king",
      title: "King",
      type: "character",
      labels: ["dwarf"],
    };
    const texts = new Map([["king", { content: "Old.", lore: "Secret." }]]);
    const rev = await revisionOf({
      id: "king",
      title: "King",
      content: "Old.",
      lore: "Secret.",
      labels: ["dwarf"],
      aliases: [],
      parentId: null,
    });
    const cmdValue = JSON.stringify({
      id: "king",
      revision: rev,
      requestId: "lbl-1",
      add: ["smith"],
    });
    const cmd = { name: "update_entity_labels", value: cmdValue };

    const queue: StoredChange[] = [];
    let receipts: ChangeReceipt[] = [];
    const add = vi.fn(async (change: StoredChange) => {
      queue.push(change);
      return "added" as const;
    });
    const vault = (): StoredVault => ({
      entries: [entry],
      texts,
      changes: [...queue],
      receipts,
    });

    const first = await storeChange(
      cmd,
      { open: async () => vault(), add },
      { now: () => NOW },
    );
    expect(JSON.parse(first!.text)).toMatchObject({
      status: "stored",
      id: "king",
    });
    expect(add).toHaveBeenCalledTimes(1);

    // Held item with matching payload returns explicit held status (not id_reused conflict)
    queue[0] = { ...queue[0], problem: "ended" };
    const heldReplay = await storeChange(
      cmd,
      { open: async () => vault(), add },
      { now: () => NOW },
    );
    expect(JSON.parse(heldReplay!.text)).toMatchObject({
      status: "unavailable",
      errorCode: "change_held",
      problem: "ended",
    });

    // Simulate save + queue removal leaving durable applied receipt
    const payloadHash = await hashChangePayload(queue[0].payload);
    queue.length = 0;
    receipts = upsertReceipt(
      receipts,
      {
        requestId: "lbl-1",
        payloadHash,
        kind: "labels",
        outcome: "applied",
        at: NOW,
      },
      NOW,
    );

    const appliedReplay = await storeChange(
      cmd,
      { open: async () => vault(), add },
      { now: () => NOW },
    );
    expect(JSON.parse(appliedReplay!.text)).toEqual({ status: "saved" });
    expect(add).toHaveBeenCalledTimes(1);

    // Same requestId with different payload returns conflict and does not re-add
    const mismatchReplay = await storeChange(
      {
        name: "update_entity_labels",
        value: JSON.stringify({
          id: "king",
          revision: rev,
          requestId: "lbl-1",
          add: ["other"],
        }),
      },
      { open: async () => vault(), add },
      { now: () => NOW },
    );
    expect(JSON.parse(mismatchReplay!.text)).toMatchObject({
      status: "conflict",
    });
    expect(add).toHaveBeenCalledTimes(1);

    // Discarded and failed receipts return explicit statuses
    receipts = upsertReceipt(
      receipts,
      {
        requestId: "lbl-1",
        payloadHash,
        kind: "labels",
        outcome: "discarded",
        at: NOW + 1,
      },
      NOW + 1,
    );
    const discardedReplay = await storeChange(
      cmd,
      { open: async () => vault(), add },
      { now: () => NOW + 1 },
    );
    expect(JSON.parse(discardedReplay!.text)).toMatchObject({
      status: "discarded",
      outcome: "discarded",
    });

    receipts = upsertReceipt(
      receipts,
      {
        requestId: "lbl-1",
        payloadHash,
        kind: "labels",
        outcome: "failed",
        at: NOW + 2,
      },
      NOW + 2,
    );
    const failedReplay = await storeChange(
      cmd,
      { open: async () => vault(), add },
      { now: () => NOW + 2 },
    );
    expect(JSON.parse(failedReplay!.text)).toMatchObject({
      status: "failed",
      outcome: "failed",
    });
  });

  it("builds collision-free identity keys and matches grantId without collapsing legacy undefined", () => {
    expect(changeIdentityKey("r1")).toBe("\0legacy\0r1");
    expect(changeIdentityKey("r1", undefined)).toBe("\0legacy\0r1");
    expect(changeIdentityKey("r1", "g-a")).toBe("g:g-a\0r1");
    expect(changeIdentityKey("r1", "legacy")).toBe("g:legacy\0r1");
    expect(changeIdentityKey("r1", "")).toBe("g:\0r1");

    const keys = new Set([
      changeIdentityKey("r1"),
      changeIdentityKey("r1", ""),
      changeIdentityKey("r1", "legacy"),
      changeIdentityKey("r1", "g-a"),
      changeIdentityKey("r1", "g-b"),
    ]);
    expect(keys.size).toBe(5);

    expect(matchesChangeIdentity({ requestId: "r1" }, "r1")).toBe(true);
    expect(matchesChangeIdentity({ requestId: "r1" }, "r1", "g-a")).toBe(false);
    expect(
      matchesChangeIdentity({ requestId: "r1", grantId: "g-a" }, "r1"),
    ).toBe(false);
    expect(
      matchesChangeIdentity({ requestId: "r1", grantId: "g-a" }, "r1", "g-a"),
    ).toBe(true);
    expect(
      matchesChangeIdentity({ requestId: "r1", grantId: "g-a" }, "r1", "g-b"),
    ).toBe(false);
  });

  it("isolates queued storeChange items across g-a, g-b, and legacy undefined with identical requestId", async () => {
    const queue: StoredChange[] = [];
    const add = vi.fn(async (change: StoredChange) => {
      queue.push(change);
      return "added" as const;
    });
    const store = {
      open: async (): Promise<StoredVault> => ({
        entries: [],
        texts: new Map(),
        changes: [...queue],
        receipts: [],
      }),
      add,
    };

    // Legacy (no grantId) queues shared requestId first.
    const legacyRes = await storeChange(
      {
        name: "create_entity",
        value: JSON.stringify({
          requestId: "shared-id",
          title: "Legacy Entry",
        }),
      },
      store,
      { now: () => NOW },
    );
    expect(JSON.parse(legacyRes!.text)).toMatchObject({ status: "stored" });

    // Grant g-a can still enqueue its own change with the same requestId.
    const grantARes = await storeChange(
      {
        name: "create_entity",
        value: JSON.stringify({
          requestId: "shared-id",
          title: "Grant A Entry",
          expectedVaultId: "v1",
        }),
      },
      store,
      {
        now: () => NOW,
        grant: { vaultId: "v1", grantId: "g-a", expiresAt: NOW + 60_000 },
      },
    );
    expect(JSON.parse(grantARes!.text)).toMatchObject({ status: "stored" });

    // Grant g-b can also enqueue with the same requestId.
    const grantBRes = await storeChange(
      {
        name: "create_entity",
        value: JSON.stringify({
          requestId: "shared-id",
          title: "Grant B Entry",
          expectedVaultId: "v1",
        }),
      },
      store,
      {
        now: () => NOW,
        grant: { vaultId: "v1", grantId: "g-b", expiresAt: NOW + 60_000 },
      },
    );
    expect(JSON.parse(grantBRes!.text)).toMatchObject({ status: "stored" });

    expect(queue.map((c) => [c.requestId, c.grantId])).toEqual([
      ["shared-id", undefined],
      ["shared-id", "g-a"],
      ["shared-id", "g-b"],
    ]);
  });
});
