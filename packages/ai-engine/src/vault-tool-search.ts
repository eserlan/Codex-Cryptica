import type { Entity } from "schema";
import { extractGuestQueryTokens } from "./context-retrieval-search";
import {
  DEFAULT_VAULT_SEARCH_LIMIT,
  MAX_VAULT_SEARCH_LIMIT,
  type VaultToolDependencies,
  type VaultToolExecutionResult,
} from "./vault-tool-contract";
import {
  findEntityById,
  getAllEntities,
  resolveLiveEntity,
} from "./vault-tool-entities";
import { assertNotAborted } from "./vault-tool-errors";
import { toToolId } from "./vault-tool-handles";
import {
  buildExcerptInfo,
  EXCERPT_MAX_CHARS,
  MAX_TOOL_TITLE_CHARS,
  MAX_TOOL_TYPE_CHARS,
  pushUniqueText,
  truncateBounded,
} from "./vault-tool-output";
import {
  isAllowedEntity,
  isHiddenVaultEntity,
  isPlayerVisibleMode,
  projectPlayerSafeContent,
} from "./vault-tool-projection";
import { maintainIncrementalIndex } from "./vault-tool-search-maintenance";
import {
  scoreQueryCandidates,
  scanSingleCharMatches,
} from "./vault-tool-search-ranking";
import { getOrCreateIncrementalState } from "./vault-tool-search-state";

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

export async function runSearchVault(
  args: { query: string; limit?: number },
  deps: VaultToolDependencies,
): Promise<VaultToolExecutionResult> {
  assertNotAborted(deps.signal);
  const limit = args.limit ?? DEFAULT_VAULT_SEARCH_LIMIT;
  return isPlayerVisibleMode(deps)
    ? runPlayerSearchVault(args.query, limit, deps)
    : runGmSearchVault(args.query, limit, deps);
}
