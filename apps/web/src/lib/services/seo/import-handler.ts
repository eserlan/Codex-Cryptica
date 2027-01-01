import {
  ImportHandoff,
  STALE_PENDING_IMPORT_MESSAGE,
  importFailure,
  toFailedResult,
} from "./import-handoff.js";
import { ImportEntities } from "./import-entities.js";
import { ImportConnections } from "./import-connections.js";
import { ImportAttachments } from "./import-attachments.js";
import {
  ImportProgressJournal,
  fingerprintOf,
  type ImportProgress,
  type VaultEntity,
} from "./import-progress.js";
import { ImportVault } from "./import-vault.js";
import { parseDrafts, type ImportDraft } from "./import-draft.js";
import { pickRootIndex } from "./import-draft-links.js";
import type {
  CheckPendingImportOptions,
  DiscardPendingImportOptions,
  DiscardPendingImportResult,
  ExecuteClaimedPendingAdventureResult,
  PendingImportResult,
  SeoImportOptions,
  VaultPickerOption,
} from "./import-types.js";
export { ImportDraftSchema } from "./import-draft.js";
export type {
  CheckPendingImportOptions,
  DiscardPendingImportOptions,
  DiscardPendingImportResult,
  ExecuteClaimedPendingAdventureResult,
  PendingImportResult,
  SeoImportOptions,
  VaultPickerOption,
} from "./import-types.js";
import {
  getPendingAdventureTitle,
  parsePendingAdventureEnvelope,
  type PendingAdventureEnvelope,
} from "./pending-adventure-handoff.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import {
  entityMapLinkingService,
  type EntityMapLinkingService,
} from "#lib/services/entity-map-linking.js";
import { strictLocalStorage } from "./storage-errors.js";
import {
  executeClaimedPendingAdventureTask,
  type RunClaimedPendingAdventureFn,
} from "./pending-adventure-execution.js";
import { PendingImportClaimCoordinator } from "./pending-import-claim.js";

function buildVaultSelectionResult(
  drafts: ImportDraft[],
  vaults: VaultPickerOption[],
  fingerprint: string,
): PendingImportResult {
  const rootIndex = pickRootIndex(drafts);
  return {
    status: "needs_vault_selection",
    vaults,
    draftSummary: {
      count: drafts.length,
      rootTitle: drafts[rootIndex].title,
    },
    fingerprint,
  };
}

export class SeoImportService {
  private readonly handoff: ImportHandoff;
  private readonly entities: ImportEntities;
  private readonly connections: ImportConnections;
  private readonly journal: ImportProgressJournal;
  private readonly destination: ImportVault;
  private inFlight: Promise<PendingImportResult> | null = null;
  private readonly now: () => number;
  private readonly claims: PendingImportClaimCoordinator;
  private readonly stagedRawPayloads = new Map<string, string>();

  constructor(
    private vaultStore = vault,
    registryStore = vaultRegistry,
    private storage: StorageLike = strictLocalStorage,
    private mapLinker: EntityMapLinkingService = entityMapLinkingService,
    private win: any = typeof window !== "undefined" ? window : undefined,
    doc: any = typeof document !== "undefined" ? document : undefined,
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
    this.handoff = new ImportHandoff(storage, this.claims, win, doc);
  }

  private rememberStagedPayload(fingerprint: string, payload: string): void {
    if (this.stagedRawPayloads.has(fingerprint)) {
      this.stagedRawPayloads.delete(fingerprint);
    } else if (this.stagedRawPayloads.size >= 8) {
      const oldest = this.stagedRawPayloads.keys().next().value;
      if (oldest !== undefined) this.stagedRawPayloads.delete(oldest);
    }
    this.stagedRawPayloads.set(fingerprint, payload);
  }

  /** Removes the pending draft when it matches `expected`, plus its progress and claim. */
  discardPendingImport(
    expected?: DiscardPendingImportOptions,
  ): DiscardPendingImportResult {
    if (
      !expected ||
      (expected.expectedRawPayload === undefined && !expected.fingerprint)
    ) {
      this.stagedRawPayloads.clear();
      return this.handoff.discardPendingImport(expected);
    }
    const raw =
      expected.expectedRawPayload !== undefined
        ? expected.expectedRawPayload
        : this.stagedRawPayloads.get(expected.fingerprint!);
    if (raw === undefined) {
      return {
        ok: false,
        failureKind: "unknown",
        stale: true,
        message: STALE_PENDING_IMPORT_MESSAGE,
      };
    }
    const result = this.handoff.discardPendingImport({
      ...expected,
      expectedRawPayload: raw,
    });
    if (expected.fingerprint && (result.ok || result.stale)) {
      this.stagedRawPayloads.delete(expected.fingerprint);
    }
    return result;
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

  /**
   * Runs an explicit adventure materialisation under the single-tab claim
   * lock, consuming `__codex_pending_import` and choices only on success.
   */
  executeClaimedPendingAdventure<T>(
    fingerprint: string,
    packageId: string,
    runMaterialisation: RunClaimedPendingAdventureFn<T>,
  ): Promise<ExecuteClaimedPendingAdventureResult<T>> {
    return executeClaimedPendingAdventureTask(
      {
        storage: this.storage,
        claims: this.claims,
        handoff: this.handoff,
        stagedRawPayloads: this.stagedRawPayloads,
        now: this.now,
        isFirstRunVault: () => this.vaultStore.allEntities.length === 0,
        resolveVaultName: () => this.destination.resolveActiveVaultName(),
      },
      fingerprint,
      packageId,
      runMaterialisation,
    );
  }

  private async run(
    options: CheckPendingImportOptions,
  ): Promise<PendingImportResult> {
    if (!this.win || !this.storage) {
      return { status: "none" };
    }

    const hadHandoffQuery = this.handoff.hasHandoffQuery();
    this.handoff.cleanAddressBar();

    const pending = this.handoff.readPendingPayload(options, hadHandoffQuery);
    if (pending.status === "stop") return pending.result;

    const adventureParsed = parsePendingAdventureEnvelope(pending.payload);
    if (adventureParsed.status === "invalid") {
      this.discardPendingImport({
        expectedRawPayload: pending.payload,
        ...(adventureParsed.packageId
          ? { choicesPackageId: adventureParsed.packageId }
          : {}),
      });
      return { status: "invalid", message: adventureParsed.message };
    }
    if (adventureParsed.status === "ok") {
      const fingerprint = await fingerprintOf(pending.payload);
      this.rememberStagedPayload(fingerprint, pending.payload);
      return this.preparePendingAdventure(
        adventureParsed.envelope,
        fingerprint,
        options,
      );
    }

    const drafts = parseDrafts(pending.payload);
    if (!drafts) {
      this.discardPendingImport({ expectedRawPayload: pending.payload });
      return { status: "invalid" };
    }

    const fingerprint = await fingerprintOf(pending.payload);
    this.rememberStagedPayload(fingerprint, pending.payload);
    return this.runClaimedImport(drafts, fingerprint, pending.payload, options);
  }

  private async withClaimedVault(
    fingerprint: string,
    options: CheckPendingImportOptions,
    errorContext: string,
    onSelection: (vaults: VaultPickerOption[]) => PendingImportResult,
    onReady: (createdNewVault: boolean) => Promise<PendingImportResult>,
    packageId?: string,
  ): Promise<PendingImportResult> {
    let claimed = false;
    const identity = { fingerprint, ...(packageId ? { packageId } : {}) };

    try {
      claimed = this.claims.tryAcquire(fingerprint);
      if (!claimed) {
        return { status: "claimed" };
      }

      const vaultOutcome = await this.destination.ensureVault(
        options.targetVaultId,
      );
      if (!this.claims.isActivelyOwned(fingerprint)) {
        return { status: "claimed" };
      }
      if (vaultOutcome.kind === "boot_failed") {
        return toFailedResult(
          vaultOutcome.failureKind,
          vaultOutcome.message,
          identity,
        );
      }
      if (vaultOutcome.kind === "needs_selection") {
        return onSelection(vaultOutcome.vaults);
      }

      return await onReady(vaultOutcome.createdNewVault);
    } catch (err) {
      console.error(errorContext, err);
      const { failureKind, message } = importFailure(err, "Import failed");
      return toFailedResult(failureKind, message, identity);
    } finally {
      if (claimed) {
        this.claims.release(fingerprint);
      }
    }
  }

  private preparePendingAdventure(
    envelope: PendingAdventureEnvelope,
    fingerprint: string,
    options: CheckPendingImportOptions,
  ): Promise<PendingImportResult> {
    return this.withClaimedVault(
      fingerprint,
      options,
      "Failed to prepare pending adventure:",
      (vaults) => ({
        status: "needs_vault_selection",
        vaults,
        draftSummary: {
          count: 1,
          rootTitle: getPendingAdventureTitle(envelope),
        },
        fingerprint,
        packageId: envelope.packageId,
      }),
      async () => {
        const vaults = await this.destination.listAvailableVaults();
        if (!this.claims.isActivelyOwned(fingerprint)) {
          return { status: "claimed" };
        }
        return {
          status: "needs_adventure_confirmation",
          envelope,
          vaults,
          activeVaultId: this.vaultStore.activeVaultId ?? null,
          activeVaultName: this.destination.resolveActiveVaultName(),
          fingerprint,
        };
      },
      envelope.packageId,
    );
  }

  private runClaimedImport(
    drafts: ImportDraft[],
    fingerprint: string,
    expectedRawPayload: string,
    options: CheckPendingImportOptions,
  ): Promise<PendingImportResult> {
    return this.withClaimedVault(
      fingerprint,
      options,
      "Failed to import pending SEO draft:",
      (vaults) => buildVaultSelectionResult(drafts, vaults, fingerprint),
      (createdNewVault) =>
        this.importDrafts(
          drafts,
          fingerprint,
          expectedRawPayload,
          createdNewVault,
        ),
    );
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
    return this.claims.isActivelyOwned(fingerprint) ? lastRenewedAt : null;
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
    expectedRawPayload: string,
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

    return this.finishImport(
      drafts,
      progress,
      expectedRawPayload,
      isFirstRunVault,
    );
  }

  private async finishImport(
    drafts: ImportDraft[],
    progress: ImportProgress,
    expectedRawPayload: string,
    isFirstRunVault: boolean,
  ): Promise<PendingImportResult> {
    const fingerprint = progress.fingerprint;
    if (!this.claims.isActivelyOwned(fingerprint)) {
      return { status: "claimed" };
    }
    const rootIndex = pickRootIndex(drafts);
    const root = progress.created[rootIndex];
    const sourceGeneratorType =
      drafts[rootIndex]?.sourceGeneratorType ??
      drafts.find((d) => d.sourceGeneratorType)?.sourceGeneratorType ??
      null;
    // Consume the retry payload before removing its per-entity recovery
    // markers. A marker update can mutate memory and then fail to persist; if
    // the payload remained, a same-tab retry could no longer find that entry.
    const discardResult = this.handoff.consumePendingImport({
      broadcast: "imported",
      fingerprint,
      expectedRawPayload,
    });
    if (!discardResult.ok) {
      if (!discardResult.stale) {
        return toFailedResult(
          discardResult.failureKind,
          discardResult.message,
          { fingerprint },
        );
      }
      this.journal.clearProgressIfMatches(fingerprint);
    }
    this.stagedRawPayloads.delete(fingerprint);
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
