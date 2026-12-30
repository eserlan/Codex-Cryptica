/**
 * Maps visual theme labels to quest generator genre labels.
 * Kept dependency-free so SEO theme-sync helpers don't pull public-quest.ts.
 */
export const themeToQuestGenre: Record<string, string> = {
  "Classic Fantasy": "Classic Fantasy",
  Pirate: "Pirate",
  "Cyberpunk / Corporate": "Cyberpunk",
  "Gothic Horror": "Dark Fantasy",
  "Vampire / Urban Noir": "Urban Noir",
  "Vampire / Gothic Noir": "Dark Fantasy",
  vampire: "Urban Noir",
  "Cosmic Horror": "Cosmic Horror",
  "Sci-Fi / Space Opera": "Sci-Fi",
  "Modern Conspiracy": "Political Intrigue",
  "Post-Apocalyptic": "Post-Apocalyptic",
  "Western / Frontier": "Western",
  Steampunk: "Steampunk",
  Lancer: "Lancer",
  "Space Opera Resistance": "Space Fantasy",
  "Optimistic Exploration Sci-Fi": "Optimistic Exploration Sci-Fi",
  "Space Western": "Space Western",
  "Superhero / Comic Book": "Superhero",
};
