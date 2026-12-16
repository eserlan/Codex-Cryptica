const themeIdToLabelBase: Record<string, string> = {
  fantasy: "Classic Fantasy",
  fantasy_dark: "Classic Fantasy",
  pirate: "Pirate",
  pirate_dark: "Pirate",
  cyberpunk: "Cyberpunk / Corporate",
  cyberpunk_light: "Cyberpunk / Corporate",
  horror: "Gothic Horror",
  horror_light: "Gothic Horror",
  vampire: "Vampire / Urban Noir",
  vampire_light: "Vampire / Urban Noir",
  cosmic_horror: "Cosmic Horror",
  cosmic_horror_light: "Cosmic Horror",
  scifi: "Sci-Fi / Space Opera",
  scifi_light: "Sci-Fi / Space Opera",
  modern: "Modern Conspiracy",
  modern_dark: "Modern Conspiracy",
  apocalyptic: "Post-Apocalyptic",
  apocalyptic_light: "Post-Apocalyptic",
  western: "Western / Frontier",
  western_dark: "Western / Frontier",
  steampunk: "Steampunk",
  steampunk_dark: "Steampunk",
  lancer: "Lancer",
  lancer_light: "Lancer",
  startrek: "Optimistic Exploration Sci-Fi",
  startrek_light: "Optimistic Exploration Sci-Fi",
  "optimistic-exploration-sci-fi": "Optimistic Exploration Sci-Fi",
  "optimistic-exploration-sci-fi_dark": "Optimistic Exploration Sci-Fi",
  "space-western": "Space Western",
  "space-western_light": "Space Western",
  superhero: "Superhero / Comic Book",
  superhero_dark: "Superhero / Comic Book",
  starwars: "Sci-Fi / Space Opera",
  starwars_light: "Sci-Fi / Space Opera",
  "space-opera-resistance": "Sci-Fi / Space Opera",
  "space-opera-resistance_dark": "Sci-Fi / Space Opera",
  fallout: "Post-Apocalyptic",
  fallout_light: "Post-Apocalyptic",
};

/** Resolve theme IDs with optional light/dark suffixes to their genre label. */
export const themeIdToLabel: Record<string, string> = Object.fromEntries(
  Object.entries(themeIdToLabelBase).flatMap(([id, label]) => {
    const base = id.replace(/_(light|dark)$/, "");
    return [base, `${base}_light`, `${base}_dark`].map((key) => [key, label]);
  }),
);

const HORROR_VAMPIRE_THEME_ALIASES: Readonly<Record<string, string>> = {
  "vampire / gothic noir": "Gothic Horror",
  "vampire-gothic-noir": "Gothic Horror",
  "gothic horror": "Gothic Horror",
  "gothic-horror": "Gothic Horror",
  "gothic noir": "Gothic Horror",
  "gothic-noir": "Gothic Horror",
  horror: "Gothic Horror",
  horror_light: "Gothic Horror",
  "blood & noir": "Gothic Horror",
  "archival dossier": "Gothic Horror",
  vampire: "Vampire / Urban Noir",
  vampire_light: "Vampire / Urban Noir",
  "vampire / urban noir": "Vampire / Urban Noir",
  "vampire-urban-noir": "Vampire / Urban Noir",
  "urban noir": "Vampire / Urban Noir",
  "urban-noir": "Vampire / Urban Noir",
  "crimson velvet": "Vampire / Urban Noir",
  "nocturne dossier": "Vampire / Urban Noir",
};

/**
 * Resolves split Gothic Horror / Vampire theme IDs, slugs, display names, and
 * legacy `"Vampire / Gothic Noir"` inputs to `"Gothic Horror"` or `"Vampire / Urban Noir"`.
 */
export function resolveHorrorVampireThemeAlias(raw: string): string {
  const trimmed = raw.trim();
  const key = trimmed.toLowerCase();
  return Object.hasOwn(HORROR_VAMPIRE_THEME_ALIASES, key)
    ? HORROR_VAMPIRE_THEME_ALIASES[key]
    : trimmed;
}
