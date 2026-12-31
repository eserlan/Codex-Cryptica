import type { CampaignSaveContext } from "./campaign-generator-save.js";

export const CONTEXTUAL_THEME_STYLE = [
  "--color-chrome-bg: var(--color-theme-bg)",
  "--color-chrome-surface: var(--color-theme-surface)",
  "--color-chrome-border: var(--color-theme-border)",
  "--color-chrome-text: var(--color-theme-text)",
  "--color-chrome-muted: var(--color-theme-muted)",
  "--color-chrome-accent: var(--color-theme-primary)",
  "--color-chrome-on-accent: var(--color-theme-on-primary)",
].join("; ");

const BUSINESS_SOURCE_TYPES = new Set(["location", "character", "faction"]);
const SPOILER_SHIELDED_GENERATORS = new Set([
  "adventure",
  "point-crawl",
  "one-shot",
]);

/** Return true when a generated plot should open behind the spoiler shield. */
export function shouldShieldGeneratorSpoilers(
  id: string | null | undefined,
  soloActive: boolean,
  adventureRoute: boolean,
): boolean {
  return (
    (soloActive || adventureRoute) && SPOILER_SHIELDED_GENERATORS.has(id ?? "")
  );
}

/** Map vault entity titles (lowercased) to ids for business matching. */
export function toBusinessExistingTitles(
  entities: Record<string, { title: string }>,
): Map<string, string> {
  return new Map(
    Object.entries(entities).map(
      ([id, e]) => [e.title.trim().toLowerCase(), id] as const,
    ),
  );
}

/** Narrow a contextual vault source entity to the types accepted by business saves. */
export function toBusinessSource(source?: {
  entityId: string;
  entityType: string;
}): CampaignSaveContext["businessSource"] {
  return source && BUSINESS_SOURCE_TYPES.has(source.entityType)
    ? (source as NonNullable<CampaignSaveContext["businessSource"]>)
    : undefined;
}
