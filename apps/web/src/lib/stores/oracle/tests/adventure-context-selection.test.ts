import { describe, expect, it, vi } from "vitest";
import type { AdventureSession } from "@codex/adventure-engine/oracle-play-context";
import {
  OracleAdventureContextSelection,
  type AdventureSessionReader,
} from "../adventure-context-selection.svelte";

function makeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => map.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      map.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      map.delete(key);
    }),
  };
}

function makeSession(id: string, title: string): AdventureSession {
  return {
    schemaVersion: 3,
    id,
    vaultId: "v1",
    title,
    status: "active",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-02T10:00:00.000Z",
    lastPlayedAt: "2026-12-02T10:00:00.000Z",
    revision: 1,
    playerCharacter: {
      kind: "provisional",
      name: "Hero",
      description: "Brave",
    },
    premise: `Premise for ${title}`,
    sourceRecords: [],
    visibleState: {
      objectives: [],
      activeCharacters: [],
      knownFacts: [],
      relationships: [],
    },
    hiddenState: {
      secrets: [{ id: "s1", text: `Secret of ${title}`, status: "hidden" }],
      gmThreads: [],
    },
    provisionalFacts: [],
    turns: [],
    pendingRoll: null,
    dicePresets: [],
    resourceCounters: [],
  };
}

describe("OracleAdventureContextSelection", () => {
  it("selects the most recent active adventure by default in auto mode", async () => {
    const storage = makeStorage();
    const repository: AdventureSessionReader = {
      list: vi.fn().mockResolvedValue({
        effectiveActiveId: "adv-2",
        entries: [
          {
            id: "adv-2",
            title: "Latest",
            status: "active",
            loadCondition: "normal",
          },
          {
            id: "adv-1",
            title: "Older",
            status: "active",
            loadCondition: "normal",
          },
        ],
      }),
      load: vi.fn().mockImplementation(async (_v, id) => ({
        condition: "normal",
        session: makeSession(id, id === "adv-2" ? "Latest" : "Older"),
      })),
    };

    const helper = new OracleAdventureContextSelection(repository, storage);
    helper.syncVault("v1", false);

    const ctx = await helper.resolveContext("v1", false);
    expect(ctx).toContain("[Adventure Play — provisional]");
    expect(ctx).toContain("Adventure: Latest (active)");
    expect(ctx).toContain("Secret of Latest");
    expect(repository.load).toHaveBeenCalledTimes(1);
    expect(repository.load).toHaveBeenCalledWith("v1", "adv-2");
  });

  it("supports explicit multi/single selection and off mode scoped per vault", async () => {
    const storage = makeStorage();
    const repository: AdventureSessionReader = {
      list: vi.fn().mockResolvedValue({
        effectiveActiveId: "adv-1",
        entries: [
          {
            id: "adv-1",
            title: "One",
            status: "active",
            loadCondition: "normal",
          },
          {
            id: "adv-2",
            title: "Two",
            status: "completed",
            loadCondition: "normal",
          },
        ],
      }),
      load: vi.fn().mockImplementation(async (_v, id) => ({
        condition: "normal",
        session: makeSession(id, id === "adv-1" ? "One" : "Two"),
      })),
    };

    const helper = new OracleAdventureContextSelection(repository, storage);
    helper.syncVault("v1", false);
    helper.setMode("custom", ["adv-1", "adv-2"]);

    const combined = await helper.resolveContext("v1", false);
    expect(combined).toContain("Adventure: One");
    expect(combined).toContain("Adventure: Two");

    helper.setMode("off");
    expect(await helper.resolveContext("v1", false)).toBeUndefined();
  });

  it("falls back to next readable entry in auto mode when preferred entry is unreadable", async () => {
    const storage = makeStorage();
    const repository: AdventureSessionReader = {
      list: vi.fn().mockResolvedValue({
        effectiveActiveId: "adv-broken",
        entries: [
          {
            id: "adv-broken",
            title: "Broken",
            status: "active",
            loadCondition: "normal",
          },
          {
            id: "adv-good",
            title: "Good",
            status: "active",
            loadCondition: "normal",
          },
        ],
      }),
      load: vi.fn().mockImplementation(async (_v, id) => {
        if (id === "adv-broken") {
          return {
            condition: "unreadable",
            entry: {
              id: "adv-broken",
              title: "Broken",
              status: "unreadable",
              loadCondition: "unreadable",
            },
            error: new Error("corrupt"),
          };
        }
        return {
          condition: "normal",
          session: makeSession("adv-good", "Good"),
        };
      }),
    };

    const helper = new OracleAdventureContextSelection(repository, storage);
    helper.syncVault("v1", false);

    const ctx = await helper.resolveContext("v1", false);
    expect(ctx).toContain("Adventure: Good");
  });

  it("never calls repository or storage when blocked (Guest or Demo mode)", async () => {
    const storage = makeStorage();
    const repository: AdventureSessionReader = {
      list: vi.fn(),
      load: vi.fn(),
    };

    const helper = new OracleAdventureContextSelection(repository, storage);
    helper.syncVault("v1", true);
    const ctx = await helper.resolveContext("v1", true);

    expect(ctx).toBeUndefined();
    expect(repository.list).not.toHaveBeenCalled();
    expect(repository.load).not.toHaveBeenCalled();
    expect(storage.getItem).not.toHaveBeenCalled();
  });

  it("caps custom session repository reads to MAX_ORACLE_ADVENTURE_SESSIONS", async () => {
    const { MAX_ORACLE_ADVENTURE_SESSIONS } =
      await import("../adventure-context-selection.svelte");
    const storage = makeStorage();
    const ids = Array.from({ length: 10 }, (_, i) => `adv-${i + 1}`);
    const repository: AdventureSessionReader = {
      list: vi.fn().mockResolvedValue({
        effectiveActiveId: ids[0],
        entries: ids.map((id) => ({
          id,
          title: `Adventure ${id}`,
          status: "active",
          loadCondition: "normal",
        })),
      }),
      load: vi.fn().mockImplementation(async (_v, id) => ({
        condition: "normal",
        session: makeSession(id, `Adventure ${id}`),
      })),
    };

    const helper = new OracleAdventureContextSelection(repository, storage);
    helper.syncVault("v1", false);
    helper.setMode("custom", ids);

    const resolved = await helper.resolveContextWithKey("v1", false);
    expect(resolved?.text).toContain("Adventure: Adventure adv-1");
    expect(repository.load).toHaveBeenCalledTimes(
      MAX_ORACLE_ADVENTURE_SESSIONS,
    );
    expect(resolved?.contextKey).toBe("adv:adv-1,adv-2,adv-3");
  });

  it("discards in-flight resolution when isStillValid becomes false after list()", async () => {
    const storage = makeStorage();
    let valid = true;
    const repository: AdventureSessionReader = {
      list: vi.fn().mockImplementation(async () => {
        valid = false;
        return {
          effectiveActiveId: "adv-1",
          entries: [
            {
              id: "adv-1",
              title: "Hidden",
              status: "active",
              loadCondition: "normal",
            },
          ],
        };
      }),
      load: vi.fn(),
    };

    const helper = new OracleAdventureContextSelection(repository, storage);
    helper.syncVault("v1", false);

    const ctx = await helper.resolveContext("v1", false, {
      isStillValid: () => valid,
    });
    expect(ctx).toBeUndefined();
    expect(repository.load).not.toHaveBeenCalled();
  });
});
