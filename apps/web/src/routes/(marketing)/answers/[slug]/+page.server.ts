import { error } from "@sveltejs/kit";
import {
  getAllAnswerSlugs,
  getRelatedAnswerSummaries,
} from "#lib/content/answers/metadata-registry.js";
import { loadAnswer } from "#lib/content/answers/loader.js";
import type { PageServerLoad, EntryGenerator } from "./$types";

export const prerender = true;

export const entries: EntryGenerator = () =>
  getAllAnswerSlugs().map((slug) => ({ slug }));

export const load: PageServerLoad = async ({ params }) => {
  const answer = await loadAnswer(params.slug);

  if (!answer) {
    throw error(404, { message: "Answer not found" });
  }

  return { answer, related: getRelatedAnswerSummaries(answer) };
};
