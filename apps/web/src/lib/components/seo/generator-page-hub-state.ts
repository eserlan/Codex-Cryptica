// Hub-derived initial theme and mount-state helpers for GeneratorPageContent.
// Extracted to keep GeneratorPageContent focused on view wiring while hub
// reconciliation (theme / genre seeding) remains unit-testable.

import { alienRaceConfig } from "generator-engine/public-alien-race-constants";
import { settlementConfig } from "generator-engine/public-settlement-constants";
import { shipConfig } from "generator-engine/public-ship-constants";
import { socialHubConfig } from "generator-engine/public-social-hub-config";
import { themeIdToLabel } from "generator-engine/theme-id-labels";
import { UIPersistence, UI_STORAGE_KEYS } from "#lib/stores/ui/persistence.js";
import {
  HUB_SLUG_TO_THEME_ID,
  SETTLEMENT_GENRE_FOR_HUB,
  SLUGS_USING_STORED_THEME,
  SOCIAL_HUB_GENRE_TO_THEME,
  mapHubGenreToShipGenre,
  mapStarSystemGenreToTheme,
  mapAlienRaceGenreToTheme,
  mapWorldGenreToTheme,
  resolveHubGeneratorGenre,
} from "./generator-theme-maps";
import { worldGenreForHub } from "./generator-page-world-handoff";

export const NATION_GENRES: readonly string[] = [
  "Fantasy",
  "Dark Fantasy",
  "Pirate",
  "Cyberpunk",
  "Sci-Fi",
  "Modern",
  "Horror",
  "Vampire",
  "Cosmic Horror",
  "Post-Apocalyptic",
  "Western",
  "Steampunk",
  "Lancer",
  "Space Opera Resistance",
  "Optimistic Exploration Sci-Fi",
  "Space Western",
  "Superhero / Comic Book",
];

export const LANGUAGE_GENRES: readonly string[] = [
  "Classic Fantasy",
  "Cyberpunk / Corporate",
  "Gothic Horror",
  "Vampire / Urban Noir",
  "Cosmic Horror",
  "Sci-Fi / Space Opera",
  "Modern Conspiracy",
  "Post-Apocalyptic",
  "Pirate",
];

export const STAR_SYSTEM_GENRES: readonly string[] = [
  "Hard Sci-Fi",
  "Space Opera",
  "Cyberpunk",
  "Post-Apocalyptic",
  "Space Western",
];

export const NEWS_SHEET_DEFAULT_PUBLICATION_TYPES_BY_GENRE: Readonly<
  Record<string, string>
> = {
  Fantasy: "Town crier broadsheet",
  "Dark Fantasy": "Plague-ward notice sheet",
  Pirate: "Port-town broadside",
  Cyberpunk: "Street screamsheet",
  "Sci-Fi": "Station newsfeed",
  Modern: "Local tabloid",
  Horror: "Small-town weekly",
  Vampire: "Encrypted Elysium courier",
  "Cosmic Horror": "Restricted field report",
  "Post-Apocalyptic": "Bunker bulletin",
  Western: "Frontier weekly",
  Steampunk: "Penny broadsheet",
  Lancer: "Union administrative bulletin",
  "Space Opera Resistance": "Imperial propaganda wire",
  "Optimistic Exploration Sci-Fi": "Station promenade daily",
};

export const NEWS_SHEET_GENRES: readonly string[] = Object.keys(
  NEWS_SHEET_DEFAULT_PUBLICATION_TYPES_BY_GENRE,
);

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
    if (hubGenre && NATION_GENRES.includes(hubGenre)) {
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
    if (hubGenre && STAR_SYSTEM_GENRES.includes(hubGenre)) {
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
    if (
      hubGenre &&
      Object.hasOwn(NEWS_SHEET_DEFAULT_PUBLICATION_TYPES_BY_GENRE, hubGenre)
    ) {
      const publicationType =
        NEWS_SHEET_DEFAULT_PUBLICATION_TYPES_BY_GENRE[hubGenre] ??
        NEWS_SHEET_DEFAULT_PUBLICATION_TYPES_BY_GENRE["Fantasy"];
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
      if (LANGUAGE_GENRES.includes(mapped)) {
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
