import type { Entity, VaultMinimal } from "schema";
import type { AISearchService } from "./config";
import { isRetrievalEntityVisible } from "./context-retrieval-records";
import { searchVault } from "./context-retrieval-search";
import { getConsolidatedContext } from "./text-generation-context";

export { isRetrievalEntityVisible };

export const MAX_VAULT_SEARCH_LIMIT = 10;
export const DEFAULT_VAULT_SEARCH_LIMIT = 5;
const EXCERPT_MAX_CHARS = 240;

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
  /** Optional limits for callers that need a smaller per-call work budget. */
  maxEntityContentChars?: number;
  maxConnectionsToExamine?: number;
}

export interface VaultToolExecutionResult {
  ok: boolean;
  name: string;
  entityIds: string[];
  privateLore?: string;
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

function isAllowedEntity(
  entity: Entity | undefined | null,
  deps: VaultToolDependencies,
): entity is Entity {
  if (!entity) return false;
  if (deps.excludeIds?.has(entity.id)) return false;
  return isRetrievalEntityVisible(entity, deps.vault);
}

function assertNotAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error("Vault tool execution aborted");
  error.name = "AbortError";
  throw error;
}

function buildExcerpt(entity: Entity, isGuest: boolean): string {
  const source =
    entity.content?.trim() || (!isGuest ? entity.lore?.trim() : "") || "";
  if (source.length <= EXCERPT_MAX_CHARS) return source;
  return `${source.slice(0, EXCERPT_MAX_CHARS - 1).trimEnd()}…`;
}

async function runSearchVault(
  args: { query: string; limit?: number },
  deps: VaultToolDependencies,
): Promise<VaultToolExecutionResult> {
  assertNotAborted(deps.signal);
  const limit = args.limit ?? DEFAULT_VAULT_SEARCH_LIMIT;
  const isGuest = Boolean(deps.vault.isGuest);
  let candidateIds: string[];

  if (deps.vault.isGuest && deps.searchService) {
    const rawResults = await searchVault(
      args.query,
      deps.vault,
      deps.searchService,
      {
        limit: Math.max(limit * 2, MAX_VAULT_SEARCH_LIMIT),
        includeDrafts: true,
        signal: deps.signal,
      },
    );
    candidateIds = rawResults.map((r) => r.id);
  } else if (deps.searchService) {
    const rawResults = await deps.searchService.search(args.query, {
      limit: Math.max(limit * 2, MAX_VAULT_SEARCH_LIMIT),
      signal: deps.signal,
    });
    candidateIds = rawResults.map((r) => r.id);
  } else {
    const needle = args.query.toLowerCase();
    candidateIds = getAllEntities(deps.vault)
      .filter((e) => {
        const haystack = [
          e.title,
          ...(e.aliases ?? []),
          e.content ?? "",
          ...(!isGuest && e.lore ? [e.lore] : []),
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(needle);
      })
      .map((e) => e.id);
  }

  assertNotAborted(deps.signal);

  const results: Array<{
    id: string;
    title: string;
    type: string;
    excerpt: string;
  }> = [];
  const seen = new Set<string>();

  for (const id of candidateIds) {
    if (seen.has(id) || results.length >= limit) continue;
    seen.add(id);
    const entity = findEntityById(deps.vault, id);
    if (!isAllowedEntity(entity, deps)) continue;
    results.push({
      id: entity.id,
      title: entity.title,
      type: entity.type,
      excerpt: buildExcerpt(entity, isGuest),
    });
  }

  return {
    ok: true,
    name: "search_vault",
    entityIds: results.map((r) => r.id),
    response: { results },
  };
}

async function runGetEntity(
  args: { id: string },
  deps: VaultToolDependencies,
): Promise<VaultToolExecutionResult> {
  assertNotAborted(deps.signal);
  const initialEntity = deps.getEntity
    ? deps.getEntity(args.id)
    : findEntityById(deps.vault, args.id);
  if (!isAllowedEntity(initialEntity, deps)) {
    return {
      ok: false,
      name: "get_entity",
      entityIds: [],
      response: { error: "Not found" },
    };
  }

  const entity = await hydrateEntityForTool(args.id, initialEntity, deps);
  if (!entity) {
    return {
      ok: false,
      name: "get_entity",
      entityIds: [],
      response: { error: "Not found" },
    };
  }

  const isGuest = Boolean(deps.vault.isGuest);
  const MAX_ENTITY_CONTENT_CHARS = 8_000;
  const MAX_ENTITY_ALIASES = 16;
  const maxContentChars = Math.min(
    deps.maxEntityContentChars ?? MAX_ENTITY_CONTENT_CHARS,
    MAX_ENTITY_CONTENT_CHARS,
  );
  const boundedEntity = {
    ...entity,
    lore:
      typeof entity.lore === "string"
        ? entity.lore.slice(0, maxContentChars)
        : entity.lore,
    content:
      typeof entity.content === "string"
        ? entity.content.slice(0, maxContentChars)
        : entity.content,
  };
  const rawContent = getConsolidatedContext(boundedEntity, { isGuest });
  const content =
    rawContent.length > maxContentChars
      ? `${rawContent.slice(0, maxContentChars)}…`
      : rawContent;
  const privateLore = !isGuest
    ? boundedEntity.lore?.trim() || undefined
    : undefined;
  return {
    ok: true,
    name: "get_entity",
    entityIds: [entity.id],
    ...(privateLore ? { privateLore } : {}),
    response: {
      id: entity.id,
      title: entity.title,
      type: entity.type,
      aliases: (entity.aliases ?? []).slice(0, MAX_ENTITY_ALIASES),
      content,
    },
  };
}

async function hydrateEntityForTool(
  id: string,
  entity: Entity,
  deps: VaultToolDependencies,
): Promise<Entity | null> {
  if (
    (entity as Entity & { contentLoaded?: boolean }).contentLoaded !== false ||
    !deps.loadEntityContent
  ) {
    return entity;
  }

  const hydrated = await deps.loadEntityContent(entity.id, deps.signal);
  assertNotAborted(deps.signal);
  const currentEntity = deps.getEntity
    ? deps.getEntity(id)
    : findEntityById(deps.vault, id);
  if (!isAllowedEntity(currentEntity, deps) || !hydrated) return null;
  return { ...currentEntity, ...hydrated };
}

function resolveVisibleConnectionTarget(
  targetId: string | undefined,
  hidden: boolean | undefined,
  label: string | undefined,
  deps: VaultToolDependencies,
  seen: Set<string>,
): { id: string; title: string; type: string; label?: string } | null {
  if (deps.vault.isGuest && hidden) return null;
  if (!targetId || seen.has(targetId)) return null;
  const target = findEntityById(deps.vault, targetId);
  if (!isAllowedEntity(target, deps)) return null;
  seen.add(targetId);
  return {
    id: target.id,
    title: target.title,
    type: target.type,
    ...(label ? { label } : {}),
  };
}

function runGetConnections(
  args: { id: string },
  deps: VaultToolDependencies,
): VaultToolExecutionResult {
  const entity = findEntityById(deps.vault, args.id);
  if (!isAllowedEntity(entity, deps)) {
    return {
      ok: false,
      name: "get_connections",
      entityIds: [],
      response: { error: "Not found" },
    };
  }

  const MAX_CONNECTIONS_RESULT = 24;
  const seen = new Set<string>([entity.id]);
  const connections: Array<{
    id: string;
    title: string;
    type: string;
    label?: string;
  }> = [];
  const maxToExamine = Math.max(0, deps.maxConnectionsToExamine ?? Infinity);
  let examined = 0;
  const outbound = entity.connections ?? [];
  for (
    let index = 0;
    index < outbound.length &&
    examined < maxToExamine &&
    connections.length < MAX_CONNECTIONS_RESULT;
    index++
  ) {
    examined++;
    const connection = outbound[index];
    const visible = resolveVisibleConnectionTarget(
      connection.target,
      connection.hidden,
      connection.label,
      deps,
      seen,
    );
    if (visible) connections.push(visible);
  }

  const rawInbound = deps.vault.inboundConnections?.[entity.id];
  if (Array.isArray(rawInbound)) {
    for (
      let index = 0;
      index < rawInbound.length &&
      examined < maxToExamine &&
      connections.length < MAX_CONNECTIONS_RESULT;
      index++
    ) {
      examined++;
      const item = rawInbound[index];
      const connection = resolveVisibleConnectionTarget(
        item?.sourceId,
        item?.connection?.hidden,
        item?.connection?.label,
        deps,
        seen,
      );
      if (connection) connections.push(connection);
    }
  }

  return {
    ok: true,
    name: "get_connections",
    entityIds: [entity.id, ...connections.map((c) => c.id)],
    response: {
      id: entity.id,
      title: entity.title,
      connections,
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
