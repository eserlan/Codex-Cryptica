import type { Edge, Node } from "@xyflow/svelte";
import type { Canvas } from "@codex/canvas-engine";
import type { Entity } from "schema";
import {
  adventureJsonToCompileInputFromCanvas,
  buildCanvasCompileInput,
} from "./canvas-package-input.js";
import {
  compileAdventureForExport,
  exportAdventurePackageFile,
} from "#lib/services/adventure/compiled-adventure-package.js";
import { adventurePackageRepository } from "#lib/services/adventure/adventure-package-storage.js";
import { pendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";
import {
  configureAdventureRepository,
  type VaultHandleSource,
} from "#lib/services/adventure/configure-adventure-repository.js";

export interface AdventureCanvasPackageDeps {
  getCanvas: () => Canvas | undefined;
  getSourceEntity: () => Entity | undefined;
  getNodes: () => Node[];
  getEdges: () => Edge[];
  vault: VaultHandleSource & {
    activeVaultId?: string | null;
    isGuest?: boolean;
  };
  notify?: (message: string, level?: "success" | "error" | "info") => void;
  navigate: () => Promise<void> | void;
  compile?: typeof compileAdventureForExport;
  exportFile?: typeof exportAdventurePackageFile;
  configureRepository?: typeof configureAdventureRepository;
  saveApprovedJson?: typeof adventurePackageRepository.saveApprovedJson;
  stageReadyStart?: typeof pendingAdventurePackageService.stageReadyStart;
  clearStaged?: typeof pendingAdventurePackageService.clear;
}

/** Coordinates Adventure JSON v1 export and Save & Play Full Module on Adventure Canvas. */
export function useAdventureCanvasPackage(deps: AdventureCanvasPackageDeps) {
  let busy = $state<"export" | "play" | null>(null);
  let error = $state<string | null>(null);

  const compile = deps.compile ?? compileAdventureForExport;
  const exportFile = deps.exportFile ?? exportAdventurePackageFile;
  const configureRepo =
    deps.configureRepository ?? configureAdventureRepository;
  const saveApproved =
    deps.saveApprovedJson ??
    ((vaultId, pkg) =>
      adventurePackageRepository.saveApprovedJson(vaultId, pkg));
  const stageReady =
    deps.stageReadyStart ??
    ((pkg, hash, slug) =>
      pendingAdventurePackageService.stageReadyStart(pkg, hash, slug));
  const clearStaged =
    deps.clearStaged ?? (() => pendingAdventurePackageService.clear());

  async function compileCurrentCanvas() {
    const input = buildCanvasCompileInput(
      deps.getCanvas(),
      deps.getNodes(),
      deps.getEdges(),
      deps.getSourceEntity(),
    );
    if (!input) {
      return {
        ok: false as const,
        error:
          "Add adventure nodes or open a linked scenario before compiling.",
      };
    }
    return compile(adventureJsonToCompileInputFromCanvas(input));
  }

  function isScopeStale(
    canvasId: string | undefined,
    vaultId?: string,
  ): boolean {
    if (deps.getCanvas()?.id !== canvasId) return true;
    if (!vaultId) return false;
    return deps.vault.activeVaultId !== vaultId || Boolean(deps.vault.isGuest);
  }

  function failInScope(
    message: string,
    canvasId: string | undefined,
    vaultId?: string,
  ): void {
    if (isScopeStale(canvasId, vaultId)) return;
    error = message;
    deps.notify?.(message, "error");
  }

  async function exportJson(): Promise<void> {
    if (busy) return;
    const canvasId = deps.getCanvas()?.id;
    busy = "export";
    error = null;
    try {
      const compiled = await compileCurrentCanvas();
      if (isScopeStale(canvasId)) return;
      if (!compiled.ok) {
        failInScope(compiled.error, canvasId);
        return;
      }
      const { filename } = exportFile(compiled);
      deps.notify?.(`Exported ${filename}.`, "success");
    } catch {
      failInScope(
        "Could not compile this canvas into Adventure JSON v1.",
        canvasId,
      );
    } finally {
      busy = null;
    }
  }

  async function compileAndStage(
    canvasId: string | undefined,
    vaultId: string,
  ): Promise<boolean> {
    const compiled = await compileCurrentCanvas();
    if (isScopeStale(canvasId, vaultId)) return false;
    if (!compiled.ok) {
      failInScope(compiled.error, canvasId, vaultId);
      return false;
    }
    configureRepo(deps.vault);
    const saved = await saveApproved(vaultId, compiled.package);
    if (isScopeStale(canvasId, vaultId)) return false;
    const staged = stageReady(saved.package, saved.hash, "adventure-canvas");
    if (!staged.ok) {
      failInScope(staged.error, canvasId, vaultId);
      return false;
    }
    return true;
  }

  async function navigateStagedAdventure(
    canvasId: string | undefined,
    vaultId: string,
  ): Promise<void> {
    try {
      await deps.navigate();
    } catch {
      if (!isScopeStale(canvasId, vaultId)) clearStaged();
      failInScope(
        "Could not open Adventure Mode right now.",
        canvasId,
        vaultId,
      );
    }
  }

  async function saveAndPlayFullModule(): Promise<void> {
    if (busy) return;
    const vaultId = deps.vault.activeVaultId;
    const canvasId = deps.getCanvas()?.id;
    if (!vaultId || deps.vault.isGuest) {
      error =
        "Open an owner Vault before saving this module to Adventure Mode.";
      deps.notify?.(error, "error");
      return;
    }
    busy = "play";
    error = null;
    try {
      if (await compileAndStage(canvasId, vaultId)) {
        await navigateStagedAdventure(canvasId, vaultId);
      }
    } catch {
      failInScope(
        "Could not save this module to your Vault Adventure Library.",
        canvasId,
        vaultId,
      );
    } finally {
      busy = null;
    }
  }

  return {
    get busy() {
      return busy;
    },
    get error() {
      return error;
    },
    exportJson,
    saveAndPlayFullModule,
  };
}
