import { KeyedTaskQueue } from "./queue";
import type { LocalEntity, FileEntry } from "./types";
import { isReservedVaultPath } from "./types";
import { EntitySchema } from "schema";

export interface IFileIOAdapter {
  walkDirectory(dir: FileSystemDirectoryHandle): Promise<FileEntry[]>;
  readFileAsText(fileEntry: FileEntry): Promise<string>;
  writeEntityFile(
    dir: FileSystemDirectoryHandle,
    vaultId: string,
    entity: LocalEntity,
  ): Promise<void>;
  getCachedEntity(
    vaultId: string,
    path: string,
  ): Promise<{ lastModified: number; entity: LocalEntity } | null>;
  getCachedEntitiesBulk?(
    vaultId: string,
  ): Promise<Map<string, { lastModified: number; entity: LocalEntity }>>;
  setCachedEntity(
    vaultId: string,
    path: string,
    lastModified: number,
    entity: LocalEntity,
  ): Promise<void>;
  setCachedEntitiesBulk?(
    vaultId: string,
    entries: Array<{
      path: string;
      lastModified: number;
      entity: LocalEntity;
    }>,
  ): Promise<void>;
  /** Drops a cached entry whose file no longer exists. */
  removeCachedEntity?(vaultId: string, path: string): Promise<void>;
  parseMarkdown(text: string, filePath: string[]): LocalEntity | null;
  isNotFoundError(err: any): boolean;
}

const SKEW_MS = 500;

export class VaultRepository {
  entities = $state<Record<string, LocalEntity>>({});
  saveQueue = new KeyedTaskQueue();
  private _pendingSaveCount = $state(0);
  private _currentLoadId = 0;

  constructor(private ioAdapter: IFileIOAdapter) {}

  get pendingSaveCount() {
    return this._pendingSaveCount;
  }

  enqueueSave<T>(key: string, task: () => Promise<T>): Promise<T> {
    this._pendingSaveCount++;
    return this.saveQueue.enqueue(key, task).finally(() => {
      this._pendingSaveCount--;
    });
  }

  async loadFiles(
    activeVaultId: string,
    vaultHandle: FileSystemDirectoryHandle,
    onProgress?: (
      chunkEntities: Record<string, LocalEntity>,
      current: number,
      total: number,
      newOrChanged: Record<string, LocalEntity>,
    ) => Promise<void> | void,
  ) {
    const loadId = ++this._currentLoadId;
    const files = await this.ioAdapter.walkDirectory(vaultHandle);
    if (this._currentLoadId !== loadId) return this.entities;

    const mdFiles = files.filter((f) => {
      if (isReservedVaultPath(f.path)) return false;
      const name = f.path[f.path.length - 1].toLowerCase();
      return name.endsWith(".md") || name.endsWith(".markdown");
    });

    const total = mdFiles.length;
    const { bulkCache, skipCache } = await this.readBulkCache(activeVaultId);
    if (this._currentLoadId !== loadId) return this.entities;

    const staged = new Map<string, { entity: LocalEntity; isHit: boolean }>();
    const foundIds = new Set<string>();
    const CHUNK_SIZE = 40;

    for (let i = 0; i < mdFiles.length; i += CHUNK_SIZE) {
      if (this._currentLoadId !== loadId) return this.entities;

      const chunk = mdFiles.slice(i, i + CHUNK_SIZE);
      const chunkResults = await Promise.all(
        chunk.map((fileEntry) =>
          this.processFileEntry(activeVaultId, fileEntry, bulkCache, skipCache),
        ),
      );

      if (this._currentLoadId !== loadId) return this.entities;

      const { updatedEntities, newOrChanged, cacheEntriesToWrite } =
        this.stageChunkResults(chunkResults, staged, foundIds);

      if (
        cacheEntriesToWrite.length > 0 &&
        this.ioAdapter.setCachedEntitiesBulk
      ) {
        try {
          await this.ioAdapter.setCachedEntitiesBulk(
            activeVaultId,
            cacheEntriesToWrite,
          );
        } catch (e) {
          console.warn("Failed to cache parsed entities in bulk", e);
        }
      }

      if (this._currentLoadId !== loadId) return this.entities;

      if (onProgress) {
        await onProgress(
          updatedEntities,
          Math.min(i + CHUNK_SIZE, total),
          total,
          newOrChanged,
        );
      }

      // Yield only between chunks so rendering/input can run without imposing
      // a fixed delay or adding a needless completion hop.
      if (i + CHUNK_SIZE < total) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    if (this._currentLoadId !== loadId) return this.entities;

    return await this.publishLoadResult(activeVaultId, staged, foundIds);
  }

  private async readBulkCache(activeVaultId: string): Promise<{
    bulkCache: Map<
      string,
      { lastModified: number; entity: LocalEntity }
    > | null;
    skipCache: boolean;
  }> {
    if (!this.ioAdapter.getCachedEntitiesBulk) {
      return { bulkCache: null, skipCache: false };
    }
    try {
      const bulkCache =
        await this.ioAdapter.getCachedEntitiesBulk(activeVaultId);
      return { bulkCache, skipCache: false };
    } catch (err) {
      console.warn(
        "[VaultRepository] Bulk cache read failed — falling back to disk parse",
        err,
      );
      return { bulkCache: null, skipCache: true };
    }
  }

  private async processFileEntry(
    activeVaultId: string,
    fileEntry: FileEntry,
    bulkCache: Map<
      string,
      { lastModified: number; entity: LocalEntity }
    > | null,
    skipCache: boolean,
  ): Promise<{
    entity: LocalEntity;
    isHit: boolean;
    filePath: string;
    lastModified: number;
  } | null> {
    const filePath = fileEntry.path.join("/");
    const file = await fileEntry.handle.getFile();
    const lastModified = Math.floor(file.lastModified);

    const cached = skipCache
      ? null
      : bulkCache
        ? (bulkCache.get(filePath) ?? null)
        : await this.ioAdapter.getCachedEntity(activeVaultId, filePath);

    if (cached && Math.abs(cached.lastModified - lastModified) <= SKEW_MS) {
      const parsed = EntitySchema.safeParse(cached.entity);
      if (parsed.success) {
        const entity: LocalEntity = { ...parsed.data, _path: fileEntry.path };
        return { entity, isHit: true, lastModified, filePath };
      }
      console.warn(
        `[VaultRepository] Quarantined corrupted cached entity at ${filePath}`,
        parsed.error,
      );
      // Fall through to re-parse from disk
    }

    const text = await this.ioAdapter.readFileAsText(fileEntry);
    const entity = this.ioAdapter.parseMarkdown(text, fileEntry.path);
    if (!entity) return null;

    if (!this.ioAdapter.setCachedEntitiesBulk) {
      await this.ioAdapter.setCachedEntity(
        activeVaultId,
        filePath,
        lastModified,
        entity,
      );
    }
    return { entity, isHit: false, filePath, lastModified };
  }

  private stageChunkResults(
    chunkResults: Array<{
      entity: LocalEntity;
      isHit: boolean;
      filePath: string;
      lastModified: number;
    } | null>,
    staged: Map<string, { entity: LocalEntity; isHit: boolean }>,
    foundIds: Set<string>,
  ) {
    const updatedEntities: Record<string, LocalEntity> = {};
    const newOrChanged: Record<string, LocalEntity> = {};
    const cacheEntriesToWrite: Array<{
      path: string;
      lastModified: number;
      entity: LocalEntity;
    }> = [];

    for (const res of chunkResults) {
      if (!res) continue;
      foundIds.add(res.entity.id);
      staged.set(res.entity.id, { entity: res.entity, isHit: res.isHit });
      updatedEntities[res.entity.id] = res.entity;
      if (!res.isHit) {
        newOrChanged[res.entity.id] = res.entity;
        if (this.ioAdapter.setCachedEntitiesBulk) {
          cacheEntriesToWrite.push({
            path: res.filePath,
            lastModified: res.lastModified,
            entity: res.entity,
          });
        }
      }
    }

    return { updatedEntities, newOrChanged, cacheEntriesToWrite };
  }

  private mergeStagedEntity(
    existing: LocalEntity | undefined,
    entity: LocalEntity,
    isHit: boolean,
  ): LocalEntity | null {
    // A cache hit is the entity the warm open already seeded from the
    // same cache. Re-assigning it would invalidate everything that reads
    // the entity map (the graph included) for no change at all, which
    // made the post-open reconcile compete with image loading.
    if (
      isHit &&
      existing &&
      existing.updatedAt !== undefined &&
      existing.updatedAt === entity.updatedAt &&
      existing._path?.join("/") === entity._path?.join("/")
    ) {
      return null;
    }

    // SAFETY: If we have a newer version in memory (e.g. from a recent user edit
    // or a more complete load), do not let the background scan clobber it.
    if (
      existing &&
      existing.updatedAt !== undefined &&
      entity.updatedAt !== undefined &&
      existing.updatedAt > entity.updatedAt
    ) {
      return null;
    }

    // CRITICAL: Metadata-only updates (cache hits) have content = "".
    // We MUST NOT overwrite an existing entity that already has
    // content/lore loaded in memory.
    const hasNewContent = entity.content !== undefined && entity.content !== "";
    const finalContent = hasNewContent
      ? entity.content
      : existing?.content || "";

    const hasNewLore = entity.lore !== undefined && entity.lore !== "";
    const finalLore = hasNewLore ? entity.lore : existing?.lore || "";

    return {
      ...entity,
      content: finalContent,
      lore: finalLore,
    };
  }

  private async publishLoadResult(
    activeVaultId: string,
    staged: Map<string, { entity: LocalEntity; isHit: boolean }>,
    foundIds: Set<string>,
  ): Promise<Record<string, LocalEntity>> {
    const liveEntities = this.entities;
    let nextEntities: Record<string, LocalEntity> | null = null;

    for (const [id, { entity, isHit }] of staged) {
      const existing = (nextEntities ?? liveEntities)[id];
      const merged = this.mergeStagedEntity(existing, entity, isHit);
      if (merged) {
        nextEntities ??= { ...liveEntities };
        nextEntities[id] = merged;
      }
    }

    // Final cleanup: Remove any entities that no longer exist on disk.
    // We ONLY remove entities that have a _path (meaning they came from disk)
    // but were NOT found in the current disk scan. This preserves
    // newly created in-memory entities that haven't been scanned yet.
    const removedPaths: string[][] = [];
    for (const id of Object.keys(liveEntities)) {
      const existing = liveEntities[id];
      if (existing._path && !foundIds.has(id)) {
        removedPaths.push(existing._path);
        nextEntities ??= { ...liveEntities };
        delete nextEntities[id];
      }
    }

    if (nextEntities) {
      this.entities = nextEntities;
    }

    if (removedPaths.length > 0) {
      // Without this the cache keeps the entry, the next warm open seeds it
      // again, and this cleanup removes it again: two full rebuilds of every
      // reader of the entity map on every load, for an entity that is gone.
      const remove = this.ioAdapter.removeCachedEntity?.bind(this.ioAdapter);
      if (remove) {
        await Promise.all(
          removedPaths.map((path) =>
            remove(activeVaultId, path.join("/")).catch(() => {}),
          ),
        );
      }
    }

    return this.entities;
  }

  async saveToDisk(
    vaultHandle: FileSystemDirectoryHandle | undefined,
    activeVaultId: string,
    entity: LocalEntity,
    isGuest: boolean,
  ) {
    if (isGuest || !vaultHandle) return;

    await this.ioAdapter.writeEntityFile(vaultHandle, activeVaultId, entity);
  }

  scheduleSave(
    vaultHandle: FileSystemDirectoryHandle | undefined,
    activeVaultId: string,
    entity: LocalEntity,
    isGuest: boolean,
    onStatusChange: (status: "saving" | "idle" | "error") => void,
  ): Promise<void> {
    onStatusChange("saving");

    return this.enqueueSave(entity.id, async () => {
      await this.saveToDisk(vaultHandle, activeVaultId, entity, isGuest);
      onStatusChange("idle");
    }).catch((err) => {
      console.error("Save failed for", entity.title, err);
      onStatusChange("error");
    });
  }

  async waitForAllSaves(timeoutMs = 8000): Promise<void> {
    const timeout = new Promise<void>((_, reject) =>
      setTimeout(
        () => reject(new Error("waitForAllSaves timed out")),
        timeoutMs,
      ),
    );
    try {
      await Promise.race([this.saveQueue.waitForAll(), timeout]);
    } catch (err) {
      console.warn(
        "[VaultRepository] Save drain timed out — proceeding anyway",
        err,
      );
    }
  }

  clear() {
    this._currentLoadId++;
    this.entities = {};
  }
}
