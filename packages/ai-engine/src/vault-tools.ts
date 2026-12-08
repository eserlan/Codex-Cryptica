import {
  isPlayerSafeEntity,
  sanitizePlayerSafeEntity,
  type Entity,
  type VaultMinimal,
} from "schema";
import type { AISearchService } from "./config";
import { isRetrievalEntityVisible } from "./context-retrieval-records";
import { searchVault } from "./context-retrieval-search";
import { getConsolidatedContext } from "./text-generation-context";

export { isRetrievalEntityVisible };

export const MAX_VAULT_SEARCH_LIMIT = 10;
export const DEFAULT_VAULT_SEARCH_LIMIT = 5;
export const DEFAULT_MAX_CONNECTIONS_TO_EXAMINE = 200;
const EXCERPT_MAX_CHARS = 240;
const DEFAULT_MAX_ENTITY_CONTENT_CHARS = 32_000;
const MAX_PLAYER_SEARCH_CONTENT_CHARS = 8_000;
const SANITIZE_BOUNDARY_SLACK_CHARS = 1_024;
const MAX_PLAYER_PROJECTION_VARIANTS = 4;
const MAX_ENTITY_ALIASES = 16;
const MAX_CONNECTIONS_RESULT = 24;
const MAX_TOOL_ID_CHARS = 256;
const MAX_TOOL_TITLE_CHARS = 240;
const MAX_TOOL_TYPE_CHARS = 80;
const MAX_TOOL_ALIAS_CHARS = 120;
const MAX_TOOL_LABEL_CHARS = 160;

export interface VaultToolDeclaration {
  name: "search_vault" | "get_entity" | "get_connections";
  description: string;
  parameters: {
    type: "OBJECT";
    properties: Record<string, Record<string, unknown>>;
    required: string[];
  };
}

export const VAULT_TOOL_DECLARATIONS: readonly VaultToolDeclaration[] = [
  {
    name: "search_vault",
    description:
      "Search the user's local Codex vault for entities matching a query. Returns matching entity IDs, titles, types, and short excerpts.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: {
          type: "STRING",
          description: "Search keywords, entity name, title, or topic.",
        },
        limit: {
          type: "INTEGER",
          description: `Maximum number of results to return (1-${MAX_VAULT_SEARCH_LIMIT}, default ${DEFAULT_VAULT_SEARCH_LIMIT}).`,
        },
      },
      required: ["query"],
    },
  },
  {
    name: "get_entity",
    description:
      "Retrieve the full visible lore record for a single entity by its exact ID.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: {
          type: "STRING",
          description: "The exact entity ID to fetch.",
        },
      },
      required: ["id"],
    },
  },
  {
    name: "get_connections",
    description:
      "List visible entities connected to a given entity ID, including relationship labels.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: {
          type: "STRING",
          description:
            "The exact entity ID whose connections should be listed.",
        },
      },
      required: ["id"],
    },
  },
] as const;

type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string };

function isValidSearchLimit(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_VAULT_SEARCH_LIMIT
  );
}

function parseSearchVaultArgs(
  raw: Record<string, unknown>,
): ParseResult<{ query: string; limit?: number }> {
  const unexpected = Object.keys(raw).find(
    (key) => key !== "query" && key !== "limit",
  );
  if (unexpected) {
    return { ok: false, error: `Unrecognized key: ${unexpected}` };
  }
  if (typeof raw.query !== "string" || raw.query.trim().length === 0) {
    return { ok: false, error: "query must be a non-empty string" };
  }
  if (raw.limit !== undefined && !isValidSearchLimit(raw.limit)) {
    return {
      ok: false,
      error: `limit must be an integer between 1 and ${MAX_VAULT_SEARCH_LIMIT}`,
    };
  }
  return {
    ok: true,
    data: {
      query: raw.query.trim(),
      ...(raw.limit !== undefined ? { limit: raw.limit } : {}),
    },
  };
}

function parseIdOnlyArgs(
  raw: Record<string, unknown>,
): ParseResult<{ id: string }> {
  for (const key of Object.keys(raw)) {
    if (key !== "id") {
      return { ok: false, error: `Unrecognized key: ${key}` };
    }
  }
  if (typeof raw.id !== "string" || raw.id.trim().length === 0) {
    return { ok: false, error: "id must be a non-empty string" };
  }
  return { ok: true, data: { id: raw.id.trim() } };
}

export interface VaultToolCall {
  name: string;
  args?: Record<string, unknown>;
}

export type VaultToolSecrecyPolicy = "full" | "player-visible";

export interface VaultToolHandleRegistry {
  toHandle(fullId: string): string;
  resolveId(handleOrId: string): string;
}

const MAX_HANDLE_REGISTRY_ENTRIES = 1024;

function hashLongId(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Creates a bounded bi-directional handle registry for entity IDs exceeding tool field caps. */
export function createVaultToolHandleRegistry(
  maxEntries = MAX_HANDLE_REGISTRY_ENTRIES,
): VaultToolHandleRegistry {
  const fullToHandle = new Map<string, string>();
  const handleToFull = new Map<string, string>();
  let seq = 0;

  return {
    toHandle(fullId: string): string {
      if (fullId.length <= MAX_TOOL_ID_CHARS) return fullId;
      const existing = fullToHandle.get(fullId);
      if (existing) {
        fullToHandle.delete(fullId);
        fullToHandle.set(fullId, existing);
        return existing;
      }
      if (fullToHandle.size >= maxEntries) {
        const oldest = fullToHandle.keys().next();
        if (!oldest.done) {
          const removedHandle = fullToHandle.get(oldest.value);
          fullToHandle.delete(oldest.value);
          if (removedHandle) handleToFull.delete(removedHandle);
        }
      }
      let handle = `vt-ref-${++seq}-${hashLongId(fullId)}`;
      while (handleToFull.has(handle)) {
        handle = `vt-ref-${++seq}-${hashLongId(fullId)}`;
      }
      fullToHandle.set(fullId, handle);
      handleToFull.set(handle, fullId);
      return handle;
    },
    resolveId(handleOrId: string): string {
      return handleToFull.get(handleOrId) ?? handleOrId;
    },
  };
}

export interface VaultToolDependencies {
  vault: VaultMinimal;
  searchService?: AISearchService;
  loadEntityContent?: (
    id: string,
    signal?: AbortSignal,
  ) => Promise<{ content?: string; lore?: string } | undefined>;
  getEntity?: (id: string) => Entity | undefined;
  signal?: AbortSignal;
  excludeIds?: ReadonlySet<string>;
  /** Secrecy projection policy for tool results; Adventure AI GM enforces "player-visible". */
  secrecyPolicy?: VaultToolSecrecyPolicy;
  /** Application-authorized hidden entity IDs permitted through player-visible projection (still excludes lore). */
  authorizedEntityIds?: ReadonlySet<string>;
  /** Optional handle registry preserving exact multi-hop lookups for long IDs. */
  idHandles?: VaultToolHandleRegistry;
  /** Optional limits for callers that need a smaller per-call work budget. */
  maxEntityContentChars?: number;
  maxConnectionsToExamine?: number;
}

export interface VaultToolExecutionResult {
  ok: boolean;
  name: string;
  entityIds: string[];
  privateLore?: string;
  /** Structured GM-only text returned in `response` (plus `lore`), used by Adventure secrecy guards. */
  gmOnlyTexts?: string[];
  response: Record<string, unknown>;
}

function getAllEntities(vault: VaultMinimal): Entity[] {
  if (vault.entities) {
    const values = Object.values(vault.entities);
    if (values.length > 0 || !vault.allEntities?.length) {
      return values;
    }
  }
  return vault.allEntities ?? [];
}

function findEntityById(vault: VaultMinimal, id: string): Entity | undefined {
  if (vault.entities?.[id]) return vault.entities[id];
  return vault.allEntities?.find((e) => e.id === id);
}

const fallbackHandleRegistries = new WeakMap<object, VaultToolHandleRegistry>();

function getHandleRegistry(
  deps: VaultToolDependencies,
): VaultToolHandleRegistry {
  if (deps.idHandles) return deps.idHandles;
  const key: object =
    deps.vault.entities ?? deps.vault.allEntities ?? deps.vault;
  let registry = fallbackHandleRegistries.get(key);
  if (!registry) {
    registry = createVaultToolHandleRegistry();
    fallbackHandleRegistries.set(key, registry);
  }
  return registry;
}

function toToolId(fullId: string, deps: VaultToolDependencies): string {
  return getHandleRegistry(deps).toHandle(fullId);
}

function resolveToolId(rawId: string, deps: VaultToolDependencies): string {
  return getHandleRegistry(deps).resolveId(rawId);
}

function isPlayerVisibleMode(deps: VaultToolDependencies): boolean {
  return deps.secrecyPolicy === "player-visible" || Boolean(deps.vault.isGuest);
}

function isAllowedEntity(
  entity: Entity | undefined | null,
  deps: VaultToolDependencies,
): entity is Entity {
  if (!entity) return false;
  if (deps.excludeIds?.has(entity.id)) return false;
  if (!isPlayerVisibleMode(deps)) {
    return isRetrievalEntityVisible(entity, deps.vault);
  }
  return isPlayerSafeEntity(
    entity,
    deps.vault.defaultVisibility ?? "visible",
    deps.authorizedEntityIds,
  );
}

function isHiddenVaultEntity(entity: Entity, vault: VaultMinimal): boolean {
  if (vault.isGuest) return false;
  return !isPlayerSafeEntity(entity, vault.defaultVisibility ?? "visible");
}

function pushUniqueText(target: string[], value: string | undefined): void {
  const trimmed = value?.trim();
  if (!trimmed || target.includes(trimmed)) return;
  target.push(trimmed);
}

function truncateBounded(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error("Vault tool execution aborted");
  error.name = "AbortError";
  throw error;
}

function buildExcerptInfo(
  entity: Entity,
  omitLore: boolean,
): { excerpt: string; fromLore: boolean } {
  const visibleContent = entity.content?.trim();
  const loreFallback = !omitLore ? entity.lore?.trim() : "";
  const source = visibleContent || loreFallback || "";
  const fromLore = !visibleContent && Boolean(loreFallback);
  const excerpt =
    source.length <= EXCERPT_MAX_CHARS
      ? source
      : `${source.slice(0, EXCERPT_MAX_CHARS - 1).trimEnd()}…`;
  return { excerpt, fromLore };
}

const NOOP_SEARCH_SERVICE: AISearchService = {
  async search() {
    return [];
  },
};

interface SourceEntityStamp {
  entity: Entity;
  id: string;
  title: string;
  type: string;
  status: Entity["status"];
  kind: Entity["kind"];
  visibility: Entity["visibility"];
  labelsKey: string;
  aliasesKey: string;
  biomeRefCount: number;
  contentLen: number;
  contentSig: number;
  contentLoaded: unknown;
  updatedAt: unknown;
}

interface CachedPlayerSafeProjection {
  defaultVisibility: "visible" | "hidden";
  maxSearchChars: number;
  excludeKey: string;
  authorizedKey: string;
  sourceStamps: SourceEntityStamp[];
  allKnownEntityIds: ReadonlySet<string>;
  includedEntityIds: ReadonlySet<string>;
  projectedById: ReadonlyMap<string, Entity>;
  projectedVault: VaultMinimal;
}

const playerSafeProjectionCache = new WeakMap<
  object,
  CachedPlayerSafeProjection[]
>();

function computeContentSignature(content: string | undefined): number {
  if (!content || content.length === 0) return 0;
  const len = content.length;
  return (
    content.charCodeAt(0) ^
    (content.charCodeAt(len >> 1) << 8) ^
    (content.charCodeAt(len - 1) << 16)
  );
}

function joinBoundedStrings(
  values: readonly string[] | undefined,
  limit?: number,
): string {
  if (!values || values.length === 0) return "";
  const slice = limit !== undefined ? values.slice(0, limit) : values;
  return slice.join("\0");
}

function serializeIdSet(ids: ReadonlySet<string> | undefined): string {
  if (!ids || ids.size === 0) return "";
  return [...ids].sort().join("\0");
}

function createSourceStamp(entity: Entity): SourceEntityStamp {
  const rawRecord = entity as { contentLoaded?: unknown; updatedAt?: unknown };
  const content = entity.content;
  return {
    entity,
    id: entity.id,
    title: entity.title,
    type: entity.type,
    status: entity.status,
    kind: entity.kind,
    visibility: entity.visibility,
    labelsKey: joinBoundedStrings(entity.labels),
    aliasesKey: joinBoundedStrings(entity.aliases, MAX_ENTITY_ALIASES),
    biomeRefCount: entity.biome?.referenceLinks?.length ?? 0,
    contentLen: content?.length ?? 0,
    contentSig: computeContentSignature(content),
    contentLoaded: rawRecord.contentLoaded,
    updatedAt: rawRecord.updatedAt,
  };
}

function isEntityMetaEqual(entity: Entity, stamp: SourceEntityStamp): boolean {
  return (
    stamp.entity === entity &&
    stamp.id === entity.id &&
    stamp.title === entity.title &&
    stamp.type === entity.type &&
    stamp.status === entity.status &&
    stamp.kind === entity.kind &&
    stamp.visibility === entity.visibility
  );
}

function isEntityBodyStampEqual(
  entity: Entity,
  stamp: SourceEntityStamp,
): boolean {
  const content = entity.content;
  const rawRecord = entity as { contentLoaded?: unknown; updatedAt?: unknown };
  return (
    stamp.contentLen === (content?.length ?? 0) &&
    stamp.contentSig === computeContentSignature(content) &&
    stamp.labelsKey === joinBoundedStrings(entity.labels) &&
    stamp.aliasesKey ===
      joinBoundedStrings(entity.aliases, MAX_ENTITY_ALIASES) &&
    stamp.biomeRefCount === (entity.biome?.referenceLinks?.length ?? 0) &&
    stamp.contentLoaded === rawRecord.contentLoaded &&
    stamp.updatedAt === rawRecord.updatedAt
  );
}

function doSourceStampsMatch(
  rawEntities: readonly Entity[],
  stamps: readonly SourceEntityStamp[],
): boolean {
  if (rawEntities.length !== stamps.length) return false;
  for (let i = 0; i < rawEntities.length; i += 1) {
    const entity = rawEntities[i];
    const stamp = stamps[i];
    if (
      !isEntityMetaEqual(entity, stamp) ||
      !isEntityBodyStampEqual(entity, stamp)
    ) {
      return false;
    }
  }
  return true;
}

function sliceBoundedRawContent(
  content: string | undefined,
  maxContentChars: number,
): string {
  if (typeof content !== "string" || content.length === 0) return "";
  const limit = maxContentChars + SANITIZE_BOUNDARY_SLACK_CHARS;
  return content.length > limit ? content.slice(0, limit) : content;
}

function projectPlayerSafeEntityCopy(
  entity: Entity,
  maxContentChars: number,
  includedEntityIds: ReadonlySet<string>,
  allKnownEntityIds: ReadonlySet<string>,
): Entity {
  const preSanitized: Entity = {
    id: entity.id,
    title: truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS),
    type: truncateBounded(entity.type, MAX_TOOL_TYPE_CHARS),
    labels: [],
    aliases: (entity.aliases ?? [])
      .slice(0, MAX_ENTITY_ALIASES)
      .map((alias) => truncateBounded(alias, MAX_TOOL_ALIAS_CHARS)),
    content: sliceBoundedRawContent(entity.content, maxContentChars),
    connections: [],
    status: entity.status,
    ...(entity.biome !== undefined ? { biome: entity.biome } : {}),
  };
  const sanitized = sanitizePlayerSafeEntity(
    preSanitized,
    includedEntityIds,
    allKnownEntityIds,
  );
  delete sanitized.biome;
  return sanitized;
}

function resolvePlayerSearchContentCap(deps: VaultToolDependencies): number {
  const configured =
    deps.maxEntityContentChars ?? MAX_PLAYER_SEARCH_CONTENT_CHARS;
  return Math.max(0, Math.min(configured, MAX_PLAYER_SEARCH_CONTENT_CHARS));
}

function getVaultSnapshotCacheKey(deps: VaultToolDependencies): object {
  const entityMap = deps.vault.entities;
  if (entityMap && Object.keys(entityMap).length > 0) {
    return entityMap;
  }
  if (deps.vault.allEntities && deps.vault.allEntities.length > 0) {
    return deps.vault.allEntities;
  }
  return deps.idHandles ?? entityMap ?? deps.vault;
}

function buildPlayerSafeProjection(
  rawEntities: readonly Entity[],
  deps: VaultToolDependencies,
  maxSearchChars: number,
  defaultVisibility: "visible" | "hidden",
  excludeKey: string,
  authorizedKey: string,
): CachedPlayerSafeProjection {
  const allKnownEntityIds = new Set<string>();
  const includedEntityIds = new Set<string>();
  const includedRaw: Entity[] = [];
  const sourceStamps: SourceEntityStamp[] = [];

  for (const entity of rawEntities) {
    assertNotAborted(deps.signal);
    allKnownEntityIds.add(entity.id);
    sourceStamps.push(createSourceStamp(entity));
    if (isAllowedEntity(entity, deps)) {
      includedEntityIds.add(entity.id);
      includedRaw.push(entity);
    }
  }

  const projectedEntities: Entity[] = [];
  const projectedById = new Map<string, Entity>();
  const projectedEntitiesMap: Record<string, Entity> = {};

  for (const entity of includedRaw) {
    assertNotAborted(deps.signal);
    const projected = projectPlayerSafeEntityCopy(
      entity,
      maxSearchChars,
      includedEntityIds,
      allKnownEntityIds,
    );
    projected.content = sliceTextField(projected.content ?? "", maxSearchChars);
    projectedEntities.push(projected);
    projectedById.set(entity.id, projected);
    projectedEntitiesMap[entity.id] = projected;
  }

  const projectedVault: VaultMinimal = {
    activeVaultId: deps.vault.activeVaultId,
    selectedEntityId: null,
    entities: projectedEntitiesMap,
    allEntities: projectedEntities,
    inboundConnections: {},
    defaultVisibility,
    isGuest: true,
  };

  return {
    defaultVisibility,
    maxSearchChars,
    excludeKey,
    authorizedKey,
    sourceStamps,
    allKnownEntityIds,
    includedEntityIds,
    projectedById,
    projectedVault,
  };
}

function getPlayerSafeProjection(
  deps: VaultToolDependencies,
): CachedPlayerSafeProjection {
  const rawEntities = getAllEntities(deps.vault);
  const cacheKey = getVaultSnapshotCacheKey(deps);
  const defaultVisibility = deps.vault.defaultVisibility ?? "visible";
  const maxSearchChars = resolvePlayerSearchContentCap(deps);
  const excludeKey = serializeIdSet(deps.excludeIds);
  const authorizedKey = serializeIdSet(deps.authorizedEntityIds);

  let variants = playerSafeProjectionCache.get(cacheKey);
  if (
    variants?.length &&
    !doSourceStampsMatch(rawEntities, variants[0].sourceStamps)
  ) {
    variants = undefined;
  }

  const cached = variants?.find(
    (entry) =>
      entry.defaultVisibility === defaultVisibility &&
      entry.maxSearchChars === maxSearchChars &&
      entry.excludeKey === excludeKey &&
      entry.authorizedKey === authorizedKey,
  );
  if (cached) return cached;

  const built = buildPlayerSafeProjection(
    rawEntities,
    deps,
    maxSearchChars,
    defaultVisibility,
    excludeKey,
    authorizedKey,
  );
  const nextVariants = [
    built,
    ...(variants ?? []).slice(0, MAX_PLAYER_PROJECTION_VARIANTS - 1),
  ];
  playerSafeProjectionCache.set(cacheKey, nextVariants);
  return built;
}

async function searchPlayerVisibleProjection(
  query: string,
  limit: number,
  projection: CachedPlayerSafeProjection,
  signal?: AbortSignal,
): Promise<string[]> {
  assertNotAborted(signal);
  const projectedEntities = projection.projectedVault.allEntities ?? [];
  if (projectedEntities.length === 0) return [];

  const ranked = await searchVault(
    query,
    projection.projectedVault,
    NOOP_SEARCH_SERVICE,
    {
      limit: Math.max(limit * 2, MAX_VAULT_SEARCH_LIMIT),
      includeDrafts: true,
      signal,
    },
  );
  if (ranked.length > 0) return ranked.map((r) => r.id);

  const needle = query.trim().toLowerCase();
  if (!needle || needle.length >= 2) return [];
  return projectedEntities
    .filter((entity) => {
      assertNotAborted(signal);
      const haystack = [
        entity.title,
        entity.type,
        ...(entity.aliases ?? []),
        entity.content ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    })
    .map((entity) => entity.id);
}

async function collectSearchCandidateIds(
  query: string,
  limit: number,
  deps: VaultToolDependencies,
): Promise<string[]> {
  if (deps.searchService) {
    const rawResults = await deps.searchService.search(query, {
      limit: Math.max(limit * 2, MAX_VAULT_SEARCH_LIMIT),
      signal: deps.signal,
    });
    return rawResults.map((r) => r.id);
  }
  const needle = query.toLowerCase();
  return getAllEntities(deps.vault)
    .filter((e) => {
      assertNotAborted(deps.signal);
      if (!isAllowedEntity(e, deps)) return false;
      const haystack = [
        e.title,
        ...(e.aliases ?? []),
        e.content ?? "",
        ...(e.lore ? [e.lore] : []),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    })
    .map((e) => e.id);
}

function toSearchResultEntry(
  entity: Entity,
  omitLore: boolean,
  deps: VaultToolDependencies,
  gmOnlyTexts: string[],
): { id: string; title: string; type: string; excerpt: string } {
  const { excerpt, fromLore } = buildExcerptInfo(entity, omitLore);
  const title = truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS);
  if (!omitLore) {
    if (isHiddenVaultEntity(entity, deps.vault)) {
      pushUniqueText(gmOnlyTexts, title);
      pushUniqueText(gmOnlyTexts, excerpt);
    } else if (fromLore) {
      pushUniqueText(gmOnlyTexts, excerpt);
    }
  }
  return {
    id: toToolId(entity.id, deps),
    title,
    type: truncateBounded(entity.type, MAX_TOOL_TYPE_CHARS),
    excerpt,
  };
}

function resolveGmSearchEntity(
  id: string,
  deps: VaultToolDependencies,
): Entity | undefined {
  const entity = findEntityById(deps.vault, id);
  return isAllowedEntity(entity, deps) ? entity : undefined;
}

async function runSearchVault(
  args: { query: string; limit?: number },
  deps: VaultToolDependencies,
): Promise<VaultToolExecutionResult> {
  assertNotAborted(deps.signal);
  const limit = args.limit ?? DEFAULT_VAULT_SEARCH_LIMIT;
  const omitLore = isPlayerVisibleMode(deps);
  const projection = omitLore ? getPlayerSafeProjection(deps) : null;
  const candidateIds = projection
    ? await searchPlayerVisibleProjection(
        args.query,
        limit,
        projection,
        deps.signal,
      )
    : await collectSearchCandidateIds(args.query, limit, deps);
  assertNotAborted(deps.signal);

  const results: Array<{
    id: string;
    title: string;
    type: string;
    excerpt: string;
  }> = [];
  const gmOnlyTexts: string[] = [];
  const seen = new Set<string>();

  for (const id of candidateIds) {
    assertNotAborted(deps.signal);
    if (seen.has(id) || results.length >= limit) continue;
    seen.add(id);
    const entity = projection
      ? projection.projectedById.get(id)
      : resolveGmSearchEntity(id, deps);
    if (!entity) continue;
    results.push(toSearchResultEntry(entity, omitLore, deps, gmOnlyTexts));
  }

  return {
    ok: true,
    name: "search_vault",
    entityIds: results.map((r) => r.id),
    ...(gmOnlyTexts.length > 0 ? { gmOnlyTexts } : {}),
    response: { results },
  };
}

function resolveAllowedEntity(
  id: string,
  deps: VaultToolDependencies,
): Entity | undefined {
  const entity = deps.getEntity
    ? deps.getEntity(id)
    : findEntityById(deps.vault, id);
  return isAllowedEntity(entity, deps) ? entity : undefined;
}

function sliceTextField<T extends string | undefined>(
  value: T,
  maxChars: number,
): T {
  return (typeof value === "string" ? value.slice(0, maxChars) : value) as T;
}

function formatBoundedContext(
  entity: Entity,
  omitLore: boolean,
  maxContentChars: number,
): string {
  const rawContent = getConsolidatedContext(entity, { isGuest: omitLore });
  return rawContent.length > maxContentChars
    ? `${rawContent.slice(0, Math.max(0, maxContentChars - 1))}…`
    : rawContent;
}

function extractPrivateLore(
  entity: Entity,
  omitLore: boolean,
): string | undefined {
  if (omitLore) return undefined;
  const trimmed = entity.lore?.trim();
  return trimmed || undefined;
}

function collectGetEntityGmOnlyTexts(
  entity: Entity,
  vault: VaultMinimal,
  omitLore: boolean,
  privateLore: string | undefined,
  aliases: readonly string[],
): string[] {
  if (omitLore) return [];
  const gmOnlyTexts: string[] = [];
  pushUniqueText(gmOnlyTexts, privateLore);
  if (!isHiddenVaultEntity(entity, vault)) return gmOnlyTexts;

  pushUniqueText(gmOnlyTexts, entity.title);
  for (const alias of aliases) pushUniqueText(gmOnlyTexts, alias);
  pushUniqueText(gmOnlyTexts, entity.content);
  return gmOnlyTexts;
}

function buildGetEntityResult(
  entity: Entity,
  deps: VaultToolDependencies,
): VaultToolExecutionResult {
  const omitLore = isPlayerVisibleMode(deps);
  const maxContentChars = Math.min(
    deps.maxEntityContentChars ?? DEFAULT_MAX_ENTITY_CONTENT_CHARS,
    DEFAULT_MAX_ENTITY_CONTENT_CHARS,
  );
  const boundedTitle = truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS);
  let boundedEntity: Entity;
  if (omitLore) {
    const projection = getPlayerSafeProjection(deps);
    boundedEntity = projectPlayerSafeEntityCopy(
      entity,
      maxContentChars,
      projection.includedEntityIds,
      projection.allKnownEntityIds,
    );
  } else {
    boundedEntity = {
      ...entity,
      title: boundedTitle,
      lore: sliceTextField(entity.lore, maxContentChars),
      content: sliceTextField(entity.content, maxContentChars),
    };
  }
  const aliases = (entity.aliases ?? [])
    .slice(0, MAX_ENTITY_ALIASES)
    .map((alias) => truncateBounded(alias, MAX_TOOL_ALIAS_CHARS));
  const privateLore = extractPrivateLore(boundedEntity, omitLore);
  const gmOnlyTexts = collectGetEntityGmOnlyTexts(
    boundedEntity,
    deps.vault,
    omitLore,
    privateLore,
    aliases,
  );
  const toolId = toToolId(entity.id, deps);
  return {
    ok: true,
    name: "get_entity",
    entityIds: [toolId],
    ...(privateLore ? { privateLore } : {}),
    ...(gmOnlyTexts.length > 0 ? { gmOnlyTexts } : {}),
    response: {
      id: toolId,
      title: boundedTitle,
      type: truncateBounded(entity.type, MAX_TOOL_TYPE_CHARS),
      aliases,
      content: formatBoundedContext(boundedEntity, omitLore, maxContentChars),
    },
  };
}

async function runGetEntity(
  args: { id: string },
  deps: VaultToolDependencies,
): Promise<VaultToolExecutionResult> {
  assertNotAborted(deps.signal);
  const resolvedId = resolveToolId(args.id, deps);
  const initialEntity = resolveAllowedEntity(resolvedId, deps);
  if (!initialEntity) {
    return {
      ok: false,
      name: "get_entity",
      entityIds: [],
      response: { error: "Not found" },
    };
  }

  const entity = await hydrateEntityForTool(resolvedId, initialEntity, deps);
  if (!entity) {
    return {
      ok: false,
      name: "get_entity",
      entityIds: [],
      response: { error: "Not found" },
    };
  }

  return buildGetEntityResult(entity, deps);
}

async function hydrateEntityForTool(
  id: string,
  entity: Entity,
  deps: VaultToolDependencies,
): Promise<Entity | null> {
  const contentLoaded = (entity as Entity & { contentLoaded?: boolean })
    .contentLoaded;
  const loader = deps.loadEntityContent;
  if (contentLoaded !== false || !loader) {
    return entity;
  }

  const hydrated = await loader(entity.id, deps.signal);
  assertNotAborted(deps.signal);
  const currentEntity = resolveAllowedEntity(id, deps);
  if (!currentEntity || !hydrated) return null;
  const merged = { ...currentEntity, ...hydrated };
  return isAllowedEntity(merged, deps) ? merged : null;
}

interface VisibleConnectionEntry {
  id: string;
  title: string;
  type: string;
  label?: string;
}

interface ConnectionCandidate {
  targetId?: string;
  hidden?: boolean;
  label?: string;
}

interface InboundConnectionRecord {
  sourceId?: string;
  connection?: {
    hidden?: boolean;
    label?: string;
  };
}

function recordConnectionGmOnlyTexts(
  target: Entity,
  deps: VaultToolDependencies,
  rootHidden: boolean,
  hidden: boolean | undefined,
  label: string | undefined,
  gmOnlyTexts: string[],
): void {
  if (isPlayerVisibleMode(deps)) return;
  const targetHidden = isHiddenVaultEntity(target, deps.vault);
  if (targetHidden) pushUniqueText(gmOnlyTexts, target.title);
  if (rootHidden || hidden || targetHidden) {
    pushUniqueText(gmOnlyTexts, label);
  }
}

function resolveVisibleConnectionTarget(
  targetId: string | undefined,
  hidden: boolean | undefined,
  label: string | undefined,
  deps: VaultToolDependencies,
  seen: Set<string>,
  rootHidden: boolean,
  gmOnlyTexts: string[],
): VisibleConnectionEntry | null {
  const omitHidden = isPlayerVisibleMode(deps);
  if ((omitHidden && hidden) || !targetId || seen.has(targetId)) {
    return null;
  }
  const target = findEntityById(deps.vault, targetId);
  if (!isAllowedEntity(target, deps)) return null;
  seen.add(targetId);
  const boundedTitle = truncateBounded(target.title, MAX_TOOL_TITLE_CHARS);
  const boundedLabel = label
    ? truncateBounded(label, MAX_TOOL_LABEL_CHARS)
    : undefined;
  recordConnectionGmOnlyTexts(
    { ...target, title: boundedTitle },
    deps,
    rootHidden,
    hidden,
    boundedLabel,
    gmOnlyTexts,
  );
  return {
    id: toToolId(target.id, deps),
    title: boundedTitle,
    type: truncateBounded(target.type, MAX_TOOL_TYPE_CHARS),
    ...(boundedLabel ? { label: boundedLabel } : {}),
  };
}

function collectVisibleConnections<T>(
  items: readonly T[] | undefined,
  toCandidate: (item: T) => ConnectionCandidate,
  deps: VaultToolDependencies,
  seen: Set<string>,
  connections: VisibleConnectionEntry[],
  gmOnlyTexts: string[],
  rootHidden: boolean,
  budget: { remainingExamine: number; maxResults: number; truncated: boolean },
): void {
  if (!Array.isArray(items)) return;
  let index = 0;
  while (
    index < items.length &&
    budget.remainingExamine > 0 &&
    connections.length < budget.maxResults
  ) {
    assertNotAborted(deps.signal);
    budget.remainingExamine -= 1;
    const candidate = toCandidate(items[index]);
    index += 1;
    const visible = resolveVisibleConnectionTarget(
      candidate.targetId,
      candidate.hidden,
      candidate.label,
      deps,
      seen,
      rootHidden,
      gmOnlyTexts,
    );
    if (visible) connections.push(visible);
  }
  if (index < items.length) {
    budget.truncated = true;
  }
}

function runGetConnections(
  args: { id: string },
  deps: VaultToolDependencies,
): VaultToolExecutionResult {
  assertNotAborted(deps.signal);
  const resolvedId = resolveToolId(args.id, deps);
  const entity = findEntityById(deps.vault, resolvedId);
  if (!isAllowedEntity(entity, deps)) {
    return {
      ok: false,
      name: "get_connections",
      entityIds: [],
      response: { error: "Not found" },
    };
  }

  const rootTitle = truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS);
  const rootId = toToolId(entity.id, deps);
  const omitHidden = isPlayerVisibleMode(deps);
  const rootHidden = !omitHidden && isHiddenVaultEntity(entity, deps.vault);
  const gmOnlyTexts: string[] = [];
  if (rootHidden) pushUniqueText(gmOnlyTexts, rootTitle);

  const seen = new Set<string>([entity.id]);
  const connections: VisibleConnectionEntry[] = [];
  const budget = {
    remainingExamine: Math.max(
      0,
      deps.maxConnectionsToExamine ?? DEFAULT_MAX_CONNECTIONS_TO_EXAMINE,
    ),
    maxResults: MAX_CONNECTIONS_RESULT,
    truncated: false,
  };

  collectVisibleConnections(
    entity.connections,
    (connection) => ({
      targetId: connection.target,
      hidden: connection.hidden,
      label: connection.label,
    }),
    deps,
    seen,
    connections,
    gmOnlyTexts,
    rootHidden,
    budget,
  );
  const rawInbound = deps.vault.inboundConnections?.[entity.id];
  const inbound: readonly InboundConnectionRecord[] | undefined = Array.isArray(
    rawInbound,
  )
    ? rawInbound
    : undefined;
  collectVisibleConnections(
    inbound,
    (item) => ({
      targetId: item?.sourceId,
      hidden: item?.connection?.hidden,
      label: item?.connection?.label,
    }),
    deps,
    seen,
    connections,
    gmOnlyTexts,
    rootHidden,
    budget,
  );

  return {
    ok: true,
    name: "get_connections",
    entityIds: [rootId, ...connections.map((c) => c.id)],
    ...(gmOnlyTexts.length > 0 ? { gmOnlyTexts } : {}),
    response: {
      id: rootId,
      title: rootTitle,
      connections,
      ...(budget.truncated ? { truncated: true } : {}),
    },
  };
}

/**
 * Executes a single read-only vault tool call locally against the active vault.
 * Always enforces `isRetrievalEntityVisible` and returns structured `{ error }`
 * payloads on unknown tools, invalid arguments, or missing/hidden entities.
 */
export async function executeVaultToolCall(
  call: VaultToolCall,
  deps: VaultToolDependencies,
): Promise<VaultToolExecutionResult> {
  const rawArgs = call.args ?? {};

  switch (call.name) {
    case "search_vault": {
      const parsed = parseSearchVaultArgs(rawArgs);
      if (!parsed.ok) {
        return {
          ok: false,
          name: call.name,
          entityIds: [],
          response: {
            error: `Invalid arguments for search_vault: ${parsed.error}`,
          },
        };
      }
      return runSearchVault(parsed.data, deps);
    }
    case "get_entity": {
      const parsed = parseIdOnlyArgs(rawArgs);
      if (!parsed.ok) {
        return {
          ok: false,
          name: call.name,
          entityIds: [],
          response: {
            error: `Invalid arguments for get_entity: ${parsed.error}`,
          },
        };
      }
      return runGetEntity(parsed.data, deps);
    }
    case "get_connections": {
      const parsed = parseIdOnlyArgs(rawArgs);
      if (!parsed.ok) {
        return {
          ok: false,
          name: call.name,
          entityIds: [],
          response: {
            error: `Invalid arguments for get_connections: ${parsed.error}`,
          },
        };
      }
      return runGetConnections(parsed.data, deps);
    }
    default:
      return {
        ok: false,
        name: call.name,
        entityIds: [],
        response: { error: `Unknown tool: ${call.name}` },
      };
  }
}
