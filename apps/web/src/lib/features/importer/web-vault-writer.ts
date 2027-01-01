import {
  inverseFamilyType,
  isFamilyType,
  resolveFamilyAlias,
  type FamilyConnectionType,
} from "@codex/family-engine";
import { isPrivateConnection } from "schema";
import type { Entity } from "schema";
import type { ConnectionVisibilityTarget } from "../../stores/vault/entities";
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
    options?: { hidden?: boolean; gmOnly?: boolean },
  ): Promise<boolean>;
  setConnectionHidden?(
    sourceId: string,
    targetId: string,
    type: string,
    hidden: boolean,
    label?: string,
  ): Promise<unknown>;
  setConnectionsHidden?(
    updates: ConnectionVisibilityTarget[],
  ): Promise<boolean>;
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
type StoredLink = Links[number];

interface ExactQuery {
  type: string;
  label?: string;
}

interface LinkBucket {
  links: Links;
  visible?: StoredLink;
  hidden?: StoredLink;
  distinct?: Links;
}

interface TargetBucketGroup {
  exact: Map<string, Map<string | undefined, LinkBucket>>;
  familyType: Partial<Record<FamilyConnectionType, LinkBucket>>;
  familyAlias: Partial<Record<FamilyConnectionType, LinkBucket>>;
}

function getOrCreateExactBucket(
  group: TargetBucketGroup,
  type: string,
  label: string | undefined,
): LinkBucket {
  let byLabel = group.exact.get(type);
  if (!byLabel) {
    byLabel = new Map();
    group.exact.set(type, byLabel);
  }
  let bucket = byLabel.get(label);
  if (!bucket) {
    bucket = { links: [] };
    byLabel.set(label, bucket);
  }
  return bucket;
}

function pushToBucket(bucket: LinkBucket, link: StoredLink): void {
  bucket.links.push(link);
  if (link.hidden) {
    if (!bucket.hidden) bucket.hidden = link;
  } else if (!bucket.visible) {
    bucket.visible = link;
  }
}

function refreshBucketVisibility(bucket: LinkBucket): void {
  bucket.visible = undefined;
  bucket.hidden = undefined;
  for (const link of bucket.links) {
    if (link.hidden) bucket.hidden ??= link;
    else bucket.visible ??= link;
    if (bucket.visible && bucket.hidden) break;
  }
}

function pickFromBucket(
  bucket: LinkBucket,
  currentHidden: boolean,
): { diff?: StoredLink; any?: StoredLink } {
  const stale =
    (bucket.visible && Boolean(bucket.visible.hidden)) ||
    (bucket.hidden && !bucket.hidden.hidden);
  if (stale) refreshBucketVisibility(bucket);
  return {
    diff: currentHidden ? bucket.visible : bucket.hidden,
    any: bucket.links[0],
  };
}

function getDistinctFromBucket(bucket: LinkBucket): Links {
  if (bucket.distinct) return bucket.distinct;
  if (bucket.links.length <= 1) {
    bucket.distinct = bucket.links;
    return bucket.distinct;
  }
  const seenByType = new Map<string, Set<string>>();
  const distinct: Links = [];
  for (const link of bucket.links) {
    const normalized = (link.label ?? "").trim().toLowerCase();
    let labels = seenByType.get(link.type);
    if (!labels) {
      labels = new Set();
      seenByType.set(link.type, labels);
    }
    if (labels.has(normalized)) continue;
    labels.add(normalized);
    distinct.push(link);
  }
  bucket.distinct = distinct;
  return distinct;
}

function familyOfStored(
  link: Pick<StoredLink, "type" | "label">,
  includeAlias: boolean,
): FamilyConnectionType | undefined {
  if (isFamilyType(link.type)) return link.type;
  return includeAlias && link.label
    ? resolveFamilyAlias(link.label)?.type
    : undefined;
}

function matchesStoredLink(
  link: StoredLink,
  exactQuery: ExactQuery | null,
  family: FamilyConnectionType | undefined,
  includeAlias: boolean,
): boolean {
  if (
    exactQuery &&
    link.type === exactQuery.type &&
    link.label === exactQuery.label
  ) {
    return true;
  }
  return family !== undefined && familyOfStored(link, includeAlias) === family;
}

function buildByTargetIndex(links: Links): Map<string, TargetBucketGroup> {
  const byTarget = new Map<string, TargetBucketGroup>();
  for (const link of links) {
    const target = link.target;
    let group = byTarget.get(target);
    if (!group) {
      group = { exact: new Map(), familyType: {}, familyAlias: {} };
      byTarget.set(target, group);
    }
    pushToBucket(getOrCreateExactBucket(group, link.type, link.label), link);
    if (isFamilyType(link.type)) {
      const bucket = (group.familyType[link.type] ??= { links: [] });
      pushToBucket(bucket, link);
    } else if (link.label) {
      const alias = resolveFamilyAlias(link.label)?.type;
      if (alias) {
        const bucket = (group.familyAlias[alias] ??= { links: [] });
        pushToBucket(bucket, link);
      }
    }
  }
  return byTarget;
}

function collectTargetBuckets(
  group: TargetBucketGroup | undefined,
  exactQuery: ExactQuery | null,
  family: FamilyConnectionType | undefined,
  includeAlias: boolean,
): LinkBucket[] {
  if (!group) return [];
  const buckets: LinkBucket[] = [];
  if (exactQuery) {
    const exactBucket = group.exact.get(exactQuery.type)?.get(exactQuery.label);
    if (exactBucket) buckets.push(exactBucket);
  }
  if (family) {
    const typeBucket = group.familyType[family];
    if (typeBucket) buckets.push(typeBucket);
    if (includeAlias) {
      const aliasBucket = group.familyAlias[family];
      if (aliasBucket) buckets.push(aliasBucket);
    }
  }
  return buckets;
}

function scanUnindexedMatch(
  links: Links,
  target: string,
  exactQuery: ExactQuery | null,
  family: FamilyConnectionType | undefined,
  includeAlias: boolean,
  currentHidden: boolean,
): { diff?: StoredLink; any?: StoredLink } {
  let any: StoredLink | undefined;
  for (const link of links) {
    if (
      link.target !== target ||
      !matchesStoredLink(link, exactQuery, family, includeAlias)
    ) {
      continue;
    }
    any ??= link;
    if (Boolean(link.hidden) !== currentHidden) {
      return { diff: link, any };
    }
  }
  return { any };
}

/**
 * Indexes stored links by target, `(type, label)`, and family/alias identity so
 * repeated lookups stay O(1) while visibility updates only enumerate unique
 * normalized matches. Rebuilds automatically if the list grows or is replaced.
 */
class LinkIndex {
  private seen = new WeakMap<
    Links,
    { length: number; byTarget?: Map<string, TargetBucketGroup> }
  >();

  invalidate(links: Links | undefined): void {
    if (links) this.seen.delete(links);
  }

  private getByTarget(
    links: Links,
  ): Map<string, TargetBucketGroup> | undefined {
    const entry = this.seen.get(links);
    if (entry?.length !== links.length) {
      this.seen.set(links, { length: links.length });
      return undefined;
    }
    if (!entry.byTarget) {
      entry.byTarget = buildByTargetIndex(links);
    }
    return entry.byTarget;
  }

  findMatch(
    links: Links | undefined,
    target: string,
    exactQuery: ExactQuery | null,
    family: FamilyConnectionType | undefined,
    includeAlias: boolean,
    currentHidden: boolean,
  ): { diff?: StoredLink; any?: StoredLink } {
    if (!links || links.length === 0) return {};
    const byTarget = this.getByTarget(links);
    if (!byTarget) {
      return scanUnindexedMatch(
        links,
        target,
        exactQuery,
        family,
        includeAlias,
        currentHidden,
      );
    }

    let any: StoredLink | undefined;
    for (const bucket of collectTargetBuckets(
      byTarget.get(target),
      exactQuery,
      family,
      includeAlias,
    )) {
      const picked = pickFromBucket(bucket, currentHidden);
      if (picked.diff) return { diff: picked.diff, any: any ?? picked.any };
      any ??= picked.any;
    }
    return { any };
  }

  listDistinctMatches(
    links: Links | undefined,
    target: string,
    exactQuery: ExactQuery | null,
    family: FamilyConnectionType | undefined,
    includeAlias: boolean,
  ): Links {
    if (!links || links.length === 0) return [];
    const byTarget = this.getByTarget(links);
    if (!byTarget) {
      const matches: Links = [];
      for (const link of links) {
        if (link.target !== target) continue;
        if (matchesStoredLink(link, exactQuery, family, includeAlias)) {
          matches.push(link);
        }
      }
      return matches;
    }
    const distinct: Links = [];
    for (const bucket of collectTargetBuckets(
      byTarget.get(target),
      exactQuery,
      family,
      includeAlias,
    )) {
      distinct.push(...getDistinctFromBucket(bucket));
    }
    return distinct;
  }
}

export class WebVaultWriter implements VaultWriter {
  private readonly linkIndex = new LinkIndex();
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

    // A family link the vault already has stays as it is, its label included.
    if (await this.findConnection(id, connection)) {
      // But players must not keep seeing one that should be GM-only.
      if (connection.gmOnly && this.hasPublicMatch(id, connection)) {
        await this.setConnectionHidden(id, connection, true);
      }
      return { created: false };
    }

    const success = await this.store.addConnection(
      id,
      connection.target,
      connection.type,
      connection.label,
      1,
      ...(isPrivateConnection(connection)
        ? [
            {
              ...(connection.hidden ? { hidden: true } : {}),
              ...(connection.gmOnly ? { gmOnly: true } : {}),
            },
          ]
        : []),
    );

    if (!success) {
      throw new Error(`Failed to append connection for entity ${id}`);
    }
    return { created: true };
  }

  /**
   * The stored link that stands for `connection`. When several do, one whose
   * visibility differs from the wanted one comes first, so that a hidden or
   * visible copy isn't overlooked.
   */
  async findConnection(
    id: string,
    connection: Connection,
  ): Promise<Connection | null> {
    const { target, type, label } = connection;
    const areCharacters = this.areCharacters(id, target);
    const family = this.resolveFamily(connection, areCharacters);
    const currentHidden = Boolean(connection.hidden);

    const own = this.linkIndex.findMatch(
      this.store.entities[id]?.connections,
      target,
      { type, label },
      family,
      areCharacters,
      currentHidden,
    );
    if (own.diff) return own.diff;

    const other = this.findInverseMatch(
      id,
      target,
      family,
      areCharacters,
      currentHidden,
    );
    if (other?.diff) return { target, type, label, hidden: other.diff.hidden };
    if (own.any) return own.any;
    return other?.any
      ? { target, type, label, hidden: other.any.hidden }
      : null;
  }

  /** True when players can see any stored copy of `connection`, either way round. */
  private hasPublicMatch(id: string, connection: Connection): boolean {
    const { target, type, label } = connection;
    const areCharacters = this.areCharacters(id, target);
    const family = this.resolveFamily(connection, areCharacters);
    const inverse = family && inverseFamilyType(family);
    const isPublic = (
      owner: string,
      other: string,
      exact: ExactQuery | null,
      kind: FamilyConnectionType | undefined,
    ) =>
      (this.store.entities[owner]?.connections ?? []).some(
        (link) =>
          link.target === other &&
          !isPrivateConnection(link) &&
          matchesStoredLink(link, exact, kind, areCharacters),
      );
    return (
      isPublic(id, target, { type, label }, family) ||
      (inverse !== undefined && isPublic(target, id, null, inverse))
    );
  }

  private findInverseMatch(
    id: string,
    target: string,
    family: FamilyConnectionType | undefined,
    areCharacters: boolean,
    currentHidden: boolean,
  ) {
    const inverse = family && inverseFamilyType(family);
    if (!inverse) return undefined;
    return this.linkIndex.findMatch(
      this.store.entities[target]?.connections,
      id,
      null,
      inverse,
      areCharacters,
      currentHidden,
    );
  }

  /** Like the vault, reads a phrase as a family link only between characters. */
  private areCharacters(id: string, target: string): boolean {
    return (
      this.store.entities[id]?.type === "character" &&
      this.store.entities[target]?.type === "character"
    );
  }

  private resolveFamily(
    { type, label }: Pick<Connection, "type" | "label">,
    areCharacters: boolean,
  ): FamilyConnectionType | undefined {
    if (isFamilyType(type)) return type;
    return label && areCharacters ? resolveFamilyAlias(label)?.type : undefined;
  }

  /**
   * Changes every stored link that says the same. Deduplicates by owner,
   * target, type, and normalized label, then delegates to the store's
   * all-or-none batch operation when available.
   */
  async setConnectionHidden(
    id: string,
    connection: Connection,
    hidden: boolean,
  ): Promise<void> {
    const updates = this.deduplicateVisibilityUpdates(id, connection, hidden);
    if (updates.length === 0) {
      throw new Error(`Failed to change link visibility for entity ${id}`);
    }

    const invalidateBoth = () => {
      this.linkIndex.invalidate(this.store.entities[id]?.connections);
      this.linkIndex.invalidate(
        this.store.entities[connection.target]?.connections,
      );
    };

    if (this.store.setConnectionsHidden) {
      const changed = await this.store.setConnectionsHidden(updates);
      invalidateBoth();
      if (!changed) {
        throw new Error(`Failed to change link visibility for entity ${id}`);
      }
      return;
    }

    try {
      await this.setConnectionsHiddenFallback(id, updates);
    } finally {
      invalidateBoth();
    }
  }

  private deduplicateVisibilityUpdates(
    id: string,
    connection: Connection,
    hidden: boolean,
  ): ConnectionVisibilityTarget[] {
    const { target, type, label } = connection;
    const areCharacters = this.areCharacters(id, target);
    const family = this.resolveFamily(connection, areCharacters);
    const inverse = family && inverseFamilyType(family);

    const ownLinks = this.linkIndex.listDistinctMatches(
      this.store.entities[id]?.connections,
      target,
      { type, label },
      family,
      areCharacters,
    );
    const otherLinks = inverse
      ? this.linkIndex.listDistinctMatches(
          this.store.entities[target]?.connections,
          id,
          null,
          inverse,
          areCharacters,
        )
      : [];

    const seen = new Set<string>();
    const updates: ConnectionVisibilityTarget[] = [];
    const appendOwnerUpdates = (
      owner: string,
      targetId: string,
      links: Links,
    ) => {
      for (const link of links) {
        // An empty label matches only the unlabelled link; leaving it out
        // would change every link of this type to the same target.
        const linkLabel = link.label ?? "";
        const key = `${owner}\0${targetId}\0${link.type}\0${linkLabel.trim().toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        updates.push({
          sourceId: owner,
          targetId,
          type: link.type,
          hidden,
          label: linkLabel,
        });
      }
    };

    appendOwnerUpdates(id, target, ownLinks);
    appendOwnerUpdates(target, id, otherLinks);
    return updates;
  }

  private async setConnectionsHiddenFallback(
    id: string,
    updates: ConnectionVisibilityTarget[],
  ): Promise<void> {
    let allChanged = true;
    let cause: unknown;
    for (const update of updates) {
      try {
        const changed = await this.store.setConnectionHidden?.(
          update.sourceId,
          update.targetId,
          update.type,
          update.hidden,
          update.label,
        );
        allChanged &&= Boolean(changed);
      } catch (error) {
        allChanged = false;
        cause = error;
      }
    }
    if (!allChanged) {
      throw new Error(`Failed to change link visibility for entity ${id}`, {
        cause,
      });
    }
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
    return entity ? toExistingEntityFields(entity) : null;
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

function toExistingEntityFields(entity: Partial<Entity>): ExistingEntityFields {
  const legacyTags = (entity as { tags?: string[] }).tags;
  return {
    title: entity.title ?? "",
    content: entity.content ?? "",
    lore: entity.lore,
    labels: entity.labels,
    ...(legacyTags ? { tags: legacyTags } : {}),
    aliases: entity.aliases,
    type: (entity.type as string) ?? "",
    parent: entity.parent,
    startDate: fromTemporalMetadata(entity.start_date),
    endDate: fromTemporalMetadata(entity.end_date),
    visibility: toDraftVisibility(entity.visibility),
  };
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
