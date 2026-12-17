export interface GeneratorShareThemeGroup {
  readonly label: string;
  readonly aliases: readonly string[];
}

/**
 * Canonical theme equivalence groups across hub slugs (`sci-fi`), world theme
 * IDs (`scifi`, `cosmic_horror`), light/dark variants, and display labels
 * (`Classic Fantasy`). Used by public/admin share filtering and gallery cards.
 */
export const GENERATOR_SHARE_THEME_GROUPS: readonly GeneratorShareThemeGroup[] =
  [
    {
      label: "Classic Fantasy",
      aliases: ["fantasy", "fantasy_light", "fantasy_dark", "classic fantasy"],
    },
    {
      label: "Pirate",
      aliases: [
        "pirate",
        "pirate_light",
        "pirate_dark",
        "pirate / age of sail",
      ],
    },
    {
      label: "Cyberpunk / Corporate",
      aliases: [
        "cyberpunk",
        "cyberpunk_light",
        "cyberpunk_dark",
        "cyberpunk / corporate",
      ],
    },
    {
      label: "Sci-Fi / Space Opera",
      aliases: [
        "sci-fi",
        "scifi",
        "scifi_light",
        "scifi_dark",
        "sci-fi / space opera",
        "space opera",
      ],
    },
    {
      label: "Post-Apocalyptic",
      aliases: [
        "post-apocalyptic",
        "apocalyptic",
        "apocalyptic_light",
        "apocalyptic_dark",
        "fallout",
        "fallout_light",
        "fallout_dark",
      ],
    },
    {
      label: "Modern Conspiracy",
      aliases: [
        "modern",
        "modern_light",
        "modern_dark",
        "modern conspiracy",
        "modern mystery",
      ],
    },
    {
      label: "Gothic Horror",
      aliases: [
        "gothic-horror",
        "horror",
        "horror_light",
        "horror_dark",
        "gothic horror",
        "vampire / gothic noir",
        "vampire-gothic-noir",
        "gothic noir",
        "gothic-noir",
        "dark fantasy",
      ],
    },
    {
      label: "Vampire / Urban Noir",
      aliases: [
        "vampire",
        "vampire_light",
        "vampire_dark",
        "vampire / urban noir",
        "vampire-urban-noir",
        "urban noir",
        "urban-noir",
      ],
    },
    {
      label: "Cosmic Horror",
      aliases: [
        "cosmic-horror",
        "cosmic_horror",
        "cosmic_horror_light",
        "cosmic_horror_dark",
        "cosmic horror",
      ],
    },
    {
      label: "Western / Frontier",
      aliases: [
        "western",
        "western_light",
        "western_dark",
        "western / frontier",
        "western (river & rail)",
      ],
    },
    {
      label: "Steampunk",
      aliases: ["steampunk", "steampunk_light", "steampunk_dark"],
    },
    {
      label: "Lancer",
      aliases: ["lancer", "lancer_light", "lancer_dark"],
    },
    {
      label: "Space Opera Resistance",
      aliases: [
        "space-opera-resistance",
        "space-opera-resistance_light",
        "space-opera-resistance_dark",
        "space opera resistance",
        "starwars",
        "starwars_light",
        "starwars_dark",
        "star wars",
      ],
    },
    {
      label: "Optimistic Exploration Sci-Fi",
      aliases: [
        "optimistic-exploration-sci-fi",
        "optimistic-exploration-sci-fi_light",
        "optimistic-exploration-sci-fi_dark",
        "optimistic exploration sci-fi",
        "startrek",
        "startrek_light",
        "startrek_dark",
        "hopeful sci-fi",
      ],
    },
    {
      label: "Space Western",
      aliases: [
        "space-western",
        "space-western_light",
        "space-western_dark",
        "space western",
      ],
    },
    {
      label: "Superhero / Comic Book",
      aliases: [
        "superhero",
        "superhero_light",
        "superhero_dark",
        "superhero / comic book",
      ],
    },
  ];

const THEME_GROUP_BY_ALIAS: ReadonlyMap<string, GeneratorShareThemeGroup> =
  (() => {
    const map = new Map<string, GeneratorShareThemeGroup>();
    for (const group of GENERATOR_SHARE_THEME_GROUPS) {
      map.set(group.label.toLowerCase(), group);
      for (const alias of group.aliases) {
        map.set(alias.toLowerCase(), group);
      }
    }
    return map;
  })();

/**
 * Expands a canonical theme ID, hub slug, or display label into all lowercase
 * aliases that may be stored in `generator_shares.theme`.
 */
export function expandGeneratorShareThemeFilter(rawTheme: string): string[] {
  const normalized = rawTheme.trim().toLowerCase();
  if (!normalized) return [];
  const group = THEME_GROUP_BY_ALIAS.get(normalized);
  if (!group) return [normalized];
  return [
    ...new Set([
      group.label.toLowerCase(),
      ...group.aliases.map((a) => a.toLowerCase()),
    ]),
  ];
}

/** Formats a stored theme ID or label as its human-readable display label. */
export function formatGeneratorShareThemeLabel(
  rawTheme: string | null | undefined,
): string | null {
  if (!rawTheme) return null;
  const trimmed = rawTheme.trim();
  if (!trimmed) return null;
  return THEME_GROUP_BY_ALIAS.get(trimmed.toLowerCase())?.label ?? trimmed;
}
