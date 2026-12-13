import type { ArtworkVocabularyFacet } from "@codex/adventure-artwork-engine/vocabulary";
import type { VocabularyDraft } from "./artwork-vocabulary";
import { isVocabularyWordShape } from "./artwork-vocabulary-labels";

/**
 * Pure helpers for the Candidate words view (#5885, #5884). "Add to
 * vocabulary" is one request: it adds the word to the draft and marks the
 * candidate as added in the same step. Nothing is live until a release is
 * published.
 */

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
