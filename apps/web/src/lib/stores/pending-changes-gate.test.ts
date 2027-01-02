import { describe, expect, it, vi } from "vitest";
import type { StoredChange } from "chat-bridge-engine";
import {
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_RECEIPTS_PREFIX,
} from "#lib/config/chat-bridge.js";
import { ChatBridgeBackground } from "#lib/services/chat-bridge-background.js";
import {
  checkPendingChangesBeforeAction,
  countPendingChangesForVault,
  formatPendingChangesExport,
} from "./pending-changes-gate";

describe("pending-changes-gate (#6746 PR 4)", () => {
  it("flushes first and returns needsConfirmation=false when 0 changes remain", async () => {
    const order: string[] = [];
    const res = await checkPendingChangesBeforeAction("vault-a", {
      flush: async () => {
        order.push("flush");
      },
      countPending: async (id) => {
        order.push(`count:${id}`);
        return 0;
      },
    });
    expect(order).toEqual(["flush", "count:vault-a"]);
    expect(res).toEqual({ remaining: 0, needsConfirmation: false });
  });

  it("returns remaining count and needsConfirmation=true when 3 changes remain", async () => {
    const res = await checkPendingChangesBeforeAction("vault-a", {
      flush: async () => {},
      countPending: async () => 3,
    });
    expect(res).toEqual({ remaining: 3, needsConfirmation: true });
  });

  it("still counts remaining changes if flush throws", async () => {
    const res = await checkPendingChangesBeforeAction("vault-a", {
      flush: async () => {
        throw new Error("disk busy");
      },
      countPending: async () => 2,
    });
    expect(res).toEqual({ remaining: 2, needsConfirmation: true });
  });

  it("counts stored rows by CHAT_BRIDGE_CHANGES_PREFIX + vaultId", async () => {
    const rows = new Map<string, { key: string; value: unknown }>([
      [
        `${CHAT_BRIDGE_CHANGES_PREFIX}vault-a`,
        { key: `${CHAT_BRIDGE_CHANGES_PREFIX}vault-a`, value: [{}, {}, {}] },
      ],
    ]);
    const table = {
      get: async (key: string) => rows.get(key) as never,
    };
    expect(await countPendingChangesForVault("vault-a", table)).toBe(3);
    expect(await countPendingChangesForVault("vault-b", table)).toBe(0);
  });

  it("formats waiting changes into plain text and flags GM-only lore", () => {
    const safeChange: StoredChange = {
      kind: "edit",
      requestId: "r1",
      client: "chatgpt",
      vaultId: "vault-a",
      title: "Millbridge",
      storedAt: 1,
      edit: {
        id: "e1",
        revision: "rev1",
        requestId: "r1",
        field: "content",
        body: "Updated town description.",
      },
    };
    const gmChange: StoredChange = {
      kind: "edit",
      requestId: "r2",
      client: "chatgpt",
      vaultId: "vault-a",
      title: "Millbridge",
      storedAt: 2,
      problem: "conflict",
      edit: {
        id: "e1",
        revision: "rev1",
        requestId: "r2",
        field: "gmOnlyLore",
        body: "The mayor is a doppelganger.",
      },
    };

    expect(formatPendingChangesExport([])).toEqual({
      text: "",
      hasGmOnly: false,
    });

    const publicExport = formatPendingChangesExport([safeChange]);
    expect(publicExport.hasGmOnly).toBe(true);
    expect(publicExport.text).toContain("Updated town description.");

    const gmExport = formatPendingChangesExport([safeChange, gmChange]);
    expect(gmExport.hasGmOnly).toBe(true);
    expect(gmExport.text).toContain("The mayor is a doppelganger.");
    expect(gmExport.text).toContain("Status: conflict");

    const hiddenEntry: StoredChange = {
      kind: "entry",
      requestId: "r3",
      client: "chatgpt",
      vaultId: "vault-a",
      title: "Secret Cult",
      storedAt: 3,
      command: {
        type: "faction",
        title: "Secret Cult",
        content: "Hidden cabal.",
        hidden: true,
        requestId: "r3",
      },
    };
    const hiddenExport = formatPendingChangesExport([hiddenEntry]);
    expect(hiddenExport.hasGmOnly).toBe(true);
    expect(hiddenExport.text).toContain("[HIDDEN FROM PLAYERS]");

    const linkChange: StoredChange = {
      kind: "link",
      requestId: "r4",
      client: "chatgpt",
      vaultId: "vault-a",
      title: "Millbridge -> Secret Cult",
      storedAt: 4,
      command: {
        sourceId: "e1",
        targetId: "e2",
        relation: "allied_with",
        label: "in secret",
        requestId: "r4",
      },
    };
    const linkExport = formatPendingChangesExport([linkChange]);
    expect(linkExport.hasGmOnly).toBe(true);
    expect(linkExport.text).toContain("e1 -> e2 [allied_with (in secret)]");

    const hiddenLinkExport = formatPendingChangesExport([
      { ...linkChange, command: { ...linkChange.command, hidden: true } },
    ]);
    expect(hiddenLinkExport.hasGmOnly).toBe(true);
    expect(hiddenLinkExport.text).toContain("[HIDDEN FROM PLAYERS]");

    const fullEntry: StoredChange = {
      kind: "entry",
      requestId: "r5",
      payload: "{}",
      id: "e-new",
      client: "chatgpt",
      vaultId: "vault-a",
      title: "Old Ferry",
      command: {
        name: "create_entity",
        title: "Old Ferry",
        content: "A quiet river crossing.",
        gmOnlyLore: "Smugglers hide under the pier.",
        parentId: "loc-millbridge",
        labels: ["landmark", "river"],
        aliases: ["The Pale Ferry", "East Crossing"],
        hidden: false,
        requestId: "r5",
      },
    };
    const fullEntryExport = formatPendingChangesExport([fullEntry]);
    expect(fullEntryExport.hasGmOnly).toBe(true);
    expect(fullEntryExport.text).toContain("New note: Old Ferry");
    expect(fullEntryExport.text).not.toContain("New undefined");
    expect(fullEntryExport.text).toContain("Visibility: visible");
    expect(fullEntryExport.text).toContain("Parent ID: loc-millbridge");
    expect(fullEntryExport.text).toContain("Labels: landmark, river");
    expect(fullEntryExport.text).toContain(
      "Aliases: The Pale Ferry, East Crossing",
    );
    expect(fullEntryExport.text).toContain("A quiet river crossing.");
    expect(fullEntryExport.text).toContain(
      "[GM-ONLY LORE]\nSmugglers hide under the pier.",
    );
  });

  it("vaultDeleted removes only the deleted vault's waiting changes and receipts even without an active share", async () => {
    const store = new Map<string, { key: string; value: unknown }>([
      [
        `${CHAT_BRIDGE_CHANGES_PREFIX}vault-a`,
        { key: `${CHAT_BRIDGE_CHANGES_PREFIX}vault-a`, value: [{ id: "1" }] },
      ],
      [
        `${CHAT_BRIDGE_RECEIPTS_PREFIX}vault-a`,
        { key: `${CHAT_BRIDGE_RECEIPTS_PREFIX}vault-a`, value: [{ id: "r1" }] },
      ],
      [
        `${CHAT_BRIDGE_CHANGES_PREFIX}vault-b`,
        { key: `${CHAT_BRIDGE_CHANGES_PREFIX}vault-b`, value: [{ id: "2" }] },
      ],
      [
        `${CHAT_BRIDGE_RECEIPTS_PREFIX}vault-b`,
        { key: `${CHAT_BRIDGE_RECEIPTS_PREFIX}vault-b`, value: [{ id: "r2" }] },
      ],
    ]);
    const bg = new ChatBridgeBackground({
      table: {
        get: async (k: string) => store.get(k) as never,
        put: async (row: { key: string; value: unknown }) => {
          store.set(row.key, row);
          return row.key;
        },
        delete: async (k: string) => {
          store.delete(k);
        },
      },
      fetch: vi.fn(async () => new Response("ok")),
      notifications: null,
      worker: async () => ({ pushManager: {} as PushManager }),
      openChannel: () => ({
        postMessage: () => {},
        onmessage: null,
        close: () => {},
      }),
      now: () => 1_000,
    });

    await bg.vaultDeleted("vault-a");
    expect(store.has(`${CHAT_BRIDGE_CHANGES_PREFIX}vault-a`)).toBe(false);
    expect(store.has(`${CHAT_BRIDGE_RECEIPTS_PREFIX}vault-a`)).toBe(false);
    expect(store.has(`${CHAT_BRIDGE_CHANGES_PREFIX}vault-b`)).toBe(true);
    expect(store.has(`${CHAT_BRIDGE_RECEIPTS_PREFIX}vault-b`)).toBe(true);
  });
});

describe("relationship changes in the export", () => {
  const change: StoredChange = {
    kind: "relationship",
    requestId: "rel",
    payload: "",
    title: "King",
    targetTitle: "Duke",
    problem: "conflict",
    command: {
      name: "update_relationship",
      requestId: "rel",
      sourceId: "king",
      targetId: "duke",
      edgeId: "e_1",
      revision: "r",
      relation: "friendly",
      hidden: true,
    },
    link: { target: "duke", type: "enemy", label: "Rival" },
    before: [{ target: "duke", type: "enemy", label: "Rival" }],
    after: [{ target: "duke", type: "friendly", label: "Rival", hidden: true }],
    saved: {
      status: "saved",
      id: "king",
      targetId: "duke",
      edgeId: "e_2",
      revision: "r2",
      relation: "friendly",
      label: "Rival",
      hidden: true,
    },
  };

  it("says what the relationship was and becomes", () => {
    const { text, hasGmOnly } = formatPendingChangesExport([change]);
    expect(text).toContain("king -> duke");
    expect(text).toContain("Before: enemy (Rival)");
    expect(text).toContain("After: friendly (Rival) [HIDDEN FROM PLAYERS]");
    expect(hasGmOnly).toBe(true);
  });

  it("marks a GM-only relationship that is removed", () => {
    const { text } = formatPendingChangesExport([
      {
        ...change,
        link: { ...change.link, gmOnly: true },
        saved: {
          status: "saved",
          id: "king",
          targetId: "duke",
          edgeId: "e_1",
          deleted: true,
        },
      },
    ]);
    expect(text).toContain("Remove: enemy (Rival) [HIDDEN FROM PLAYERS]");
  });
});
