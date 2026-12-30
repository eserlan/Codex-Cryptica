import { normalizeEntityAliases } from "schema";
import { compareByTitleAndId } from "./search";
import type { SharedNote, VaultNoteSummary } from "./types";

export const MAX_ENTITY_ALIASES = 16;
export const MAX_SEARCH_ALIASES = 16;

const EXACT_TITLE_BONUS = 10;
const EXACT_ALIAS_BONUS = 8;

export interface BoundedAliases {
  aliases: string[];
  aliasesOmitted?: number;
}

export interface AliasMatchInfo {
  matchedBy: "title" | "alias";
  matchedAlias?: string;
}

/** Normalised aliases capped to `max`, plus how many were left out. */
export function boundAliases(
  aliases: readonly unknown[] | undefined,
  max: number,
): BoundedAliases {
  const normalized = normalizeEntityAliases(aliases);
  const kept = normalized.slice(0, max);
  const omitted = normalized.length - kept.length;
  return {
    aliases: kept,
    ...(omitted > 0 ? { aliasesOmitted: omitted } : {}),
  };
}

/**
 * Normalises a canonical title or search query without the 240-char alias cap.
 */
export function normalizeSearchTitleKey(value: string): string | null {
  const normalized = value
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Checks whether `queryKey` exactly matches the entry's canonical title or any
 * normalised alias (evaluated across all aliases before display truncation).
 */
export function matchNoteNameOrAlias(
  note: Pick<SharedNote, "title" | "aliases">,
  queryKey: string | null,
): AliasMatchInfo | null {
  if (queryKey === null) return null;
  if (normalizeSearchTitleKey(note.title) === queryKey) {
    return { matchedBy: "title" };
  }
  const normalizedAliases = normalizeEntityAliases(note.aliases);
  for (const alias of normalizedAliases) {
    if (alias.toLowerCase() === queryKey) {
      return { matchedBy: "alias", matchedAlias: alias };
    }
  }
  return null;
}

/**
 * Scores canonical `title` and each individual `alias` separately (never
 * joined with `\n`, avoiding cross-boundary matches).
 */
export function scoreNameOrAlias(
  note: Pick<SharedNote, "title" | "aliases">,
  words: readonly string[],
  phraseKey: string | null,
): number {
  const exact = matchNoteNameOrAlias(note, phraseKey);
  let total =
    exact?.matchedBy === "title"
      ? EXACT_TITLE_BONUS
      : exact?.matchedBy === "alias"
        ? EXACT_ALIAS_BONUS
        : 0;

  const titleLower = note.title.normalize("NFC").toLowerCase();
  const aliasLowers = normalizeEntityAliases(note.aliases).map((alias) =>
    alias.toLowerCase(),
  );

  if (words.length === 0) {
    if (total > 0) return total;
    if (phraseKey === null) return 0;
    const partialMatch =
      titleLower.includes(phraseKey) ||
      aliasLowers.some((alias) => alias.includes(phraseKey));
    return partialMatch ? 1 : 0;
  }

  for (const word of words) {
    if (
      titleLower.includes(word) ||
      aliasLowers.some((alias) => alias.includes(word))
    ) {
      total += 3;
    }
  }
  return total;
}

export interface ExactNameMatch {
  id: string;
  title: string;
  matchedBy: "title" | "alias";
}

/**
 * Returns distinct entries whose normalised `title` or any normalised
 * `alias` equals `queryKey` (in-memory metadata only, zero OPFS reads),
 * ordered deterministically: title matches before alias matches, then by
 * title and ID.
 */
export function findExactNameMatches(
  summaries: readonly VaultNoteSummary[],
  queryKey: string | null,
): ExactNameMatch[] {
  if (queryKey === null) return [];
  const seen = new Set<string>();
  const out: ExactNameMatch[] = [];
  for (const entry of summaries) {
    if (seen.has(entry.id)) continue;
    const match = matchNoteNameOrAlias(
      { title: entry.title, aliases: entry.aliases ?? [] },
      queryKey,
    );
    if (match !== null) {
      seen.add(entry.id);
      out.push({
        id: entry.id,
        title: entry.title,
        matchedBy: match.matchedBy,
      });
    }
  }
  out.sort(
    (a, b) =>
      (a.matchedBy === b.matchedBy ? 0 : a.matchedBy === "title" ? -1 : 1) ||
      compareByTitleAndId(a, b),
  );
  return out;
}

/**
 * Returns the set of distinct entity IDs with exact canonical-title or alias
 * matches when at least 2 distinct entities match, or an empty Set otherwise.
 */
export function computeAmbiguousMatchIds(
  items: ReadonlyArray<Pick<SharedNote, "id" | "title" | "aliases">>,
  queryKey: string | null,
): Set<string> {
  if (queryKey === null) return new Set();
  const exactIds = new Set<string>();
  for (const item of items) {
    if (matchNoteNameOrAlias(item, queryKey) !== null) {
      exactIds.add(item.id);
    }
  }
  return exactIds.size >= 2 ? exactIds : new Set();
}
