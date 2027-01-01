import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { matchesChangeIdentity, type StoredChange } from "chat-bridge-engine";
import {
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_RECEIPTS_PREFIX,
} from "#lib/config/chat-bridge.js";
import { entityDb } from "#lib/utils/entity-db.js";
import { updateQueueWithReceipt } from "./chat-bridge-receipts";

const makeChange = (
  requestId: string,
  title = "Secret King",
  body = "Secret GM Lore",
  grantId: string | null = "g-1",
): StoredChange => ({
  kind: "edit",
  requestId,
  payload: JSON.stringify({
    id: "king",
    revision: "rev-1",
    requestId,
    field: "gmOnlyLore",
    body,
  }),
  title,
  ...(grantId !== null ? { grantId } : {}),
  before: {
    id: "king",
    title,
    content: "Old.",
    gmOnlyLore: "Old lore.",
    labels: [],
    aliases: [],
    parentId: null,
  },
  edit: {
    id: "king",
    revision: "rev-1",
    requestId,
    field: "gmOnlyLore",
    body,
  },
});

describe("chat-bridge-receipts", () => {
  afterEach(async () => {
    await Promise.all(entityDb.tables.map((table) => table.clear()));
  });

  it("atomically updates the queue row and persists a non-secret SHA-256 receipt", async () => {
    const change = makeChange("req-1");
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "v1",
      value: [change],
      updatedAt: 1,
    });

    const result = await updateQueueWithReceipt({
      settings: entityDb.appSettings,
      vaultId: "v1",
      requestId: "req-1",
      grantId: "g-1",
      outcome: "applied",
      change,
      editQueue: (items) =>
        items.filter((item) => !matchesChangeIdentity(item, "req-1", "g-1")),
      now: () => 5000,
    });
    expect(result).toEqual({ matched: true, removed: true });

    expect(
      await entityDb.appSettings.get(CHAT_BRIDGE_CHANGES_PREFIX + "v1"),
    ).toBeUndefined();
    const row = await entityDb.appSettings.get(
      CHAT_BRIDGE_RECEIPTS_PREFIX + "v1",
    );
    expect(row?.value).toHaveLength(1);
    expect(row?.value[0]).toMatchObject({
      requestId: "req-1",
      kind: "edit",
      outcome: "applied",
      at: 5000,
      grantId: "g-1",
    });
    expect(row?.value[0].payloadHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row?.value)).not.toMatch(
      /Secret King|Secret GM Lore/,
    );
  });

  it("degrades safely when existing receipts row is corrupt without losing the queue", async () => {
    const change = makeChange("req-2");
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "v1",
      value: [change],
      updatedAt: 1,
    });
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_RECEIPTS_PREFIX + "v1",
      value: "corrupt-data",
      updatedAt: 1,
    });

    const result = await updateQueueWithReceipt({
      settings: entityDb.appSettings,
      vaultId: "v1",
      requestId: "req-2",
      grantId: "g-1",
      outcome: "conflicted",
      change,
      editQueue: (items) =>
        items.map((item) =>
          matchesChangeIdentity(item, "req-2", "g-1")
            ? { ...item, problem: "conflict" }
            : item,
        ),
      now: () => 6000,
    });
    expect(result).toEqual({ matched: true, removed: false });

    const queueRow = await entityDb.appSettings.get(
      CHAT_BRIDGE_CHANGES_PREFIX + "v1",
    );
    expect(queueRow?.value).toMatchObject([
      { requestId: "req-2", problem: "conflict" },
    ]);
    const receiptsRow = await entityDb.appSettings.get(
      CHAT_BRIDGE_RECEIPTS_PREFIX + "v1",
    );
    expect(receiptsRow?.value).toMatchObject([
      { requestId: "req-2", outcome: "conflicted", at: 6000 },
    ]);
  });

  it("does not overwrite an applied receipt when requirePresent is true for an absent request", async () => {
    const change = makeChange("req-3");
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "v1",
      value: [change],
      updatedAt: 1,
    });
    expect(
      await updateQueueWithReceipt({
        settings: entityDb.appSettings,
        vaultId: "v1",
        requestId: "req-3",
        grantId: "g-1",
        outcome: "applied",
        change,
        editQueue: (items) =>
          items.filter((item) => !matchesChangeIdentity(item, "req-3", "g-1")),
        now: () => 7000,
      }),
    ).toEqual({ matched: true, removed: true });

    expect(
      await updateQueueWithReceipt({
        settings: entityDb.appSettings,
        vaultId: "v1",
        requestId: "req-3",
        grantId: "g-1",
        outcome: "discarded",
        change,
        editQueue: (items) =>
          items.filter((item) => !matchesChangeIdentity(item, "req-3", "g-1")),
        requirePresent: true,
        now: () => 8000,
      }),
    ).toEqual({ matched: false, removed: false });

    const receiptsRow = await entityDb.appSettings.get(
      CHAT_BRIDGE_RECEIPTS_PREFIX + "v1",
    );
    expect(receiptsRow?.value).toMatchObject([
      { requestId: "req-3", outcome: "applied", at: 7000 },
    ]);
  });

  it("isolates queue rows and receipts for identical requestIds across g-a, g-b, and legacy undefined", async () => {
    const changeA = makeChange("shared-req", "Title A", "Body A", "g-a");
    const changeB = makeChange("shared-req", "Title B", "Body B", "g-b");
    const changeLegacy = makeChange(
      "shared-req",
      "Title Legacy",
      "Body Legacy",
      null,
    );
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "v1",
      value: [changeA, changeB, changeLegacy],
      updatedAt: 1,
    });

    // Update g-a problem without passing change explicitly (looks up by (requestId, grantId)).
    const conflictRes = await updateQueueWithReceipt({
      settings: entityDb.appSettings,
      vaultId: "v1",
      requestId: "shared-req",
      grantId: "g-a",
      outcome: "conflicted",
      editQueue: (items) =>
        items.map((item) =>
          matchesChangeIdentity(item, "shared-req", "g-a")
            ? { ...item, problem: "conflict" }
            : item,
        ),
      requirePresent: true,
      now: () => 9000,
    });
    expect(conflictRes).toEqual({ matched: true, removed: false });

    const queueAfterConflict = await entityDb.appSettings.get(
      CHAT_BRIDGE_CHANGES_PREFIX + "v1",
    );
    expect(queueAfterConflict?.value).toMatchObject([
      { requestId: "shared-req", grantId: "g-a", problem: "conflict" },
      { requestId: "shared-req", grantId: "g-b" },
      { requestId: "shared-req" },
    ]);
    expect(queueAfterConflict?.value[1].problem).toBeUndefined();
    expect(queueAfterConflict?.value[2].problem).toBeUndefined();
    expect(queueAfterConflict?.value[2].grantId).toBeUndefined();

    // Remove g-a and record applied receipt; g-b and legacy remain untouched.
    const removeARes = await updateQueueWithReceipt({
      settings: entityDb.appSettings,
      vaultId: "v1",
      requestId: "shared-req",
      grantId: "g-a",
      outcome: "applied",
      change: changeA,
      editQueue: (items) =>
        items.filter(
          (item) => !matchesChangeIdentity(item, "shared-req", "g-a"),
        ),
      now: () => 9100,
    });
    expect(removeARes).toEqual({ matched: true, removed: true });

    // requirePresent for absent g-a must return matched: false even though g-b and legacy are still queued!
    const absentARes = await updateQueueWithReceipt({
      settings: entityDb.appSettings,
      vaultId: "v1",
      requestId: "shared-req",
      grantId: "g-a",
      outcome: "discarded",
      change: changeA,
      editQueue: (items) =>
        items.filter(
          (item) => !matchesChangeIdentity(item, "shared-req", "g-a"),
        ),
      requirePresent: true,
      now: () => 9200,
    });
    expect(absentARes).toEqual({ matched: false, removed: false });

    // Discard legacy (grantId: undefined); g-b still stays in queue untouched.
    const removeLegacyRes = await updateQueueWithReceipt({
      settings: entityDb.appSettings,
      vaultId: "v1",
      requestId: "shared-req",
      grantId: undefined,
      outcome: "discarded",
      editQueue: (items) =>
        items.filter(
          (item) => !matchesChangeIdentity(item, "shared-req", undefined),
        ),
      requirePresent: true,
      now: () => 9300,
    });
    expect(removeLegacyRes).toEqual({ matched: true, removed: true });

    const finalQueue = await entityDb.appSettings.get(
      CHAT_BRIDGE_CHANGES_PREFIX + "v1",
    );
    expect(finalQueue?.value).toEqual([changeB]);

    const receiptsRow = await entityDb.appSettings.get(
      CHAT_BRIDGE_RECEIPTS_PREFIX + "v1",
    );
    expect(receiptsRow?.value).toHaveLength(2);
    expect(receiptsRow?.value[0]).toMatchObject({
      requestId: "shared-req",
      grantId: "g-a",
      outcome: "applied",
      at: 9100,
    });
    expect(receiptsRow?.value[1]).toMatchObject({
      requestId: "shared-req",
      outcome: "discarded",
      at: 9300,
    });
    expect(receiptsRow?.value[1].grantId).toBeUndefined();
  });
});
