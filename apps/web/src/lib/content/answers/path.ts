import type { AnswerSummary } from "./schema";

/** The canonical URL path for an answer or answer summary. */
export function answerPath(
  answer: Pick<AnswerSummary, "slug" | "seo">,
): string {
  return answer.seo.canonical ?? `/answers/${answer.slug}`;
}
