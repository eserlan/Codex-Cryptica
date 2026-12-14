import {
  CANDIDATE_SOURCE_PRIORITY,
  type CandidateSource,
} from "@codex/adventure-artwork-engine/candidate-words";
import type { ArtworkVocabularyFacet } from "@codex/adventure-artwork-engine/vocabulary";
import type { CandidateWord } from "./artwork-curation";
import type {
  VocabularyDraft,
  VocabularyEntryView,
} from "./artwork-vocabulary";
import {
  isVocabularyWordShape,
  wordEditIssues,
} from "./artwork-vocabulary-labels";

/**
 * Pure helpers for the Candidate words view (#5885, #5884, #5949).
 * "Add to vocabulary" is one request: it adds the word to the draft and marks
 * the candidate as added in the same step. Nothing is live until a release is
 * published.
 */

export const CANDIDATE_SOURCE_LABELS: Readonly<
  Record<CandidateSource, string>
> = {
  role: "Role",
  ancestry: "Ancestry",
  "visual-cue": "Visual cue",
  unknown: "Legacy",
};

export function candidateSourceOf(
  item: Pick<CandidateWord, "source">,
): CandidateSource {
  return item.source ?? "unknown";
}

export function isStructuredCandidateSource(source: CandidateSource): boolean {
  return source === "role" || source === "ancestry";
}

/** Suggests the most useful vocabulary facet from candidate origin and top slice. */
export function defaultCandidateFacet(
  item: Pick<CandidateWord, "source" | "slices">,
): ArtworkVocabularyFacet {
  const source = candidateSourceOf(item);
  if (source === "role") return "specific-role";
  if (source === "ancestry") return "ancestry";
  const topType = item.slices[0]?.type;
  if (topType === "monster") return "creature-species";
  if (topType === "location") return "setting";
  return "feature";
}

function compareCandidateTieBreakers(
  a: CandidateWord,
  b: CandidateWord,
): number {
  const priorityDiff =
    CANDIDATE_SOURCE_PRIORITY[candidateSourceOf(a)] -
    CANDIDATE_SOURCE_PRIORITY[candidateSourceOf(b)];
  return (
    b.runs - a.runs ||
    priorityDiff ||
    b.days - a.days ||
    a.word.localeCompare(b.word)
  );
}

function structuredRank(item: CandidateWord): number {
  return isStructuredCandidateSource(candidateSourceOf(item)) ? 0 : 1;
}

/**
 * Sorts candidate rows so structured role/ancestry gaps appear before visual-cue
 * and legacy rows by default, while preserving Art-in-genre ordering when selected.
 */
export function sortCandidateWords(
  items: readonly CandidateWord[],
  sort: "runs" | "art",
  artIn: (item: CandidateWord) => number,
): CandidateWord[] {
  return [...items].sort((a, b) => {
    const primary =
      sort === "art"
        ? artIn(b) - artIn(a)
        : structuredRank(a) - structuredRank(b);
    return primary || compareCandidateTieBreakers(a, b);
  });
}

/** A word with an apostrophe or digit can be collected but never added. */
export const candidateCanBeAdded = (word: string) =>
  isVocabularyWordShape(word);

export type CandidateChoice =
  | { kind: "facet"; facet: ArtworkVocabularyFacet; synonyms?: string[] }
  | { kind: "synonym"; base: string };

export interface CandidateAddRequest {
  /** The word the request is made for: the new word, or the base word. */
  word: string;
  input: {
    facets?: ArtworkVocabularyFacet[];
    synonyms: string[];
    expectedRevision?: number;
    /** `true` for a new word, or the candidate itself as a synonym. */
    fromCandidate: true | string;
  };
}

/**
 * The save request for a candidate, or null when the choice cannot be made
 * (a bad word shape, or a base word that is not in the draft).
 */
export function candidateAddRequest(
  candidate: string,
  choice: CandidateChoice,
  draft: Pick<VocabularyDraft, "entries" | "words">,
): CandidateAddRequest | null {
  if (!candidateCanBeAdded(candidate)) return null;
  if (choice.kind === "facet")
    return {
      word: candidate,
      input: {
        facets: [choice.facet],
        synonyms: choice.synonyms ?? [],
        fromCandidate: true,
      },
    };
  const base = draft.entries.find((entry) => entry.word === choice.base);
  if (!base || base.word === candidate) return null;
  return {
    word: base.word,
    input: {
      synonyms: [...new Set([...base.synonyms, candidate])],
      expectedRevision: draft.words.find((row) => row.word === base.word)
        ?.revision,
      fromCandidate: candidate,
    },
  };
}

export type QuickPromotePlan =
  | {
      ok: true;
      facet: ArtworkVocabularyFacet;
      request: CandidateAddRequest;
    }
  | {
      ok: false;
      facet: ArtworkVocabularyFacet;
      issues: string[];
    };

/** Builds and validates a one-click promote request using the candidate's default facet. */
export function quickPromoteCandidateRequest(
  item: Pick<CandidateWord, "word" | "source" | "slices">,
  draft: Pick<VocabularyDraft, "document" | "issues" | "entries" | "words">,
): QuickPromotePlan {
  const facet = defaultCandidateFacet(item);
  if (!candidateCanBeAdded(item.word)) {
    return {
      ok: false,
      facet,
      issues: ["Cannot be added: use letters and hyphens only."],
    };
  }
  const issues = wordEditIssues(draft, {
    word: item.word,
    facets: [facet],
    synonyms: [],
  }).map((issue) => issue.message);
  if (issues.length > 0) {
    return { ok: false, facet, issues };
  }
  const request = candidateAddRequest(
    item.word,
    { kind: "facet", facet },
    draft,
  );
  if (!request) {
    return {
      ok: false,
      facet,
      issues: ["Could not prepare the vocabulary request."],
    };
  }
  return { ok: true, facet, request };
}

/** Filters synonym targets by search text and prioritises matching-facet words first. */
export function rankSynonymTargets<
  T extends Pick<VocabularyEntryView, "word" | "facets" | "synonyms">,
>(
  entries: readonly T[],
  preferredFacet?: ArtworkVocabularyFacet,
  query = "",
): { suggested: T[]; others: T[] } {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? entries.filter(
        (entry) =>
          entry.word.toLowerCase().includes(q) ||
          entry.synonyms.some((syn) => syn.toLowerCase().includes(q)),
      )
    : [...entries];
  const sorted = [...filtered].sort((a, b) => a.word.localeCompare(b.word));
  if (!preferredFacet) return { suggested: [], others: sorted };
  const suggested: T[] = [];
  const others: T[] = [];
  for (const entry of sorted) {
    if (entry.facets.includes(preferredFacet)) suggested.push(entry);
    else others.push(entry);
  }
  return { suggested, others };
}
