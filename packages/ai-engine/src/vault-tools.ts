import {
  isPlayerSafeEntity,
  sanitizePlayerSafeEntity,
  truncatePlayerSafeText,
  type Entity,
  type VaultMinimal,
} from "schema";
import type { AISearchService } from "./config";
import { isRetrievalEntityVisible } from "./context-retrieval-records";
import {
  buildTermFrequencies,
  extractGuestQueryTokens,
  scoreGuestFieldBm25,
  tokenizeGuestText,
} from "./context-retrieval-search";
import { getConsolidatedContext } from "./text-generation-context";

export { isRetrievalEntityVisible };

export const MAX_VAULT_SEARCH_LIMIT = 10;
export const DEFAULT_VAULT_SEARCH_LIMIT = 5;
export const DEFAULT_MAX_CONNECTIONS_TO_EXAMINE = 200;
const EXCERPT_MAX_CHARS = 240;
const DEFAULT_MAX_ENTITY_CONTENT_CHARS = 32_000;
const PRE_SANITIZE_CONTENT_CHARS = 64_000;
const MAX_PLAYER_SEARCH_INDEX_ENTITY_CHARS = 4_000;
const DEFAULT_MAX_SEARCH_ENTITIES_TO_EXAMINE = 2_000;
const DEFAULT_MAX_SEARCH_ENTITIES_TO_TOKENIZE = 512;
const DEFAULT_MAX_SEARCH_CHARS_TO_INDEX = 512_000;
const SEARCH_INDEX_YIELD_BATCH_SIZE = 64;
const MAX_PARTIAL_CANDIDATE_SLOTS_PER_TOKEN = 256;
const MAX_PLAYER_PROJECTION_VARIANTS = 4;
const MAX_ENTITY_ALIASES = 16;
const MAX_CONNECTIONS_RESULT = 24;
const MAX_TOOL_ID_CHARS = 256;
const MAX_TOOL_TITLE_CHARS = 240;
const MAX_TOOL_TYPE_CHARS = 80;
const MAX_TOOL_ALIAS_CHARS = 120;
const MAX_TOOL_LABEL_CHARS = 160;
const EMPTY_ID_SET: ReadonlySet<string> = new Set();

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

export type VaultToolTemporalApplicability =
  | "established"
  | "historical"
  | "future"
  | "uncertain"
  | "contradictory";

export interface VaultToolTemporalPolicy {
  cacheKey: string;
  classifyEntity(entity: Entity): VaultToolTemporalApplicability | null;
  formatEntityDate?(
    entity: Entity,
    applicability: VaultToolTemporalApplicability,
  ): string | undefined;
}

export interface VaultToolMutationDelta {
  revision: number | string;
  unchanged?: boolean;
  dirtyIds?: ReadonlySet<string>;
  reset?: boolean;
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
  /** Session world-date policy binding search, lookup, connections, and links to period canon. */
  temporalPolicy?: VaultToolTemporalPolicy;
  /** Optional incremental mutation tracker avoiding repeated whole-vault stamp scans. */
  resolveDirtyEntities?: (
    sinceRevision?: number | string,
  ) => VaultToolMutationDelta | undefined;
  /** Optional stable owner object keying incremental search state across array rebuilds. */
  vaultCacheKey?: object;
  /** Optional handle registry preserving exact multi-hop lookups for long IDs. */
  idHandles?: VaultToolHandleRegistry;
  /** Optional limits for callers that need a smaller per-call work budget. */
  maxEntityContentChars?: number;
  maxConnectionsToExamine?: number;
  maxSearchEntitiesToExamine?: number;
  maxSearchEntitiesToTokenize?: number;
  maxSearchCharsToIndex?: number;
  yieldBatch?: () => Promise<void>;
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

function hasAnyKey(record: Record<string, unknown> | undefined): boolean {
  if (!record) return false;
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) return true;
  }
  return false;
}

function getAllEntities(vault: VaultMinimal): Entity[] {
  if (
    vault.allEntities &&
    (vault.allEntities.length > 0 || !hasAnyKey(vault.entities))
  ) {
    return vault.allEntities;
  }
  return vault.entities ? Object.values(vault.entities) : [];
}

const allEntitiesIdMapCache = new WeakMap<
  readonly Entity[],
  { len: number; map: ReadonlyMap<string, Entity> }
>();

function getAllEntitiesIdMap(
  entities: readonly Entity[],
): ReadonlyMap<string, Entity> {
  const cached = allEntitiesIdMapCache.get(entities);
  if (cached && cached.len === entities.length) return cached.map;
  const map = new Map<string, Entity>();
  for (const entity of entities) {
    map.set(entity.id, entity);
  }
  allEntitiesIdMapCache.set(entities, { len: entities.length, map });
  return map;
}

function findEntityById(vault: VaultMinimal, id: string): Entity | undefined {
  if (vault.entities) {
    const direct = Object.prototype.hasOwnProperty.call(vault.entities, id)
      ? vault.entities[id]
      : undefined;
    if (direct) return direct;
    if (hasAnyKey(vault.entities) && !vault.isGuest) return undefined;
  }
  if (!vault.allEntities?.length) return undefined;
  return getAllEntitiesIdMap(vault.allEntities).get(id);
}

function resolveLiveEntity(entity: Entity, vault: VaultMinimal): Entity {
  if (
    vault.entities &&
    Object.prototype.hasOwnProperty.call(vault.entities, entity.id)
  ) {
    return vault.entities[entity.id] ?? entity;
  }
  return entity;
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

function isTemporalAllowed(
  entity: Entity,
  deps: VaultToolDependencies,
): boolean {
  if (!deps.temporalPolicy) return true;
  const applicability = deps.temporalPolicy.classifyEntity(entity);
  return applicability === "established" || applicability === "historical";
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
  if (
    !isPlayerSafeEntity(
      entity,
      deps.vault.defaultVisibility ?? "visible",
      deps.authorizedEntityIds,
    )
  ) {
    return false;
  }
  return isTemporalAllowed(entity, deps);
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

interface IndexedPlayerDoc {
  slot: number;
  id: string;
  entity: Entity;
  stamp: SourceEntityStamp;
  allowed: boolean;
  titleTokens: string[];
  titleTf: Map<string, number>;
  aliasTokens: string[];
  aliasTf: Map<string, number>;
  contentTokens: string[];
  contentTf: Map<string, number>;
  uniqueTokens: Set<string>;
}

interface IncrementalPlayerSearchState {
  vaultId: string;
  defaultVisibility: "visible" | "hidden";
  maxIndexChars: number;
  excludeKey: string;
  authorizedKey: string;
  temporalKey: string;
  rawCount: number;
  indexedCursor: number;
  refreshCursor: number;
  lastRevision: number | string | undefined;
  dirtySlots: Set<number>;
  idToSlot: Map<string, number>;
  includedCount: number;
  totalContentTokens: number;
  docs: Array<IndexedPlayerDoc | undefined>;
  postings: Map<string, Set<number>>;
  titleAliasVocab: Set<string>;
  df: Map<string, number>;
}

const incrementalSearchCache = new WeakMap<
  object,
  IncrementalPlayerSearchState[]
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

function isEntityStampEqual(entity: Entity, stamp: SourceEntityStamp): boolean {
  if (!isEntityMetaEqual(entity, stamp)) return false;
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

function sanitizeBoundedBody(
  entity: Entity,
  deps: VaultToolDependencies,
  preSanitizeLimit: number,
): string {
  const rawContent = entity.content ?? "";
  const needsFullRefScan =
    rawContent.length > preSanitizeLimit &&
    rawContent.length <= PRE_SANITIZE_CONTENT_CHARS &&
    rawContent.includes("]:");
  const effectiveLimit = needsFullRefScan
    ? PRE_SANITIZE_CONTENT_CHARS
    : preSanitizeLimit;
  const wasTruncated = rawContent.length > effectiveLimit;
  const preBounded = wasTruncated
    ? rawContent.slice(0, effectiveLimit)
    : rawContent;
  const preSanitized: Entity = {
    id: entity.id,
    title: entity.title,
    type: entity.type,
    labels: [],
    aliases: [],
    connections: [],
    status: entity.status,
    content: preBounded,
    ...(entity.biome !== undefined ? { biome: entity.biome } : {}),
  };
  const sanitized = sanitizePlayerSafeEntity(
    preSanitized,
    EMPTY_ID_SET,
    EMPTY_ID_SET,
    {
      redactTrailingIncomplete: wasTruncated,
      isExcludedTarget: (candidateId) => {
        const target = findEntityById(deps.vault, candidateId);
        return Boolean(target && !isAllowedEntity(target, deps));
      },
    },
  );
  return (sanitized.content ?? "").trim();
}

function formatTemporalSummary(
  entity: Entity,
  applicability: VaultToolTemporalApplicability,
  deps: VaultToolDependencies,
): string {
  const safeTitle = truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS);
  const safeType = truncateBounded(entity.type, MAX_TOOL_TYPE_CHARS);
  const rawDate = deps.temporalPolicy?.formatEntityDate?.(
    entity,
    applicability,
  );
  const datePart = rawDate?.trim()
    ? `, ${truncateBounded(rawDate.trim(), MAX_TOOL_TYPE_CHARS)}`
    : "";
  return `[Period applicability: ${applicability}] ${safeTitle} (${safeType}${datePart}).`;
}

function projectPlayerSafeContent(
  entity: Entity,
  deps: VaultToolDependencies,
  maxOutputChars: number,
  options?: { ellipsis?: boolean; preSanitizeLimit?: number },
): string {
  const applicability = deps.temporalPolicy?.classifyEntity(entity) ?? null;
  const body = applicability
    ? formatTemporalSummary(entity, applicability, deps)
    : sanitizeBoundedBody(
        entity,
        deps,
        options?.preSanitizeLimit ?? PRE_SANITIZE_CONTENT_CHARS,
      );
  return truncatePlayerSafeText(body, maxOutputChars, {
    ellipsis: options?.ellipsis ?? true,
  });
}

function resolvePlayerSearchIndexCap(deps: VaultToolDependencies): number {
  const configured =
    deps.maxEntityContentChars ?? MAX_PLAYER_SEARCH_INDEX_ENTITY_CHARS;
  return Math.max(
    0,
    Math.min(configured, MAX_PLAYER_SEARCH_INDEX_ENTITY_CHARS),
  );
}

function getVaultSnapshotCacheKey(deps: VaultToolDependencies): object {
  if (deps.vaultCacheKey) {
    return deps.vaultCacheKey;
  }
  if (deps.vault.allEntities && deps.vault.allEntities.length > 0) {
    return deps.vault.allEntities;
  }
  if (hasAnyKey(deps.vault.entities)) {
    return deps.vault.entities;
  }
  return (
    deps.idHandles ??
    deps.vault.allEntities ??
    deps.vault.entities ??
    deps.vault
  );
}

async function yieldBatchToEventLoop(
  deps: VaultToolDependencies,
): Promise<void> {
  if (deps.yieldBatch) {
    await deps.yieldBatch();
    return;
  }
  if (typeof MessageChannel === "function") {
    await new Promise<void>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        channel.port2.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });
    return;
  }
  await Promise.resolve();
}

function removeDocFromIndex(
  state: IncrementalPlayerSearchState,
  doc: IndexedPlayerDoc,
): void {
  if (state.idToSlot.get(doc.id) === doc.slot) {
    state.idToSlot.delete(doc.id);
  }
  if (doc.allowed) {
    state.includedCount = Math.max(0, state.includedCount - 1);
    state.totalContentTokens = Math.max(
      0,
      state.totalContentTokens - doc.contentTokens.length,
    );
  }
  for (const token of doc.uniqueTokens) {
    const posting = state.postings.get(token);
    if (posting) {
      posting.delete(doc.slot);
      if (posting.size === 0) state.postings.delete(token);
    }
    const nextDf = (state.df.get(token) ?? 0) - 1;
    if (nextDf <= 0) {
      state.df.delete(token);
      state.titleAliasVocab.delete(token);
    } else {
      state.df.set(token, nextDf);
    }
  }
}

function indexSingleDoc(
  state: IncrementalPlayerSearchState,
  slot: number,
  entity: Entity,
  deps: VaultToolDependencies,
): { tokenizedChars: number } {
  const stamp = createSourceStamp(entity);
  state.idToSlot.set(stamp.id, slot);
  if (!isAllowedEntity(entity, deps)) {
    state.docs[slot] = {
      slot,
      id: stamp.id,
      entity: stamp.entity,
      stamp,
      allowed: false,
      titleTokens: [],
      titleTf: new Map(),
      aliasTokens: [],
      aliasTf: new Map(),
      contentTokens: [],
      contentTf: new Map(),
      uniqueTokens: new Set(),
    };
    return { tokenizedChars: 0 };
  }

  const title = truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS);
  const type = truncateBounded(entity.type, MAX_TOOL_TYPE_CHARS);
  const aliases = (entity.aliases ?? [])
    .slice(0, MAX_ENTITY_ALIASES)
    .map((a) => truncateBounded(a, MAX_TOOL_ALIAS_CHARS));
  const boundedContent = projectPlayerSafeContent(
    entity,
    deps,
    state.maxIndexChars,
    { ellipsis: false, preSanitizeLimit: state.maxIndexChars },
  );

  const titleTokens = tokenizeGuestText(`${title} ${type}`);
  const aliasTokens = tokenizeGuestText(aliases.join(" "));
  const contentTokens = tokenizeGuestText(boundedContent);
  const uniqueTokens = new Set([
    ...titleTokens,
    ...aliasTokens,
    ...contentTokens,
  ]);

  const doc: IndexedPlayerDoc = {
    slot,
    id: entity.id,
    entity,
    stamp,
    allowed: true,
    titleTokens,
    titleTf: buildTermFrequencies(titleTokens),
    aliasTokens,
    aliasTf: buildTermFrequencies(aliasTokens),
    contentTokens,
    contentTf: buildTermFrequencies(contentTokens),
    uniqueTokens,
  };
  state.docs[slot] = doc;
  state.includedCount += 1;
  state.totalContentTokens += contentTokens.length;

  for (const token of titleTokens) state.titleAliasVocab.add(token);
  for (const token of aliasTokens) state.titleAliasVocab.add(token);
  for (const token of uniqueTokens) {
    let posting = state.postings.get(token);
    if (!posting) {
      posting = new Set();
      state.postings.set(token, posting);
    }
    posting.add(slot);
    state.df.set(token, (state.df.get(token) ?? 0) + 1);
  }

  return {
    tokenizedChars:
      title.length +
      type.length +
      aliases.join(" ").length +
      boundedContent.length,
  };
}

function createIncrementalState(
  vaultId: string,
  rawCount: number,
  defaultVisibility: "visible" | "hidden",
  maxIndexChars: number,
  excludeKey: string,
  authorizedKey: string,
  temporalKey: string,
): IncrementalPlayerSearchState {
  return {
    vaultId,
    defaultVisibility,
    maxIndexChars,
    excludeKey,
    authorizedKey,
    temporalKey,
    rawCount,
    indexedCursor: 0,
    refreshCursor: 0,
    lastRevision: undefined,
    dirtySlots: new Set(),
    idToSlot: new Map(),
    includedCount: 0,
    totalContentTokens: 0,
    docs: [],
    postings: new Map(),
    titleAliasVocab: new Set(),
    df: new Map(),
  };
}

function syncIncrementalArrayLength(
  state: IncrementalPlayerSearchState,
  nextCount: number,
): void {
  if (state.rawCount === nextCount) return;
  if (nextCount < state.rawCount) {
    for (let slot = nextCount; slot < state.docs.length; slot += 1) {
      const removed = state.docs[slot];
      if (removed) removeDocFromIndex(state, removed);
    }
    state.docs.length = nextCount;
    state.indexedCursor = Math.min(state.indexedCursor, nextCount);
    state.refreshCursor =
      state.indexedCursor > 0 ? state.refreshCursor % state.indexedCursor : 0;
    for (const dirty of state.dirtySlots) {
      if (dirty >= nextCount) state.dirtySlots.delete(dirty);
    }
  }
  state.rawCount = nextCount;
  state.lastRevision = undefined;
}

function getOrCreateIncrementalState(
  rawEntities: readonly Entity[],
  deps: VaultToolDependencies,
): IncrementalPlayerSearchState {
  const cacheKey = getVaultSnapshotCacheKey(deps);
  const vaultId = deps.vault.activeVaultId ?? "";
  const defaultVisibility = deps.vault.defaultVisibility ?? "visible";
  const maxIndexChars = resolvePlayerSearchIndexCap(deps);
  const excludeKey = serializeIdSet(deps.excludeIds);
  const authorizedKey = serializeIdSet(deps.authorizedEntityIds);
  const temporalKey = deps.temporalPolicy?.cacheKey ?? "";

  let variants = incrementalSearchCache.get(cacheKey);
  if (!variants) {
    variants = [];
    incrementalSearchCache.set(cacheKey, variants);
  }

  let state = variants.find(
    (entry) =>
      entry.vaultId === vaultId &&
      entry.defaultVisibility === defaultVisibility &&
      entry.maxIndexChars === maxIndexChars &&
      entry.excludeKey === excludeKey &&
      entry.authorizedKey === authorizedKey &&
      entry.temporalKey === temporalKey,
  );

  if (!state) {
    state = createIncrementalState(
      vaultId,
      rawEntities.length,
      defaultVisibility,
      maxIndexChars,
      excludeKey,
      authorizedKey,
      temporalKey,
    );
    variants.unshift(state);
    if (variants.length > MAX_PLAYER_PROJECTION_VARIANTS) {
      variants.length = MAX_PLAYER_PROJECTION_VARIANTS;
    }
    incrementalSearchCache.set(cacheKey, variants);
  } else {
    syncIncrementalArrayLength(state, rawEntities.length);
  }

  return state;
}

interface SearchMaintainBudget {
  examined: number;
  tokenizedEntities: number;
  tokenizedChars: number;
  maxExamine: number;
  maxTokenizeEntities: number;
  maxTokenizeChars: number;
}

function isBudgetExhausted(budget: SearchMaintainBudget): boolean {
  return (
    budget.examined >= budget.maxExamine ||
    budget.tokenizedEntities >= budget.maxTokenizeEntities ||
    budget.tokenizedChars >= budget.maxTokenizeChars
  );
}

function recordExaminedSlot(
  budget: SearchMaintainBudget,
  tokenizedChars: number,
): void {
  budget.examined += 1;
  if (tokenizedChars <= 0) return;
  budget.tokenizedEntities += 1;
  budget.tokenizedChars += tokenizedChars;
}

function planMutationRefresh(
  state: IncrementalPlayerSearchState,
  deps: VaultToolDependencies,
): {
  skipCursorSweep: boolean;
  targetRevision: number | string | undefined;
} {
  const delta = deps.resolveDirtyEntities?.(state.lastRevision);
  if (!delta) {
    return { skipCursorSweep: false, targetRevision: undefined };
  }
  if (delta.reset) {
    state.dirtySlots.clear();
    return { skipCursorSweep: false, targetRevision: delta.revision };
  }
  if (delta.dirtyIds) {
    for (const id of delta.dirtyIds) {
      const slot = state.idToSlot.get(id);
      if (slot !== undefined && slot < state.indexedCursor) {
        state.dirtySlots.add(slot);
      }
    }
  }
  return { skipCursorSweep: true, targetRevision: delta.revision };
}

function refreshSingleSlot(
  state: IncrementalPlayerSearchState,
  slot: number,
  current: Entity,
  budget: SearchMaintainBudget,
  deps: VaultToolDependencies,
): void {
  const existing = state.docs[slot];
  if (existing && isEntityStampEqual(current, existing.stamp)) {
    recordExaminedSlot(budget, 0);
    return;
  }
  if (existing) removeDocFromIndex(state, existing);
  const { tokenizedChars } = indexSingleDoc(state, slot, current, deps);
  recordExaminedSlot(budget, tokenizedChars);
}

async function drainDirtySlots(
  state: IncrementalPlayerSearchState,
  rawEntities: readonly Entity[],
  budget: SearchMaintainBudget,
  deps: VaultToolDependencies,
  maybeYield: () => Promise<void>,
): Promise<void> {
  for (const slot of state.dirtySlots) {
    if (isBudgetExhausted(budget)) break;
    assertNotAborted(deps.signal);
    state.dirtySlots.delete(slot);
    if (slot < 0 || slot >= state.indexedCursor || slot >= rawEntities.length) {
      continue;
    }
    const current = resolveLiveEntity(rawEntities[slot], deps.vault);
    refreshSingleSlot(state, slot, current, budget, deps);
    await maybeYield();
  }
}

async function advanceIncrementalCursor(
  state: IncrementalPlayerSearchState,
  rawEntities: readonly Entity[],
  budget: SearchMaintainBudget,
  deps: VaultToolDependencies,
  maybeYield: () => Promise<void>,
): Promise<void> {
  while (
    state.indexedCursor < rawEntities.length &&
    !isBudgetExhausted(budget)
  ) {
    assertNotAborted(deps.signal);
    const slot = state.indexedCursor;
    const current = resolveLiveEntity(rawEntities[slot], deps.vault);
    const { tokenizedChars } = indexSingleDoc(state, slot, current, deps);
    state.indexedCursor += 1;
    recordExaminedSlot(budget, tokenizedChars);
    await maybeYield();
  }
}

async function sweepRefreshCursor(
  state: IncrementalPlayerSearchState,
  rawEntities: readonly Entity[],
  budget: SearchMaintainBudget,
  deps: VaultToolDependencies,
  maybeYield: () => Promise<void>,
): Promise<boolean> {
  const totalIndexed = Math.min(state.indexedCursor, rawEntities.length);
  if (totalIndexed === 0 || isBudgetExhausted(budget)) {
    return totalIndexed === 0;
  }
  let checked = 0;
  while (checked < totalIndexed && !isBudgetExhausted(budget)) {
    assertNotAborted(deps.signal);
    const slot = state.refreshCursor % totalIndexed;
    state.refreshCursor = (slot + 1) % totalIndexed;
    checked += 1;
    const current = resolveLiveEntity(rawEntities[slot], deps.vault);
    refreshSingleSlot(state, slot, current, budget, deps);
    await maybeYield();
  }
  return checked >= totalIndexed;
}

async function maintainIncrementalIndex(
  state: IncrementalPlayerSearchState,
  rawEntities: readonly Entity[],
  deps: VaultToolDependencies,
): Promise<boolean> {
  const budget: SearchMaintainBudget = {
    examined: 0,
    tokenizedEntities: 0,
    tokenizedChars: 0,
    maxExamine: Math.max(
      1,
      deps.maxSearchEntitiesToExamine ?? DEFAULT_MAX_SEARCH_ENTITIES_TO_EXAMINE,
    ),
    maxTokenizeEntities: Math.max(
      1,
      deps.maxSearchEntitiesToTokenize ??
        DEFAULT_MAX_SEARCH_ENTITIES_TO_TOKENIZE,
    ),
    maxTokenizeChars: Math.max(
      1,
      deps.maxSearchCharsToIndex ?? DEFAULT_MAX_SEARCH_CHARS_TO_INDEX,
    ),
  };

  let batchOps = 0;
  const maybeYield = async () => {
    batchOps += 1;
    if (batchOps < SEARCH_INDEX_YIELD_BATCH_SIZE) return;
    batchOps = 0;
    await yieldBatchToEventLoop(deps);
    assertNotAborted(deps.signal);
  };

  const plan = planMutationRefresh(state, deps);
  await drainDirtySlots(state, rawEntities, budget, deps, maybeYield);
  await advanceIncrementalCursor(state, rawEntities, budget, deps, maybeYield);

  const backfillComplete = state.indexedCursor >= rawEntities.length;
  let sweepComplete = plan.skipCursorSweep;
  if (backfillComplete && !plan.skipCursorSweep) {
    sweepComplete = await sweepRefreshCursor(
      state,
      rawEntities,
      budget,
      deps,
      maybeYield,
    );
  }
  if (
    plan.targetRevision !== undefined &&
    backfillComplete &&
    state.dirtySlots.size === 0 &&
    sweepComplete
  ) {
    state.lastRevision = plan.targetRevision;
  }
  return !backfillComplete;
}

function addPartialVocabCandidates(
  state: IncrementalPlayerSearchState,
  qToken: string,
  candidates: Set<number>,
): void {
  if (qToken.length < 3) return;
  let added = 0;
  for (const [vocabToken, posting] of state.postings) {
    if (vocabToken === qToken) continue;
    const isMatch =
      vocabToken.startsWith(qToken) ||
      (state.titleAliasVocab.has(vocabToken) && vocabToken.includes(qToken));
    if (!isMatch) continue;
    for (const slot of posting) {
      candidates.add(slot);
      added += 1;
      if (added >= MAX_PARTIAL_CANDIDATE_SLOTS_PER_TOKEN) return;
    }
  }
}

function collectCandidateDocSlots(
  state: IncrementalPlayerSearchState,
  queryTokens: readonly string[],
): Set<number> {
  const candidates = new Set<number>();
  for (const qToken of queryTokens) {
    const exact = state.postings.get(qToken);
    if (exact) {
      for (const slot of exact) candidates.add(slot);
    }
    addPartialVocabCandidates(state, qToken, candidates);
  }
  return candidates;
}

function scoreIndexedDoc(
  doc: IndexedPlayerDoc,
  queryTokens: readonly string[],
  state: IncrementalPlayerSearchState,
): number {
  const avgContentLen = Math.max(
    state.totalContentTokens / Math.max(state.includedCount, 1),
    1,
  );
  const titleRes = scoreGuestFieldBm25(
    doc.titleTokens,
    doc.titleTf,
    queryTokens,
    state.df,
    state.includedCount,
    4,
    3.0,
    true,
  );
  const aliasRes = scoreGuestFieldBm25(
    doc.aliasTokens,
    doc.aliasTf,
    queryTokens,
    state.df,
    state.includedCount,
    4,
    2.5,
    true,
  );
  const contentRes = scoreGuestFieldBm25(
    doc.contentTokens,
    doc.contentTf,
    queryTokens,
    state.df,
    state.includedCount,
    avgContentLen,
    1.0,
    false,
  );
  const totalWhole =
    titleRes.wholeScore + aliasRes.wholeScore + contentRes.wholeScore;
  const totalPartial =
    titleRes.partialScore + aliasRes.partialScore + contentRes.partialScore;
  if (queryTokens.length >= 2 && totalWhole === 0) {
    const matched = new Set([
      ...titleRes.prefixMatches,
      ...aliasRes.prefixMatches,
      ...contentRes.prefixMatches,
    ]);
    if (!queryTokens.every((t) => matched.has(t))) return 0;
  }
  return totalWhole + totalPartial;
}

function scoreQueryCandidates(
  state: IncrementalPlayerSearchState,
  queryTokens: readonly string[],
  limit: number,
  signal?: AbortSignal,
): Entity[] {
  const candidateSlots = collectCandidateDocSlots(state, queryTokens);
  const scored: Array<{ entity: Entity; score: number }> = [];
  for (const slot of candidateSlots) {
    assertNotAborted(signal);
    const doc = state.docs[slot];
    if (!doc?.allowed) continue;
    const score = scoreIndexedDoc(doc, queryTokens, state);
    if (score > 0) scored.push({ entity: doc.entity, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((item) => item.entity);
}

function scanSingleCharMatches(
  state: IncrementalPlayerSearchState,
  needle: string,
  limit: number,
  deps: VaultToolDependencies,
): Entity[] {
  const matches: Entity[] = [];
  const scanLimit = Math.min(
    state.indexedCursor,
    Math.max(
      1,
      deps.maxSearchEntitiesToExamine ?? DEFAULT_MAX_SEARCH_ENTITIES_TO_EXAMINE,
    ),
  );
  for (let i = 0; i < scanLimit && matches.length < limit; i += 1) {
    assertNotAborted(deps.signal);
    const doc = state.docs[i];
    if (!doc?.allowed) continue;
    const live = resolveLiveEntity(doc.entity, deps.vault);
    const excerpt = projectPlayerSafeContent(live, deps, EXCERPT_MAX_CHARS, {
      ellipsis: false,
      preSanitizeLimit: state.maxIndexChars,
    });
    const haystack = [live.title, live.type, ...(live.aliases ?? []), excerpt]
      .join(" ")
      .toLowerCase();
    if (haystack.includes(needle)) matches.push(live);
  }
  return matches;
}

async function searchPlayerVisibleIncremental(
  query: string,
  limit: number,
  deps: VaultToolDependencies,
): Promise<{
  candidateEntities: Entity[];
  truncated: boolean;
  indexedCount: number;
  totalCount: number;
}> {
  const rawEntities = getAllEntities(deps.vault);
  const state = getOrCreateIncrementalState(rawEntities, deps);
  const truncated = await maintainIncrementalIndex(state, rawEntities, deps);
  assertNotAborted(deps.signal);

  const meta = {
    truncated,
    indexedCount: state.indexedCursor,
    totalCount: rawEntities.length,
  };
  if (state.includedCount === 0) return { candidateEntities: [], ...meta };

  const queryTokens = extractGuestQueryTokens(query);
  if (queryTokens.length > 0) {
    return {
      candidateEntities: scoreQueryCandidates(
        state,
        queryTokens,
        limit,
        deps.signal,
      ),
      ...meta,
    };
  }
  const needle = query.trim().toLowerCase();
  if (!needle || needle.length >= 2) return { candidateEntities: [], ...meta };
  return {
    candidateEntities: scanSingleCharMatches(state, needle, limit, deps),
    ...meta,
  };
}

async function collectGmSearchCandidateIds(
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

function toPlayerSearchResultEntry(
  entity: Entity,
  deps: VaultToolDependencies,
): { id: string; title: string; type: string; excerpt: string } {
  return {
    id: toToolId(entity.id, deps),
    title: truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS),
    type: truncateBounded(entity.type, MAX_TOOL_TYPE_CHARS),
    excerpt: projectPlayerSafeContent(entity, deps, EXCERPT_MAX_CHARS, {
      ellipsis: true,
    }),
  };
}

function toGmSearchResultEntry(
  entity: Entity,
  deps: VaultToolDependencies,
  gmOnlyTexts: string[],
): { id: string; title: string; type: string; excerpt: string } {
  const { excerpt, fromLore } = buildExcerptInfo(entity, false);
  const title = truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS);
  if (isHiddenVaultEntity(entity, deps.vault)) {
    pushUniqueText(gmOnlyTexts, title);
    pushUniqueText(gmOnlyTexts, excerpt);
  } else if (fromLore) {
    pushUniqueText(gmOnlyTexts, excerpt);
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

async function runPlayerSearchVault(
  query: string,
  limit: number,
  deps: VaultToolDependencies,
): Promise<VaultToolExecutionResult> {
  const searchOut = await searchPlayerVisibleIncremental(query, limit, deps);
  const seen = new Set<string>();
  const results: Array<{
    id: string;
    title: string;
    type: string;
    excerpt: string;
  }> = [];
  for (const rawCandidate of searchOut.candidateEntities) {
    assertNotAborted(deps.signal);
    const entity = resolveLiveEntity(rawCandidate, deps.vault);
    if (seen.has(entity.id) || results.length >= limit) continue;
    seen.add(entity.id);
    if (!isAllowedEntity(entity, deps)) continue;
    results.push(toPlayerSearchResultEntry(entity, deps));
  }
  return {
    ok: true,
    name: "search_vault",
    entityIds: results.map((r) => r.id),
    response: {
      results,
      ...(searchOut.truncated
        ? {
            truncated: true,
            indexedCount: searchOut.indexedCount,
            totalCount: searchOut.totalCount,
          }
        : {}),
    },
  };
}

async function runGmSearchVault(
  query: string,
  limit: number,
  deps: VaultToolDependencies,
): Promise<VaultToolExecutionResult> {
  const candidateIds = await collectGmSearchCandidateIds(query, limit, deps);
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
    const entity = resolveGmSearchEntity(id, deps);
    if (!entity) continue;
    results.push(toGmSearchResultEntry(entity, deps, gmOnlyTexts));
  }

  return {
    ok: true,
    name: "search_vault",
    entityIds: results.map((r) => r.id),
    ...(gmOnlyTexts.length > 0 ? { gmOnlyTexts } : {}),
    response: { results },
  };
}

async function runSearchVault(
  args: { query: string; limit?: number },
  deps: VaultToolDependencies,
): Promise<VaultToolExecutionResult> {
  assertNotAborted(deps.signal);
  const limit = args.limit ?? DEFAULT_VAULT_SEARCH_LIMIT;
  return isPlayerVisibleMode(deps)
    ? runPlayerSearchVault(args.query, limit, deps)
    : runGmSearchVault(args.query, limit, deps);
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
  const aliases = (entity.aliases ?? [])
    .slice(0, MAX_ENTITY_ALIASES)
    .map((alias) => truncateBounded(alias, MAX_TOOL_ALIAS_CHARS));
  const toolId = toToolId(entity.id, deps);

  if (omitLore) {
    return {
      ok: true,
      name: "get_entity",
      entityIds: [toolId],
      response: {
        id: toolId,
        title: boundedTitle,
        type: truncateBounded(entity.type, MAX_TOOL_TYPE_CHARS),
        aliases,
        content: projectPlayerSafeContent(entity, deps, maxContentChars, {
          ellipsis: true,
          preSanitizeLimit: PRE_SANITIZE_CONTENT_CHARS,
        }),
      },
    };
  }

  const boundedEntity: Entity = {
    ...entity,
    title: boundedTitle,
    lore: sliceTextField(entity.lore, maxContentChars),
    content: sliceTextField(entity.content, maxContentChars),
  };
  const privateLore = extractPrivateLore(boundedEntity, false);
  const gmOnlyTexts = collectGetEntityGmOnlyTexts(
    boundedEntity,
    deps.vault,
    false,
    privateLore,
    aliases,
  );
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
      content: formatBoundedContext(boundedEntity, false, maxContentChars),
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
