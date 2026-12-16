import {
  extractGuardedProseClauses,
  type SilhouetteCategory,
  type SilhouetteGenre,
} from "schema";
import { projectPersonVisualCues } from "./person-visual-cues";
import type { TypedVisualCues } from "./visual-cues";

export interface EntityVisualClassificationInput {
  silhouette?: string;
  type?: string;
  title?: string;
  labels?: readonly string[];
  kind?: string;
  content?: string;
  lore?: string;
}

export interface EntityVisualClassificationOptions {
  worldTheme?: string;
}

export interface EntityVisualClassification {
  category: SilhouetteCategory | undefined;
  worldStyle: SilhouetteGenre;
  titleTokens: ReadonlySet<string>;
  labelTokens: ReadonlySet<string>;
  kindTokens: ReadonlySet<string>;
  proseTokens: ReadonlySet<string>;
  typedCues: TypedVisualCues | undefined;
}

const CATEGORY_MATCHERS: readonly [SilhouetteCategory, readonly string[]][] = [
  ["creature", ["creature", "monster", "beast"]],
  ["location", ["location", "place", "settlement", "dungeon"]],
  ["item", ["item", "relic", "artifact", "weapon"]],
  ["faction", ["faction", "guild", "organization", "corp"]],
  ["character", ["character", "person", "npc"]],
  ["event", ["event", "festival", "ritual", "war", "quest", "encounter"]],
  ["note", ["note", "document"]],
];

const WORLD_STYLE_MATCHERS: readonly [SilhouetteGenre, readonly string[]][] = [
  ["cyberpunk", ["cyberpunk", "neon", "tech"]],
  ["scifi", ["scifi", "space", "solar"]],
  [
    "gothic",
    ["gothic", "horror", "victorian", "blood & noir", "archival dossier"],
  ],
  [
    "modern",
    [
      "modern",
      "vampire",
      "urban-noir",
      "urban noir",
      "crimson velvet",
      "nocturne dossier",
    ],
  ],
  ["western", ["western", "frontier", "dust"]],
  ["cosmic-horror", ["cosmic", "cthulhu", "eldritch"]],
];

/** Normalises input strings into lowercase tokens (>2 chars) for matching. */
function tokenizeVisualText(text?: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function matchBySubstring<T>(
  input: string,
  table: readonly [T, readonly string[]][],
): T | undefined {
  for (const [value, keywords] of table) {
    if (keywords.some((keyword) => input.includes(keyword))) {
      return value;
    }
  }
  return undefined;
}

/**
 * Classifies a Vault entity using structured fields and guarded prose extraction
 * shared with the adventure-artwork pipeline.
 */
export function classifyEntityForVisuals(
  entity: EntityVisualClassificationInput,
  options?: EntityVisualClassificationOptions,
): EntityVisualClassification {
  const category = matchBySubstring(
    (entity.type || "note").toLowerCase(),
    CATEGORY_MATCHERS,
  );
  const worldStyle =
    matchBySubstring(
      (options?.worldTheme || "").toLowerCase(),
      WORLD_STYLE_MATCHERS,
    ) ?? "fantasy";

  const titleTokens = new Set(tokenizeVisualText(entity.title));
  const labelTokens = new Set(
    (entity.labels ?? []).flatMap((label) => tokenizeVisualText(label)),
  );
  const kindTokens = new Set(tokenizeVisualText(entity.kind));

  const guardedClauses = [
    ...extractGuardedProseClauses((entity.content ?? "").slice(0, 1000)),
    ...extractGuardedProseClauses((entity.lore ?? "").slice(0, 500)),
  ];
  const proseTokens = new Set(
    guardedClauses.flatMap((clause) => tokenizeVisualText(clause)),
  );

  const typedCues =
    category === "character" || category === undefined
      ? projectPersonVisualCues({
          labels: entity.labels,
          names: [entity.title],
          facts: guardedClauses,
        })
      : undefined;

  return {
    category,
    worldStyle,
    titleTokens,
    labelTokens,
    kindTokens,
    proseTokens,
    typedCues,
  };
}
