import { runSearchVault } from "./vault-tool-search";
import { findEntityById } from "./vault-tool-entities";
import { assertNotAborted } from "./vault-tool-errors";
import {
  MAX_ENTITY_ALIASES,
  MAX_TOOL_ALIAS_CHARS,
  MAX_TOOL_TITLE_CHARS,
  MAX_TOOL_TYPE_CHARS,
  pushUniqueText,
  truncateBounded,
} from "./vault-tool-output";
import {
  isAllowedEntity,
  isHiddenVaultEntity,
  isPlayerVisibleMode,
  PRE_SANITIZE_CONTENT_CHARS,
  projectPlayerSafeContent,
} from "./vault-tool-projection";
import type { Entity, VaultMinimal } from "schema";
import { getConsolidatedContext } from "./text-generation-context";

import { parseIdOnlyArgs, parseSearchVaultArgs } from "./vault-tool-arguments";
import {
  DEFAULT_MAX_CONNECTIONS_TO_EXAMINE,
  type VaultToolCall,
  type VaultToolDependencies,
  type VaultToolExecutionResult,
} from "./vault-tool-contract";
import { resolveToolId, toToolId } from "./vault-tool-handles";

export {
  DEFAULT_MAX_CONNECTIONS_TO_EXAMINE,
  DEFAULT_VAULT_SEARCH_LIMIT,
  MAX_VAULT_SEARCH_LIMIT,
  VAULT_TOOL_DECLARATIONS,
} from "./vault-tool-contract";
export type {
  VaultToolCall,
  VaultToolDeclaration,
  VaultToolDependencies,
  VaultToolExecutionResult,
  VaultToolHandleRegistry,
  VaultToolMutationDelta,
  VaultToolSecrecyPolicy,
  VaultToolTemporalApplicability,
  VaultToolTemporalPolicy,
} from "./vault-tool-contract";
export { createVaultToolHandleRegistry } from "./vault-tool-handles";

export { isRetrievalEntityVisible } from "./context-retrieval-records";

const DEFAULT_MAX_ENTITY_CONTENT_CHARS = 32_000;
const MAX_CONNECTIONS_RESULT = 24;
const MAX_TOOL_LABEL_CHARS = 160;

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
