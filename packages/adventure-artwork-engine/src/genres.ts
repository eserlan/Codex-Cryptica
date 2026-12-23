/** Genres the catalogue and demand telemetry can name. `neutral` is a style of its own. */
export const ARTWORK_GENRES = [
  "neutral",
  "fantasy",
  "contemporary",
  "urban-noir",
  "science-fiction",
  "horror",
  "pirate",
  "cyberpunk",
  "post-apocalyptic",
  "western",
  "steampunk",
  "superhero",
  "mecha",
  "space-western",
] as const;
export type ArtworkCatalogueGenre = (typeof ARTWORK_GENRES)[number];

/** Not a genre: no reviewed mapping (`unsupported`) or no theme (`unknown`). */
export type ArtworkGenreOrUnmapped =
  | ArtworkCatalogueGenre
  | "unsupported"
  | "unknown";

/**
 * Every world theme family (light/dark variants share a base id).
 * The type-level `satisfies` keeps this table and `ARTWORK_GENRES` in step.
 */
export const THEME_ARTWORK_GENRE = {
  workspace: "neutral",
  fantasy: "fantasy",
  scifi: "science-fiction",
  starwars: "science-fiction",
  startrek: "science-fiction",
  "space-opera-resistance": "science-fiction",
  "optimistic-exploration-sci-fi": "science-fiction",
  modern: "contemporary",
  horror: "horror",
  vampire: "urban-noir",
  cosmic_horror: "horror",
  pirate: "pirate",
  cyberpunk: "cyberpunk",
  apocalyptic: "post-apocalyptic",
  fallout: "post-apocalyptic",
  western: "western",
  steampunk: "steampunk",
  superhero: "superhero",
  lancer: "mecha",
  "space-western": "space-western",
} as const satisfies Record<string, ArtworkCatalogueGenre>;

export interface GenreFallback {
  /** Genre whose reviewed art may stand in. */
  readonly genre: ArtworkCatalogueGenre;
  /** Subject types the stand-in is reviewed for; omitted means every type. */
  readonly types?: readonly string[];
}

/** Reviewed stand-ins. They only fill gaps: an exact-genre asset always ranks first. */
export const GENRE_FALLBACKS: Readonly<
  Partial<Record<ArtworkCatalogueGenre, readonly GenreFallback[]>>
> = {
  neutral: [{ genre: "fantasy" }],
  "urban-noir": [{ genre: "contemporary" }, { genre: "horror" }],
  cyberpunk: [{ genre: "science-fiction", types: ["npc", "location"] }],
  mecha: [{ genre: "science-fiction", types: ["npc", "location"] }],
  "space-western": [{ genre: "science-fiction", types: ["npc", "location"] }],
};

/**
 * Assets checked by eye as an adventure cover for a genre with no wide
 * atmosphere image. The neutral images are all fantasy scenes, and most
 * science-fiction ones are in orbit, so a whole genre can't stand in.
 * Western has none that fits and still falls back to neutral.
 */
export const COVER_STAND_INS: Readonly<
  Partial<Record<ArtworkCatalogueGenre, readonly string[]>>
> = {
  "urban-noir": ["loc-contemporary-city-01", "loc-contemporary-industrial-01"],
  cyberpunk: ["loc-scifi-city-01", "loc-contemporary-industrial-01"],
  "post-apocalyptic": ["loc-contemporary-industrial-01"],
  steampunk: ["loc-contemporary-industrial-01"],
  superhero: ["atmo-contemporary-dusk-01", "loc-contemporary-city-01"],
  mecha: ["loc-scifi-desert-01", "atmo-scifi-ominous-01"],
  "space-western": ["loc-scifi-desert-01", "atmo-scifi-mysterious-01"],
  pirate: ["atmo-neutral-rain-01", "atmo-neutral-dusk-01"],
};

/**
 * Genres with no catalogue asset yet. A test requires every genre to have art or
 * to be listed here, and forbids listing a genre that already has art.
 */
export const AWAITING_ART_GENRES: readonly ArtworkCatalogueGenre[] = [
  "urban-noir",
  "pirate",
  "cyberpunk",
  "post-apocalyptic",
  "western",
  "steampunk",
  "superhero",
  "mecha",
  "space-western",
];

export function isArtworkGenre(value: unknown): value is ArtworkCatalogueGenre {
  return ARTWORK_GENRES.some((genre) => genre === value);
}

/** Artwork genre for a world theme id. Light/dark variants resolve to their base theme. */
export function artworkGenreForThemeId(
  themeId: string | null | undefined,
): ArtworkGenreOrUnmapped {
  if (!themeId) return "unknown";
  const id = themeId.replace(/_(light|dark)$/, "");
  return Object.hasOwn(THEME_ARTWORK_GENRE, id)
    ? THEME_ARTWORK_GENRE[id as keyof typeof THEME_ARTWORK_GENRE]
    : "unknown";
}

/** The fallback genre an asset satisfies for this request, or null. */
export function matchedFallbackGenre(
  requested: ArtworkGenreOrUnmapped,
  assetGenres: readonly string[],
  type: string,
): ArtworkCatalogueGenre | null {
  if (!isArtworkGenre(requested)) return null;
  return (
    (GENRE_FALLBACKS[requested] ?? []).find(
      (fallback) =>
        assetGenres.includes(fallback.genre) &&
        (!fallback.types || fallback.types.includes(type)),
    )?.genre ?? null
  );
}

/** True when `requested` may reuse an asset tagged only with another genre for this subject type. */
export function genreFallbackAllows(
  requested: ArtworkGenreOrUnmapped,
  assetGenres: readonly string[],
  type: string,
): boolean {
  return matchedFallbackGenre(requested, assetGenres, type) !== null;
}

/** Generator and theme display labels, lower-case. Lets non-id callers reach the same genre as a theme id. */
const GENRE_LABELS = {
  fantasy: "fantasy",
  "classic fantasy": "fantasy",
  "dark fantasy": "fantasy",
  "high fantasy": "fantasy",
  "urban fantasy": "fantasy",
  horror: "horror",
  "gothic horror": "horror",
  "blood & noir": "horror",
  "archival dossier": "horror",
  modern: "contemporary",
  contemporary: "contemporary",
  "sci-fi": "science-fiction",
  "science fiction": "science-fiction",
  "science-fiction": "science-fiction",
  cyberpunk: "cyberpunk",
  "cyberpunk / corporate": "cyberpunk",
  "sci-fi / space opera": "science-fiction",
  "space opera": "science-fiction",
  "space opera resistance": "science-fiction",
  "optimistic exploration sci-fi": "science-fiction",
  "cosmic horror": "horror",
  "vampire / gothic noir": "horror",
  vampire: "urban-noir",
  "vampire / urban noir": "urban-noir",
  "urban noir": "urban-noir",
  "urban-noir": "urban-noir",
  "crimson velvet": "urban-noir",
  "nocturne dossier": "urban-noir",
  "modern conspiracy": "contemporary",
  pirate: "pirate",
  "post-apocalyptic": "post-apocalyptic",
  western: "western",
  "western / frontier": "western",
  steampunk: "steampunk",
  superhero: "superhero",
  "superhero / comic book": "superhero",
  lancer: "mecha",
  mecha: "mecha",
  "space western": "space-western",
} as const satisfies Record<string, ArtworkCatalogueGenre>;

/** Genre for a generator genre label or theme display name, or null when unreviewed. */
export function artworkGenreForLabel(
  value: string,
): ArtworkCatalogueGenre | null {
  const key = value.trim().toLowerCase();
  return Object.hasOwn(GENRE_LABELS, key)
    ? GENRE_LABELS[key as keyof typeof GENRE_LABELS]
    : null;
}

/** A theme id first, then a display label; anything else is unmapped, not neutral. */
export function artworkGenreForTheme(
  theme: string | null | undefined,
): ArtworkGenreOrUnmapped {
  const byId = artworkGenreForThemeId(theme);
  if (byId !== "unknown" || !theme) return byId;
  return artworkGenreForLabel(theme) ?? "unsupported";
}
