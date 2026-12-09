import type { Entity, VaultMinimal } from "schema";
import { getConsolidatedContext } from "./text-generation-context";
import type {
  VaultToolDependencies,
  VaultToolExecutionResult,
} from "./vault-tool-contract";
import { findEntityById } from "./vault-tool-entities";
import { assertNotAborted } from "./vault-tool-errors";
import { resolveToolId, toToolId } from "./vault-tool-handles";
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

const DEFAULT_MAX_ENTITY_CONTENT_CHARS = 32_000;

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

export async function runGetEntity(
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
