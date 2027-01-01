import { describe, expect, it, vi } from "vitest";
import { ImportVault } from "./import-vault.js";

function setup() {
  const store = {
    isInitialized: true,
    activeVaultId: null,
    init: vi.fn(),
    switchVault: vi.fn(),
  };
  const registry = {
    init: vi.fn(),
    availableVaults: [] as any[],
    createVault: vi.fn().mockResolvedValue("new"),
    vaultName: "Fallback",
  };
  return {
    store,
    registry,
    destination: new ImportVault(store as any, registry as any),
  };
}
describe("import vault selection", () => {
  it("creates a vault only when none exist", async () => {
    const { store, registry, destination } = setup();
    expect(await destination.ensureVault()).toEqual({
      kind: "ready",
      createdNewVault: true,
    });
    expect(registry.createVault).toHaveBeenCalledWith("My Codex Vault");
    expect(store.switchVault).toHaveBeenCalledWith("new");
  });
  it("selects the only available vault and honours explicit targets", async () => {
    const { store, registry, destination } = setup();
    registry.availableVaults = [{ id: "one", name: "One" }];
    await destination.ensureVault();
    expect(store.switchVault).toHaveBeenCalledWith("one");
    await destination.ensureVault("chosen");
    expect(store.switchVault).toHaveBeenLastCalledWith("chosen");
    store.activeVaultId = "one" as any;
    expect(destination.resolveActiveVaultName()).toBe("One");
  });
  it("requires selection when several vaults exist", async () => {
    const { store, registry, destination } = setup();
    registry.availableVaults = [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ];
    expect(await destination.ensureVault()).toMatchObject({
      kind: "needs_selection",
      vaults: registry.availableVaults,
    });
    expect(store.switchVault).not.toHaveBeenCalled();
    expect(destination.resolveActiveVaultName()).toBe("Fallback");
  });
  it("lists available vaults for target vault selection", async () => {
    const { registry, destination } = setup();
    registry.availableVaults = [
      { id: "v1", name: "First", entityCount: 2, lastOpenedAt: 10 },
      { id: "v2", name: "Second", entityCount: 5, lastOpenedAt: 20 },
    ];
    expect(await destination.listAvailableVaults()).toEqual([
      { id: "v1", name: "First", entityCount: 2, lastOpenedAt: 10 },
      { id: "v2", name: "Second", entityCount: 5, lastOpenedAt: 20 },
    ]);
    expect(registry.init).toHaveBeenCalledOnce();
  });

  it.each([
    ["quota_exceeded", "quota_exceeded"],
    ["storage_denied", "storage_blocked"],
    ["unexpected", "unknown"],
  ])("stops on boot failure %s", async (errorCode, failureKind) => {
    const { store, destination } = setup();
    Object.assign(store, {
      isInitialized: false,
      status: "error",
      bootDiagnostics: { errorCode },
    });
    expect(await destination.ensureVault()).toMatchObject({
      kind: "boot_failed",
      failureKind,
    });
    expect(store.switchVault).not.toHaveBeenCalled();
  });
});
