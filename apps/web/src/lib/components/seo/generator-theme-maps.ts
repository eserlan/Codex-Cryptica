import { factionConfig } from "generator-engine/public-faction";
// Pure lookup tables and functions for reconciling a hub genre/theme (from
// the URL or localStorage) with the per-generator theme/genre state used
// across the SEO generator pages.

export const GENERATOR_SLUGS_WITH_THEME = new Set([
  "alien-race",
  "npc",
  "settlement",
  "magic-item",
  "minor-magic-item",
  "artifact-generator",
  "faction",
  "faction-roster",
  "quest",
  "rumour",
  "puzzle",
  "council-vote",
  "secret-society",
  "item",
  "tavern",
  "social-hub",
  "kingdom",
  "nation",
  "vampire-clan",
  "nomad-clan",
  "dark-fantasy-faction",
  "names",
  "fantasy-names",
  "dnd-npc",
  "pantheon-generator",
  "god-generator",
  "ship-generator",
  "language-generator",
  "news-sheet-generator",
  "world",
  "star-system",
  "constellation",
  "dungeon-generator",
  "adventure-generator",
  "adventure-idea-generator",
  "plot-twist-generator",
  "bbeg-generator",
  "creature",
  "encounter",
  "heist",
  "holiday",
  "personality",
  "tome",
  "point-crawl",
  "business",
  "one-shot-adventure-generator",
  "mystery-investigation",
  "magic-system",
]);

export function shouldSyncGeneratorTheme(s: string) {
  return GENERATOR_SLUGS_WITH_THEME.has(s);
}

export const HUB_THEME_TO_GENERATOR_GENRE: Record<string, string> = {
  fantasy: "Fantasy",
  pirate: "Pirate",
  cyberpunk: "Cyberpunk",
  "sci-fi": "Sci-Fi",
  "post-apocalyptic": "Post-Apocalyptic",
  modern: "Modern",
  "gothic-horror": "Horror",
  vampire: "Vampire",
  "cosmic-horror": "Cosmic Horror",
  western: "Western",
  steampunk: "Steampunk",
  lancer: "Lancer",
  "space-opera-resistance": "Space Opera Resistance",
  "optimistic-exploration-sci-fi": "Optimistic Exploration Sci-Fi",
  "space-western": "Space Western",
  superhero: "Superhero",
};

// Genres not supported by the settlement generator are mapped to the nearest equivalent.
export const SETTLEMENT_GENRE_FOR_HUB: Record<string, string> = {
  Lancer: "Sci-Fi",
  Superhero: "Modern",
};

export function resolveHubGeneratorGenre(theme: string | null): string | null {
  if (!theme) return null;
  return HUB_THEME_TO_GENERATOR_GENRE[theme] ?? null;
}

export const HUB_LABELS: Record<string, string> = {
  fantasy: "Fantasy Hub",
  pirate: "Pirate Hub",
  cyberpunk: "Cyberpunk Hub",
  "sci-fi": "Sci-Fi Hub",
  "post-apocalyptic": "Post-Apocalyptic Hub",
  modern: "Modern Hub",
  "gothic-horror": "Gothic Horror Hub",
  vampire: "Vampire Hub",
  "cosmic-horror": "Cosmic Horror Hub",
  western: "Western Hub",
  steampunk: "Steampunk Hub",
  lancer: "Lancer Hub",
  "space-opera-resistance": "Space Opera Resistance Hub",
  "optimistic-exploration-sci-fi": "Optimistic Exploration Sci-Fi Hub",
  "space-western": "Space Western Hub",
  superhero: "Superhero Hub",
};

export const SOCIAL_HUB_GENRE_TO_THEME: Record<string, string> = {
  Fantasy: "Classic Fantasy",
  "Dark Fantasy": "Gothic Horror",
  Pirate: "Pirate",
  Cyberpunk: "Cyberpunk / Corporate",
  "Sci-Fi": "Sci-Fi / Space Opera",
  Modern: "Modern Conspiracy",
  Horror: "Gothic Horror",
  Vampire: "Vampire / Urban Noir",
  "Cosmic Horror": "Cosmic Horror",
  "Post-Apocalyptic": "Post-Apocalyptic",
  Western: "Western / Frontier",
  Steampunk: "Steampunk",
  Lancer: "Lancer",
  "Space Opera Resistance": "Space Opera Resistance",
  "Optimistic Exploration Sci-Fi": "Optimistic Exploration Sci-Fi",
  "Space Western": "Space Western",
  Superhero: "Superhero / Comic Book",
  "Superhero / Comic Book": "Superhero / Comic Book",
};

// Maps hub URL slugs to stored theme IDs (hub slugs differ from theme ids
// in several cases, e.g. "sci-fi" → "scifi", "gothic-horror" → "horror").
export const HUB_SLUG_TO_THEME_ID: Record<string, string> = {
  fantasy: "fantasy",
  pirate: "pirate",
  cyberpunk: "cyberpunk",
  "sci-fi": "scifi",
  "post-apocalyptic": "apocalyptic",
  modern: "modern",
  "gothic-horror": "horror",
  vampire: "vampire",
  "cosmic-horror": "cosmic_horror",
  western: "western",
  steampunk: "steampunk",
  lancer: "lancer",
  "space-opera-resistance": "space-opera-resistance",
  "optimistic-exploration-sci-fi": "startrek",
  "space-western": "space-western",
  superhero: "superhero",
};

export const SLUGS_USING_STORED_THEME = new Set([
  "alien-race",
  "npc",
  "faction",
  "faction-roster",
  "quest",
  "rumour",
  "puzzle",
  "council-vote",
  "secret-society",
  "settlement",
  "magic-item",
  "minor-magic-item",
  "artifact-generator",
  "item",
  "names",
  "dungeon-generator",
  "adventure-generator",
  "adventure-idea-generator",
  "plot-twist-generator",
  "mystery-investigation",
  "bbeg-generator",
  "creature",
  "encounter",
  "heist",
  "holiday",
  "constellation",
  "personality",
  "tome",
  "point-crawl",
  "business",
  "magic-system",
]);

// Maps a resolved hub genre to the nearest ship-generator genre (the ship
// generator's genre list doesn't line up 1:1 with the hub genre labels).
export function mapHubGenreToShipGenre(hubGenre: string): string {
  if (hubGenre === "Pirate") return "Pirate / Age of Sail";
  if (hubGenre === "Cyberpunk") return "Cyberpunk";
  if (hubGenre === "Post-Apocalyptic") return "Post-Apocalyptic";
  if (hubGenre === "Lancer") return "Lancer";
  if (hubGenre === "Space Opera Resistance") return "Space Opera Resistance";
  if (hubGenre === "Optimistic Exploration Sci-Fi")
    return "Optimistic Exploration Sci-Fi";
  if (hubGenre === "Space Western") return "Space Western";
  if (hubGenre === "Space Opera") return "Space Opera";
  if (hubGenre === "Fantasy") return "Fantasy";
  if (hubGenre === "Dark Fantasy") return "Dark Fantasy";
  if (hubGenre === "Steampunk") return "Steampunk";
  if (hubGenre === "Western") return "Western (River & Rail)";
  if (hubGenre === "Horror" || hubGenre === "Vampire") return "Dark Fantasy";
  if (hubGenre === "Cosmic Horror") return "Sci-Fi";
  return "Sci-Fi";
}

// Maps the ship generator's more specific genre labels to the shared theme
// labels used by SEOGeneratorLayout and the visual theme store.
export function mapShipGenreToTheme(genre: string): string | null {
  const themeByGenre: Record<string, string> = {
    "Sci-Fi": "Sci-Fi / Space Opera",
    "Space Opera": "Sci-Fi / Space Opera",
    Cyberpunk: "Cyberpunk / Corporate",
    "Optimistic Exploration Sci-Fi": "Optimistic Exploration Sci-Fi",
    "Space Opera Resistance": "Space Opera Resistance",
    "Space Western": "Space Western",
    Lancer: "Lancer",
    "Post-Apocalyptic": "Post-Apocalyptic",
    Fantasy: "Classic Fantasy",
    "Pirate / Age of Sail": "Pirate",
    Steampunk: "Steampunk",
    "Dark Fantasy": "Gothic Horror",
    "Western (River & Rail)": "Western / Frontier",
  };

  return themeByGenre[genre] ?? null;
}

export function mapWorldGenreToTheme(genre: string): string {
  if (genre === "Space Opera") return "Star Wars";
  if (genre === "Cyberpunk") return "Cyberpunk / Corporate";
  if (genre === "Hopeful Sci-Fi") return "Optimistic Exploration Sci-Fi";
  if (genre === "Space Western") return "Space Western";
  if (genre === "Lancer") return "Lancer";
  return "Sci-Fi / Space Opera";
}

export function mapStarSystemGenreToTheme(genre: string): string {
  if (genre === "Space Opera") return "Star Wars";
  if (genre === "Cyberpunk") return "Cyberpunk / Corporate";
  if (genre === "Post-Apocalyptic") return "Post-Apocalyptic";
  if (genre === "Space Western") return "Space Western";
  return "Sci-Fi / Space Opera";
}

export function mapAlienRaceGenreToTheme(genre: string): string {
  if (genre === "Cyberpunk") return "Cyberpunk / Corporate";
  if (genre === "Cosmic Horror") return "Cosmic Horror";
  if (genre === "Post-Apocalyptic") return "Post-Apocalyptic";
  // Hard Sci-Fi and Space Opera both skin as the general sci-fi theme.
  return "Sci-Fi / Space Opera";
}

/** Genres the one-shot page used before it shared the canonical theme list. */
const LEGACY_ONE_SHOT_GENRES: Record<string, string> = {
  "Dark Fantasy": "Gothic Horror",
  "Vampire / Gothic Noir": "Gothic Horror",
  Horror: "Cosmic Horror",
  Cyberpunk: "Cyberpunk / Corporate",
  "Modern Mystery": "Modern Conspiracy",
};

/**
 * The visual theme for a one-shot genre. One-shot genres are the canonical
 * themes, so they are their own skin; a custom genre keeps the current one.
 */
export function mapOneShotGenreToTheme(genre: string): string | null {
  if (factionConfig.themes.includes(genre)) return genre;
  return LEGACY_ONE_SHOT_GENRES[genre] ?? null;
}
