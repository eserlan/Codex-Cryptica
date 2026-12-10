import { discoverAnswerMetadata } from "#answers-metadata";
import { symmetrizeRelatedMap } from "../relations";

const { authoredRelated } = discoverAnswerMetadata();

/**
 * Symmetric related-answer slug map built from per-slug metadata modules.
 * Authored slugs stay first in authored order; inbound links follow sorted ASCII.
 */
export const answerRelatedSlugs: Record<string, string[]> =
  symmetrizeRelatedMap(authoredRelated);
