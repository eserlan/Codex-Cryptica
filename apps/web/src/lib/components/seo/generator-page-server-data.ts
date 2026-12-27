import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import { getSlugDraft } from "./generator-page-drafts";
import {
  getGeneratorGuide,
  type GeneratorGuide,
} from "./generator-page-guides";
import {
  slugMeta,
  type SlugMetaEntry,
  type ValidSlug,
} from "./generator-page-meta";

export interface GeneratorPageServerData {
  meta: SlugMetaEntry;
  guide: GeneratorGuide;
  initialDraft: GeneratorOutput | null;
}

export function loadGeneratorPageData(
  slug: ValidSlug,
): GeneratorPageServerData {
  if (!Object.prototype.hasOwnProperty.call(slugMeta, slug)) {
    throw new Error(`Unknown generator slug: ${slug}`);
  }
  const meta = slugMeta[slug];
  return {
    meta,
    guide: meta.guide ?? getGeneratorGuide(slug, meta.introTitle),
    initialDraft: getSlugDraft(slug),
  };
}
