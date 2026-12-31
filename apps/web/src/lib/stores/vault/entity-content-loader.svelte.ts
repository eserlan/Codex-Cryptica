import { vaultEventBus } from "./events.svelte";
import type { LocalEntity } from "./types";
import { debugStore } from "../debug.svelte";
import { cacheService } from "../../services/cache.svelte";
import { VaultGraphAnalysisLimitError } from "schema";
import { getDirHandle, readFileAsText } from "../../utils/opfs";
import { parseMarkdown, sanitizeId } from "../../utils/markdown";
import { VaultRepository } from "@codex/vault-engine";
import { systemClock } from "#lib/utils/runtime-deps.js";

/**
 * Lazy content loads read a file's frontmatter to RESTORE metadata that was
 * never hydrated in memory — but the file can be stale relative to the live
 * entity (e.g. a label the user just applied whose debounced save hasn't hit
 * disk yet). Only fill in keys that are absent/undefined in memory so we never
 * clobber fresher in-memory edits with stale disk values.
 */
export function restoreMissingMetadata(
  entity: Record<string, unknown>,
  diskMetadata: Record<string, unknown>,
): Record<string, unknown> {
  const restored: Record<string, unknown> = {};
  for (const key of Object.keys(diskMetadata)) {
    const value = diskMetadata[key];
    // An empty value on disk (`tags: []`) says nothing a missing key does not.
    // Treating it as a restore made every first content load look like a
    // metadata change, which rebuilt the whole graph (see isEmptyMetadataValue).
    if (value === undefined || isEmptyMetadataValue(value)) continue;
    if (!(key in entity) || entity[key] === undefined) {
      restored[key] = value;
    }
  }
  return restored;
}

/** `null`, `""` and `[]` carry no information over an absent key. */
function isEmptyMetadataValue(value: unknown): boolean {
  return (
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** Drops the id, sanitizes the parent and strips undefined values from disk frontmatter. */
function normalizeDiskMetadata(
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const normalized: Record<string, unknown> = { ...(metadata || {}) };
  delete normalized.id;
  if (normalized.parent) {
    normalized.parent = sanitizeId(normalized.parent as string);
  }
  for (const key of Object.keys(normalized)) {
    if (normalized[key] === undefined) delete normalized[key];
  }
  return normalized;
}

/** Loaded prose merged onto a record, restoring disk metadata missing from memory. */
function mergeLoadedContent(
  base: LocalEntity,
  diskMetadata: Record<string, unknown> | undefined,
  content: string,
  lore: string,
): { entity: LocalEntity; metadataRestored: boolean } {
  const restored = restoreMissingMetadata(
    base as unknown as Record<string, unknown>,
    normalizeDiskMetadata(diskMetadata),
  );
  return {
    entity: {
      ...base,
      ...restored,
      content,
      lore,
      contentLoaded: true,
    } as LocalEntity,
    metadataRestored: Object.keys(restored).length > 0,
  };
}

export interface ContentLoaderDependencies {
  repository: VaultRepository;
  activeVaultId: () => string | null;
  isGuest: () => boolean;
  getGuestFile?: (path: string) => Promise<Blob>;
  getActiveVaultHandle: () => Promise<FileSystemDirectoryHandle | undefined>;
  getActiveFolderHandle: () => Promise<FileSystemDirectoryHandle | undefined>;
}

export class EntityContentLoader {
  private _contentLoadedIds = $state(new Set<string>());
  private _contentVerifiedIds = $state(new Set<string>());
  private _loadingPromises = new Map<string, Promise<void>>();
  private _unsubscribe: () => void;
  private _onMetadataRestored?: (
    oldEntity: LocalEntity,
    newEntity: LocalEntity,
  ) => void;
  private _onContentUpdated?: (id: string) => void;

  constructor(private deps: ContentLoaderDependencies) {
    this._unsubscribe = vaultEventBus.subscribe((event) => {
      if (event.type === "VAULT_OPENING") {
        this._contentLoadedIds.clear();
        this._contentVerifiedIds.clear();
      }
      if (event.type === "SYNC_CHUNK_READY") {
        for (const id of event.newOrChangedIds) {
          const entity = event.entities[id];
          if (entity && entity.contentLoaded !== false && entity.content) {
            this._contentLoadedIds.add(id);
            this._contentVerifiedIds.add(id);
          }
        }
      }
    }, "entity-store-content-tracker");
  }

  destroy() {
    this._unsubscribe();
  }

  /**
   * Content loads write the repository record directly, bypassing index
   * maintenance. That is intended for prose, but metadata restored from disk
   * (labels, parent, images, …) must still reach the secondary and graph
   * indexes, so the owning store registers a handler for that case.
   */
  registerStoreCallbacks(callbacks: {
    onMetadataRestored?: (
      oldEntity: LocalEntity,
      newEntity: LocalEntity,
    ) => void;
    onContentUpdated?: (id: string) => void;
  }) {
    this._onMetadataRestored = callbacks.onMetadataRestored;
    this._onContentUpdated = callbacks.onContentUpdated;
  }

  get entities(): Record<string, LocalEntity> {
    return this.deps.repository.entities as Record<string, LocalEntity>;
  }

  isContentLoaded(id: string): boolean {
    const entity = this.entities[id];
    if (entity?.contentLoaded === false) return false;
    return this._contentLoadedIds.has(id) || entity?.contentLoaded === true;
  }

  isContentVerified(id: string): boolean {
    const entity = this.entities[id];
    if (entity?.contentLoaded === false) return false;
    return this._contentVerifiedIds.has(id);
  }

  markContentLoaded(id: string) {
    this._contentLoadedIds.add(id);
    this._contentVerifiedIds.add(id);
    this._onContentUpdated?.(id);
  }

  unmarkContentLoaded(id: string) {
    this._contentLoadedIds.delete(id);
    this._contentVerifiedIds.delete(id);
  }

  private markContentCacheHit(id: string) {
    this._contentLoadedIds.add(id);
    this._onContentUpdated?.(id);
  }

  async loadEntityContent(id: string): Promise<void> {
    if (!id) return;

    // 1. Return existing in-flight promise if available (Deduplication)
    const existing = this._loadingPromises.get(id);
    if (existing) return existing;

    const currentEntity = this.entities[id];
    if (!currentEntity) return;

    const isGuest = this.deps.isGuest();
    if (
      this._contentVerifiedIds.has(id) &&
      (!isGuest || !!currentEntity.content)
    )
      return;

    const loadPromise = (async () => {
      const activeVaultId = this.deps.activeVaultId();
      const guestFileFetcher = this.deps.getGuestFile;

      if (isGuest) {
        if (currentEntity.content) {
          this._contentLoadedIds.add(id);
          this._contentVerifiedIds.add(id);
          return;
        }

        const path = currentEntity._path || [`${id}.md`];
        const requestPath = path.join("/");
        if (!guestFileFetcher || !requestPath) return;

        try {
          const file = await guestFileFetcher(requestPath);
          const text = await file.text();
          if (!text) {
            this._contentVerifiedIds.add(id);
            return;
          }

          const { content: freshContent, metadata: freshMetadata } =
            parseMarkdown(text);
          const latestGuest = this.entities[id] ?? currentEntity;
          this.applyLoadedContent(
            id,
            latestGuest,
            freshMetadata,
            freshContent || latestGuest.content || "",
            "",
          );
        } catch (err) {
          debugStore.warn(
            `[EntityContentLoader] Guest content fetch failed for ${id}`,
            err,
          );
        }
        return;
      }

      if (!activeVaultId) return;

      // PRIORITY 1: Cache
      let cached: { content: string; lore: string } | null = null;
      let cacheErrored = false;
      try {
        cached = await cacheService.getEntityContent(activeVaultId, id);
        if (cached !== null) {
          const latest = this.entities[id];
          if (latest && (!latest.content || latest.lore === undefined)) {
            this.deps.repository.entities[id] = {
              ...latest,
              content: cached.content,
              lore: cached.lore,
            };
            this.markContentCacheHit(id);
            debugStore.log(
              `[EntityContentLoader] Priority 1 hit: Loaded chronicle/lore from cache for ${id}`,
            );
          }
        }
      } catch (cacheErr) {
        cacheErrored = true;
        debugStore.warn(
          `[EntityContentLoader] Priority 1 cache load failed for ${id}`,
          cacheErr,
        );
      }

      if (this._contentVerifiedIds.has(id)) return;

      try {
        // PRIORITY 2: OPFS (canonical source of truth)
        let result = await this._readFromOpfs(id);

        // PRIORITY 3: Local FS fallback if OPFS had nothing
        if (!result) {
          const path = currentEntity._path || [`${id}.md`];
          const localHandle = await this.deps.getActiveFolderHandle();
          if (localHandle) {
            try {
              if (
                (await localHandle.queryPermission({ mode: "read" })) ===
                "granted"
              ) {
                const text = await readFileAsText(localHandle, path);
                if (text) {
                  const { metadata, content } = parseMarkdown(text);
                  result = { content, lore: metadata.lore || "", metadata };
                }
              }
            } catch (err) {
              debugStore.warn(
                `[EntityContentLoader] Local FS fallback failed for ${id}`,
                err,
              );
            }
          }
        }

        if (result) {
          const entityToUpdate = this.entities[id];
          if (entityToUpdate) {
            const finalContent = result.content || entityToUpdate.content || "";
            const finalLore = result.lore || entityToUpdate.lore || "";
            const path = entityToUpdate._path || [`${id}.md`];

            const updatedEntity = this.applyLoadedContent(
              id,
              entityToUpdate,
              result.metadata,
              finalContent,
              finalLore,
            );

            debugStore.log(
              `[EntityContentLoader] Verified ${id} from source: contentLen=${finalContent.length}, loreLen=${finalLore.length}`,
            );

            // If content/lore changed, or if there are metadata keys on disk that weren't cached in memory
            const metadataRestored = Object.keys(result.metadata || {}).some(
              (key) =>
                !(key in entityToUpdate) ||
                (entityToUpdate as any)[key] === undefined,
            );

            const isStale =
              finalContent !== (cached?.content ?? null) ||
              finalLore !== (cached?.lore ?? null) ||
              metadataRestored;
            const hasContent = finalContent || finalLore || metadataRestored;

            if (isStale && (cached !== null || hasContent)) {
              cacheService.set(
                `${activeVaultId}:${path.join("/")}`,
                systemClock.now(),
                updatedEntity,
              );
            }
          }
        } else if (cached === null && !cacheErrored) {
          this._contentVerifiedIds.add(id);
          debugStore.warn(
            `[EntityContentLoader] Content truly missing for ${id} in all tiers`,
          );
        }
      } catch (err) {
        debugStore.error(
          `[EntityContentLoader] Failed to load content for ${id}:`,
          err,
        );
      }
    })();

    this._loadingPromises.set(id, loadPromise);

    return loadPromise.finally(() => this._loadingPromises.delete(id));
  }

  /**
   * Writes loaded prose onto the record, restoring disk metadata missing from
   * memory. Only a restore is routed to the index handler: content alone must
   * not wake graph or secondary-index consumers.
   */
  private applyLoadedContent(
    id: string,
    base: LocalEntity,
    diskMetadata: Record<string, unknown> | undefined,
    content: string,
    lore: string,
  ): LocalEntity {
    const { entity: updatedEntity, metadataRestored } = mergeLoadedContent(
      base,
      diskMetadata,
      content,
      lore,
    );
    this.deps.repository.entities[id] = updatedEntity;
    this.markContentLoaded(id);
    if (metadataRestored) {
      this._onMetadataRestored?.(base, updatedEntity);
    }
    return updatedEntity;
  }

  /**
   * Reads an entity's full body without writing it into the live store.
   *
   * For whole-vault consumers such as Cloud Backup: loading every entity
   * through `loadEntityContent` would replace every reactive record, wake
   * every consumer of them and keep all bodies in memory for the session.
   * OPFS is canonical; the content cache covers vaults it cannot read. Returns
   * `null` when neither has a body, and throws when the read itself fails.
   */
  private _assertCachedContentLimit(
    cached: { content?: string; lore?: string },
    maxBytes: number,
  ): void {
    const byteSize = (cached.content?.length ?? 0) + (cached.lore?.length ?? 0);
    if (byteSize > maxBytes) {
      throw new VaultGraphAnalysisLimitError("entities", byteSize, maxBytes);
    }
  }

  async readFullEntity(
    id: string,
    options?: { maxBytes?: number },
  ): Promise<LocalEntity | null> {
    const entity = this.entities[id];
    if (!entity) return null;
    const fromDisk = await this._readFromOpfs(id, options);
    if (fromDisk) {
      return mergeLoadedContent(
        entity,
        fromDisk.metadata,
        fromDisk.content,
        fromDisk.lore,
      ).entity;
    }
    const vaultId = this.deps.activeVaultId();
    const cached = vaultId
      ? await cacheService.getEntityContent(vaultId, id)
      : null;
    if (!cached) return null;
    if (options?.maxBytes !== undefined) {
      this._assertCachedContentLimit(cached, options.maxBytes);
    }
    return {
      ...entity,
      content: cached.content,
      lore: cached.lore,
      contentLoaded: true,
    };
  }

  private async _readBoundedOpfsText(
    vaultDir: FileSystemDirectoryHandle,
    path: string[],
    maxBytes: number,
  ): Promise<string | null> {
    if (path.length === 0) return null;
    const fileName = path[path.length - 1];
    const dirPath = path.slice(0, -1);
    let file: File;
    try {
      const dirHandle = await getDirHandle(vaultDir, dirPath, false);
      const fileHandle = await dirHandle.getFileHandle(fileName);
      file = await fileHandle.getFile();
    } catch {
      return null;
    }
    if (file.size > maxBytes) {
      throw new VaultGraphAnalysisLimitError("entities", file.size, maxBytes);
    }
    return await file.text().catch(() => null);
  }

  private async _readFromOpfs(
    id: string,
    options?: { maxBytes?: number },
  ): Promise<{ content: string; lore: string; metadata?: any } | null> {
    const entity = this.entities[id];
    if (!entity) return null;
    const path = entity._path || [`${id}.md`];
    const vaultDir = await this.deps.getActiveVaultHandle();
    if (!vaultDir) return null;
    const text =
      options?.maxBytes !== undefined
        ? await this._readBoundedOpfsText(vaultDir, path, options.maxBytes)
        : await readFileAsText(vaultDir, path).catch(() => null);
    if (!text) return null;
    const { metadata, content } = parseMarkdown(text);
    return { content, lore: metadata.lore || "", metadata };
  }

  async internalLoadContent(id: string): Promise<void> {
    const currentEntity = this.entities[id];
    if (!currentEntity) return;
    try {
      const result = await this._readFromOpfs(id);
      if (result) {
        this.applyLoadedContent(
          id,
          this.entities[id] ?? currentEntity,
          result.metadata,
          result.content,
          result.lore,
        );
      }
    } catch (err) {
      debugStore.error(
        `[EntityContentLoader] internalLoadContent failed for ${id}:`,
        err,
      );
    }
  }
}
