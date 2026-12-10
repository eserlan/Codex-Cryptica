import { AnswerConfigSchema, type AnswerConfig } from "../schema";
import { discoverAnswerPages } from "#answers-pages";
import { symmetrizeAnswers } from "../relations";

/**
 * The published answer library.
 *
 * Auto-discovered from `pages/<slug>.ts`. To add a new answer, create
 * `pages/<slug>.ts` and run `bun sync:answers` to generate its metadata file.
 */
export const answers: Record<string, AnswerConfig> = symmetrizeAnswers(
  Object.fromEntries(
    discoverAnswerPages()
      .map((answer) => AnswerConfigSchema.parse(answer))
      .map((answer) => [answer.slug, answer]),
  ),
);
