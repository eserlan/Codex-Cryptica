// Hub-derived initial theme and mount-state helpers for GeneratorPageContent.
// Extracted to keep GeneratorPageContent focused on view wiring while hub
// reconciliation (theme / genre seeding) remains unit-testable.

import { THEMES } from "schema";
import {
  alienRaceConfig,
  factionConfig,
  languageConfig,
  nationConfig,
  newsSheetConfig,
  oneShotConfig,
  pantheonConfig,
  settlementConfig,
  shipConfig,
  socialHubConfig,
  starSystemConfig,
  themeIdToLabel,
  themeToQuestGenre,
} from "#lib/services/seo/generator-config.js";
import { UIPersistence, UI_STORAGE_KEYS } from "#lib/stores/ui/persistence.js";
import {
  HUB_SLUG_TO_THEME_ID,
  SETTLEMENT_GENRE_FOR_HUB,
  SLUGS_USING_STORED_THEME,
  SOCIAL_HUB_GENRE_TO_THEME,
  mapHubGenreToShipGenre,
  mapOneShotGenreToTheme,
  mapStarSystemGenreToTheme,
  mapAlienRaceGenreToTheme,
  mapWorldGenreToTheme,
  resolveHubGeneratorGenre,
} from "./generator-theme-maps";
import { syncGeneratorTheme } from "./generator-theme-sync";
import { resolveWorldThemeId } from "./generator-page-identity";
import { worldGenreForHub } from "./generator-page-world-handoff";

// ---------------------------------------------------------------------------
// Initial activeTheme resolution (mirrors the `_initStoredThemeId` /
// `_worldInitialTheme` / `activeTheme` block in GeneratorPageContent).
// ---------------------------------------------------------------------------

export function resolveInitialActiveTheme(opts: {
  urlHubTheme?: string | null;
  publicThemeId?: string | null;
  slug: string;
  persistence?: UIPersistence;
  browser?: boolean;
  fallbackTheme: string;
}): string {
  const urlHubTheme = opts.urlHubTheme ?? null;
  const persistence = opts.persistence ?? new UIPersistence();
  const browser = opts.browser ?? false;
  const effectiveStoredId =
    (urlHubTheme ? HUB_SLUG_TO_THEME_ID[urlHubTheme] : null) ??
    (opts.publicThemeId && themeIdToLabel[opts.publicThemeId]
      ? opts.publicThemeId
      : null) ??
    (browser && SLUGS_USING_STORED_THEME.has(opts.slug)
      ? persistence.read(UI_STORAGE_KEYS.ACTIVE_THEME, (v) => v, null)
      : null);

  const worldInitialTheme = urlHubTheme
    ? (SOCIAL_HUB_GENRE_TO_THEME[resolveHubGeneratorGenre(urlHubTheme) ?? ""] ??
      null)
    : null;

  const storedLabel =
    effectiveStoredId && themeIdToLabel[effectiveStoredId]
      ? themeIdToLabel[effectiveStoredId]
      : null;

  return worldInitialTheme || storedLabel || opts.fallbackTheme;
}

export function resolveSupportedHubGenre(
  hubGenre: string | null,
  supportedGenres: readonly string[],
  fallbackGenre: string,
): string {
  return hubGenre && supportedGenres.includes(hubGenre)
    ? hubGenre
    : fallbackGenre;
}

/** The one-shot genre is its own skin, so a hub theme must seed it. */
export function resolveOneShotGenre(
  slug: string,
  activeTheme: string,
  genres: readonly string[],
  currentGenre: string,
): string {
  return slug === "one-shot-adventure-generator" && genres.includes(activeTheme)
    ? activeTheme
    : currentGenre;
}

export function getEffectiveStoredThemeId(opts: {
  urlHubTheme?: string | null;
  slug: string;
  persistence?: UIPersistence;
  browser?: boolean;
}): string | null {
  const persistence = opts.persistence ?? new UIPersistence();
  const browser = opts.browser ?? false;
  return (
    (opts.urlHubTheme ? HUB_SLUG_TO_THEME_ID[opts.urlHubTheme] : null) ??
    (browser && SLUGS_USING_STORED_THEME.has(opts.slug)
      ? persistence.read(UI_STORAGE_KEYS.ACTIVE_THEME, (v) => v, null)
      : null)
  );
}

// ---------------------------------------------------------------------------
// Hub-mount patch — describes the state mutations `onMount` applies when the
// page is visited with a hub theme (e.g. /generators/fantasy/settlement).
// Returned as a plain patch so callers can apply via Object.assign / direct
// assignment and remain framework-agnostic.
// ---------------------------------------------------------------------------

export interface HubMountPatch {
  activeTheme?: string;
  settlement?: {
    genre?: string;
    size?: string;
    environment?: string;
    primaryFunction?: string;
    tone?: string;
    mainTension?: string;
  };
  nation?: { genre?: string };
  socialHub?: { genre?: string };
  ship?: { genre?: string; role?: string };
  world?: { genre?: string };
  starSystem?: { genre?: string };
  alienRace?: { genre?: string };
  newsSheet?: { genre?: string; publicationType?: string };
  language?: { genre?: string };
  // null when the slug/hub combination has no hub-derived seeding to apply
  // beyond the optional fallback stored-theme activeTheme.
  _fallbackStoredTheme?: string | null;
}

/** Shared settlement choices used on first render and during hub reconciliation. */
export function createSettlementFields(genre: string) {
  const sizes =
    settlementConfig.sizesByGenre[genre] ??
    settlementConfig.sizesByGenre["Fantasy"];
  return {
    genre: genre,
    size: sizes[2].name,
    environment: (
      settlementConfig.environmentsByGenre[genre] ??
      settlementConfig.environmentsByGenre["Fantasy"]
    )[0],
    primaryFunction: (
      settlementConfig.primaryFunctionsByGenre[genre] ??
      settlementConfig.primaryFunctionsByGenre["Fantasy"]
    )[0],
    tone: (
      settlementConfig.tonesByGenre[genre] ??
      settlementConfig.tonesByGenre["Fantasy"]
    )[0],
    mainTension: (
      settlementConfig.mainTensionsByGenre[genre] ??
      settlementConfig.mainTensionsByGenre["Fantasy"]
    )[0],
  };
}

export function getHubMountPatch(opts: {
  slug: string;
  hubTheme: string | null;
  urlHubTheme?: string | null;
  publicThemeId?: string | null;
  persistence?: UIPersistence;
  browser?: boolean;
  currentState?: {
    pantheonGenre?: string;
    newsSheetGenre?: string;
    starSystemGenre?: string;
    alienRaceGenre?: string;
  };
}): HubMountPatch | null {
  const { slug, hubTheme, urlHubTheme } = opts;
  const hubGenre = resolveHubGeneratorGenre(hubTheme);
  const rawHubGenre = hubGenre;

  // Fixed-theme slugs (no hubGenre dependency beyond early return).
  if (slug === "nation") {
    if (
      hubGenre &&
      (nationConfig.genres as readonly string[]).includes(hubGenre)
    ) {
      const activeTheme =
        SOCIAL_HUB_GENRE_TO_THEME[hubGenre] ?? "Classic Fantasy";
      return {
        nation: { genre: hubGenre },
        activeTheme,
      };
    }
    return {
      activeTheme:
        SOCIAL_HUB_GENRE_TO_THEME[hubGenre ?? ""] ?? "Classic Fantasy",
    };
  }
  if (slug === "social-hub") {
    if (
      hubGenre &&
      (socialHubConfig.genres as readonly string[]).includes(hubGenre)
    ) {
      const activeTheme =
        SOCIAL_HUB_GENRE_TO_THEME[hubGenre] ?? "Classic Fantasy";
      return { socialHub: { genre: hubGenre }, activeTheme };
    }
    return {
      activeTheme:
        SOCIAL_HUB_GENRE_TO_THEME[hubGenre ?? ""] ?? "Classic Fantasy",
    };
  }
  if (slug === "settlement") {
    if (hubGenre) {
      const settlementGenre = SETTLEMENT_GENRE_FOR_HUB[hubGenre] ?? hubGenre;
      const settlement = createSettlementFields(settlementGenre);
      const activeTheme =
        (rawHubGenre ? SOCIAL_HUB_GENRE_TO_THEME[rawHubGenre] : "") ||
        SOCIAL_HUB_GENRE_TO_THEME[settlementGenre] ||
        "Classic Fantasy";
      return { settlement, activeTheme };
    }
    // No hubGenre: still derive activeTheme from default settlement genre path.
    return { activeTheme: "Classic Fantasy" };
  }
  if (slug === "vampire-clan") {
    return { activeTheme: "Vampire / Urban Noir" };
  }
  if (slug === "nomad-clan") {
    return { activeTheme: "Cyberpunk / Corporate" };
  }
  if (slug === "dark-fantasy-faction") {
    return { activeTheme: "Classic Fantasy" };
  }
  if (slug === "pantheon-generator" || slug === "god-generator") {
    return {
      activeTheme: opts.currentState?.pantheonGenre ?? "Classic Fantasy",
    };
  }
  if (slug === "dnd-npc" || slug === "fantasy-names" || slug === "tavern") {
    return { activeTheme: "Classic Fantasy" };
  }
  if (slug === "ship-generator") {
    if (hubGenre) {
      const mapped = mapHubGenreToShipGenre(hubGenre);
      const role = (
        shipConfig.rolesByGenre[mapped] ?? shipConfig.rolesByGenre["Sci-Fi"]
      )[0];
      const activeTheme =
        (hubGenre ? SOCIAL_HUB_GENRE_TO_THEME[hubGenre] : "") ||
        "Sci-Fi / Space Opera";
      return { ship: { genre: mapped, role }, activeTheme };
    }
    return { activeTheme: "Sci-Fi / Space Opera" };
  }
  if (slug === "world") {
    const worldGenre = worldGenreForHub(hubGenre);
    const activeTheme = mapWorldGenreToTheme(worldGenre);
    return { world: { genre: worldGenre }, activeTheme };
  }
  if (slug === "star-system") {
    if (
      hubGenre &&
      (starSystemConfig.genres as readonly string[]).includes(hubGenre)
    ) {
      const activeTheme = mapStarSystemGenreToTheme(hubGenre);
      return { starSystem: { genre: hubGenre }, activeTheme };
    }
    const fallbackGenre = opts.currentState?.starSystemGenre ?? "Sci-Fi";
    return { activeTheme: mapStarSystemGenreToTheme(fallbackGenre) };
  }
  if (slug === "alien-race") {
    if (
      hubGenre &&
      (alienRaceConfig.genres as readonly string[]).includes(hubGenre)
    ) {
      const activeTheme = mapAlienRaceGenreToTheme(hubGenre);
      return { alienRace: { genre: hubGenre }, activeTheme };
    }
    const fallbackGenre = opts.currentState?.alienRaceGenre ?? "Sci-Fi";
    return { activeTheme: mapAlienRaceGenreToTheme(fallbackGenre) };
  }
  if (slug === "news-sheet-generator") {
    if (hubGenre && newsSheetConfig.genres.includes(hubGenre)) {
      const publicationType = (
        newsSheetConfig.publicationTypesByGenre[hubGenre] ??
        newsSheetConfig.publicationTypesByGenre["Fantasy"]
      )[0];
      const activeTheme =
        SOCIAL_HUB_GENRE_TO_THEME[hubGenre] ?? "Classic Fantasy";
      return {
        newsSheet: { genre: hubGenre, publicationType },
        activeTheme,
      };
    }
    const fallbackGenre = opts.currentState?.newsSheetGenre ?? "Fantasy";
    return {
      activeTheme:
        SOCIAL_HUB_GENRE_TO_THEME[fallbackGenre] ?? "Classic Fantasy",
    };
  }
  if (slug === "language-generator") {
    if (hubGenre) {
      const mapped = SOCIAL_HUB_GENRE_TO_THEME[hubGenre] ?? hubGenre;
      if ((languageConfig.genres as string[]).includes(mapped)) {
        return { language: { genre: mapped } };
      }
    }
    return null;
  }

  // Generic flat routes inherit the public session theme before considering
  // the older localStorage preference. The former must not modify the latter.
  if (!urlHubTheme) {
    if (opts.publicThemeId && themeIdToLabel[opts.publicThemeId]) {
      return { activeTheme: themeIdToLabel[opts.publicThemeId] };
    }
    const persistence = opts.persistence ?? new UIPersistence();
    const browser = opts.browser ?? false;
    if (browser) {
      const stored = persistence.read(
        UI_STORAGE_KEYS.ACTIVE_THEME,
        (v) => v,
        null,
      );
      if (stored && themeIdToLabel[stored]) {
        return { activeTheme: themeIdToLabel[stored] };
      }
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Pre-paint bootstrap config (mirrors GeneratorPageContent's init ->
// mountGeneratorPage -> syncGeneratorTheme settlement across all 52 slugs).
// ---------------------------------------------------------------------------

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
      nationConfig.genres,
      nationConfig.genres[0],
    ),
  };
  forms.socialHub = {
    genre: resolveSupportedHubGenre(
      initialHubGenre,
      socialHubConfig.genres,
      socialHubConfig.genres[0],
    ),
  };
  forms.language = { genre: languageConfig.genres[0] };
  forms.newsSheet = {
    genre:
      initialHubGenre && newsSheetConfig.genres.includes(initialHubGenre)
        ? initialHubGenre
        : newsSheetConfig.genres[0],
  };
  forms.world = { genre: worldGenreForHub(initialHubGenre) };
  forms.starSystem = { genre: starSystemConfig.genres[0] };
  forms.alienRace = { genre: alienRaceConfig.genres[0] };
  forms.pantheon = { genre: pantheonConfig.genres[0] };
  forms.oneShot = { genre: oneShotConfig.genres[0] };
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
  if (opts.slug === "language-generator" && opts.patch?.language) return null;
  if (opts.urlHubTheme || opts.publicThemeId || opts.patch?.activeTheme) {
    return null;
  }
  return opts.storedThemeId
    ? (themeIdToLabel[opts.storedThemeId] ?? null)
    : null;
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
    fallbackTheme: factionConfig.themes[0],
  });
  forms.oneShot.genre = resolveOneShotGenre(
    opts.slug,
    activeTheme,
    oneShotConfig.genres,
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
