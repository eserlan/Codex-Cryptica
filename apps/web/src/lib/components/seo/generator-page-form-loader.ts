import type { Component } from "svelte";
import type { ValidSlug } from "./generator-slugs";

export type FormComponent = Component<never>;
export type FormModuleLoader = () => Promise<{ default: FormComponent }>;

const loadMagicItemForm: FormModuleLoader = () =>
  import("./MagicItemFormFields.svelte");
const loadNameForm: FormModuleLoader = () => import("./NameFormFields.svelte");
const loadPantheonForm: FormModuleLoader = () =>
  import("./PantheonFormFields.svelte");
const loadAdventureForm: FormModuleLoader = () =>
  import("./AdventureFormFields.svelte");

export const FORM_LOADERS: Record<ValidSlug, FormModuleLoader> = {
  npc: () => import("./RPGNPCFormFields.svelte"),
  settlement: () => import("./SettlementFormFields.svelte"),
  "magic-item": loadMagicItemForm,
  item: loadMagicItemForm,
  "minor-magic-item": () => import("./MinorMagicItemFormFields.svelte"),
  "artifact-generator": () => import("./ArtifactFormFields.svelte"),
  "magic-system": () => import("./MagicSystemFormFields.svelte"),
  faction: () => import("./FactionFormFields.svelte"),
  "faction-roster": () => import("./FactionRosterFormFields.svelte"),
  quest: () => import("./QuestFormFields.svelte"),
  holiday: () => import("./HolidayFormFields.svelte"),
  tome: () => import("./TomeFormFields.svelte"),
  personality: () => import("./PersonalityFormFields.svelte"),
  rumour: () => import("./RumourFormFields.svelte"),
  encounter: () => import("./EncounterFormFields.svelte"),
  puzzle: () => import("./PuzzleFormFields.svelte"),
  "council-vote": () => import("./CouncilVoteFormFields.svelte"),
  heist: () => import("./HeistFormFields.svelte"),
  "secret-society": () => import("./SecretSocietyFormFields.svelte"),
  kingdom: () => import("./KingdomFormFields.svelte"),
  nation: () => import("./NationFormFields.svelte"),
  "social-hub": () => import("./SocialHubFormFields.svelte"),
  tavern: () => import("./TavernFormFields.svelte"),
  "vampire-clan": () => import("./VampireFormFields.svelte"),
  "nomad-clan": () => import("./NomadClanFormFields.svelte"),
  "dark-fantasy-faction": () => import("./DarkFactionFormFields.svelte"),
  "urban-fantasy-faction": () =>
    import("./UrbanFantasyFactionFormFields.svelte"),
  names: loadNameForm,
  "fantasy-names": loadNameForm,
  "dnd-npc": () => import("./NPCFormFields.svelte"),
  "pantheon-generator": loadPantheonForm,
  "god-generator": loadPantheonForm,
  "ship-generator": () => import("./ShipFormFields.svelte"),
  "language-generator": () => import("./LanguageFormFields.svelte"),
  "news-sheet-generator": () => import("./NewsSheetFormFields.svelte"),
  "dungeon-generator": () => import("./DungeonFormFields.svelte"),
  "adventure-generator": loadAdventureForm,
  "adventure-idea-generator": loadAdventureForm,
  "one-shot-adventure-generator": () => import("./OneShotFormFields.svelte"),
  "point-crawl": () => import("./PointCrawlFormFields.svelte"),
  business: () => import("./fields/BusinessFormFields.svelte"),
  "plot-twist-generator": () => import("./PlotTwistFormFields.svelte"),
  "bbeg-generator": () => import("./VillainFormFields.svelte"),
  "comic-book-event-generator": () =>
    import("./ComicBookEventFormFields.svelte"),
  "origin-generator": () => import("./OriginFormFields.svelte"),
  "villain-scheme-generator": () => import("./VillainSchemeFormFields.svelte"),
  "mystery-investigation": () =>
    import("./MysteryInvestigationFormFields.svelte"),
  world: () => import("./WorldFormFields.svelte"),
  "star-system": () => import("./StarSystemFormFields.svelte"),
  constellation: () => import("./ConstellationFormFields.svelte"),
  "alien-race": () => import("./AlienRaceFormFields.svelte"),
  creature: () => import("./CreatureFormFields.svelte"),
};

export interface FormLoader {
  hasLoader(slug: string): slug is ValidSlug;
  getCached(slug: ValidSlug): FormComponent | null;
  load(slug: ValidSlug): Promise<FormComponent>;
}

export function createFormLoader(
  customLoaders: Record<ValidSlug, FormModuleLoader> = FORM_LOADERS,
): FormLoader {
  const pending = new Map<ValidSlug, Promise<FormComponent>>();
  const resolved = new Map<ValidSlug, FormComponent>();

  return {
    hasLoader(slug: string): slug is ValidSlug {
      return Object.hasOwn(customLoaders, slug);
    },
    getCached(slug: ValidSlug): FormComponent | null {
      return resolved.get(slug) ?? null;
    },
    load(slug: ValidSlug): Promise<FormComponent> {
      if (!Object.hasOwn(customLoaders, slug)) {
        return Promise.reject(new Error(`Unknown generator slug: ${slug}`));
      }
      const cached = resolved.get(slug);
      if (cached) return Promise.resolve(cached);
      let inFlight = pending.get(slug);
      if (!inFlight) {
        inFlight = customLoaders[slug]()
          .then((mod) => {
            resolved.set(slug, mod.default);
            pending.delete(slug);
            return mod.default;
          })
          .catch((error: unknown) => {
            pending.delete(slug);
            resolved.delete(slug);
            throw error;
          });
        pending.set(slug, inFlight);
      }
      return inFlight;
    },
  };
}

const defaultFormLoader = createFormLoader();

export function hasFormLoader(slug: string): slug is ValidSlug {
  return defaultFormLoader.hasLoader(slug);
}

export function getCachedFormComponent(slug: ValidSlug): FormComponent | null {
  return defaultFormLoader.getCached(slug);
}

export function loadFormComponent(slug: ValidSlug): Promise<FormComponent> {
  return defaultFormLoader.load(slug);
}
