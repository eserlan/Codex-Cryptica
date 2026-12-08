import { isEntityVisible, type Entity, type VaultMinimal } from "schema";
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
    return Object.values(vault.entities);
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

function isExplicitlyHiddenEntity(
  entity: Partial<Pick<Entity, "visibility" | "labels">> | undefined | null,
): boolean {
  if (!entity) return false;
  const visibility = (entity as { visibility?: string }).visibility;
  if (visibility === "hidden" || visibility === "gm-only") return true;
  if (entity.labels?.some((label) => label.trim().toLowerCase() === "hidden")) {
    return true;
  }
  const legacyTags = (entity as { tags?: readonly string[] }).tags;
  return Boolean(
    legacyTags?.some((tag) => tag.trim().toLowerCase() === "hidden"),
  );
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
  if (deps.authorizedEntityIds?.has(entity.id)) return true;
  if (isExplicitlyHiddenEntity(entity)) return false;
  return isEntityVisible(entity, {
    sharedMode: true,
    defaultVisibility: deps.vault.defaultVisibility ?? "visible",
  });
}

function isHiddenVaultEntity(entity: Entity, vault: VaultMinimal): boolean {
  if (vault.isGuest) return false;
  if (isExplicitlyHiddenEntity(entity)) return true;
  return !isEntityVisible(entity, {
    sharedMode: true,
    defaultVisibility: vault.defaultVisibility ?? "visible",
  });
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

function projectEntityForPlayerSearch(entity: Entity): Entity {
  return {
    id: entity.id,
    title: entity.title,
    type: entity.type,
    labels: [],
    aliases: entity.aliases ? [...entity.aliases] : [],
    content: entity.content ?? "",
    connections: [],
    status: entity.status,
  };
}

async function searchPlayerVisibleProjection(
  query: string,
  limit: number,
  deps: VaultToolDependencies,
): Promise<string[]> {
  const projectedEntities = getAllEntities(deps.vault)
    .filter((entity) => {
      assertNotAborted(deps.signal);
      return isAllowedEntity(entity, deps);
    })
    .map(projectEntityForPlayerSearch);

  if (projectedEntities.length === 0) return [];

  const projectedVault: VaultMinimal = {
    activeVaultId: deps.vault.activeVaultId,
    selectedEntityId: deps.vault.selectedEntityId ?? null,
    entities: {},
    allEntities: projectedEntities,
    inboundConnections: {},
    defaultVisibility: deps.vault.defaultVisibility,
    isGuest: true,
  };
  const ranked = await searchVault(query, projectedVault, NOOP_SEARCH_SERVICE, {
    limit: Math.max(limit * 2, MAX_VAULT_SEARCH_LIMIT),
    includeDrafts: true,
    signal: deps.signal,
  });
  if (ranked.length > 0) return ranked.map((r) => r.id);

  const needle = query.trim().toLowerCase();
  if (!needle || needle.length >= 2) return [];
  return projectedEntities
    .filter((entity) => {
      assertNotAborted(deps.signal);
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
  omitLore: boolean,
  deps: VaultToolDependencies,
): Promise<string[]> {
  if (omitLore) {
    return searchPlayerVisibleProjection(query, limit, deps);
  }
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

async function runSearchVault(
  args: { query: string; limit?: number },
  deps: VaultToolDependencies,
): Promise<VaultToolExecutionResult> {
  assertNotAborted(deps.signal);
  const limit = args.limit ?? DEFAULT_VAULT_SEARCH_LIMIT;
  const omitLore = isPlayerVisibleMode(deps);
  const candidateIds = await collectSearchCandidateIds(
    args.query,
    limit,
    omitLore,
    deps,
  );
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
    const entity = findEntityById(deps.vault, id);
    if (!isAllowedEntity(entity, deps)) continue;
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
  const boundedEntity: Entity = {
    ...entity,
    title: boundedTitle,
    lore: omitLore ? undefined : sliceTextField(entity.lore, maxContentChars),
    content: sliceTextField(entity.content, maxContentChars),
  };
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
