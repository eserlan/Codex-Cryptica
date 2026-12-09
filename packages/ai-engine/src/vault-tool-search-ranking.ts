import type { Entity } from "schema";
import { scoreGuestFieldBm25 } from "./context-retrieval-search";
import type { VaultToolDependencies } from "./vault-tool-contract";
import { resolveLiveEntity } from "./vault-tool-entities";
import { assertNotAborted } from "./vault-tool-errors";
import { EXCERPT_MAX_CHARS } from "./vault-tool-output";
import { projectPlayerSafeContent } from "./vault-tool-projection";
import type {
  IndexedPlayerDoc,
  IncrementalPlayerSearchState,
} from "./vault-tool-search-index";
import { DEFAULT_MAX_SEARCH_ENTITIES_TO_EXAMINE } from "./vault-tool-search-state";

const MAX_PARTIAL_CANDIDATE_SLOTS_PER_TOKEN = 256;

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

export function scoreQueryCandidates(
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

export function scanSingleCharMatches(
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
