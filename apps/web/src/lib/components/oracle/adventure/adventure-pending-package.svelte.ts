import type {
  AdventureJsonV1,
  SaveAdventureJsonResult,
} from "@codex/adventure-engine";
import { exportAdventurePackageFile } from "#lib/services/adventure/compiled-adventure-package.js";
import { pendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";
import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import type { AdventureStartDraft } from "./adventure-start-draft.svelte.js";

export type PendingPackageNotice =
  | { kind: "guest-readonly"; pkg: AdventureJsonV1 }
  | { kind: "active-conflict"; pkg: AdventureJsonV1; hash: string }
  | { kind: "save-error"; pkg: AdventureJsonV1; error: string };

interface PendingPackageDeps {
  getManager: () => Pick<
    AdventureManager,
    "session" | "readOnly" | "end" | "close"
  > | null;
  getVaultId: () => string;
  isGuest: () => boolean;
  saveApprovedJson: (
    vaultId: string,
    pkg: AdventureJsonV1,
  ) => Promise<SaveAdventureJsonResult>;
  refreshLibrary: (vaultId: string) => Promise<void> | void;
  draft: Pick<AdventureStartDraft, "fromPackage">;
  notify: (message: string, level?: "success" | "error" | "info") => void;
  service?: Pick<
    typeof pendingAdventurePackageService,
    "peek" | "clear" | "consumeAndSaveToVault"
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
}

/** Handles incoming staged Adventure JSON v1 handoffs on the `/adventure` surface. */
export function createAdventurePendingPackageController(
  deps: PendingPackageDeps,
): AdventurePendingPackageController {
  let notice = $state<PendingPackageNotice | null>(null);
  let archiving = $state(false);
  let conflictError = $state<string | null>(null);
  let processing = false;
  const service = deps.service ?? pendingAdventurePackageService;

  async function applySavedPackage(
    vaultId: string,
    saved: { package: AdventureJsonV1; hash: string; readyOnly: boolean },
  ): Promise<void> {
    if (deps.getVaultId() !== vaultId) return;
    await deps.refreshLibrary(vaultId);
    if (deps.getVaultId() !== vaultId) return;
    const manager = deps.getManager();
    if (manager?.session) {
      conflictError = null;
      notice = {
        kind: "active-conflict",
        pkg: saved.package,
        hash: saved.hash,
      };
      return;
    }
    notice = null;
    deps.draft.fromPackage(
      saved.package,
      saved.hash,
      saved.package.scenes[0]?.id,
    );
    if (!saved.readyOnly) {
      deps.notify(
        `Saved "${saved.package.title}" to your Adventure Library.`,
        "success",
      );
    }
  }

  async function checkAndConsume(): Promise<void> {
    if (processing || !service.peek()) return;
    processing = true;
    try {
      const vaultId = deps.getVaultId();
      const result = await service.consumeAndSaveToVault({
        vaultId,
        isGuest: deps.isGuest(),
        saveApprovedJson: deps.saveApprovedJson,
      });
      if (result.status === "empty") return;
      if (result.status === "guest-blocked") {
        notice = { kind: "guest-readonly", pkg: result.pkg };
        return;
      }
      if (result.status === "error") {
        notice = { kind: "save-error", pkg: result.pkg, error: result.error };
        deps.notify(result.error, "error");
        return;
      }
      await applySavedPackage(vaultId, result);
    } finally {
      processing = false;
    }
  }

  function exportStagedPackage(): void {
    if (!notice) return;
    exportAdventurePackageFile({ package: notice.pkg });
  }

  function dismissNotice(): void {
    if (notice?.kind === "guest-readonly" || notice?.kind === "save-error") {
      service.clear();
    }
    conflictError = null;
    notice = null;
  }

  async function archiveAndStartModule(): Promise<void> {
    if (notice?.kind !== "active-conflict" || archiving) return;
    const manager = deps.getManager();
    if (!manager || manager.readOnly) return;
    const { pkg, hash } = notice;
    archiving = true;
    conflictError = null;
    try {
      await manager.end();
      await manager.close();
      await deps.refreshLibrary(deps.getVaultId());
      notice = null;
      deps.draft.fromPackage(pkg, hash, pkg.scenes[0]?.id);
    } catch {
      conflictError =
        "The current adventure could not be archived. It has not been replaced.";
    } finally {
      archiving = false;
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
  };
}
