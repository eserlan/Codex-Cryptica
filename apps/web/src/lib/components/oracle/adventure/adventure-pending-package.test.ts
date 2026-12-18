/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { AdventureJsonV1 } from "@codex/adventure-engine";
import { createAdventurePendingPackageController } from "./adventure-pending-package.svelte";

function makePackage(id: string, title: string): AdventureJsonV1 {
  return {
    formatVersion: "adventure-json/v1",
    id,
    title,
    version: "1.0.0",
    source: { title },
    premise: {
      background: "Fog gathers over the flooded breakwater.",
      hook: "Investigate the submerged watchtower.",
    },
    locations: [
      {
        id: "loc-harbour",
        name: "Harbour Pier",
        summary: "Salt-crusted timbers over dark tidewater.",
        visibility: "player-visible",
        epistemicStatus: "explicit",
      },
    ],
    actors: [],
    factions: [],
    scenes: [
      {
        id: "scene-opening",
        title: "Opening Pier",
        summary: "Tallow lanterns swing above the black water.",
        locationId: "loc-harbour",
        visibility: "player-visible",
        epistemicStatus: "explicit",
      },
    ],
    encounters: [],
    clues: [],
    rumours: [],
    items: [],
    secrets: [],
    endings: [],
    unresolved: [],
  };
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("createAdventurePendingPackageController", () => {
  it("aborts archiveAndStartModule without closing Vault B session when Vault switches mid-end", async () => {
    const endGate = deferred<void>();
    let activeVaultId = "vault-a";
    let sessionA: any = {
      id: "session-a",
      vaultId: "vault-a",
      status: "active",
    };
    let sessionB: any = {
      id: "session-b",
      vaultId: "vault-b",
      status: "active",
    };

    const managerA = {
      get session() {
        return sessionA;
      },
      readOnly: false,
      end: vi.fn(async () => {
        await endGate.promise;
        // Stale end() leaves session untouched or returns early without closing B.
      }),
      close: vi.fn(async () => {
        sessionA = null;
      }),
    };
    const managerB = {
      get session() {
        return sessionB;
      },
      readOnly: false,
      end: vi.fn(async () => {}),
      close: vi.fn(async () => {
        sessionB = null;
      }),
    };

    const pkgA = makePackage("pkg-a", "Vault A Module");
    const draft = { fromPackage: vi.fn() };
    const refreshLibrary = vi.fn(async () => {});
    const service = {
      peek: vi.fn(() => ({ pkg: pkgA })),
      clear: vi.fn(),
      consumeAndSaveToVault: vi.fn(async () => ({
        status: "saved" as const,
        package: pkgA,
        hash: "hash-a".padEnd(64, "0"),
        readyOnly: false,
      })),
    };

    const controller = createAdventurePendingPackageController({
      getManager: () => (activeVaultId === "vault-a" ? managerA : managerB),
      getVaultId: () => activeVaultId,
      isGuest: () => false,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
      refreshLibrary,
      draft,
      notify: vi.fn(),
      service: service as any,
    });

    await controller.checkAndConsume();
    expect(controller.notice?.kind).toBe("active-conflict");

    const archivePromise = controller.archiveAndStartModule();
    activeVaultId = "vault-b";
    endGate.resolve();
    await archivePromise;

    expect(managerA.close).not.toHaveBeenCalled();
    expect(managerB.close).not.toHaveBeenCalled();
    expect(sessionB).not.toBeNull();
    expect(refreshLibrary).toHaveBeenCalledTimes(1); // Only initial checkAndConsume in vault-a
    expect(draft.fromPackage).not.toHaveBeenCalled();
  });

  it("aborts archiveAndStartModule without replacing draft when session changes or supersedes during end()", async () => {
    const endGate = deferred<void>();
    let currentSession: any = {
      id: "session-1",
      vaultId: "vault-a",
      status: "active",
    };

    const manager = {
      get session() {
        return currentSession;
      },
      readOnly: false,
      end: vi.fn(async () => {
        await endGate.promise;
        // Simulate superseded end(): manager now holds a new active session.
        currentSession = {
          id: "session-2",
          vaultId: "vault-a",
          status: "active",
        };
      }),
      close: vi.fn(async () => {
        currentSession = null;
      }),
    };

    const pkg = makePackage("pkg-a", "Module A");
    const draft = { fromPackage: vi.fn() };
    const refreshLibrary = vi.fn(async () => {});
    const service = {
      peek: vi.fn(() => ({ pkg })),
      clear: vi.fn(),
      consumeAndSaveToVault: vi.fn(async () => ({
        status: "saved" as const,
        package: pkg,
        hash: "a".repeat(64),
        readyOnly: true,
      })),
    };

    const controller = createAdventurePendingPackageController({
      getManager: () => manager,
      getVaultId: () => "vault-a",
      isGuest: () => false,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
      refreshLibrary,
      draft,
      notify: vi.fn(),
      service: service as any,
    });

    await controller.checkAndConsume();
    expect(controller.notice?.kind).toBe("active-conflict");

    const archivePromise = controller.archiveAndStartModule();
    endGate.resolve();
    await archivePromise;

    expect(manager.close).not.toHaveBeenCalled();
    expect(currentSession?.id).toBe("session-2");
    expect(draft.fromPackage).not.toHaveBeenCalled();
  });

  it("aborts checkAndConsume cleanly when reset() or Vault switch occurs mid-save", async () => {
    const saveGate = deferred<{
      status: "saved";
      package: AdventureJsonV1;
      hash: string;
      readyOnly: boolean;
    }>();
    const pkg = makePackage("pkg-a", "Module A");
    const draft = { fromPackage: vi.fn() };
    const refreshLibrary = vi.fn(async () => {});
    const notify = vi.fn();

    const controller = createAdventurePendingPackageController({
      getManager: () => null,
      getVaultId: () => "vault-a",
      isGuest: () => false,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
      refreshLibrary,
      draft,
      notify,
      service: {
        peek: vi.fn(() => ({ pkg })),
        clear: vi.fn(),
        consumeAndSaveToVault: vi.fn(() => saveGate.promise),
      } as any,
    });

    const consumePromise = controller.checkAndConsume();
    controller.reset();
    saveGate.resolve({
      status: "saved",
      package: pkg,
      hash: "b".repeat(64),
      readyOnly: false,
    });
    await consumePromise;

    expect(refreshLibrary).not.toHaveBeenCalled();
    expect(draft.fromPackage).not.toHaveBeenCalled();
    expect(controller.notice).toBeNull();
  });
});
