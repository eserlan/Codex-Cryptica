import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getConnectionProposer,
  getOracleApiKey,
  hasConnectionProposer,
  loadOracleForVault,
  setConnectionProposer,
  setOracleApiKeyProvider,
  setOracleVaultLoader,
} from "./hooks";
import { loadConnectionProposer } from "./proposer-loader";
import { vaultEventBus } from "../vault/events.svelte";

describe("oracle hooks", () => {
  beforeEach(() => {
    setConnectionProposer(null);
    setOracleVaultLoader(null);
    setOracleApiKeyProvider(() => null);
  });

  it("reads the API key from the registered provider", () => {
    setOracleApiKeyProvider(() => "key-1");
    expect(getOracleApiKey()).toBe("key-1");
  });

  it("returns no API key before a provider is registered", () => {
    expect(getOracleApiKey()).toBeNull();
  });

  it("returns the registered connection proposer", () => {
    const proposer = {
      analyzeEntityById: vi.fn(),
      analyzeAndApplyEntityById: vi.fn(),
    };
    expect(hasConnectionProposer()).toBe(false);
    setConnectionProposer(proposer);
    expect(hasConnectionProposer()).toBe(true);
    expect(getConnectionProposer()).toBe(proposer);
  });

  it("throws when no connection proposer is registered", () => {
    expect(() => getConnectionProposer()).toThrow(/not registered/);
  });

  it("returns an already-registered connection proposer without invoking the lazy loader", async () => {
    const proposer = {
      analyzeEntityById: vi.fn(),
      analyzeAndApplyEntityById: vi.fn(),
    };
    const loader = vi.fn();
    setConnectionProposer(proposer);

    await expect(loadConnectionProposer(loader)).resolves.toBe(proposer);
    expect(loader).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent loadConnectionProposer calls (single-flight)", async () => {
    const proposer = {
      analyzeEntityById: vi.fn(),
      analyzeAndApplyEntityById: vi.fn(),
    };
    let resolveLoad!: (value: typeof proposer) => void;
    const loader = vi.fn(
      () =>
        new Promise<typeof proposer>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const first = loadConnectionProposer(loader);
    const second = loadConnectionProposer(loader);
    expect(first).toBe(second);

    await Promise.resolve();
    expect(loader).toHaveBeenCalledTimes(1);

    resolveLoad(proposer);
    await expect(Promise.all([first, second])).resolves.toEqual([
      proposer,
      proposer,
    ]);
    expect(hasConnectionProposer()).toBe(true);
    expect(getConnectionProposer()).toBe(proposer);
  });

  it("clears the cached promise on rejection, synchronous throw, or unregistered result so retries succeed", async () => {
    const failingLoader = vi
      .fn()
      .mockRejectedValueOnce(new Error("chunk load failed"));
    await expect(loadConnectionProposer(failingLoader)).rejects.toThrow(
      "chunk load failed",
    );
    expect(hasConnectionProposer()).toBe(false);

    const throwingLoader = vi.fn(() => {
      throw new Error("sync failure");
    });
    await expect(loadConnectionProposer(throwingLoader)).rejects.toThrow(
      "sync failure",
    );
    expect(hasConnectionProposer()).toBe(false);

    const emptyLoader = vi.fn().mockResolvedValue(undefined);
    await expect(loadConnectionProposer(emptyLoader)).rejects.toThrow(
      /failed to register/,
    );
    expect(hasConnectionProposer()).toBe(false);

    const proposer = {
      analyzeEntityById: vi.fn(),
      analyzeAndApplyEntityById: vi.fn(),
    };
    const retryLoader = vi.fn().mockResolvedValue(proposer);
    await expect(loadConnectionProposer(retryLoader)).resolves.toBe(proposer);
    expect(retryLoader).toHaveBeenCalledTimes(1);
    expect(hasConnectionProposer()).toBe(true);
  });

  it("loads the real proposer store and executes CONNECTION_REMOVED replay against vaultEventBus", async () => {
    const queued: Array<{
      vaultId: string;
      sourceId: string;
      targetId: string;
      connectionType: string;
    }> = [];

    const unsub = vaultEventBus.subscribe((event) => {
      if (event.type === "CONNECTION_REMOVED" && !hasConnectionProposer()) {
        queued.push(event);
      }
    });

    try {
      vaultEventBus.emit({
        type: "CONNECTION_REMOVED",
        vaultId: "contract-vault",
        sourceId: "npc-1",
        targetId: "loc-1",
        connectionType: "allied_with",
      });

      expect(queued).toHaveLength(1);

      const loaded = await loadConnectionProposer();
      expect(hasConnectionProposer()).toBe(true);
      expect(getConnectionProposer()).toBe(loaded);

      for (const removal of queued) {
        await loaded.handleManualRemoval?.(
          removal.vaultId,
          removal.sourceId,
          removal.targetId,
          removal.connectionType,
        );
      }

      const { proposerStore } = await import("../proposer.svelte.js");
      expect(proposerStore.history["npc-1"]?.[0]).toMatchObject({
        id: "contract-vault:npc-1:loc-1",
        status: "rejected",
        type: "allied_with",
      });
      expect(proposerStore.history["loc-1"]?.[0]).toMatchObject({
        id: "contract-vault:loc-1:npc-1",
        status: "rejected",
        type: "allied_with",
      });
      proposerStore.reset();
    } finally {
      unsub();
    }
  });

  it("forwards vault loads to the registered loader", async () => {
    const loader = vi.fn().mockResolvedValue(undefined);
    setOracleVaultLoader(loader);
    await loadOracleForVault("v1");
    expect(loader).toHaveBeenCalledWith("v1");
  });

  it("replays a vault switch that happened before the loader registered", async () => {
    await loadOracleForVault("early");
    const loader = vi.fn().mockResolvedValue(undefined);
    setOracleVaultLoader(loader);
    expect(loader).toHaveBeenCalledWith("early");
  });

  it("does not replay a vault switch twice", async () => {
    await loadOracleForVault("early");
    setOracleVaultLoader(vi.fn().mockResolvedValue(undefined));
    const second = vi.fn().mockResolvedValue(undefined);
    setOracleVaultLoader(second);
    expect(second).not.toHaveBeenCalled();
  });

  it("logs instead of rejecting when a replayed load fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await loadOracleForVault("early");
    setOracleVaultLoader(vi.fn().mockRejectedValue(new Error("boom")));
    await Promise.resolve();
    await Promise.resolve();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
