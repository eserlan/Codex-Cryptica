// Pure derivations of a generator page's analytics/theming identity from its
// props (`theme`, `canonicalPath`, `eyebrow`). Kept separate from
// SEOGeneratorLayout.svelte so these lookups can be unit tested without a
// component harness.
import { THEMES, type WorldThemeId } from "schema";
import { themeIdToLabel } from "generator-engine/theme-id-labels";

export const THEME_TO_WORLD_ID: Record<string, string> = {
  "Classic Fantasy": "fantasy",
  Pirate: "pirate",
  "Cyberpunk / Corporate": "cyberpunk",
  "Gothic Horror": "horror",
  "Vampire / Urban Noir": "vampire",
  "Vampire / Gothic Noir": "horror",
  "Cosmic Horror": "cosmic_horror",
  "Sci-Fi / Space Opera": "scifi",
  "Star Wars": "starwars",
  "Modern Conspiracy": "modern",
  "Post-Apocalyptic": "apocalyptic",
  "Western / Frontier": "western",
  Steampunk: "steampunk",
  Lancer: "lancer",
  "Optimistic Exploration Sci-Fi": "startrek",
  "Space Opera Resistance": "space-opera-resistance",
  "Space Western": "space-western",
  "Superhero / Comic Book": "superhero",
};

const SHARE_THEME_LOOKUP: ReadonlyMap<string, WorldThemeId> = (() => {
  const map = new Map<string, WorldThemeId>();
  for (const [id, template] of Object.entries(THEMES) as [
    WorldThemeId,
    (typeof THEMES)[WorldThemeId],
  ][]) {
    map.set(id.toLowerCase(), id);
    map.set(template.name.toLowerCase(), id);
  }
  for (const [id, label] of Object.entries(themeIdToLabel)) {
    const baseId = id.replace(/_(light|dark)$/, "");
    if (Object.prototype.hasOwnProperty.call(THEMES, baseId)) {
      map.set(label.toLowerCase(), baseId as WorldThemeId);
    }
  }
  for (const [label, id] of Object.entries(THEME_TO_WORLD_ID)) {
    if (Object.prototype.hasOwnProperty.call(THEMES, id)) {
      map.set(label.toLowerCase(), id as WorldThemeId);
    }
  }
  map.set("space opera resistance", "space-opera-resistance");
  return map;
})();

export function resolveWorldThemeId(theme: string): string {
  return THEME_TO_WORLD_ID[theme] || "workspace";
}

/**
 * Resolve a share snapshot's theme metadata (theme ID, light/dark variant ID,
 * or case-insensitive display label) to a canonical WorldThemeId, or null when
 * missing or unrecognized.
 */
export function resolveShareThemeId(
  theme: string | null | undefined,
): WorldThemeId | null {
  if (!theme) return null;
  const normalized = theme.trim().toLowerCase();
  if (!normalized) return null;
  const direct = SHARE_THEME_LOOKUP.get(normalized);
  if (direct) return direct;
  const withoutVariant = normalized.replace(/_(light|dark)$/, "");
  return SHARE_THEME_LOOKUP.get(withoutVariant) ?? null;
}

/**
 * Share snapshots historically stored the display label, while the theme
 * registry uses IDs. Accept both forms so old and new snapshots restore the
 * same generator theme without accepting arbitrary public metadata.
 */
export function resolveGeneratorShareTheme(
  theme: string | undefined,
): string | undefined {
  if (!theme) return undefined;
  return (
    themeIdToLabel[theme] ??
    (Object.values(themeIdToLabel).includes(theme) ? theme : undefined)
  );
}

// Stable per-page generator identifier for analytics (#1796) — derived from
// the page's own canonical path (or the eyebrow label as a fallback) so it's
// available immediately, before any generation happens, unlike
// generatedData.type which only exists after a successful generate() call.
export function resolveGeneratorType(
  canonicalPath: string | undefined,
  eyebrow: string,
): string {
  if (canonicalPath) {
    const segments = canonicalPath.split("/").filter(Boolean);
    const last = segments[segments.length - 1];
    if (last) return last;
  }
  const slug = eyebrow
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  return slug || "unknown";
}

export function resolveGeneratedNoun(eyebrow: string): string {
  const lower = eyebrow.toLowerCase();
  if (lower.includes("name")) return "fantasy names";
  if (lower.includes("rpg npc")) return "RPG NPCs";
  if (lower.includes("npc")) return "D&D NPCs";
  if (lower.includes("faction")) return "RPG factions";
  if (lower.includes("quest")) return "quest hooks";
  if (lower.includes("settlement")) return "settlements";
  if (lower.includes("item")) return "magic items";
  if (lower.includes("pantheon")) return "pantheons";
  if (lower.includes("deity") || lower.includes("god")) return "deities";
  return "RPG elements";
}

export function resolveGeneratedSingular(eyebrow: string): string {
  return eyebrow.replace(/\s*Generator\s*/i, "").trim() || "Draft";
}
