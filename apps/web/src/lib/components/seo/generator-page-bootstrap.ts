// Server-only pre-paint theme bootstrap resolution for prerendered generator
// pages (#5149, #6498). Kept separate from generator-page-hub-state.ts so
// schema/theme simulation never enters the client entry closure.

import { THEMES } from "schema";
import { FACTION_THEMES } from "generator-engine/public-faction-themes";
import { pantheonConfig } from "generator-engine/public-pantheon-constants";
import { socialHubConfig } from "generator-engine/public-social-hub-config";
import { alienRaceConfig } from "generator-engine/public-alien-race-constants";
import { themeIdToLabel } from "generator-engine/theme-id-labels";
import { themeToQuestGenre } from "generator-engine/quest-theme-map";
import { UIPersistence, UI_STORAGE_KEYS } from "#lib/stores/ui/persistence.js";
import {
  HUB_SLUG_TO_THEME_ID,
  SOCIAL_HUB_GENRE_TO_THEME,
  mapAlienRaceGenreToTheme,
  mapOneShotGenreToTheme,
  mapStarSystemGenreToTheme,
  mapWorldGenreToTheme,
  resolveHubGeneratorGenre,
} from "./generator-theme-maps";
import { syncGeneratorTheme } from "./generator-theme-sync";
import { resolveWorldThemeId } from "./generator-page-identity";
import { worldGenreForHub } from "./generator-page-world-handoff";
import {
  LANGUAGE_GENRES,
  NATION_GENRES,
  NEWS_SHEET_GENRES,
  STAR_SYSTEM_GENRES,
  getHubMountPatch,
  resolveInitialActiveTheme,
  resolveOneShotGenre,
  resolveSupportedHubGenre,
  type HubMountPatch,
} from "./generator-page-hub-state";

export type GeneratorBootstrapConfig =
  | { mode: "none" }
  | { mode: "force"; themeId: string }
  | {
      mode: "fallback";
      themeId: string;
      allowStored: boolean;
      publicMap?: Record<string, string>;
    };

const WRITE_ONLY_FORM_KEYS =
  "npc faction factionRoster quest personality rumour puzzle encounter councilVote heist holiday secretSociety dungeon adventure plotTwist villain minorMagicItem artifact creature tome business pointCrawl mysteryInvestigation magicSystem".split(
    " ",
  );

function buildInitialForms(initialHubGenre: string | null) {
  const forms: Record<string, Record<string, string>> = {};
  for (const key of WRITE_ONLY_FORM_KEYS) forms[key] = {};
  forms.nation = {
    genre: resolveSupportedHubGenre(
      initialHubGenre,
      NATION_GENRES,
      NATION_GENRES[0],
    ),
  };
  forms.socialHub = {
    genre: resolveSupportedHubGenre(
      initialHubGenre,
      socialHubConfig.genres,
      socialHubConfig.genres[0],
    ),
  };
  forms.language = { genre: LANGUAGE_GENRES[0] };
  forms.newsSheet = {
    genre:
      initialHubGenre && NEWS_SHEET_GENRES.includes(initialHubGenre)
        ? initialHubGenre
        : NEWS_SHEET_GENRES[0],
  };
  forms.world = { genre: worldGenreForHub(initialHubGenre) };
  forms.starSystem = { genre: STAR_SYSTEM_GENRES[0] };
  forms.alienRace = { genre: alienRaceConfig.genres[0] };
  forms.pantheon = { genre: pantheonConfig.genres[0] };
  forms.oneShot = { genre: FACTION_THEMES[0] };
  return forms;
}

function applySimulationMountPatch(
  forms: Record<string, Record<string, string>>,
  patch: HubMountPatch | null,
): string | null {
  if (!patch) return null;
  for (const [key, value] of Object.entries(patch)) {
    if (
      key !== "activeTheme" &&
      key !== "_fallbackStoredTheme" &&
      value &&
      typeof value === "object"
    ) {
      Object.assign((forms[key] ??= {}), value);
    }
  }
  return patch.activeTheme ?? null;
}

function resolveRestoredStoredThemeLabel(opts: {
  slug: string;
  patch: HubMountPatch | null;
  urlHubTheme: string | null;
  publicThemeId: string | null;
  storedThemeId: string | null;
}): string | null {
  const blocked =
    (opts.slug === "language-generator" && Boolean(opts.patch?.language)) ||
    Boolean(opts.urlHubTheme) ||
    Boolean(opts.publicThemeId) ||
    Boolean(opts.patch?.activeTheme);
  if (blocked || !opts.storedThemeId) return null;
  return themeIdToLabel[opts.storedThemeId] ?? null;
}

function resolveInitialHubTheme(
  urlHubTheme: string | null,
  publicThemeId: string | null,
): string | null {
  if (urlHubTheme) return urlHubTheme;
  if (!publicThemeId) return null;
  return (
    Object.entries(HUB_SLUG_TO_THEME_ID).find(
      ([, id]) => id === publicThemeId,
    )?.[0] ?? null
  );
}

function simulateSettledWorldThemeId(opts: {
  slug: string;
  urlHubTheme?: string | null;
  publicThemeId?: string | null;
  storedThemeId?: string | null;
}): string {
  const urlHubTheme = opts.urlHubTheme ?? null;
  const publicThemeId = opts.publicThemeId ?? null;
  const storedThemeId = opts.storedThemeId ?? null;
  const initialHubTheme = resolveInitialHubTheme(urlHubTheme, publicThemeId);
  const persistence = new UIPersistence({
    storage: {
      getItem: (key) =>
        key === UI_STORAGE_KEYS.ACTIVE_THEME ? storedThemeId : null,
      setItem: () => {},
      removeItem: () => {},
    },
  });
  const forms = buildInitialForms(resolveHubGeneratorGenre(initialHubTheme));
  let activeTheme = resolveInitialActiveTheme({
    urlHubTheme,
    publicThemeId,
    slug: opts.slug,
    persistence,
    browser: true,
    fallbackTheme: FACTION_THEMES[0],
  });
  forms.oneShot.genre = resolveOneShotGenre(
    opts.slug,
    activeTheme,
    FACTION_THEMES,
    forms.oneShot.genre,
  );
  const runSync = () =>
    syncGeneratorTheme({
      ...(forms as unknown as Parameters<typeof syncGeneratorTheme>[0]),
      slug: opts.slug,
      activeTheme,
      setActiveTheme: (next) => {
        activeTheme = next;
      },
      mapOneShotGenre: mapOneShotGenreToTheme,
      themeToQuestGenre,
      mapSocialHubGenre: (g) =>
        SOCIAL_HUB_GENRE_TO_THEME[g] ?? "Classic Fantasy",
      mapWorldGenre: mapWorldGenreToTheme,
      mapStarSystemGenre: mapStarSystemGenreToTheme,
      mapAlienRaceGenre: mapAlienRaceGenreToTheme,
    });
  runSync();
  const patch = getHubMountPatch({
    slug: opts.slug,
    hubTheme: initialHubTheme,
    urlHubTheme,
    publicThemeId,
    persistence,
    browser: true,
    currentState: {
      pantheonGenre: forms.pantheon.genre,
      newsSheetGenre: forms.newsSheet.genre,
      starSystemGenre: forms.starSystem.genre,
      alienRaceGenre: forms.alienRace.genre,
    },
  });
  activeTheme = applySimulationMountPatch(forms, patch) ?? activeTheme;
  activeTheme =
    resolveRestoredStoredThemeLabel({
      slug: opts.slug,
      patch,
      urlHubTheme,
      publicThemeId,
      storedThemeId,
    }) ?? activeTheme;
  runSync();
  runSync();
  return resolveWorldThemeId(activeTheme);
}

/**
 * Derive the pre-paint bootstrap instruction for a generator page so first
 * paint matches the post-hydration settled theme with zero flash.
 */
export function resolveGeneratorBootstrapConfig(opts: {
  slug: string;
  urlHubTheme?: string | null;
  isThemeCustomizable: boolean;
}): GeneratorBootstrapConfig {
  if (!opts.isThemeCustomizable) {
    return { mode: "none" };
  }
  const urlHubTheme = opts.urlHubTheme ?? null;
  if (urlHubTheme) {
    return {
      mode: "force",
      themeId: simulateSettledWorldThemeId({ slug: opts.slug, urlHubTheme }),
    };
  }

  const defaultThemeId = simulateSettledWorldThemeId({ slug: opts.slug });
  const publicMap: Record<string, string> = {};
  let publicSensitive = false;
  let storedSensitive = false;

  for (const baseId of Object.keys(THEMES)) {
    const publicSettled = simulateSettledWorldThemeId({
      slug: opts.slug,
      publicThemeId: baseId,
    });
    if (publicSettled !== defaultThemeId) {
      publicSensitive = true;
      publicMap[baseId] = publicSettled;
    }
    const storedSettled = simulateSettledWorldThemeId({
      slug: opts.slug,
      storedThemeId: baseId,
    });
    if (storedSettled !== defaultThemeId) {
      storedSensitive = true;
    }
  }

  if (!publicSensitive && !storedSensitive) {
    return { mode: "force", themeId: defaultThemeId };
  }
  if (!storedSensitive) {
    return {
      mode: "fallback",
      themeId: defaultThemeId,
      allowStored: false,
      publicMap,
    };
  }
  return {
    mode: "fallback",
    themeId: defaultThemeId,
    allowStored: true,
  };
}
