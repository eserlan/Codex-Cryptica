import type { VaultMinimal } from "schema";
import {
  isIndexEntryVisible,
  isRetrievalEntityVisible,
  titleAndAliasIndex,
} from "./context-retrieval-records";
import type { RetrievalSearchResults } from "./context-retrieval-search";
import { filterPinnedIds } from "./pinned-context";
import { collectRelatedEntityIds, filterVisibleIds } from "./polity-recall";

function matchesSubjectText(query: string, text: string): boolean {
  if (text.length > 2) return query.includes(text);
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(query);
}

export function findExplicitSubject(
  query: string,
  vault: VaultMinimal,
): string | undefined {
  const queryLower = query.toLowerCase();
  const index = titleAndAliasIndex(vault);
  if (index) {
    return index.find(
      (entry) =>
        entry.status !== "draft" &&
        isIndexEntryVisible(entry, vault) &&
        matchesSubjectText(queryLower, entry.lowercaseText),
    )?.entityId;
  }

  const matches = [];
  const entities = vault.entities || {};
  for (const id in entities) {
    const entity = entities[id];
    if (
      isRetrievalEntityVisible(entity, vault) &&
      matchesSubjectText(queryLower, entity.title.toLowerCase())
    )
      matches.push(entity);
  }
  matches.sort((a, b) => b.title.length - a.title.length);
  return matches[0]?.id;
}

export function isFollowUp(query: string): boolean {
  const q = query.toLowerCase().trim();
  const followUpPatterns = [
    /^tell me more$/i,
    /^more$/i,
    /^elaborate$/i,
    /^anything else\??$/i,
    /^and\b/i,
    /^what about (it|him|her|them|that|she|he|they)\??$/i,
  ];
  if (
    q.split(/\s+/).length <= 3 &&
    /^(it|him|her|them|that|she|he|they|his|hers|its)\??$/i.test(q)
  )
    return true;
  return followUpPatterns.some((pattern) => pattern.test(q));
}

export function selectPrimaryEntityId({
  vault,
  pinned,
  explicitSubject,
  focusIds,
  results,
  isFollowUp: followUp,
  lastEntityId,
}: {
  vault: VaultMinimal;
  pinned: string[];
  explicitSubject?: string;
  focusIds: string[];
  results: RetrievalSearchResults;
  isFollowUp: boolean;
  lastEntityId?: string;
}): string | undefined {
  if (pinned.length > 0) return pinned[0];
  if (explicitSubject) return explicitSubject;
  if (focusIds.length > 0) return focusIds[0];
  const top = results[0];
  if (top && top.score >= 0.6) return top.id;
  if (followUp && lastEntityId) {
    return isRetrievalEntityVisible(vault.entities[lastEntityId], vault)
      ? lastEntityId
      : undefined;
  }
  const activeId = vault.selectedEntityId;
  const activeEntity = activeId ? vault.entities[activeId] : null;
  return isRetrievalEntityVisible(activeEntity, vault)
    ? activeId || top?.id
    : top?.id;
}

export function resolveRetrievalSubjects(
  query: string,
  results: RetrievalSearchResults,
  vault: VaultMinimal,
  lastEntityId?: string,
  options: { pinnedEntityIds?: string[]; focusEntityIds?: string[] } = {},
) {
  // Validate explicit pins here so stale ids cannot bypass visibility (#4052).
  const pinned = filterPinnedIds(options.pinnedEntityIds, vault);
  const explicitSubject = findExplicitSubject(query, vault);
  // A newly named subject supersedes carried conversation focus (#5546).
  const focusIds = explicitSubject
    ? []
    : filterVisibleIds(options.focusEntityIds, vault);
  const followUp = isFollowUp(query);
  const primaryEntityId = selectPrimaryEntityId({
    vault,
    pinned,
    explicitSubject,
    focusIds,
    results,
    isFollowUp: followUp,
    lastEntityId,
  });
  const recallAnchorIds = Array.from(
    new Set(
      [explicitSubject, ...focusIds, primaryEntityId].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  );
  const relatedIds =
    results.length <= 2 || explicitSubject || focusIds.length > 0
      ? collectRelatedEntityIds(recallAnchorIds, vault)
      : [];
  return {
    activeId: vault.selectedEntityId,
    pinned,
    explicitSubject,
    focusIds,
    followUp,
    primaryEntityId,
    relatedIds,
  };
}

export function hasRetrievalSubjectAnchor(
  subjects: ReturnType<typeof resolveRetrievalSubjects>,
  vault: VaultMinimal,
  lastEntityId?: string,
): boolean {
  const activeRecord = subjects.activeId
    ? vault.entities[subjects.activeId]
    : null;
  const validActiveRecord =
    !!activeRecord && isRetrievalEntityVisible(activeRecord, vault);
  return (
    subjects.pinned.length > 0 ||
    !!subjects.explicitSubject ||
    subjects.focusIds.length > 0 ||
    validActiveRecord ||
    (subjects.followUp &&
      !!lastEntityId &&
      subjects.primaryEntityId === lastEntityId)
  );
}
