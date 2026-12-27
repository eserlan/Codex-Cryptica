import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import {
  resolveGeneratorBootstrapConfig,
  type GeneratorBootstrapConfig,
} from "./generator-page-bootstrap";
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
import { shouldSyncGeneratorTheme } from "./generator-theme-maps";

export interface GeneratorPageServerData {
  meta: SlugMetaEntry;
  guide: GeneratorGuide;
  initialDraft: GeneratorOutput | null;
  themeBootstrapConfig: GeneratorBootstrapConfig;
}

export function loadGeneratorPageData(
  slug: ValidSlug,
  urlHubTheme?: string | null,
): GeneratorPageServerData {
  if (!Object.prototype.hasOwnProperty.call(slugMeta, slug)) {
    throw new Error(`Unknown generator slug: ${slug}`);
  }
  const meta = slugMeta[slug];
  return {
    meta,
    guide: meta.guide ?? getGeneratorGuide(slug, meta.introTitle),
    initialDraft: getSlugDraft(slug),
    themeBootstrapConfig: resolveGeneratorBootstrapConfig({
      slug,
      urlHubTheme,
      isThemeCustomizable: shouldSyncGeneratorTheme(slug),
    }),
  };
}
