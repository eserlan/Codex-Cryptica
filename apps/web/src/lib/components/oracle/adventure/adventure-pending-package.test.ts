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

  it("completes archiveAndStartModule when end() archives the session and sets manager.readOnly = true before close()", async () => {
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
        currentSession = {
          id: "session-1",
          vaultId: "vault-a",
          status: "archived",
        };
        manager.readOnly = true;
      }),
      close: vi.fn(async () => {
        currentSession = null;
        manager.readOnly = false;
      }),
    };

    const pkg = makePackage("pkg-archived", "Harbour Bell");
    const hash = "c".repeat(64);
    const draft = { fromPackage: vi.fn() };
    const refreshLibrary = vi.fn(async () => {});
    const service = {
      peek: vi.fn(() => ({ pkg })),
      clear: vi.fn(),
      consumeAndSaveToVault: vi.fn(async () => ({
        status: "saved" as const,
        package: pkg,
        hash,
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

    await controller.archiveAndStartModule();

    expect(manager.end).toHaveBeenCalledTimes(1);
    expect(manager.close).toHaveBeenCalledTimes(1);
    expect(refreshLibrary).toHaveBeenCalledTimes(2);
    expect(controller.notice).toBeNull();
    expect(controller.conflictError).toBeNull();
    expect(draft.fromPackage).toHaveBeenCalledWith(pkg, hash, "scene-opening");
  });

  it("reports a committed archive, not an archive failure, if close() rejects after end() archived the session", async () => {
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
        currentSession = {
          id: "session-1",
          vaultId: "vault-a",
          status: "archived",
        };
        manager.readOnly = true;
      }),
      close: vi.fn(async () => {
        throw new Error("lease release failed");
      }),
    };

    const pkg = makePackage("pkg-fail-close", "Broken Bell");
    const draft = { fromPackage: vi.fn() };
    const controller = createAdventurePendingPackageController({
      getManager: () => manager,
      getVaultId: () => "vault-a",
      isGuest: () => false,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
      refreshLibrary: vi.fn(async () => {}),
      draft,
      notify: vi.fn(),
      service: {
        peek: vi.fn(() => ({ pkg })),
        clear: vi.fn(),
        consumeAndSaveToVault: vi.fn(async () => ({
          status: "saved" as const,
          package: pkg,
          hash: "d".repeat(64),
          readyOnly: true,
        })),
      } as any,
    });

    await controller.checkAndConsume();
    await controller.archiveAndStartModule();

    expect(controller.conflictError).toContain("was archived");
    expect(controller.conflictError).toContain("Adventure Library");
    expect(draft.fromPackage).not.toHaveBeenCalled();
  });

  function makeEndRejectingController(commitArchive: boolean) {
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
        if (commitArchive) {
          // Mirrors AdventureLifecycleManager.end(): the archive is persisted and
          // readOnly set before the lease cleanup error is thrown.
          currentSession = { ...currentSession, status: "archived" };
          manager.readOnly = true;
        }
        throw new Error("coordinator stop failed");
      }),
      close: vi.fn(async () => {
        currentSession = null;
        manager.readOnly = false;
      }),
    };
    const pkg = makePackage("pkg-end-reject", "Harbour Bell");
    const hash = "e".repeat(64);
    const draft = { fromPackage: vi.fn() };
    const controller = createAdventurePendingPackageController({
      getManager: () => manager,
      getVaultId: () => "vault-a",
      isGuest: () => false,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
      refreshLibrary: vi.fn(async () => {}),
      draft,
      notify: vi.fn(),
      service: {
        peek: vi.fn(() => ({ pkg })),
        clear: vi.fn(),
        consumeAndSaveToVault: vi.fn(async () => ({
          status: "saved" as const,
          package: pkg,
          hash,
          readyOnly: true,
        })),
      } as any,
    });
    return { controller, manager, draft, pkg, hash };
  }

  it("continues to the staged module when end() throws a cleanup error after committing the archive", async () => {
    const { controller, manager, draft, pkg, hash } =
      makeEndRejectingController(true);

    await controller.checkAndConsume();
    await controller.archiveAndStartModule();

    expect(manager.close).toHaveBeenCalledTimes(1);
    expect(controller.conflictError).toBeNull();
    expect(controller.notice).toBeNull();
    expect(draft.fromPackage).toHaveBeenCalledWith(pkg, hash, "scene-opening");
  });

  it("reports an archive failure and keeps the session when end() throws before the archive commits", async () => {
    const { controller, manager, draft } = makeEndRejectingController(false);

    await controller.checkAndConsume();
    await controller.archiveAndStartModule();

    expect(manager.close).not.toHaveBeenCalled();
    expect(controller.conflictError).toContain("could not be archived");
    expect(controller.notice?.kind).toBe("active-conflict");
    expect(controller.archiving).toBe(false);
    expect(draft.fromPackage).not.toHaveBeenCalled();
  });

  it("cancels archiveAndStartModule before close() or fromPackage() if dismissed while end() is awaiting", async () => {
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
        currentSession = {
          id: "session-1",
          vaultId: "vault-a",
          status: "archived",
        };
        manager.readOnly = true;
      }),
      close: vi.fn(async () => {
        currentSession = null;
        manager.readOnly = false;
      }),
    };

    const pkg = makePackage("pkg-dismiss-race", "Stayed Module");
    const draft = { fromPackage: vi.fn() };
    const refreshLibrary = vi.fn(async () => {});
    const controller = createAdventurePendingPackageController({
      getManager: () => manager,
      getVaultId: () => "vault-a",
      isGuest: () => false,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
      refreshLibrary,
      draft,
      notify: vi.fn(),
      service: {
        peek: vi.fn(() => ({ pkg })),
        clear: vi.fn(),
        consumeAndSaveToVault: vi.fn(async () => ({
          status: "saved" as const,
          package: pkg,
          hash: "e".repeat(64),
          readyOnly: true,
        })),
      } as any,
    });

    await controller.checkAndConsume();
    expect(controller.notice?.kind).toBe("active-conflict");

    const archivePromise = controller.archiveAndStartModule();
    expect(controller.archiving).toBe(true);
    controller.dismissNotice();
    expect(controller.notice).toBeNull();
    expect(controller.archiving).toBe(false);

    endGate.resolve();
    await archivePromise;

    expect(manager.close).not.toHaveBeenCalled();
    expect(refreshLibrary).toHaveBeenCalledTimes(1);
    expect(draft.fromPackage).not.toHaveBeenCalled();
  });

  it("defers acknowledge() until mounted destination applies package and skips it on unmount mid-refresh", async () => {
    const refreshGate = deferred<void>();
    const pkg = makePackage("pkg-two-phase", "Deferred Bell");
    const acknowledge = vi.fn();
    const draft = { fromPackage: vi.fn() };
    let mounted = true;
    let refreshCount = 0;

    const controller = createAdventurePendingPackageController({
      getManager: () => null,
      getVaultId: () => "vault-a",
      isGuest: () => false,
      isMounted: () => mounted,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
      refreshLibrary: vi.fn(async () => {
        refreshCount += 1;
        if (refreshCount === 1) await refreshGate.promise;
      }),
      draft,
      notify: vi.fn(),
      service: {
        peek: vi.fn(() => ({ pkg })),
        clear: vi.fn(),
        consumeAndSaveToVault: vi.fn(async () => ({
          status: "saved" as const,
          package: pkg,
          hash: "f".repeat(64),
          saveStatus: "created" as const,
          readyOnly: false,
          acknowledge,
        })),
      } as any,
    });

    const firstAttempt = controller.checkAndConsume();
    await Promise.resolve();
    mounted = false;
    controller.reset();
    refreshGate.resolve();
    await firstAttempt;

    expect(draft.fromPackage).not.toHaveBeenCalled();
    expect(acknowledge).not.toHaveBeenCalled();

    mounted = true;
    await controller.checkAndConsume();
    expect(draft.fromPackage).toHaveBeenCalledWith(
      pkg,
      "f".repeat(64),
      "scene-opening",
    );
    expect(acknowledge).toHaveBeenCalledOnce();
  });

  it("clears guest-readonly and save-error notices with clearIfOwned so newer staged packages survive", async () => {
    const pkg = makePackage("pkg-owned", "Owned Bell");
    const clear = vi.fn();
    const clearIfOwned = vi.fn(() => true);
    const controller = createAdventurePendingPackageController({
      getManager: () => null,
      getVaultId: () => "vault-a",
      isGuest: () => true,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
      refreshLibrary: vi.fn(async () => {}),
      draft: { fromPackage: vi.fn() },
      notify: vi.fn(),
      service: {
        peek: vi.fn(() => ({ pkg, ownerToken: "token-old" })),
        clear,
        clearIfOwned,
        consumeAndSaveToVault: vi.fn(async () => ({
          status: "guest-blocked" as const,
          pkg,
          ownerToken: "token-old",
        })),
      } as any,
    });

    await controller.checkAndConsume();
    expect(controller.notice?.kind).toBe("guest-readonly");
    controller.dismissNotice();

    expect(clearIfOwned).toHaveBeenCalledWith("token-old");
    expect(clear).not.toHaveBeenCalled();
  });
  function makeReadOnlyController(swapManager = false) {
    const session: any = {
      id: "session-1",
      vaultId: "vault-a",
      status: "active",
    };
    const readOnlyManager = {
      session,
      readOnly: true,
      end: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    };
    const otherManager = { ...readOnlyManager, end: vi.fn(), close: vi.fn() };
    let current: typeof readOnlyManager = readOnlyManager;
    const pkg = makePackage("pkg-readonly", "Harbour Bell");
    const hash = "f".repeat(64);
    const acknowledge = vi.fn();
    const draft = { fromPackage: vi.fn() };
    const refreshLibrary = vi.fn(async () => {});
    const controller = createAdventurePendingPackageController({
      getManager: () => current,
      getVaultId: () => "vault-a",
      isGuest: () => false,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
      refreshLibrary,
      draft,
      notify: vi.fn(),
      service: {
        peek: vi.fn(() => ({ pkg })),
        clear: vi.fn(),
        consumeAndSaveToVault: vi.fn(async () => {
          if (swapManager) current = otherManager;
          return {
            status: "saved" as const,
            package: pkg,
            hash,
            readyOnly: true,
            acknowledge,
          };
        }),
      } as any,
    });
    return { controller, readOnlyManager, draft, refreshLibrary, acknowledge };
  }

  it("shows the active-session conflict for a saved package while another tab holds control, without allowing archive", async () => {
    const { controller, readOnlyManager, draft, refreshLibrary, acknowledge } =
      makeReadOnlyController();

    await controller.checkAndConsume();

    expect(refreshLibrary).toHaveBeenCalledWith("vault-a");
    expect(controller.notice?.kind).toBe("active-conflict");
    expect(acknowledge).toHaveBeenCalledTimes(1);
    expect(draft.fromPackage).not.toHaveBeenCalled();

    await controller.archiveAndStartModule();
    expect(readOnlyManager.end).not.toHaveBeenCalled();
    expect(draft.fromPackage).not.toHaveBeenCalled();
  });

  it("still drops a saved package when the manager is replaced during consumption", async () => {
    const { controller, refreshLibrary, acknowledge } =
      makeReadOnlyController(true);

    await controller.checkAndConsume();

    expect(refreshLibrary).not.toHaveBeenCalled();
    expect(controller.notice).toBeNull();
    expect(acknowledge).not.toHaveBeenCalled();
  });
});
