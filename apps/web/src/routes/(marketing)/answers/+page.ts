import { getIndexableAnswerSummaries } from "#lib/content/answers/metadata-registry.js";
import type { PageLoad } from "./$types";

export const prerender = true;

export const load: PageLoad = () => {
  return { answers: getIndexableAnswerSummaries() };
};
