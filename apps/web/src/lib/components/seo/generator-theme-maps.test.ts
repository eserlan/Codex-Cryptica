import { factionConfig } from "generator-engine";
import { oneShotConfig } from "#lib/services/seo/generator-config.js";
import { describe, expect, it } from "vitest";
import {
  mapHubGenreToShipGenre,
  mapShipGenreToTheme,
  mapStarSystemGenreToTheme,
  mapAlienRaceGenreToTheme,
  mapWorldGenreToTheme,
  mapOneShotGenreToTheme,
  resolveHubGeneratorGenre,
  shouldSyncGeneratorTheme,
  SOCIAL_HUB_GENRE_TO_THEME,
} from "./generator-theme-maps";

describe("resolveHubGeneratorGenre", () => {
  it("maps a known hub theme to its generator genre", () => {
    expect(resolveHubGeneratorGenre("cyberpunk")).toBe("Cyberpunk");
    expect(resolveHubGeneratorGenre("gothic-horror")).toBe("Horror");
    expect(resolveHubGeneratorGenre("vampire")).toBe("Vampire");
    expect(resolveHubGeneratorGenre("cosmic-horror")).toBe("Cosmic Horror");
    expect(resolveHubGeneratorGenre("space-opera-resistance")).toBe(
      "Space Opera Resistance",
    );
    expect(resolveHubGeneratorGenre("space-western")).toBe("Space Western");
    expect(resolveHubGeneratorGenre("superhero")).toBe("Superhero");
  });

  it("returns null for an unknown or missing theme", () => {
    expect(resolveHubGeneratorGenre(null)).toBeNull();
    expect(resolveHubGeneratorGenre("not-a-real-theme")).toBeNull();
  });
});

describe("shouldSyncGeneratorTheme", () => {
  it("is true for slugs that participate in theme syncing", () => {
    expect(shouldSyncGeneratorTheme("faction")).toBe(true);
    expect(shouldSyncGeneratorTheme("ship-generator")).toBe(true);
    expect(shouldSyncGeneratorTheme("language-generator")).toBe(true);
    expect(shouldSyncGeneratorTheme("world")).toBe(true);
    expect(shouldSyncGeneratorTheme("council-vote")).toBe(true);
    expect(shouldSyncGeneratorTheme("secret-society")).toBe(true);
    expect(shouldSyncGeneratorTheme("plot-twist-generator")).toBe(true);
    expect(shouldSyncGeneratorTheme("mystery-investigation")).toBe(true);
    expect(shouldSyncGeneratorTheme("magic-system")).toBe(true);
  });

  it("is false for an unrecognized slug", () => {
    expect(shouldSyncGeneratorTheme("not-a-real-slug")).toBe(false);
  });
});

describe("mapHubGenreToShipGenre", () => {
  it("passes through genres the ship generator supports directly", () => {
    expect(mapHubGenreToShipGenre("Cyberpunk")).toBe("Cyberpunk");
    expect(mapHubGenreToShipGenre("Fantasy")).toBe("Fantasy");
    expect(mapHubGenreToShipGenre("Pirate")).toBe("Pirate / Age of Sail");
  });

  it("remaps genres the ship generator names differently", () => {
    expect(mapHubGenreToShipGenre("Western")).toBe("Western (River & Rail)");
    expect(mapHubGenreToShipGenre("Horror")).toBe("Dark Fantasy");
    expect(mapHubGenreToShipGenre("Vampire")).toBe("Dark Fantasy");
  });

  it("falls back to Sci-Fi for an unrecognized genre", () => {
    expect(mapHubGenreToShipGenre("Not A Genre")).toBe("Sci-Fi");
  });
});

describe("mapShipGenreToTheme", () => {
  it("maps ship selector genres to layout theme labels", () => {
    expect(mapShipGenreToTheme("Pirate / Age of Sail")).toBe("Pirate");
    expect(mapShipGenreToTheme("Cyberpunk")).toBe("Cyberpunk / Corporate");
    expect(mapShipGenreToTheme("Fantasy")).toBe("Classic Fantasy");
  });

  it("leaves custom ship genres unchanged", () => {
    expect(mapShipGenreToTheme("Custom Private Vessel")).toBeNull();
  });
});

describe("mapWorldGenreToTheme", () => {
  it("uses the dedicated Star Wars skin for Space Opera", () => {
    expect(mapWorldGenreToTheme("Space Opera")).toBe("Star Wars");
  });

  it("preserves the existing World Generator genre skins", () => {
    expect(mapWorldGenreToTheme("Hard Sci-Fi")).toBe("Sci-Fi / Space Opera");
    expect(mapWorldGenreToTheme("Cyberpunk")).toBe("Cyberpunk / Corporate");
    expect(mapWorldGenreToTheme("Hopeful Sci-Fi")).toBe(
      "Optimistic Exploration Sci-Fi",
    );
    expect(mapWorldGenreToTheme("Lancer")).toBe("Lancer");
  });
});

describe("mapStarSystemGenreToTheme", () => {
  it("uses the dedicated Star Wars skin for Space Opera", () => {
    expect(mapStarSystemGenreToTheme("Space Opera")).toBe("Star Wars");
  });

  it("maps every star system genre to a real theme skin", () => {
    expect(mapStarSystemGenreToTheme("Hard Sci-Fi")).toBe(
      "Sci-Fi / Space Opera",
    );
    expect(mapStarSystemGenreToTheme("Cyberpunk")).toBe(
      "Cyberpunk / Corporate",
    );
    expect(mapStarSystemGenreToTheme("Post-Apocalyptic")).toBe(
      "Post-Apocalyptic",
    );
  });
});

describe("mapAlienRaceGenreToTheme", () => {
  it("maps every alien race genre to a real theme skin", () => {
    expect(mapAlienRaceGenreToTheme("Hard Sci-Fi")).toBe(
      "Sci-Fi / Space Opera",
    );
    expect(mapAlienRaceGenreToTheme("Space Opera")).toBe(
      "Sci-Fi / Space Opera",
    );
    expect(mapAlienRaceGenreToTheme("Cyberpunk")).toBe("Cyberpunk / Corporate");
    expect(mapAlienRaceGenreToTheme("Cosmic Horror")).toBe("Cosmic Horror");
    expect(mapAlienRaceGenreToTheme("Post-Apocalyptic")).toBe(
      "Post-Apocalyptic",
    );
  });

  it("falls back to the general sci-fi skin for a custom genre", () => {
    expect(mapAlienRaceGenreToTheme("Biopunk")).toBe("Sci-Fi / Space Opera");
  });
});

describe("SOCIAL_HUB_GENRE_TO_THEME", () => {
  it("maps Superhero, Horror, and Vampire social hub genres to split themes", () => {
    expect(SOCIAL_HUB_GENRE_TO_THEME["Superhero"]).toBe(
      "Superhero / Comic Book",
    );
    expect(SOCIAL_HUB_GENRE_TO_THEME["Horror"]).toBe("Gothic Horror");
    expect(SOCIAL_HUB_GENRE_TO_THEME["Vampire"]).toBe("Vampire / Urban Noir");
  });
});

describe("mapOneShotGenreToTheme", () => {
  it("maps every one-shot genre to a theme and leaves custom genres alone", () => {
    for (const genre of oneShotConfig.genres) {
      expect(mapOneShotGenreToTheme(genre)).toBe(genre);
    }
    for (const theme of factionConfig.themes) {
      expect(oneShotConfig.genres).toContain(theme);
    }
    expect(mapOneShotGenreToTheme("Dark Fantasy")).toBe("Gothic Horror");
    expect(mapOneShotGenreToTheme("Vampire / Gothic Noir")).toBe(
      "Gothic Horror",
    );
    expect(mapOneShotGenreToTheme("Horror")).toBe("Cosmic Horror");
    expect(mapOneShotGenreToTheme("Cyberpunk")).toBe("Cyberpunk / Corporate");
    expect(mapOneShotGenreToTheme("Modern Mystery")).toBe("Modern Conspiracy");
    expect(mapOneShotGenreToTheme("Homebrew")).toBeNull();
    expect(shouldSyncGeneratorTheme("one-shot-adventure-generator")).toBe(true);
  });
});
