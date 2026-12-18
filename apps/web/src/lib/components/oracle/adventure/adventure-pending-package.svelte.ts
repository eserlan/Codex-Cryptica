import type {
  AdventureJsonV1,
  SaveAdventureJsonResult,
  StoredAdventurePackage,
} from "@codex/adventure-engine";
import { exportAdventurePackageFile } from "#lib/services/adventure/compiled-adventure-package.js";
import { pendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";
import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import type { AdventureStartDraft } from "./adventure-start-draft.svelte.js";

export type PendingPackageNotice =
  | { kind: "guest-readonly"; pkg: AdventureJsonV1; ownerToken?: string }
  | { kind: "active-conflict"; pkg: AdventureJsonV1; hash: string }
  | {
      kind: "save-error";
      pkg: AdventureJsonV1;
      error: string;
      ownerToken?: string;
    };

type ManagedAdventure = Pick<
  AdventureManager,
  "session" | "readOnly" | "end" | "close"
>;

interface PendingPackageDeps {
  getManager: () => ManagedAdventure | null;
  getVaultId: () => string;
  isGuest: () => boolean;
  isMounted?: () => boolean;
  saveApprovedJson: (
    vaultId: string,
    pkg: AdventureJsonV1,
  ) => Promise<SaveAdventureJsonResult>;
  loadStoredPackage: (
    vaultId: string,
    hash: string,
  ) => Promise<StoredAdventurePackage | null>;
  refreshLibrary: (vaultId: string) => Promise<void> | void;
  draft: Pick<AdventureStartDraft, "fromPackage">;
  notify: (message: string, level?: "success" | "error" | "info") => void;
  service?: Pick<
    typeof pendingAdventurePackageService,
    "peek" | "clear" | "clearIfOwned" | "consumeAndSaveToVault"
  >;
}

/** Coordinates incoming staged Adventure JSON v1 handoffs on `/adventure`. */
export interface AdventurePendingPackageController {
  readonly notice: PendingPackageNotice | null;
  readonly archiving: boolean;
  readonly conflictError: string | null;
  checkAndConsume(): Promise<void>;
  exportStagedPackage(): void;
  dismissNotice(): void;
  archiveAndStartModule(): Promise<void>;
  reset(): void;
}

function hasSessionChanged(
  manager: ManagedAdventure,
  originSessionId: string | null,
  originSessionVaultId: string,
  disallowActive: boolean,
): boolean {
  const current = manager.session;
  if (!current) return false;
  if (
    current.id !== originSessionId ||
    current.vaultId !== originSessionVaultId
  ) {
    return true;
  }
  return disallowActive && current.status === "active";
}

/**
 * Archives the session and reports success by what was committed, not by
 * whether `end()` threw. `end()` persists the archive before releasing the
 * control lease, and a lease-cleanup failure there is thrown after the archive
 * is already saved. Treating that as "not archived" would strand the user on
 * a read-only session with no way to retry, so a committed archive counts as
 * success and only a real archive failure propagates.
 */
async function endAndConfirmArchive(
  manager: ManagedAdventure,
  originSessionId: string | null,
): Promise<void> {
  try {
    await manager.end();
  } catch (error) {
    if (!isArchiveCommitted(manager, originSessionId)) throw error;
  }
}

function isArchiveCommitted(
  manager: ManagedAdventure,
  originSessionId: string | null,
): boolean {
  const session = manager.session;
  return (
    session !== null &&
    session.id === originSessionId &&
    session.status === "archived"
  );
}

/** Handles incoming staged Adventure JSON v1 handoffs on the `/adventure` surface. */
export function createAdventurePendingPackageController(
  deps: PendingPackageDeps,
): AdventurePendingPackageController {
  let notice = $state<PendingPackageNotice | null>(null);
  let archiving = $state(false);
  let conflictError = $state<string | null>(null);
  let processing = false;
  let epoch = 0;
  let archiveOpToken = 0;
  const service = deps.service ?? pendingAdventurePackageService;

  function reset(): void {
    epoch += 1;
    archiveOpToken += 1;
    notice = null;
    conflictError = null;
    archiving = false;
    processing = false;
  }

  function isBaseScopeStale(
    originEpoch: number,
    originVaultId: string,
  ): boolean {
    return (
      epoch !== originEpoch ||
      deps.getVaultId() !== originVaultId ||
      (deps.isMounted ? !deps.isMounted() : false)
    );
  }

  function isManagerStale(
    originManager: ManagedAdventure | undefined,
    allowReadOnly: boolean,
  ): boolean {
    if (!originManager) return false;
    const current = deps.getManager();
    if (!current || current !== originManager) return true;
    return !allowReadOnly && current.readOnly;
  }

  function isVaultScopeStale(
    originEpoch: number,
    originVaultId: string,
    originManager?: ManagedAdventure,
    allowReadOnly = false,
  ): boolean {
    if (deps.isGuest() || isBaseScopeStale(originEpoch, originVaultId)) {
      return true;
    }
    return isManagerStale(originManager, allowReadOnly);
  }

  function didConsumeScopeChange(
    originEpoch: number,
    originVaultId: string,
    originGuest: boolean,
    originManager: ManagedAdventure | undefined,
  ): boolean {
    if (deps.isGuest() !== originGuest) return true;
    if (isBaseScopeStale(originEpoch, originVaultId)) return true;
    return originManager !== undefined && deps.getManager() !== originManager;
  }

  async function applySavedPackage(
    originEpoch: number,
    vaultId: string,
    originManager: ManagedAdventure | undefined,
    saved: {
      package: AdventureJsonV1;
      hash: string;
      readyOnly: boolean;
      acknowledge?: () => void;
    },
  ): Promise<void> {
    // Read-only (another tab holds control) is not staleness here: the package
    // is already saved, so still refresh and show the conflict. The archive
    // action stays disabled until this tab has control.
    if (isVaultScopeStale(originEpoch, vaultId, originManager, true)) return;
    await deps.refreshLibrary(vaultId);
    if (isVaultScopeStale(originEpoch, vaultId, originManager, true)) return;
    if (deps.getManager()?.session) {
      archiveOpToken += 1;
      conflictError = null;
      notice = {
        kind: "active-conflict",
        pkg: saved.package,
        hash: saved.hash,
      };
      saved.acknowledge?.();
      return;
    }
    archiveOpToken += 1;
    notice = null;
    deps.draft.fromPackage(
      saved.package,
      saved.hash,
      saved.package.scenes[0]?.id,
    );
    saved.acknowledge?.();
    if (!saved.readyOnly) {
      deps.notify(
        `Saved "${saved.package.title}" to your Adventure Library.`,
        "success",
      );
    }
  }

  async function handleConsumeOutcome(
    originEpoch: number,
    vaultId: string,
    originManager: ManagedAdventure | undefined,
    result: Awaited<ReturnType<typeof service.consumeAndSaveToVault>>,
  ): Promise<void> {
    if (result.status === "empty") return;
    if (result.status === "guest-blocked") {
      notice = {
        kind: "guest-readonly",
        pkg: result.pkg,
        ...(result.ownerToken ? { ownerToken: result.ownerToken } : {}),
      };
      return;
    }
    if (result.status === "error") {
      notice = {
        kind: "save-error",
        pkg: result.pkg,
        error: result.error,
        ...(result.ownerToken ? { ownerToken: result.ownerToken } : {}),
      };
      deps.notify(result.error, "error");
      return;
    }
    await applySavedPackage(originEpoch, vaultId, originManager, result);
  }

  async function checkAndConsume(): Promise<void> {
    if (processing || !service.peek()) return;
    processing = true;
    const originEpoch = epoch;
    const vaultId = deps.getVaultId();
    const guest = deps.isGuest();
    const originManager = deps.getManager() ?? undefined;
    try {
      const result = await service.consumeAndSaveToVault({
        vaultId,
        isGuest: guest,
        saveApprovedJson: deps.saveApprovedJson,
        loadStoredPackage: deps.loadStoredPackage,
      });
      if (!didConsumeScopeChange(originEpoch, vaultId, guest, originManager)) {
        await handleConsumeOutcome(originEpoch, vaultId, originManager, result);
      }
    } finally {
      if (epoch === originEpoch) processing = false;
    }
  }

  function exportStagedPackage(): void {
    if (!notice) return;
    exportAdventurePackageFile({ package: notice.pkg });
  }

  function dismissNotice(): void {
    archiveOpToken += 1;
    archiving = false;
    if (notice?.kind === "guest-readonly" || notice?.kind === "save-error") {
      if (notice.ownerToken) {
        service.clearIfOwned(notice.ownerToken);
      } else {
        service.clear();
      }
    }
    conflictError = null;
    notice = null;
  }

  function isArchiveCancelled(
    originEpoch: number,
    originVaultId: string,
    originManager: ManagedAdventure,
    originArchiveToken: number,
    allowReadOnly = false,
  ): boolean {
    return (
      archiveOpToken !== originArchiveToken ||
      isVaultScopeStale(
        originEpoch,
        originVaultId,
        originManager,
        allowReadOnly,
      )
    );
  }

  async function archiveAndCloseOrigin(
    originEpoch: number,
    originVaultId: string,
    originManager: ManagedAdventure,
    originSessionId: string | null,
    originSessionVaultId: string,
    originArchiveToken: number,
  ): Promise<boolean> {
    await endAndConfirmArchive(originManager, originSessionId);
    // Real AdventureLifecycleManager.end() sets readOnly = true and session.status = "archived"
    // before close() resets both; allowReadOnly preserves Vault/manager/session guards here.
    if (
      isArchiveCancelled(
        originEpoch,
        originVaultId,
        originManager,
        originArchiveToken,
        true,
      ) ||
      hasSessionChanged(
        originManager,
        originSessionId,
        originSessionVaultId,
        true,
      )
    ) {
      return false;
    }
    await originManager.close();
    if (
      isArchiveCancelled(
        originEpoch,
        originVaultId,
        originManager,
        originArchiveToken,
      ) ||
      hasSessionChanged(
        originManager,
        originSessionId,
        originSessionVaultId,
        false,
      )
    ) {
      return false;
    }
    await deps.refreshLibrary(originVaultId);
    return (
      !isArchiveCancelled(
        originEpoch,
        originVaultId,
        originManager,
        originArchiveToken,
      ) && originManager.session === null
    );
  }

  function captureSessionOrigin(
    originManager: ManagedAdventure,
    conflict: Extract<PendingPackageNotice, { kind: "active-conflict" }>,
  ) {
    const originVaultId = deps.getVaultId();
    const session = originManager.session;
    return {
      originEpoch: epoch,
      archiveToken: ++archiveOpToken,
      originVaultId,
      originManager,
      originSessionId: session ? session.id : null,
      originSessionVaultId: session ? session.vaultId : originVaultId,
      pkg: conflict.pkg,
      hash: conflict.hash,
    };
  }

  function captureArchiveOrigin() {
    if (notice?.kind !== "active-conflict" || archiving) return null;
    const originManager = deps.getManager();
    if (!originManager || originManager.readOnly) return null;
    return captureSessionOrigin(originManager, notice);
  }

  async function archiveAndStartModule(): Promise<void> {
    const origin = captureArchiveOrigin();
    if (!origin) return;
    archiving = true;
    conflictError = null;
    try {
      const completed = await archiveAndCloseOrigin(
        origin.originEpoch,
        origin.originVaultId,
        origin.originManager,
        origin.originSessionId,
        origin.originSessionVaultId,
        origin.archiveToken,
      );
      if (!completed || archiveOpToken !== origin.archiveToken) return;
      notice = null;
      const firstScene = origin.pkg.scenes[0];
      deps.draft.fromPackage(origin.pkg, origin.hash, firstScene?.id);
    } catch {
      if (
        !isArchiveCancelled(
          origin.originEpoch,
          origin.originVaultId,
          origin.originManager,
          origin.archiveToken,
          true,
        )
      ) {
        conflictError = isArchiveCommitted(
          origin.originManager,
          origin.originSessionId,
        )
          ? "Your adventure was archived, but the new module could not be opened. Start it from the Adventure Library."
          : "The current adventure could not be archived. It has not been replaced.";
      }
    } finally {
      if (archiveOpToken === origin.archiveToken) archiving = false;
    }
  }

  return {
    get notice() {
      return notice;
    },
    get archiving() {
      return archiving;
    },
    get conflictError() {
      return conflictError;
    },
    checkAndConsume,
    exportStagedPackage,
    dismissNotice,
    archiveAndStartModule,
    reset,
  };
}
