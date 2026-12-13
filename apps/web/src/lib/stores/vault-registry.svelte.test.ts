import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  (global as any).$state = (v: any) => v;
  (global as any).$state.raw = (v: any) => v;
  (global as any).$derived = (v: any) => v;
  (global as any).$derived.by = (fn: any) => fn();
});

vi.mock("../utils/idb", () => ({ getDB: vi.fn() }));
vi.mock("../utils/opfs", () => ({
  getOpfsRoot: vi.fn().mockResolvedValue({}),
  createVaultDir: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("./debug.svelte", () => ({
  debugStore: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("./vault/registry", () => ({
  getVault: vi.fn(),
  listVaults: vi.fn().mockResolvedValue([]),
  updateLastOpened: vi.fn().mockResolvedValue(undefined),
  onRegistryRefresh: vi.fn().mockReturnValue(() => {}),
}));

import { getDB } from "../utils/idb";
import * as registry from "./vault/registry";
import { vaultRegistry } from "./vault-registry.svelte";

/**
 * #2619 — startup restores the active vault straight from settings rather than
 * through `setActiveVault`, so "Last opened" only ever showed the last explicit
 * switch. A user gathering evidence for a data-loss report read that as "the
 * app has not opened this vault since then" and drew the wrong conclusion.
 */
describe("VaultRegistryStore.init — lastOpened (#2619)", () => {
  let db: any;

  beforeEach(() => {
    vi.clearAllMocks();
    db = {
      get: vi.fn(async (store: string, key: string) =>
        store === "settings" && key === "activeVaultId" ? "vault-1" : undefined,
      ),
      put: vi.fn().mockResolvedValue(undefined),
      getAll: vi.fn().mockResolvedValue([]),
    };
    vi.mocked(getDB).mockResolvedValue(db);
    vi.mocked(registry.getVault).mockResolvedValue({
      id: "vault-1",
      name: "Campaign",
    } as any);

    // The store is a module singleton; reset the init guard between cases.
    (vaultRegistry as any).isInitialized = false;
    (vaultRegistry as any).activeVaultId = null;
  });

  it("stamps lastOpened when startup restores the active vault", async () => {
    await vaultRegistry.init();

    expect(registry.updateLastOpened).toHaveBeenCalledWith("vault-1");
  });

  it("does not stamp anything when there is no vault to restore", async () => {
    vi.mocked(registry.getVault).mockResolvedValue(undefined as any);
    db.get = vi.fn().mockResolvedValue(undefined);
    // No opfsRoot means the default-vault bootstrap is skipped too.
    (vaultRegistry as any).activeVaultId = null;
    const { getOpfsRoot } = await import("../utils/opfs");
    vi.mocked(getOpfsRoot).mockResolvedValue(undefined as any);

    await vaultRegistry.init();

    expect(registry.updateLastOpened).not.toHaveBeenCalled();
  });
});

describe("VaultRegistryStore.init — default vault", () => {
  let db: any;

  beforeEach(async () => {
    vi.clearAllMocks();
    db = {
      get: vi.fn().mockResolvedValue(undefined),
      put: vi.fn().mockResolvedValue(undefined),
      getAll: vi.fn().mockResolvedValue([]),
    };
    vi.mocked(getDB).mockResolvedValue(db);
    vi.mocked(registry.getVault).mockResolvedValue(undefined as any);
    const { getOpfsRoot } = await import("../utils/opfs");
    vi.mocked(getOpfsRoot).mockResolvedValue({} as any);
    (vaultRegistry as any).isInitialized = false;
    (vaultRegistry as any).activeVaultId = null;
  });

  it("creates and opens a Default Vault when nothing is active", async () => {
    await vaultRegistry.init();

    expect(db.put).toHaveBeenCalledWith(
      "vaults",
      expect.objectContaining({
        id: "default",
        name: "Default Vault",
        artworkMode: "illustrations-first",
      }),
    );
    expect(vaultRegistry.activeVaultId).toBe("default");
  });

  it("creates no Default Vault for a caller about to create its own", async () => {
    const { createVaultDir } = await import("../utils/opfs");

    await vaultRegistry.init({ createDefault: false });

    expect(createVaultDir).not.toHaveBeenCalled();
    expect(db.put).not.toHaveBeenCalledWith("vaults", expect.anything());
    expect(vaultRegistry.activeVaultId).toBeNull();
    expect(vaultRegistry.isInitialized).toBe(true);
  });

  it("leaves isInitialized false when init fails so a retry actually re-runs setup", async () => {
    vi.mocked(getDB).mockRejectedValueOnce(new Error("IDB blocked"));

    await expect(vaultRegistry.init()).rejects.toThrow("IDB blocked");
    expect(vaultRegistry.isInitialized).toBe(false);

    await vaultRegistry.init();
    expect(vaultRegistry.isInitialized).toBe(true);
    expect(vaultRegistry.activeVaultId).toBe("default");
  });

  it("deduplicates concurrent init calls", async () => {
    let resolveDb!: (v: any) => void;
    vi.mocked(getDB).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDb = resolve;
        }),
    );

    const p1 = vaultRegistry.init();
    const p2 = vaultRegistry.init();

    await vi.waitFor(() => expect(getDB).toHaveBeenCalledTimes(1));
    resolveDb(db);
    await Promise.all([p1, p2]);

    expect(getDB).toHaveBeenCalledTimes(1);
    expect(vaultRegistry.isInitialized).toBe(true);
  });

  it("does not overwrite activeVaultId if another vault was selected while init was in flight", async () => {
    let resolveDb!: (v: any) => void;
    vi.mocked(getDB).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDb = resolve;
        }),
    );
    db.get.mockResolvedValue("stored-old-vault");

    const initPromise = vaultRegistry.init();
    await vi.waitFor(() => expect(getDB).toHaveBeenCalledTimes(1));

    // Simulate a concurrent vault selection winning before init finishes
    (vaultRegistry as any).activeVaultId = "newly-selected-vault";
    resolveDb(db);
    await initPromise;

    expect(vaultRegistry.activeVaultId).toBe("newly-selected-vault");
  });

  it("leaves activeVaultId empty without creating a Default Vault when multiple vaults exist and none is active", async () => {
    const { createVaultDir } = await import("../utils/opfs");
    vi.mocked(registry.listVaults).mockResolvedValue([
      { id: "v1", name: "Fantasy" } as any,
      { id: "v2", name: "Sci-Fi" } as any,
    ]);

    await vaultRegistry.init();

    expect(vaultRegistry.activeVaultId).toBeNull();
    expect(vaultRegistry.availableVaults).toHaveLength(2);
    expect(createVaultDir).not.toHaveBeenCalled();
    expect(db.put).not.toHaveBeenCalledWith("vaults", expect.anything());
  });

  it("auto-selects the single existing vault when none is active", async () => {
    vi.mocked(registry.listVaults).mockResolvedValue([
      { id: "v-only", name: "Sole Campaign" } as any,
    ]);

    await vaultRegistry.init();

    expect(vaultRegistry.activeVaultId).toBe("v-only");
    expect(vaultRegistry.vaultName).toBe("Sole Campaign");
    expect(db.put).toHaveBeenCalledWith("settings", "v-only", "activeVaultId");
  });

  it("clears a dangling activeVaultId and leaves selection empty when multiple vaults remain", async () => {
    db.get = vi.fn().mockResolvedValue("deleted-vault");
    db.delete = vi.fn().mockResolvedValue(undefined);
    vi.mocked(registry.getVault).mockResolvedValue(undefined as any);
    vi.mocked(registry.listVaults).mockResolvedValue([
      { id: "v1", name: "Fantasy" } as any,
      { id: "v2", name: "Sci-Fi" } as any,
    ]);

    await vaultRegistry.init();

    expect(db.delete).toHaveBeenCalledWith("settings", "activeVaultId");
    expect(vaultRegistry.activeVaultId).toBeNull();
    expect(vaultRegistry.vaultName).toBe("Local Vault");
  });
});

describe("per-vault artwork", () => {
  it("writes only the active record and preserves other preferences", async () => {
    const get = vi
      .fn()
      .mockResolvedValue({ id: "a", name: "Mine", entityCount: 12 });
    const put = vi.fn();
    vi.mocked(getDB).mockResolvedValue({
      transaction: () => ({ store: { get, put }, done: Promise.resolve() }),
    } as never);
    vaultRegistry.activeVaultId = "a";
    await vaultRegistry.setArtworkMode("off");
    expect(get).toHaveBeenCalledWith("a");
    expect(put).toHaveBeenCalledWith({
      id: "a",
      name: "Mine",
      entityCount: 12,
      artworkMode: "off",
    });
  });
  it("rejects an absent vault", async () => {
    vaultRegistry.activeVaultId = null;
    await expect(vaultRegistry.setArtworkMode("off")).rejects.toThrow(
      "No active vault",
    );
  });
});
