import { error } from "@sveltejs/kit";
import type { EntryGenerator, PageServerLoad } from "./$types";
import { GENERATOR_SLUGS } from "../../../../params/generator_slug";
import { loadGeneratorPageData } from "#lib/components/seo/generator-page-server-data.js";
import type { ValidSlug } from "#lib/components/seo/generator-types.js";

export const prerender = true;

const validSlugs = new Set<string>(
  GENERATOR_SLUGS.filter((slug) => slug !== "random"),
);

export const load: PageServerLoad = ({ params }) => {
  if (!validSlugs.has(params.slug)) {
    error(404, "Generator not found");
  }
  const slug = params.slug as ValidSlug;
  return {
    slug,
    ...loadGeneratorPageData(slug),
  };
};

export const entries: EntryGenerator = () => {
  return GENERATOR_SLUGS.filter((slug) => slug !== "random").map((slug) => ({
    slug,
  }));
};
