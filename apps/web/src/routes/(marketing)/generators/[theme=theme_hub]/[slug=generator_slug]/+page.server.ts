import { error } from "@sveltejs/kit";
import type { EntryGenerator, PageServerLoad } from "./$types";
import { VALID_HUB_THEMES } from "../../../../../params/theme_hub";
import { GENERATOR_SLUGS } from "../../../../../params/generator_slug";
import { loadGeneratorPageData } from "#lib/components/seo/generator-page-server-data.js";
import type { ValidSlug } from "#lib/components/seo/generator-types.js";

export const prerender = true;

const validSlugs = new Set<string>(
  GENERATOR_SLUGS.filter((slug) => slug !== "random"),
);

export const load: PageServerLoad = ({ params }) => {
  if (!VALID_HUB_THEMES.has(params.theme)) {
    error(404, "Theme not found");
  }
  if (!validSlugs.has(params.slug)) {
    error(404, "Generator not found");
  }
  const slug = params.slug as ValidSlug;
  return {
    theme: params.theme,
    slug,
    ...loadGeneratorPageData(slug, params.theme),
  };
};

export const entries: EntryGenerator = () => {
  const themes = Array.from(VALID_HUB_THEMES);
  const slugs = Array.from(validSlugs);
  return themes.flatMap((theme) => slugs.map((slug) => ({ theme, slug })));
};
