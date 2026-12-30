import { FACTION_THEMES } from "generator-engine/public-faction-themes";
import {
  mapShipGenreToTheme,
  mapWorldGenreToTheme,
  mapStarSystemGenreToTheme,
  mapAlienRaceGenreToTheme,
} from "./generator-theme-maps";

export type SetActiveTheme = (theme: string) => void;

export function createKnownGenreThemeChangeHandler(
  setActiveTheme: SetActiveTheme,
  knownGenres: readonly string[],
): (genre: string) => void {
  return (genre) => {
    if (knownGenres.includes(genre)) {
      setActiveTheme(genre);
    }
  };
}

export function createMappedThemeChangeHandler(
  setActiveTheme: SetActiveTheme,
  mapTheme: (genre: string) => string | null | undefined,
): (genre: string) => void {
  return (genre) => {
    const theme = mapTheme(genre);
    if (theme) {
      setActiveTheme(theme);
    }
  };
}

/** Genre-change callbacks shared by the public page's form bindings. */
export function createPageGenreChangeHandlers(setActiveTheme: SetActiveTheme) {
  return {
    personality: createKnownGenreThemeChangeHandler(
      setActiveTheme,
      FACTION_THEMES,
    ),
    business: createKnownGenreThemeChangeHandler(
      setActiveTheme,
      FACTION_THEMES,
    ),
    magicSystem: createKnownGenreThemeChangeHandler(
      setActiveTheme,
      FACTION_THEMES,
    ),
    rumour: createKnownGenreThemeChangeHandler(setActiveTheme, FACTION_THEMES),
    puzzle: createKnownGenreThemeChangeHandler(setActiveTheme, FACTION_THEMES),
    ship: createMappedThemeChangeHandler(setActiveTheme, mapShipGenreToTheme),
    world: createMappedThemeChangeHandler(setActiveTheme, mapWorldGenreToTheme),
    starSystem: createMappedThemeChangeHandler(
      setActiveTheme,
      mapStarSystemGenreToTheme,
    ),
    alienRace: createMappedThemeChangeHandler(
      setActiveTheme,
      mapAlienRaceGenreToTheme,
    ),
    creature: createMappedThemeChangeHandler(setActiveTheme, (genre) => genre),
  };
}
