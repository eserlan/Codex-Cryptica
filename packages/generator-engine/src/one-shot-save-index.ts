/**
 * Pre-indexed entity lookup tables for one-shot save planning.
 *
 * Keeps exact title/alias matching O(1) and mention detection bounded by
 * prose word count × `MAX_MENTION_WORDS`, independent of vault size.
 */

import type { OneShotExistingEntityRef } from "./one-shot-save";

export const MAX_MENTION_WORDS = 6;
export const MENTION_ELIGIBLE_TYPES = new Set([
  "character",
  "location",
  "faction",
]);

const WORD_TOKEN_RE = /[\p{L}\p{N}_]+(?:['’\p{Pd}][\p{L}\p{N}_]+)*/gu;
export const POSSESSIVE_SUFFIX_RE = /['’]s$/u;

export interface OneShotEntityIndex {
  byTypeAndName: Map<string, Map<string, OneShotExistingEntityRef>>;
  mentionByNormalizedTerm: Map<string, OneShotExistingEntityRef[]>;
  maxMentionWords: number;
}

export function normalizeOneShotKey(value: string): string {
  return value.trim().toLowerCase();
}

export function tokenizeMentionWords(value: string): string[] {
  return value.toLowerCase().replaceAll("’", "'").match(WORD_TOKEN_RE) ?? [];
}

function addTypeNameEntry(
  byTypeAndName: Map<string, Map<string, OneShotExistingEntityRef>>,
  typeKey: string,
  nameKey: string,
  entity: OneShotExistingEntityRef,
): void {
  if (!nameKey) return;
  let nameMap = byTypeAndName.get(typeKey);
  if (!nameMap) {
    nameMap = new Map<string, OneShotExistingEntityRef>();
    byTypeAndName.set(typeKey, nameMap);
  }
  if (!nameMap.has(nameKey)) {
    nameMap.set(nameKey, entity);
  }
}

function addMentionTerm(
  mentionByNormalizedTerm: Map<string, OneShotExistingEntityRef[]>,
  seenByTerm: Map<string, Set<string>>,
  term: string,
  entity: OneShotExistingEntityRef,
): number {
  const trimmed = term.trim();
  if (trimmed.length < 2) return 0;
  const tokens = tokenizeMentionWords(trimmed);
  if (tokens.length === 0 || tokens.length > MAX_MENTION_WORDS) return 0;
  const phraseKey = tokens.join(" ");
  let bucket = mentionByNormalizedTerm.get(phraseKey);
  let seen = seenByTerm.get(phraseKey);
  if (!bucket || !seen) {
    bucket = [];
    seen = new Set<string>();
    mentionByNormalizedTerm.set(phraseKey, bucket);
    seenByTerm.set(phraseKey, seen);
  }
  if (!seen.has(entity.id)) {
    seen.add(entity.id);
    bucket.push(entity);
  }
  return tokens.length;
}

function indexEntity(
  entity: OneShotExistingEntityRef,
  byTypeAndName: Map<string, Map<string, OneShotExistingEntityRef>>,
  mentionByNormalizedTerm: Map<string, OneShotExistingEntityRef[]>,
  seenByTerm: Map<string, Set<string>>,
): number {
  const typeKey = normalizeOneShotKey(entity.type);
  const mentionEligible = MENTION_ELIGIBLE_TYPES.has(typeKey);
  let maxWords = 0;

  for (const term of [entity.title, ...(entity.aliases ?? [])]) {
    addTypeNameEntry(byTypeAndName, typeKey, normalizeOneShotKey(term), entity);
    if (mentionEligible) {
      maxWords = Math.max(
        maxWords,
        addMentionTerm(mentionByNormalizedTerm, seenByTerm, term, entity),
      );
    }
  }
  return maxWords;
}

/**
 * Index existing vault entities once for O(1) exact matching and bounded
 * n-gram prose mention lookup.
 */
export function buildOneShotEntityIndex(
  existingEntities: readonly OneShotExistingEntityRef[],
): OneShotEntityIndex {
  const byTypeAndName = new Map<
    string,
    Map<string, OneShotExistingEntityRef>
  >();
  const mentionByNormalizedTerm = new Map<string, OneShotExistingEntityRef[]>();
  const seenByTerm = new Map<string, Set<string>>();
  let maxMentionWords = 0;

  for (const entity of existingEntities) {
    maxMentionWords = Math.max(
      maxMentionWords,
      indexEntity(entity, byTypeAndName, mentionByNormalizedTerm, seenByTerm),
    );
  }

  return {
    byTypeAndName,
    mentionByNormalizedTerm,
    maxMentionWords,
  };
}
