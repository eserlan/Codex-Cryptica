import type { SilhouetteCategory, SilhouetteGenre } from "schema";
import { isNonPresentCharacterFact } from "./creature-projection";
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

const NEGATED_OR_HYPOTHETICAL_CLAUSE =
  /\b(?:not|never|without|no|neither|nor|might|could|would|rumou?rs?|rumou?red|supposedly|allegedly|in disguise|pretends? to be|used to be)\b/i;

const THIRD_PARTY_SUBJECT_PREFIX =
  /^(?:his|her|their|its|the|a|an)?\s*(?:brother|sister|father|mother|parent|sibling|uncle|aunt|cousin|friend|companion|ally|rival|enemy|mentor|master|apprentice|employer|boss|captain|lord|lady|king|queen|guard|herald)\s+(?:is|was|are|were|became|met|saw|fought|killed)\b/i;

const ATTRIBUTION_SPLIT =
  /\b(?:whom|whose|met|saw|spoke|talked|fought|killed|served|hired by|employed by|friend of|rival of)\b/i;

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
  ["gothic", ["gothic", "horror", "vampire", "victorian"]],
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

/**
 * Extracts only non-negated, non-hypothetical, subject-scoped clauses from prose
 * so negated traits ("not a vampire") and third-party mentions ("his brother is a wizard")
 * do not leak into visual classification.
 */
function extractGuardedProseClauses(text?: string): string[] {
  if (!text) return [];
  const clauses = text
    .split(/[.!?;]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const kept: string[] = [];
  for (const clause of clauses) {
    if (isNonPresentCharacterFact(clause)) continue;
    if (NEGATED_OR_HYPOTHETICAL_CLAUSE.test(clause)) continue;
    if (THIRD_PARTY_SUBJECT_PREFIX.test(clause)) continue;

    // Strip trailing relative/interaction subclauses ("who met an orc necromancer").
    const leading = clause.split(ATTRIBUTION_SPLIT, 1)[0]?.trim();
    if (leading) kept.push(leading);
  }
  return kept;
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
