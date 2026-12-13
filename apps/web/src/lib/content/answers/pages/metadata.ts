import type { AnswerSummary } from "../schema";
import { discoverAnswerMetadata } from "#answers-metadata";

const { summaries } = discoverAnswerMetadata();

/**
 * Lightweight metadata index for the published answer library.
 *
 * Auto-discovered from `pages/metadata/<slug>.ts`.
 * To add a new answer, create `pages/<slug>.ts` and run `bun sync:answers`.
 */
export const answerSummaries: Record<string, AnswerSummary> =
  Object.fromEntries(summaries.map((summary) => [summary.slug, summary]));
