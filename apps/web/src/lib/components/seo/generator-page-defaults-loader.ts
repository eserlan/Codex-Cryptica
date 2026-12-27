import type { createAdventureDefaults } from "./generator-page-adventure-defaults";
import type { createCharacterDefaults } from "./generator-page-character-defaults";
import type { GeneratorHandoffState } from "./generator-page-handoffs";
import type { createSettingDefaults } from "./generator-page-setting-defaults";
import type { ValidSlug } from "./generator-slugs";

export type CharacterForms = ReturnType<typeof createCharacterDefaults>;
export type SettingForms = ReturnType<typeof createSettingDefaults>;
export type AdventureForms = ReturnType<typeof createAdventureDefaults>;

export type FullGeneratorFormsState = CharacterForms &
  SettingForms &
  AdventureForms;

export type OptionalFormKey =
  | "tome"
  | "magicSystem"
  | "pointCrawl"
  | "business";

export type GeneratorFormsState = Omit<
  FullGeneratorFormsState,
  OptionalFormKey
> &
  Partial<Pick<FullGeneratorFormsState, OptionalFormKey>>;

export type GeneratorFormKey = keyof FullGeneratorFormsState;

export const SLUG_FORM_KEY: Record<ValidSlug, GeneratorFormKey> = {
  npc: "npc",
  settlement: "settlement",
  "magic-item": "magicItem",
  item: "magicItem",
  "minor-magic-item": "minorMagicItem",
  "artifact-generator": "artifact",
  "magic-system": "magicSystem",
  faction: "faction",
  "faction-roster": "factionRoster",
  quest: "quest",
  holiday: "holiday",
  tome: "tome",
  personality: "personality",
  rumour: "rumour",
  encounter: "encounter",
  puzzle: "puzzle",
  "council-vote": "councilVote",
  heist: "heist",
  "secret-society": "secretSociety",
  kingdom: "kingdom",
  nation: "nation",
  "social-hub": "socialHub",
  tavern: "tavern",
  "vampire-clan": "vampireClan",
  "nomad-clan": "nomadClan",
  "dark-fantasy-faction": "darkFaction",
  "urban-fantasy-faction": "urbanFantasyFaction",
  names: "names",
  "fantasy-names": "names",
  "dnd-npc": "dndNpc",
  "pantheon-generator": "pantheon",
  "god-generator": "pantheon",
  "ship-generator": "ship",
  "language-generator": "language",
  "news-sheet-generator": "newsSheet",
  "dungeon-generator": "dungeon",
  "adventure-generator": "adventure",
  "adventure-idea-generator": "adventure",
  "one-shot-adventure-generator": "oneShot",
  "point-crawl": "pointCrawl",
  business: "business",
  "plot-twist-generator": "plotTwist",
  "bbeg-generator": "villain",
  "comic-book-event-generator": "comicBookEvent",
  "origin-generator": "origin",
  "villain-scheme-generator": "villainScheme",
  "mystery-investigation": "mysteryInvestigation",
  world: "world",
  "star-system": "starSystem",
  constellation: "constellation",
  "alien-race": "alienRace",
  creature: "creature",
};

const CHARACTER_KEYS = new Set<GeneratorFormKey>([
  "npc",
  "faction",
  "factionRoster",
  "personality",
  "vampireClan",
  "nomadClan",
  "darkFaction",
  "urbanFantasyFaction",
  "names",
  "dndNpc",
  "pantheon",
  "villain",
  "comicBookEvent",
  "origin",
  "villainScheme",
]);

const SETTING_KEYS = new Set<GeneratorFormKey>([
  "settlement",
  "tavern",
  "kingdom",
  "nation",
  "socialHub",
  "ship",
  "language",
  "newsSheet",
  "world",
  "starSystem",
  "constellation",
  "alienRace",
  "creature",
]);

const NON_OPTIONAL_FORM_KEYS: ReadonlyArray<
  Exclude<GeneratorFormKey, OptionalFormKey>
> = [
  "npc",
  "faction",
  "factionRoster",
  "personality",
  "vampireClan",
  "nomadClan",
  "darkFaction",
  "urbanFantasyFaction",
  "names",
  "dndNpc",
  "pantheon",
  "villain",
  "comicBookEvent",
  "origin",
  "villainScheme",
  "settlement",
  "tavern",
  "kingdom",
  "nation",
  "socialHub",
  "ship",
  "language",
  "newsSheet",
  "world",
  "starSystem",
  "constellation",
  "alienRace",
  "creature",
  "magicItem",
  "minorMagicItem",
  "artifact",
  "mysteryInvestigation",
  "quest",
  "rumour",
  "encounter",
  "puzzle",
  "councilVote",
  "holiday",
  "heist",
  "secretSociety",
  "dungeon",
  "adventure",
  "plotTwist",
  "oneShot",
];

const OPTIONAL_FORM_KEYS: ReadonlyArray<OptionalFormKey> = [
  "tome",
  "magicSystem",
  "pointCrawl",
  "business",
];

/** Builds an empty reactive-safe forms container seeded with optional server defaults. */
export function createEmptyFormsState(
  initialDefaults?: Partial<FullGeneratorFormsState>,
): GeneratorFormsState {
  const state: Record<string, Record<string, unknown> | undefined> = {};
  for (const key of NON_OPTIONAL_FORM_KEYS) {
    state[key] = {};
  }
  for (const key of OPTIONAL_FORM_KEYS) {
    state[key] = undefined;
  }
  if (initialDefaults) {
    for (const [key, value] of Object.entries(initialDefaults)) {
      if (value && typeof value === "object") {
        state[key] = { ...value };
      }
    }
  }
  return state as unknown as GeneratorFormsState;
}

export interface SlugDefaultsContext {
  initialHubGenre: string | null;
  handoff: Pick<
    GeneratorHandoffState,
    "npcContext" | "factionContext" | "questPremise"
  > &
    Partial<
      Pick<
        GeneratorHandoffState,
        "encounterContext" | "dungeonContext" | "handoffTone"
      >
    >;
}

export interface DefaultsModuleImporters {
  character: () => Promise<
    typeof import("./generator-page-character-defaults")
  >;
  setting: () => Promise<typeof import("./generator-page-setting-defaults")>;
  adventure: () => Promise<
    typeof import("./generator-page-adventure-defaults")
  >;
}

const defaultImporters: DefaultsModuleImporters = {
  character: () => import("./generator-page-character-defaults"),
  setting: () => import("./generator-page-setting-defaults"),
  adventure: () => import("./generator-page-adventure-defaults"),
};

export interface LoadedSlugDefaults<
  K extends GeneratorFormKey = GeneratorFormKey,
> {
  formKey: K;
  defaults: FullGeneratorFormsState[K];
}

export function createDefaultsLoader(
  importers: DefaultsModuleImporters = defaultImporters,
) {
  const cache = new Map<keyof DefaultsModuleImporters, Promise<unknown>>();

  function loadModule<K extends keyof DefaultsModuleImporters>(
    group: K,
  ): ReturnType<DefaultsModuleImporters[K]> {
    let pending = cache.get(group);
    if (!pending) {
      pending = importers[group]().catch((error: unknown) => {
        cache.delete(group);
        throw error;
      });
      cache.set(group, pending);
    }
    return pending as ReturnType<DefaultsModuleImporters[K]>;
  }

  return {
    async load(
      slug: ValidSlug,
      context: SlugDefaultsContext,
    ): Promise<LoadedSlugDefaults> {
      if (!Object.hasOwn(SLUG_FORM_KEY, slug)) {
        throw new Error(`Unknown generator slug: ${slug}`);
      }
      const formKey = SLUG_FORM_KEY[slug];
      if (CHARACTER_KEYS.has(formKey)) {
        const mod = await loadModule("character");
        const all = mod.createCharacterDefaults(slug, context.handoff);
        return {
          formKey,
          defaults: all[formKey as keyof CharacterForms],
        };
      }
      if (SETTING_KEYS.has(formKey)) {
        const mod = await loadModule("setting");
        const all = mod.createSettingDefaults(context.initialHubGenre);
        return {
          formKey,
          defaults: all[formKey as keyof SettingForms],
        };
      }
      const mod = await loadModule("adventure");
      const all = mod.createAdventureDefaults(context.handoff);
      return {
        formKey,
        defaults: all[formKey as keyof AdventureForms],
      };
    },
  };
}

const defaultDefaultsLoader = createDefaultsLoader();

export function loadSlugDefaults(
  slug: ValidSlug,
  context: SlugDefaultsContext,
): Promise<LoadedSlugDefaults> {
  return defaultDefaultsLoader.load(slug, context);
}
