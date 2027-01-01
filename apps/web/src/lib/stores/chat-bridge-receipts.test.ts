import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import type { StoredChange } from "chat-bridge-engine";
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
  grantId: "g-1",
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
      outcome: "applied",
      change,
      editQueue: (items) => items.filter((item) => item.requestId !== "req-1"),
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
      outcome: "conflicted",
      change,
      editQueue: (items) =>
        items.map((item) =>
          item.requestId === "req-2" ? { ...item, problem: "conflict" } : item,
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
        outcome: "applied",
        change,
        editQueue: (items) =>
          items.filter((item) => item.requestId !== "req-3"),
        now: () => 7000,
      }),
    ).toEqual({ matched: true, removed: true });

    expect(
      await updateQueueWithReceipt({
        settings: entityDb.appSettings,
        vaultId: "v1",
        requestId: "req-3",
        outcome: "discarded",
        change,
        editQueue: (items) =>
          items.filter((item) => item.requestId !== "req-3"),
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
});
