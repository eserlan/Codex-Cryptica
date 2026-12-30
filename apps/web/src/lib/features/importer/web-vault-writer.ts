import {
  inverseFamilyType,
  isFamilyType,
  resolveFamilyAlias,
} from "@codex/family-engine";
import type { Entity } from "schema";
import type {
  AssociatedDraft,
  AssetInput,
  Connection,
  EntityPatch,
  ExistingEntityFields,
  NewEntityInput,
  VaultWriter,
} from "@codex/importer";

export interface VaultWriterStoreLike {
  entities: Record<string, Partial<Entity>>;
  /** Pre-cached array form of `entities`, kept in sync by the real vault
   *  store. Iterating this instead of `Object.values(entities)` avoids
   *  reallocating an array on every access (⚡ Bolt Optimization). Optional
   *  so existing callers/mocks that only provide `entities` still work —
   *  falls back to `Object.values(entities)` when absent. */
  allEntities?: Partial<Entity>[];
  createEntity(
    type: Entity["type"],
    title: string,
    initialData?: Partial<Entity>,
  ): Promise<string>;
  updateEntity(id: string, updates: Partial<Entity>): Promise<boolean>;
  bulkUpdate?(updates: Record<string, Partial<Entity>>): Promise<{
    succeededIds: string[];
    failedIds: string[];
  }>;
  batchCreateEntities?(
    newEntitiesList: Array<{
      type: string;
      title: string;
      initialData: Partial<Entity>;
    }>,
  ): Promise<void>;
  addConnection(
    sourceId: string,
    targetId: string,
    type: string,
    label?: string,
    strength?: number,
    options?: { hidden?: boolean },
  ): Promise<boolean>;
  setConnectionHidden?(
    sourceId: string,
    targetId: string,
    type: string,
    hidden: boolean,
    label?: string,
  ): Promise<unknown>;
  /** False while only a preview of the entity's text is in memory. */
  isContentLoaded?(id: string): boolean;
  loadEntityContent?(id: string): Promise<void>;
  /** Persists an image into the vault (OPFS) and returns its stored paths. */
  saveImageToVault?(
    blob: Blob | File,
    entityId: string,
    name?: string,
  ): Promise<{ image: string; thumbnail: string }>;
}

export interface WebVaultWriterOptions {
  /** Default `true` (legacy adapters). `false` (CIF) makes `findBySourceRef` exact-match only — no title-based fallback (FR-014). */
  titleFallback?: boolean;
}

type Links = NonNullable<Entity["connections"]>;

interface StagedLinks {
  original: Links;
  current: Links;
  byTarget: Map<string, Links>;
  indices: Map<Connection, number>;
}

/**
 * Looks links up by target. An entry can hold thousands, so a list that is
 * asked about again gets an index. The vault replaces a list when it changes;
 * the length also catches a list that was added to in place.
 */
class LinkIndex {
  private seen = new WeakMap<
    Links,
    { length: number; byTarget?: Map<string, Links> }
  >();

  find(links: Links, target: string): Links {
    const entry = this.seen.get(links);
    if (entry?.length !== links.length) {
      this.seen.set(links, { length: links.length });
      return links.filter((link) => link.target === target);
    }
    if (!entry.byTarget) {
      entry.byTarget = new Map();
      for (const link of links) {
        const sameTarget = entry.byTarget.get(link.target);
        if (sameTarget) sameTarget.push(link);
        else entry.byTarget.set(link.target, [link]);
      }
    }
    return entry.byTarget.get(target) ?? [];
  }
}

export class WebVaultWriter implements VaultWriter {
  private readonly linkIndex = new LinkIndex();
  private readonly stagedLinks = new Map<string, StagedLinks>();
  private sourceMap: Map<string, string> | null = null;
  private titleMap: Map<string, string> | null = null;
  private sanitizedIdMap: Map<string, string> | null = null;
  private readonly titleFallback: boolean;

  constructor(
    private store: VaultWriterStoreLike,
    options: WebVaultWriterOptions = {},
  ) {
    this.titleFallback = options.titleFallback ?? true;
  }

  /** `allEntities` when the store provides it, else falls back to
   *  Object.values(entities) — see VaultWriterStoreLike.allEntities. */
  private allEntitiesList(): Partial<Entity>[] {
    return this.store.allEntities ?? Object.values(this.store.entities);
  }

  private initMaps() {
    if (this.sourceMap) return;
    this.sourceMap = new Map<string, string>();
    this.titleMap = new Map<string, string>();
    this.sanitizedIdMap = new Map<string, string>();
    // ⚡ Bolt Optimization: iterate the pre-cached allEntities array instead
    // of reallocating via Object.values(entities).
    for (const entity of this.allEntitiesList()) {
      if (typeof entity.id === "string") {
        if (entity.discoverySource) {
          this.sourceMap.set(entity.discoverySource, entity.id);
        }
        if (entity.title) {
          this.titleMap.set(entity.title.toLowerCase(), entity.id);
        }
        this.sanitizedIdMap.set(entity.id, entity.id);
      }
    }
  }

  private draftTitleMap = new Map<string, string>();

  associateDrafts(drafts: AssociatedDraft[]) {
    this.draftTitleMap.clear();
    for (const draft of drafts) {
      this.draftTitleMap.set(draft.sourceRef, draft.title);
    }
  }

  async findBySourceRef(sourceRef: string): Promise<{ id: string } | null> {
    this.initMaps();
    const id = this.sourceMap!.get(sourceRef);
    if (id) return { id };
    if (!this.titleFallback) return null;

    // Fallback: match by title / sanitized ID
    const title = this.draftTitleMap.get(sourceRef);
    if (title) {
      const sanitized = sanitizeEntityId(title);
      const matchIdBySanitized = this.sanitizedIdMap!.get(sanitized);
      if (matchIdBySanitized) return { id: matchIdBySanitized };

      const matchIdByTitle = this.titleMap!.get(title.toLowerCase());
      if (matchIdByTitle) return { id: matchIdByTitle };
    }
    return null;
  }

  async createEntity(entity: NewEntityInput): Promise<{ id: string }> {
    const id = await this.store.createEntity(
      entity.type as Entity["type"],
      entity.title,
      {
        content: entity.content,
        lore: entity.lore,
        labels: entity.labels ?? [],
        aliases: entity.aliases,
        image: entity.image,
        thumbnail: entity.thumbnail,
        metadata: entity.metadata as Entity["metadata"],
        discoverySource: entity.discoverySource,
        parent: entity.parent,
        start_date: toTemporalMetadata(entity.startDate),
        end_date: toTemporalMetadata(entity.endDate),
        ...(entity.visibility ? { visibility: entity.visibility } : {}),
        connections: (entity.connections ?? []) as Entity["connections"],
      },
    );

    this.initMaps();
    if (entity.discoverySource) {
      this.sourceMap!.set(entity.discoverySource, id);
    }
    this.titleMap!.set(entity.title.toLowerCase(), id);
    this.sanitizedIdMap!.set(id, id);

    return { id };
  }

  async batchCreateEntities(
    entities: NewEntityInput[],
  ): Promise<Array<{ id: string }>> {
    if (!this.store.batchCreateEntities) {
      const created: Array<{ id: string }> = [];
      for (const entity of entities) {
        created.push(await this.createEntity(entity));
      }
      return created;
    }

    // ⚡ Bolt Optimization: build the Set directly from the pre-cached
    // allEntities array instead of Object.values(entities).map().filter(),
    // avoiding two intermediate array allocations.
    const knownIds = new Set<string>();
    for (const entity of this.allEntitiesList()) {
      if (typeof entity.id === "string") knownIds.add(entity.id);
    }

    await this.store.batchCreateEntities(
      entities.map((entity) => ({
        type: entity.type,
        title: entity.title,
        initialData: {
          type: entity.type,
          title: entity.title,
          content: entity.content,
          lore: entity.lore,
          labels: entity.labels ?? [],
          aliases: entity.aliases,
          image: entity.image,
          thumbnail: entity.thumbnail,
          metadata: entity.metadata as Entity["metadata"],
          discoverySource: entity.discoverySource,
          parent: entity.parent,
          start_date: toTemporalMetadata(entity.startDate),
          end_date: toTemporalMetadata(entity.endDate),
          ...(entity.visibility ? { visibility: entity.visibility } : {}),
          connections: (entity.connections ?? []) as Entity["connections"],
        },
      })),
    );

    // ⚡ Bolt Optimization: use the pre-cached allEntities array instead of
    // reallocating via Object.values(entities).
    const currentEntities = this.allEntitiesList();
    const candidateMap = new Map<string, string>();
    for (const candidate of currentEntities) {
      if (
        typeof candidate.id === "string" &&
        !knownIds.has(candidate.id) &&
        candidate.discoverySource
      ) {
        candidateMap.set(candidate.discoverySource, candidate.id);
      }
    }

    this.initMaps();

    return entities.map((entity) => {
      const matchId = entity.discoverySource
        ? candidateMap.get(entity.discoverySource)
        : undefined;

      if (!matchId) {
        throw new Error(
          `Batch-created entity for ${entity.discoverySource} could not be resolved`,
        );
      }

      knownIds.add(matchId);
      if (entity.discoverySource) {
        this.sourceMap!.set(entity.discoverySource, matchId);
      }
      this.titleMap!.set(entity.title.toLowerCase(), matchId);
      this.sanitizedIdMap!.set(matchId, matchId);
      return { id: matchId };
    });
  }

  async updateEntity(id: string, patch: EntityPatch): Promise<void> {
    const success = await this.store.updateEntity(id, toEntityUpdates(patch));

    if (!success) {
      throw new Error(`Entity ${id} not found`);
    }

    if (patch.title) {
      this.initMaps();
      this.titleMap!.set(patch.title.toLowerCase(), id);
    }
  }

  async appendConnection(
    id: string,
    connection: Connection,
  ): Promise<{ created: boolean }> {
    if (!this.store.entities[id]) {
      throw new Error(`Entity ${id} not found`);
    }

    const existing = await this.findConnection(id, connection);
    // A visible family phrase still goes to the vault when only the stored
    // family link matches it: the vault keeps one link and sets its label.
    const isFamilyMatch =
      existing?.type !== connection.type || existing.label !== connection.label;
    if (existing && !(isFamilyMatch && !connection.hidden && !existing.hidden))
      return { created: false };

    // Preserve the vault's family routing (which also creates the inverse and
    // implied sibling links). Legacy adapters without bulk persistence retain
    // their existing one-link write path.
    if (
      !this.store.bulkUpdate ||
      isFamilyType(connection.type) ||
      (connection.label && resolveFamilyAlias(connection.label))
    ) {
      const success = await this.store.addConnection(
        id,
        connection.target,
        connection.type,
        connection.label,
        1,
        ...(connection.hidden ? [{ hidden: true }] : []),
      );
      if (!success)
        throw new Error(`Failed to append connection for entity ${id}`);
      return { created: true };
    }

    const staged = this.stageLinks(id);
    const stagedConnection = { ...connection, strength: 1 };
    staged.indices.set(stagedConnection, staged.current.length);
    staged.current.push(stagedConnection);
    const sameTarget = staged.byTarget.get(stagedConnection.target);
    if (sameTarget) sameTarget.push(stagedConnection);
    else staged.byTarget.set(stagedConnection.target, [stagedConnection]);
    return { created: true };
  }

  /**
   * The vault saves a visible link labelled "Mother of" as a family link, with
   * its inverse on the other character. Either side says the same thing to
   * players, so both are looked for.
   */
  async findConnection(
    id: string,
    { target, type, label }: Connection,
  ): Promise<Connection | null> {
    const toTarget = this.linksBetween(id, target);
    const exact = toTarget.find((c) => c.type === type && c.label === label);
    if (exact) return exact;

    const family = isFamilyType(type)
      ? type
      : label && resolveFamilyAlias(label)?.type;
    if (!family) return null;
    const direct = toTarget.find((c) => c.type === family);
    if (direct) return direct;
    const inverse = this.linksBetween(target, id).find(
      (c) => c.type === inverseFamilyType(family),
    );
    return inverse ? { target, type: family, hidden: inverse.hidden } : null;
  }

  private linksBetween(id: string, target: string): Links {
    const staged = this.stagedLinks.get(id);
    if (staged) return staged.byTarget.get(target) ?? [];
    const links = this.store.entities[id]?.connections;
    return links ? this.linkIndex.find(links, target) : [];
  }

  private stageLinks(id: string): StagedLinks {
    const existing = this.stagedLinks.get(id);
    if (existing) return existing;
    const original = this.store.entities[id]?.connections ?? [];
    const byTarget = new Map<string, Links>();
    const indices = new Map<Connection, number>();
    for (const [index, link] of original.entries()) {
      indices.set(link, index);
      const sameTarget = byTarget.get(link.target);
      if (sameTarget) sameTarget.push(link);
      else byTarget.set(link.target, [link]);
    }
    const staged = { original, current: [...original], byTarget, indices };
    this.stagedLinks.set(id, staged);
    return staged;
  }

  async setConnectionHidden(
    id: string,
    { target, type, label }: Connection,
    hidden: boolean,
  ): Promise<void> {
    if (!this.store.bulkUpdate) {
      let changed = await this.store.setConnectionHidden?.(
        id,
        target,
        type,
        hidden,
        label ?? "",
      );
      if (isFamilyType(type)) {
        const inverse = inverseFamilyType(type);
        const changedInverse = await this.store.setConnectionHidden?.(
          target,
          id,
          inverse,
          hidden,
        );
        changed ||= changedInverse;
      }
      if (!changed) {
        throw new Error(`Failed to change link visibility for entity ${id}`);
      }
      return;
    }

    // An empty label matches only the unlabelled link; leaving it out would
    // change every link of this type to the same target.
    const update = (
      sourceId: string,
      targetId: string,
      linkType: string,
      linkLabel?: string,
    ) => {
      const staged = this.stageLinks(sourceId);
      const wantedLabel = linkLabel ?? "";
      let changed = false;
      const targetLinks = staged.byTarget.get(targetId) ?? [];
      for (let index = 0; index < targetLinks.length; index++) {
        const link = targetLinks[index];
        if (link.type !== linkType || (link.label ?? "") !== wantedLabel)
          continue;
        const next = { ...link };
        if (hidden) next.hidden = true;
        else delete next.hidden;
        targetLinks[index] = next;
        const listIndex = staged.indices.get(link);
        if (listIndex !== undefined) {
          staged.current[listIndex] = next;
          staged.indices.set(next, listIndex);
        }
        changed = true;
      }
      return changed;
    };
    let changed = update(id, target, type, label);
    // The other side of a family link says the same thing, and may be the only
    // one stored. There is one per pair, whatever its label.
    if (isFamilyType(type)) {
      const inverse = inverseFamilyType(type);
      const changedInverse = update(target, id, inverse);
      changed ||= changedInverse;
    }
    if (!changed) {
      throw new Error(`Failed to change link visibility for entity ${id}`);
    }
  }

  async flushConnections(): Promise<void> {
    if (this.stagedLinks.size === 0) return;
    const updates = Object.fromEntries(
      [...this.stagedLinks].map(([id, staged]) => [
        id,
        { connections: staged.current },
      ]),
    ) as Record<string, Partial<Entity>>;
    const baselines = Object.fromEntries(
      [...this.stagedLinks].map(([id, staged]) => [id, staged.original]),
    ) as Record<string, Links>;

    if (this.store.bulkUpdate) {
      const result = await this.store.bulkUpdate(updates);
      if (result.failedIds.length === 0) {
        this.stagedLinks.clear();
        return;
      }
      const rollback = Object.fromEntries(
        result.succeededIds.map((id) => [id, { connections: baselines[id] }]),
      ) as Record<string, Partial<Entity>>;
      if (Object.keys(rollback).length > 0) {
        const restored = await this.store.bulkUpdate(rollback);
        if (restored.failedIds.length > 0) {
          throw new Error(
            `Connection save failed for ${result.failedIds.join(", ")}; rollback failed for ${restored.failedIds.join(", ")}`,
          );
        }
      }
      this.stagedLinks.clear();
      throw new Error(
        `Connection save failed for ${result.failedIds.join(", ")}`,
      );
    }

    for (const [id, staged] of this.stagedLinks) {
      const success = await this.store.updateEntity(id, {
        connections: staged.current,
      });
      if (!success)
        throw new Error(`Failed to save connections for entity ${id}`);
    }
    this.stagedLinks.clear();
  }

  discardConnections(): void {
    this.stagedLinks.clear();
  }

  /**
   * The entity as stored. Its text loads on demand, so it is loaded first:
   * GM Notes that merely aren't in memory must not look absent. `null` when
   * the text can't be read, so callers treat the entity as unknown.
   */
  async getEntityFields(id: string): Promise<ExistingEntityFields | null> {
    if (this.store.isContentLoaded?.(id) === false) {
      await this.store.loadEntityContent?.(id);
      if (!this.store.isContentLoaded(id)) return null;
    }
    const entity = this.store.entities[id];
    if (!entity) return null;
    return {
      title: entity.title ?? "",
      content: entity.content ?? "",
      lore: entity.lore,
      labels: entity.labels,
      aliases: entity.aliases,
      type: (entity.type as string) ?? "",
      parent: entity.parent,
      startDate: fromTemporalMetadata(entity.start_date),
      endDate: fromTemporalMetadata(entity.end_date),
      visibility: toDraftVisibility(entity.visibility),
    };
  }

  async saveAsset(asset: AssetInput): Promise<{ ref: string }> {
    if (!this.store.saveImageToVault) {
      throw new Error(
        "This vault store does not support image asset persistence",
      );
    }
    if (!asset.entityId) {
      throw new Error("Asset has no target entity to attach to");
    }

    // "Skip" and in-app edits win: an entity that already has an image keeps
    // it. The asset is reported as already satisfied rather than overwritten.
    const existing = this.store.entities[asset.entityId];
    if (existing?.image) {
      return { ref: existing.image };
    }

    const blob =
      asset.bytes instanceof Blob
        ? asset.bytes
        : new Blob([asset.bytes as BlobPart], { type: asset.mimeType });

    // Deterministic, content-addressed name: repeat imports of the same
    // bytes land on the same stored file instead of accumulating copies.
    const name = asset.contentHash
      ? `cif_${asset.contentHash.slice(0, 16)}`
      : asset.originalName;

    const { image, thumbnail } = await this.store.saveImageToVault(
      blob,
      asset.entityId,
      name,
    );
    // Attach only after a successful save, so a failure can never leave a
    // broken image reference on the entity.
    await this.store.updateEntity(asset.entityId, { image, thumbnail });
    return { ref: image };
  }
}

/**
 * Copies only the keys present in the patch. Presence, not `!== undefined`:
 * a replace-all reimport clears a field by passing `undefined` for it, and an
 * absent key (as the CIF update policy relies on, e.g. for `type`) is left
 * untouched.
 */
function toEntityUpdates(patch: EntityPatch): Partial<Entity> {
  const { startDate, endDate, tags: _tags, ...sameNamed } = patch;
  const updates = { ...sameNamed } as Partial<Entity>;
  if ("startDate" in patch) updates.start_date = toTemporalMetadata(startDate);
  if ("endDate" in patch) updates.end_date = toTemporalMetadata(endDate);
  return updates;
}

/** Anything stored that isn't plainly "visible" counts as hidden. */
function toDraftVisibility(
  visibility: string | undefined,
): ExistingEntityFields["visibility"] {
  const value = visibility?.trim().toLowerCase();
  if (!value) return undefined;
  return value === "visible" ? "visible" : "hidden";
}

function toTemporalMetadata(
  date: NewEntityInput["startDate"],
): Entity["start_date"] {
  if (!date) return undefined;
  return {
    year: date.year,
    month: date.month,
    day: date.day,
  } as Entity["start_date"];
}

function fromTemporalMetadata(
  date: Entity["start_date"],
): ExistingEntityFields["startDate"] {
  if (!date || typeof (date as { year?: unknown }).year !== "number") {
    return undefined;
  }
  const { year, month, day } = date as {
    year: number;
    month?: number;
    day?: number;
  };
  return { year, month, day };
}

function sanitizeEntityId(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function createWebVaultWriter(
  store: VaultWriterStoreLike,
  options?: WebVaultWriterOptions,
) {
  return new WebVaultWriter(store, options);
}
