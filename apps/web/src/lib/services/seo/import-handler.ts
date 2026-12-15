import { ImportEntities } from "./import-entities.js";
import { ImportConnections } from "./import-connections.js";
import { ImportAttachments } from "./import-attachments.js";
import {
  ImportProgressJournal,
  PENDING_IMPORT_PROGRESS_KEY,
  fingerprintOf,
  type ImportProgress,
  type VaultEntity,
} from "./import-progress.js";
import { ImportVault } from "./import-vault.js";
import { parseDrafts, type ImportDraft } from "./import-draft.js";
import { pickRootIndex } from "./import-draft-links.js";
import type {
  CheckPendingImportOptions,
  DiscardPendingImportResult,
  PendingImportResult,
  SeoImportOptions,
  VaultPickerOption,
} from "./import-types.js";
export { ImportDraftSchema, type ImportDraft } from "./import-draft.js";
export type {
  CheckPendingImportOptions,
  DiscardPendingImportResult,
  PendingImportResult,
  SeoImportOptions,
  VaultPickerOption,
} from "./import-types.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import {
  entityMapLinkingService,
  type EntityMapLinkingService,
} from "#lib/services/entity-map-linking.js";
import {
  classifyStorageError,
  formatImportStorageError,
  strictLocalStorage,
  type BrowserStorageFailureKind,
} from "./storage-errors.js";
import {
  PENDING_IMPORT_KEY,
  PendingImportClaimCoordinator,
} from "./pending-import-claim.js";

function toFailedResult(
  failureKind: BrowserStorageFailureKind,
  message: string,
): PendingImportResult {
  return {
    status: "failed",
    ...(failureKind !== "unknown" ? { failureKind } : {}),
    message,
  };
}

function buildVaultSelectionResult(
  drafts: ImportDraft[],
  vaults: VaultPickerOption[],
): PendingImportResult {
  const rootIndex = pickRootIndex(drafts);
  return {
    status: "needs_vault_selection",
    vaults,
    draftSummary: {
      count: drafts.length,
      rootTitle: drafts[rootIndex].title,
    },
  };
}

export class SeoImportService {
  private readonly entities: ImportEntities;
  private readonly connections: ImportConnections;
  private readonly journal: ImportProgressJournal;
  private readonly destination: ImportVault;
  private inFlight: Promise<PendingImportResult> | null = null;
  private readonly now: () => number;
  private readonly claims: PendingImportClaimCoordinator;

  constructor(
    private vaultStore = vault,
    registryStore = vaultRegistry,
    private storage: StorageLike = strictLocalStorage,
    mapLinker: EntityMapLinkingService = entityMapLinkingService,
    private win: any = typeof window !== "undefined" ? window : undefined,
    private doc: any = typeof document !== "undefined" ? document : undefined,
    options: SeoImportOptions = {},
  ) {
    this.entities = new ImportEntities(
      vaultStore,
      new ImportAttachments(vaultStore, mapLinker),
    );
    this.connections = new ImportConnections(vaultStore);
    this.journal = new ImportProgressJournal(vaultStore, storage);
    this.destination = new ImportVault(vaultStore, registryStore);
    this.now = options.clock ?? (() => Date.now());
    this.claims = new PendingImportClaimCoordinator(
      () => this.storage,
      options,
    );
  }

  /** Removes the pending draft, its progress record, and any active claim. */
  discardPendingImport(): DiscardPendingImportResult {
    if (!this.storage) return { ok: true };
    try {
      this.storage.removeItem(PENDING_IMPORT_KEY);
    } catch (err) {
      const failureKind = classifyStorageError(err);
      return {
        ok: false,
        failureKind,
        message: formatImportStorageError(
          failureKind,
          err instanceof Error ? err.message : undefined,
        ),
      };
    }
    try {
      this.storage.removeItem(PENDING_IMPORT_PROGRESS_KEY);
      this.claims.clear();
    } catch {
      // Best-effort cleanup of auxiliary keys once the payload itself is gone.
    }
    this.claims.broadcastOutcome({ type: "discarded" });
    return { ok: true };
  }

  /**
   * Imports the pending draft from storage, if any. A failure keeps the
   * draft so it can be retried; calls made while one runs share its promise.
   */
  checkAndHandlePendingImport(
    options: CheckPendingImportOptions = {},
  ): Promise<PendingImportResult> {
    this.inFlight ??= this.run(options).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private hasHandoffQuery(): boolean {
    const search = this.win?.location?.search;
    if (typeof search !== "string" || !search) return false;
    const params = new URLSearchParams(search);
    const medium = params.get("utm_medium");
    const source = params.get("utm_source") ?? "";
    return (
      medium === "save-to-vault" ||
      medium === "save-all" ||
      source.startsWith("generator-") ||
      source.startsWith("importer-")
    );
  }

  private readPendingPayload(
    options: CheckPendingImportOptions,
    hadHandoffQuery: boolean,
  ):
    | { status: "ok"; payload: string }
    | { status: "stop"; result: PendingImportResult } {
    try {
      const payload = this.storage.getItem(PENDING_IMPORT_KEY);
      return payload
        ? { status: "ok", payload }
        : { status: "stop", result: { status: "none" } };
    } catch (err) {
      const failureKind = classifyStorageError(err);
      const isColdVisitBlockedStorage =
        !hadHandoffQuery &&
        !options.isRetry &&
        !options.targetVaultId &&
        this.storage === strictLocalStorage &&
        failureKind === "storage_blocked";
      if (isColdVisitBlockedStorage) {
        // Do not surface a false pending-draft alert on normal visits to `/`
        // in browsers that block site storage globally.
        return { status: "stop", result: { status: "none" } };
      }
      return {
        status: "stop",
        result: toFailedResult(
          failureKind,
          formatImportStorageError(
            failureKind,
            err instanceof Error ? err.message : undefined,
          ),
        ),
      };
    }
  }

  private async run(
    options: CheckPendingImportOptions,
  ): Promise<PendingImportResult> {
    if (!this.win || !this.storage) {
      return { status: "none" };
    }

    const hadHandoffQuery = this.hasHandoffQuery();
    this.cleanAddressBar();

    const pending = this.readPendingPayload(options, hadHandoffQuery);
    if (pending.status === "stop") return pending.result;

    const drafts = parseDrafts(pending.payload);
    if (!drafts) {
      this.discardPendingImport();
      return { status: "invalid" };
    }

    const fingerprint = await fingerprintOf(pending.payload);
    return this.runClaimedImport(drafts, fingerprint, options);
  }

  private async runClaimedImport(
    drafts: ImportDraft[],
    fingerprint: string,
    options: CheckPendingImportOptions,
  ): Promise<PendingImportResult> {
    let claimed = false;

    try {
      claimed = this.claims.tryAcquire(fingerprint);
      if (!claimed) {
        return { status: "claimed" };
      }

      const vaultOutcome = await this.destination.ensureVault(
        options.targetVaultId,
      );
      if (!this.claims.isOwned(fingerprint)) {
        return { status: "claimed" };
      }
      if (vaultOutcome.kind === "boot_failed") {
        return toFailedResult(vaultOutcome.failureKind, vaultOutcome.message);
      }
      if (vaultOutcome.kind === "needs_selection") {
        return buildVaultSelectionResult(drafts, vaultOutcome.vaults);
      }

      return await this.importDrafts(
        drafts,
        fingerprint,
        vaultOutcome.createdNewVault,
      );
    } catch (err) {
      console.error("Failed to import pending SEO draft:", err);
      const failureKind = classifyStorageError(err);
      return toFailedResult(
        failureKind,
        formatImportStorageError(
          failureKind,
          err instanceof Error ? err.message : "Import failed",
        ),
      );
    } finally {
      if (claimed) {
        this.claims.release(fingerprint);
      }
    }
  }

  /** Removes UTM query parameters from the address bar if present. */
  private cleanAddressBar(): void {
    if (this.win.history && this.win.location?.search?.includes("utm_source")) {
      const cleanUrl = this.win.location.pathname + this.win.location.hash;
      this.win.history.replaceState({}, this.doc?.title || "", cleanUrl);
    }
  }

  private assertOrRenewClaim(
    fingerprint: string,
    lastRenewedAt: number,
    renewIntervalMs: number,
  ): number | null {
    const now = this.now();
    if (now - lastRenewedAt >= renewIntervalMs) {
      return this.claims.renew(fingerprint) ? now : null;
    }
    return this.claims.isOwned(fingerprint) ? lastRenewedAt : null;
  }

  private async createDraftBatch(
    drafts: ImportDraft[],
    progress: ImportProgress,
    titleToId: Map<string, string>,
    titles: Set<string>,
    entitiesByImportMarker: Map<string, VaultEntity>,
  ): Promise<boolean> {
    let lastRenewedAt = this.now();
    const renewIntervalMs = Math.max(
      1_000,
      Math.floor(this.claims.claimTtlMs / 3),
    );

    for (const [index, draft] of drafts.entries()) {
      const renewedAt = this.assertOrRenewClaim(
        progress.fingerprint,
        lastRenewedAt,
        renewIntervalMs,
      );
      if (renewedAt === null) {
        return false;
      }
      lastRenewedAt = renewedAt;

      const created = await this.entities.importDraft(
        draft,
        index,
        progress,
        titles,
        entitiesByImportMarker,
      );
      titleToId.set(created.title.toLowerCase(), created.id);
      // Also index by original draft title in case it was de-duped
      titleToId.set(draft.title.toLowerCase(), created.id);
    }
    return true;
  }

  private async cleanupImportMarkersBestEffort(
    progress: ImportProgress,
  ): Promise<void> {
    try {
      await this.journal.removeImportMarkers(progress);
    } catch (err) {
      // The import is complete. Marker cleanup is best-effort and must not
      // make the consumed batch replayable.
      console.error("Failed to clean up imported entity markers:", err);
    }
  }

  private async importDrafts(
    drafts: ImportDraft[],
    fingerprint: string,
    createdNewVault: boolean,
  ): Promise<PendingImportResult> {
    const progress = this.journal.loadProgress(fingerprint);
    // title → entityId map for wiring [[wiki links]] after creation
    const titleToId = new Map<string, string>();
    const allEntities = this.vaultStore.allEntities;
    const isFirstRunVault = createdNewVault || allEntities.length === 0;
    const titles = new Set(
      allEntities.map((entity) => entity.title.toLowerCase()),
    );
    const entitiesByImportMarker = this.journal.findImportedEntities(
      allEntities,
      progress.fingerprint,
    );

    // Keep only batch identity in localStorage. Entity markers are the durable
    // per-entry journal, so checkpoints never rewrite a growing progress blob.
    this.journal.saveProgress(progress);

    const batchCompleted = await this.createDraftBatch(
      drafts,
      progress,
      titleToId,
      titles,
      entitiesByImportMarker,
    );
    if (!batchCompleted) {
      return { status: "claimed" };
    }

    await this.connections.wireDrafts(drafts, titleToId);

    const rootIndex = pickRootIndex(drafts);
    const root = progress.created[rootIndex];
    const sourceGeneratorType =
      drafts[rootIndex]?.sourceGeneratorType ??
      drafts.find((d) => d.sourceGeneratorType)?.sourceGeneratorType ??
      null;
    // Consume the retry payload before removing its per-entity recovery
    // markers. A marker update can mutate memory and then fail to persist; if
    // the payload remained, a same-tab retry could no longer find that entry.
    const discardResult = this.discardPendingImport();
    if (!discardResult.ok) {
      return toFailedResult(discardResult.failureKind, discardResult.message);
    }
    this.claims.broadcastOutcome({ type: "imported", fingerprint });
    await this.cleanupImportMarkersBestEffort(progress);
    this.vaultStore.selectedEntityId = root.id;

    return {
      status: "imported",
      rootId: root.id,
      count: drafts.length,
      vaultName: this.destination.resolveActiveVaultName(),
      rootTitle: root.title,
      sourceGeneratorType,
      isFirstRunVault,
    };
  }
}

export const seoImportService = new SeoImportService();
