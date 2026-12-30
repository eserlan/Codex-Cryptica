import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import {
  resolveGeneratorBootstrapConfig,
  type GeneratorBootstrapConfig,
} from "./generator-page-bootstrap";
import { createAdventureDefaults } from "./generator-page-adventure-defaults";
import { createCharacterDefaults } from "./generator-page-character-defaults";
import {
  SLUG_FORM_KEY,
  type FullGeneratorFormsState,
} from "./generator-page-defaults-loader";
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
import { createSettingDefaults } from "./generator-page-setting-defaults";
import {
  resolveHubGeneratorGenre,
  shouldSyncGeneratorTheme,
} from "./generator-theme-maps";

export interface GeneratorPageServerData {
  meta: SlugMetaEntry;
  guide: GeneratorGuide;
  initialDraft: GeneratorOutput | null;
  themeBootstrapConfig: GeneratorBootstrapConfig;
  initialFormDefaults: Partial<FullGeneratorFormsState>;
}

const EMPTY_SERVER_HANDOFF = {
  npcContext: "",
  factionContext: "",
  questPremise: "",
};

function loadInitialFormDefaults(
  slug: ValidSlug,
  urlHubTheme?: string | null,
): Partial<FullGeneratorFormsState> {
  const formKey = SLUG_FORM_KEY[slug];
  const character = createCharacterDefaults(slug, EMPTY_SERVER_HANDOFF);
  if (Object.hasOwn(character, formKey)) {
    return { [formKey]: character[formKey as keyof typeof character] };
  }
  const initialHubGenre = resolveHubGeneratorGenre(urlHubTheme ?? null);
  const setting = createSettingDefaults(initialHubGenre);
  if (Object.hasOwn(setting, formKey)) {
    return { [formKey]: setting[formKey as keyof typeof setting] };
  }
  const adventure = createAdventureDefaults(EMPTY_SERVER_HANDOFF);
  return { [formKey]: adventure[formKey as keyof typeof adventure] };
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
    initialFormDefaults: loadInitialFormDefaults(slug, urlHubTheme),
  };
}
