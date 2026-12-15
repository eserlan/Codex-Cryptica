import { parseDrafts, type ImportDraft } from "./import-draft.js";
import { pickRootIndex, collectConnections } from "./import-draft-links.js";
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
import { dataUrlToFile } from "#lib/utils/svg-export.js";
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

const PENDING_IMPORT_PROGRESS_KEY = "__codex_pending_import_progress";

type EnsureVaultOutcome =
  | { kind: "ready"; createdNewVault: boolean }
  | { kind: "needs_selection"; vaults: VaultPickerOption[] }
  | {
      kind: "boot_failed";
      failureKind: BrowserStorageFailureKind;
      message: string;
    };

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

function bootFailureKind(
  errorCode: string | null | undefined,
): BrowserStorageFailureKind {
  if (errorCode === "quota_exceeded") return "quota_exceeded";
  if (errorCode === "storage_denied") return "storage_blocked";
  return "unknown";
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

interface ImportProgress {
  fingerprint: string;
  vaultId: string;
  created: Record<number, { id: string; title: string }>;
}

type VaultEntity = (typeof vault.allEntities)[number];

/** Collision-resistant identity without copying the payload into progress. */
async function fingerprintOf(payload: string): Promise<string> {
  const bytes = new TextEncoder().encode(payload);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

const importMarker = (fingerprint: string, index: number) =>
  `__codex_pending_import:${fingerprint}:${index}`;

export class SeoImportService {
  private inFlight: Promise<PendingImportResult> | null = null;
  private readonly now: () => number;
  private readonly claims: PendingImportClaimCoordinator;

  constructor(
    private vaultStore = vault,
    private registryStore = vaultRegistry,
    private storage: StorageLike = strictLocalStorage,
    private mapLinker: EntityMapLinkingService = entityMapLinkingService,
    private win: any = typeof window !== "undefined" ? window : undefined,
    private doc: any = typeof document !== "undefined" ? document : undefined,
    options: SeoImportOptions = {},
  ) {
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

  private readProgress(): ImportProgress | null {
    try {
      const raw = this.storage.getItem(PENDING_IMPORT_PROGRESS_KEY);
      return raw ? (JSON.parse(raw) as ImportProgress) : null;
    } catch {
      return null;
    }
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

      const vaultOutcome = await this.ensureVault(options.targetVaultId);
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

  private loadProgress(fingerprint: string): ImportProgress {
    const vaultId = this.vaultStore.activeVaultId ?? "";
    const saved = this.readProgress();
    return saved?.fingerprint === fingerprint && saved.vaultId === vaultId
      ? { ...saved, created: saved.created ?? {} }
      : { fingerprint, vaultId, created: {} };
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

      const created = await this.importDraft(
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

  private resolveActiveVaultName(): string {
    return (
      this.registryStore.availableVaults.find(
        (v: any) => v.id === this.vaultStore.activeVaultId,
      )?.name ?? this.registryStore.vaultName
    );
  }

  private async cleanupImportMarkersBestEffort(
    progress: ImportProgress,
  ): Promise<void> {
    try {
      await this.removeImportMarkers(progress);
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
    const progress = this.loadProgress(fingerprint);
    // title → entityId map for wiring [[wiki links]] after creation
    const titleToId = new Map<string, string>();
    const allEntities = this.vaultStore.allEntities;
    const isFirstRunVault = createdNewVault || allEntities.length === 0;
    const titles = new Set(
      allEntities.map((entity) => entity.title.toLowerCase()),
    );
    const entitiesByImportMarker = this.findImportedEntities(
      allEntities,
      progress.fingerprint,
    );

    // Keep only batch identity in localStorage. Entity markers are the durable
    // per-entry journal, so checkpoints never rewrite a growing progress blob.
    this.saveProgress(progress);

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

    await this.wireDrafts(drafts, titleToId);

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
      vaultName: this.resolveActiveVaultName(),
      rootTitle: root.title,
      sourceGeneratorType,
      isFirstRunVault,
    };
  }

  private findImportedEntities(
    entities: VaultEntity[],
    fingerprint: string,
  ): Map<string, VaultEntity> {
    const prefix = `__codex_pending_import:${fingerprint}:`;
    const imported = new Map<string, VaultEntity>();
    for (const entity of entities) {
      for (const label of entity.labels ?? []) {
        if (label.startsWith(prefix)) imported.set(label, entity);
      }
    }
    return imported;
  }

  private async importDraft(
    draft: ImportDraft,
    index: number,
    progress: ImportProgress,
    titles: Set<string>,
    entitiesByImportMarker: Map<string, VaultEntity>,
  ): Promise<{ id: string; title: string }> {
    const resumed = progress.created[index];
    if (resumed && this.vaultStore.entities?.[resumed.id]) return resumed;

    const marker = importMarker(progress.fingerprint, index);
    const recovered = entitiesByImportMarker.get(marker);
    const created = recovered
      ? { id: recovered.id, title: recovered.title }
      : await this.createDraft(draft, marker, titles);

    progress.created[index] = created;
    titles.add(created.title.toLowerCase());
    if (!recovered) {
      await this.linkAttachments(draft, created.title, created.id);
    }
    return created;
  }

  private async ensureVaultInitialized(): Promise<EnsureVaultOutcome | null> {
    if (this.vaultStore.isInitialized) return null;
    await this.vaultStore.init();
    const storeWithStatus = this.vaultStore as {
      isInitialized: boolean;
      status?: string;
      errorMessage?: string | null;
      bootDiagnostics?: { errorCode?: string | null };
    };
    if (!storeWithStatus.isInitialized && storeWithStatus.status === "error") {
      const failureKind = bootFailureKind(
        storeWithStatus.bootDiagnostics?.errorCode,
      );
      return {
        kind: "boot_failed",
        failureKind,
        message: formatImportStorageError(
          failureKind,
          storeWithStatus.errorMessage || undefined,
        ),
      };
    }
    return null;
  }

  private async resolveVaultWhenNoneActive(): Promise<EnsureVaultOutcome> {
    await this.registryStore.init();
    if (this.vaultStore.activeVaultId) {
      return { kind: "ready", createdNewVault: false };
    }

    const available = this.registryStore.availableVaults;
    if (available.length === 0) {
      const newVaultId = await this.registryStore.createVault("My Codex Vault");
      await this.vaultStore.switchVault(newVaultId);
      return { kind: "ready", createdNewVault: true };
    }

    if (available.length === 1) {
      await this.vaultStore.switchVault(available[0].id);
      return { kind: "ready", createdNewVault: false };
    }

    return {
      kind: "needs_selection",
      vaults: available.map((v: any) => ({
        id: v.id,
        name: v.name,
        entityCount: v.entityCount,
        lastOpenedAt: v.lastOpenedAt,
      })),
    };
  }

  private async ensureVault(
    targetVaultId?: string,
  ): Promise<EnsureVaultOutcome> {
    const bootFailure = await this.ensureVaultInitialized();
    if (bootFailure) return bootFailure;

    if (targetVaultId) {
      if (this.vaultStore.activeVaultId !== targetVaultId) {
        await this.vaultStore.switchVault(targetVaultId);
      }
      return { kind: "ready", createdNewVault: false };
    }

    if (this.vaultStore.activeVaultId) {
      return { kind: "ready", createdNewVault: false };
    }

    return this.resolveVaultWhenNoneActive();
  }

  private saveProgress(progress: ImportProgress): void {
    const serialized = JSON.stringify({
      fingerprint: progress.fingerprint,
      vaultId: progress.vaultId,
    });
    this.storage.setItem(PENDING_IMPORT_PROGRESS_KEY, serialized);
    if (this.storage.getItem(PENDING_IMPORT_PROGRESS_KEY) !== serialized) {
      throw new Error("Import progress could not be saved. Please retry.");
    }
  }

  private uniqueTitle(base: string, titles: Set<string>): string {
    const taken = (title: string) => titles.has(title.toLowerCase());
    let title = base;
    let counter = 1;
    while (taken(title)) {
      title = `${base} (Imported${counter > 1 ? ` ${counter}` : ""})`;
      counter++;
    }
    return title;
  }

  private async createDraft(
    draft: ImportDraft,
    marker: string,
    titles: Set<string>,
  ): Promise<{ id: string; title: string }> {
    const title = this.uniqueTitle(draft.title, titles);
    const id = await this.vaultStore.createEntity(draft.type, title, {
      content: draft.content.replace(
        /!\[([^\]]*)\]\(\s*(?:https?:)?\/\/[^)]+\)/gi,
        "$1",
      ),
      lore: draft.lore || "",
      labels: [...draft.labels, marker],
      status: draft.status,
      ...(draft.kind ? { kind: draft.kind } : {}),
      ...(draft.discoverySource
        ? { discoverySource: draft.discoverySource }
        : {}),
      systemId: draft.systemId,
      ...(draft.metadata ? { metadata: draft.metadata } : {}),
    });
    return { id, title };
  }

  private async removeImportMarkers(progress: ImportProgress): Promise<void> {
    if (typeof this.vaultStore.updateEntity !== "function") return;
    for (const [index, created] of Object.entries(progress.created)) {
      const entity = this.vaultStore.entities?.[created.id];
      const marker = importMarker(progress.fingerprint, Number(index));
      if (!entity?.labels?.includes(marker)) continue;
      await this.vaultStore.updateEntity(created.id, {
        labels: entity.labels.filter((label: string) => label !== marker),
      });
    }
  }

  /** Best-effort: the entity itself already imported successfully. */
  private async linkAttachments(
    draft: ImportDraft,
    title: string,
    entityId: string,
  ): Promise<void> {
    if (draft.mapImageDataUrl) {
      try {
        const file = dataUrlToFile(draft.mapImageDataUrl, `${title}.png`);
        await this.mapLinker.linkImageToEntity(file, `${title} Map`, entityId);
      } catch (err) {
        console.error("Failed to link generated map image:", err);
      }
    }
    if (
      !draft.assets ||
      typeof this.vaultStore.saveImageToVault !== "function"
    ) {
      return;
    }
    for (const asset of draft.assets) {
      try {
        const file = dataUrlToFile(asset.dataUrl, asset.originalName);
        await this.vaultStore.saveImageToVault(
          file,
          entityId,
          asset.originalName,
        );
      } catch (err) {
        console.error("Failed to save imported Kanka asset:", err);
      }
    }
  }

  /** Sets parents and connections; safe to re-run without duplicating links. */
  private async wireDrafts(
    drafts: ImportDraft[],
    titleToId: Map<string, string>,
  ): Promise<void> {
    for (const draft of drafts) {
      const sourceId = titleToId.get(draft.title.toLowerCase());
      if (!sourceId) continue;
      await this.setParent(draft, sourceId, titleToId);
    }
    for (const draft of drafts) {
      const sourceId = titleToId.get(draft.title.toLowerCase());
      if (!sourceId) continue;
      await this.addConnections(
        sourceId,
        collectConnections(draft, sourceId, titleToId),
      );
    }
  }

  private async setParent(
    draft: ImportDraft,
    sourceId: string,
    titleToId: Map<string, string>,
  ): Promise<void> {
    if (
      !draft.parentReference ||
      typeof this.vaultStore.updateEntity !== "function"
    ) {
      return;
    }
    const parentId = titleToId.get(draft.parentReference.toLowerCase());
    if (!parentId || sourceId === parentId) return;
    try {
      await this.vaultStore.updateEntity(sourceId, { parent: parentId });
    } catch {
      // Non-fatal: the entity itself already imported successfully.
    }
  }

  private async addConnections(
    sourceId: string,
    connections: ReturnType<typeof collectConnections>,
  ): Promise<void> {
    for (const connection of connections) {
      const existing = this.vaultStore.entities?.[sourceId]?.connections;
      if (
        existing?.some(
          (c) =>
            c.target === connection.targetId &&
            c.type === connection.type &&
            c.label === connection.label,
        )
      ) {
        continue;
      }
      try {
        await this.vaultStore.addConnection(
          sourceId,
          connection.targetId,
          connection.type,
          connection.label,
        );
      } catch {
        // Non-fatal: link wiring is best-effort
      }
    }
  }
}

export const seoImportService = new SeoImportService();
