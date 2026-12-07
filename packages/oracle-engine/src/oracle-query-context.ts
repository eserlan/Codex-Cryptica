import { isEntityVisible } from "schema";
import { resolveConversationFocus } from "./conversation-focus";
import type { ChatMessage, OracleExecutionContext } from "./types";

function isVisibleToViewer(
  context: OracleExecutionContext,
  entity: any,
): boolean {
  return (
    !context.vault.isGuest ||
    isEntityVisible(entity, {
      sharedMode: true,
      defaultVisibility: context.vault.defaultVisibility,
    })
  );
}

/**
 * Resolves the query and runs retrieval once per turn. The same result
 * feeds both the primary-entity choice and the lore sent to the model.
 */
export async function retrieveForQuery(
  query: string,
  context: OracleExecutionContext,
  pinnedEntityIds: string[] = [],
) {
  const lastEntityId = context.chatHistory.messages.findLast(
    (m: ChatMessage) => m.entityId,
  )?.entityId;

  const { searchQuery, focusTitle, focusEntityIds, queryExpanded } =
    await buildSearchQuery(query, context, lastEntityId);

  // Options are only passed when present, so plain turns keep the same call.
  const retrieveOptions: {
    pinnedEntityIds?: string[];
    focusEntityIds?: string[];
  } = {};
  if (pinnedEntityIds.length > 0) {
    retrieveOptions.pinnedEntityIds = pinnedEntityIds;
  }
  if (focusEntityIds && focusEntityIds.length > 0) {
    retrieveOptions.focusEntityIds = focusEntityIds;
  }
  const hasOptions = Object.keys(retrieveOptions).length > 0;
  const retrieved = await context.contextRetrieval.retrieveContext(
    searchQuery,
    // Lore is re-sent every turn on purpose: the stateless path has no
    // memory between calls, and the Interactions path tracks what it has
    // already sent per conversation (LoreDeltaTracker).
    new Set<string>(),
    context.vault,
    lastEntityId,
    false,
    ...(hasOptions ? [retrieveOptions] : []),
  );

  return { ...retrieved, searchQuery, focusTitle, queryExpanded };
}

/**
 * Resolves a follow-up against recent visible conversation anchors first;
 * free-text pronoun expansion only runs when there is no usable focus (#4055, #5546).
 */
async function buildSearchQuery(
  query: string,
  context: OracleExecutionContext,
  lastEntityId?: string,
): Promise<{
  searchQuery: string;
  focusTitle?: string;
  focusEntityIds?: string[];
  queryExpanded: boolean;
}> {
  const rawEntities =
    context.vault.allEntities || Object.values(context.vault.entities || {});
  const visibleEntities = context.vault.isGuest
    ? rawEntities.filter((e: any) => isVisibleToViewer(context, e))
    : rawEntities;

  const focus = resolveConversationFocus(
    query,
    context.chatHistory.messages,
    visibleEntities,
    lastEntityId,
  );
  if (focus) return { ...focus, queryExpanded: false };

  if (context.chatHistory.messages.length > 2 && context.textGeneration) {
    const searchQuery = await context.textGeneration.expandQuery(
      context.effectiveApiKey || "",
      query,
      context.chatHistory.messages.slice(0, -2),
    );
    return { searchQuery, queryExpanded: searchQuery !== query };
  }
  return { searchQuery: query, queryExpanded: false };
}

/** The entity behind a focus id, if it exists and this viewer may see it. */
export function getVisibleEntity(
  context: OracleExecutionContext,
  entityId?: string,
) {
  const entity = entityId ? context.vault.entities?.[entityId] : undefined;
  if (!entity) return undefined;
  if (!isVisibleToViewer(context, entity)) return undefined;
  return entity;
}
