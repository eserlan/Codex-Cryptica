import type {
  GeneratorVaultContext,
  VaultContextEntityExcerpt,
} from "generator-engine";
import {
  BANNED_NAMES,
  findOverusedNamePatterns,
  sampleNameExamples,
} from "generator-engine";
import { isPlayerSafeEntity, type Entity } from "schema";
import {
  buildCultureGuidance,
  type CultureNamingSources,
} from "./generator-culture-naming";

/** Maximum number of neighboring entities included in the context packet. */
const MAX_NEIGHBORS = 5;
/** Maximum number of world-grounding entity excerpts included. */
const MAX_WORLD_SAMPLE = 6;
/** Maximum character length of a background (neighbor/world) excerpt. */
const MAX_EXCERPT_CHARS = 300;
/**
 * Maximum length of the source entity's excerpt. Generous (it's the anchor) but
 * bounded, so a very long source entry can't dominate the prompt and drown the
 * user's instruction.
 */
const MAX_SOURCE_CHARS = 1500;
/** Cap the selector list so unusually large vaults remain responsive. */
const MAX_LANGUAGE_CHOICES = 50;
/** Vault category ids whose titles are invented names rather than descriptions. */
const NAME_LIKE_TYPES = new Set([
  "character",
  "location",
  "faction",
  "creature",
  "item",
]);
/** Vault category id for events (included as grounding for any new entity). */
const EVENT_TYPE = "event";
/** Vault category id for notes (lowest-priority grounding). */
const NOTE_TYPE = "note";

/**
 * Highest year found across all entities' structured temporal metadata
 * (`date`, `start_date`, `end_date`). Used as a fallback "current year" when
 * the vault's calendar has no explicit present year set — treating the most
 * recent recorded event as the campaign's present. Returns undefined when no
 * entity carries a structured date.
 */
export function latestTemporalYear(
  entities: Record<string, Entity>,
): number | undefined {
  let max: number | undefined;
  for (const id in entities) {
    const e = entities[id];
    for (const t of [e.date, e.start_date, e.end_date]) {
      const year = (t as { year?: number } | undefined)?.year;
      if (typeof year === "number" && (max === undefined || year > max)) {
        max = year;
      }
    }
  }
  return max;
}

/**
 * Returns the sole quest-generator entry in memory, when there is exactly
 * one. Quest drafts carry these labels so ordinary event entities are not
 * accidentally treated as quest hooks.
 */
export function findSingleQuestHook(
  entities: Record<string, Entity>,
): Entity | undefined {
  // ⚡ Bolt Optimization: Replace Object.values().filter() and Set mapping with
  // an imperative loop and early return to reduce GC pressure and O(N) allocations.
  let questHook: Entity | undefined;
  for (const id in entities) {
    if (!Object.hasOwn(entities, id)) continue;

    const entity = entities[id];
    if (!entity.labels) continue;

    let isHook = false;
    for (const label of entity.labels) {
      const lower = label.toLocaleLowerCase();
      if (lower === "quest-generator" || lower === "rpg-quest") {
        isHook = true;
        break;
      }
    }

    if (isHook) {
      if (questHook !== undefined) return undefined; // Multiple found, abort early
      questHook = entity;
    }
  }

  return questHook;
}

/**
 * Flatten markdown into a single clean line: drop heading markers (so a source
 * entity's "## Summary" can't collide with the generator template's headings)
 * and collapse newlines/whitespace (so each entity stays on one context line).
 */
function flatten(text: string | undefined): string {
  if (!text) return "";
  return text
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Truncates at the last complete sentence boundary within `max` chars, so an
 * excerpt handed to the model never stops mid-sentence (which reads as a
 * broken/garbled fact rather than an intentionally-trimmed excerpt). Falls
 * back to a word boundary — and only as a last resort a hard character cut —
 * when the text has no usable sentence break within the limit (e.g. one long
 * run-on sentence, or no punctuation at all).
 */
/** Below this, a "sentence boundary" is more likely a false positive (an abbreviation like "Dr.") than a real one, so it isn't worth trusting over a plain word-boundary cut. */
const MIN_SENTENCE_EXCERPT_CHARS = 20;

function clampFlat(text: string | undefined, max: number): string {
  const flattened = flatten(text);
  if (flattened.length <= max) return flattened;
  const truncated = flattened.slice(0, max);
  const lastSentenceEnd = Math.max(
    truncated.lastIndexOf(". "),
    truncated.lastIndexOf("! "),
    truncated.lastIndexOf("? "),
  );
  // Prefer the sentence boundary whenever one exists in range, however early
  // — a short-but-complete excerpt beats a longer one truncated mid-sentence.
  // The only reason not to trust it is a near-zero-length result, which is
  // more likely a false positive (an abbreviation like "Dr.") than a real,
  // useful sentence break.
  if (lastSentenceEnd > MIN_SENTENCE_EXCERPT_CHARS) {
    return truncated.slice(0, lastSentenceEnd + 1);
  }
  const lastSpace = truncated.lastIndexOf(" ");
  const safeCut = lastSpace > max * 0.6 ? lastSpace : truncated.length;
  return truncated.slice(0, safeCut).trimEnd() + "…";
}

function excerpt(text: string | undefined): string {
  return clampFlat(text, MAX_EXCERPT_CHARS);
}

function entityToExcerpt(
  entity: Entity,
  full = false,
  defaultVisibility: "visible" | "hidden" = "visible",
  stripLore = false,
): VaultContextEntityExcerpt {
  const render = full
    ? (t: string | undefined) => clampFlat(t, MAX_SOURCE_CHARS)
    : excerpt;
  return {
    id: entity.id,
    title: entity.title,
    type: entity.type,
    contentExcerpt: render(entity.content),
    loreExcerpt: stripLore ? "" : render(entity.lore),
    labels: entity.labels ?? [],
    visibility: isPlayerSafeEntity(entity, defaultVisibility)
      ? "visible"
      : "hidden",
  };
}

function isContextEntityAllowed(
  e: Entity | undefined,
  restricted: boolean,
  defaultVisibility: "visible" | "hidden",
): e is Entity {
  return !!e && (!restricted || isPlayerSafeEntity(e, defaultVisibility));
}

export interface BuildVaultContextOptions {
  /**
   * The culture the new entity belongs to, from `resolveCultureNaming`. Its
   * `docIds` must already have their content loaded.
   */
  cultureNaming?: CultureNamingSources;
  themeId: string;
  themeName?: string;
  /** The theme's own genre/tone description. */
  themeDescription?: string;
  /** Current in-world campaign date/year, when the vault's calendar sets one. */
  currentDate?: string;
  /** The entity the user launched generation from (contextual mode). */
  sourceEntity?: Entity;
  /** All entities in the vault (used for neighbor lookup and title hints). */
  allEntities: Record<string, Entity>;
  /**
   * Set of entity ids directly connected to the source entity (first-degree
   * graph neighbors). When provided, neighbors are selected from this set
   * rather than from same-type vault entities.
   */
  connectedIds?: Set<string>;
  categoryLabels: Array<{ id: string; label: string }>;
  labelSuggestions?: string[];
  applyTemplate?: boolean;
  templateOutline?: string;
  /** Resolved vault category the draft will be created as. */
  targetEntityType?: string;
  /**
   * Entity ids ranked by relevance to the user's request (from the non-AI
   * search engine). When provided, the world-grounding sample prefers these,
   * backfilling with same-type entities. Order is significant.
   */
  relevantIds?: string[];
  /** Explicit user choice; absent means no authoritative saved language. */
  primaryLanguageId?: string;
  /** True in guest/shared mode: exclude hidden entities and strip loreExcerpt. */
  restricted?: boolean;
  defaultVisibility?: "visible" | "hidden";
}

export interface DetectedVaultLanguage {
  id: string;
  title: string;
  structured: boolean;
  legacy: boolean;
}

function languageCategoryIds(
  categoryLabels: Array<{ id: string; label: string }>,
): Set<string> {
  const ids = new Set<string>();
  for (const category of categoryLabels) {
    if (
      category.label.toLocaleLowerCase() === "language" ||
      category.id.toLocaleLowerCase() === "language"
    ) {
      ids.add(category.id);
    }
  }
  return ids;
}

function isLanguageEntity(entity: Entity, categoryIds: Set<string>): boolean {
  return entity.kind === "language" || categoryIds.has(entity.type);
}

export function detectVaultLanguages(
  allEntities: Record<string, Entity>,
  categoryLabels: Array<{ id: string; label: string }>,
): DetectedVaultLanguage[] {
  const categoryIds = languageCategoryIds(categoryLabels);
  const languages: DetectedVaultLanguage[] = [];
  for (const id in allEntities) {
    if (languages.length >= MAX_LANGUAGE_CHOICES) break;
    if (!Object.hasOwn(allEntities, id)) continue;
    const entity = allEntities[id];
    if (!isLanguageEntity(entity, categoryIds)) continue;
    const structured =
      entity.languageProfileVersion === 1 && !!entity.languageProfile;
    languages.push({
      id: entity.id,
      title: entity.title,
      structured,
      legacy: !structured,
    });
  }
  return languages.sort((left, right) => left.title.localeCompare(right.title));
}

/** Suggest a related language without activating it; the UI must confirm it. */
export function suggestPrimaryLanguageId(
  languages: DetectedVaultLanguage[],
  sourceEntity: Entity | undefined,
  connectedIds: Set<string>,
): string | undefined {
  if (!sourceEntity) return undefined;
  const available = new Set(languages.map((language) => language.id));
  if (available.has(sourceEntity.id)) return sourceEntity.id;
  for (const id of connectedIds) {
    if (available.has(id)) return id;
  }
  return undefined;
}

/**
 * A recognised culture swaps the vault-wide name examples for its own members'
 * names, and contributes the naming conventions its notes record.
 */
function resolveCultureContext(
  sources: CultureNamingSources | undefined,
  allEntities: Record<string, Entity>,
  vaultWideExamples: string[],
): Pick<GeneratorVaultContext, "nameExamples" | "cultureNaming"> {
  if (!sources) return { nameExamples: vaultWideExamples };
  const guidance = buildCultureGuidance(
    allEntities,
    sources.docIds,
    sources.culture,
  );
  return {
    nameExamples: sources.examples.length
      ? sources.examples
      : vaultWideExamples,
    cultureNaming: guidance.length
      ? { culture: sources.culture, guidance }
      : undefined,
  };
}

/**
 * Builds a bounded {@link GeneratorVaultContext} packet from live vault state.
 * Caps neighbors at {@link MAX_NEIGHBORS} and excerpts to {@link MAX_EXCERPT_CHARS}
 * to avoid sending full vault contents to the generator.
 */
export function buildVaultContext(
  opts: BuildVaultContextOptions,
): GeneratorVaultContext {
  const {
    themeId,
    themeName,
    themeDescription,
    currentDate,
    sourceEntity,
    allEntities,
    connectedIds,
    categoryLabels,
    labelSuggestions = [],
    applyTemplate = false,
    templateOutline,
    targetEntityType,
    relevantIds,
    primaryLanguageId,
    restricted = false,
    defaultVisibility = "visible",
  } = opts;
  const canUse = (e: Entity | undefined): e is Entity =>
    isContextEntityAllowed(e, restricted, defaultVisibility);
  const toExcerpt = (e: Entity, full = false) =>
    entityToExcerpt(e, full, defaultVisibility, restricted);
  const safeSource = canUse(sourceEntity) ? sourceEntity : undefined;

  // Name ban list: only titles of the SAME type being generated. Banning a new
  // character against existing character names is useful; banning it against
  // event titles, session logs, places, or lore concepts is noise. When no
  // target type is known, fall back to all titles.
  const MAX_TITLES = 50;
  // ⚡ Bolt Optimization: Use imperative loop with early exit to avoid intermediate
  // arrays from Object.values().filter().map().slice()
  const existingTitles: string[] = [];
  const hiddenTitles: string[] = [];
  // Pattern detection needs every same-type title (the ban list above is
  // capped), so collect them in the same pass.
  const patternTitles: string[] = [];
  for (const id in allEntities) {
    if (!Object.hasOwn(allEntities, id)) continue;
    const e = allEntities[id];
    if (
      !canUse(e) ||
      (targetEntityType && e.type !== targetEntityType) ||
      !e.title
    )
      continue;
    patternTitles.push(e.title);
    if (existingTitles.length < MAX_TITLES) {
      existingTitles.push(e.title);
      if (!isPlayerSafeEntity(e, defaultVisibility)) hiddenTitles.push(e.title);
    }
  }
  // Invented-name types get openings/endings and example names; descriptive
  // types (events, notes…) share affixes by chance, so only repeated words count.
  const nameLike = !!targetEntityType && NAME_LIKE_TYPES.has(targetEntityType);
  const overusedNamePatterns = findOverusedNamePatterns(patternTitles, {
    affixes: nameLike,
  });
  const culture = resolveCultureContext(
    opts.cultureNaming,
    allEntities,
    nameLike ? sampleNameExamples(patternTitles) : [],
  );

  // Neighbors: first-degree graph connections when available, otherwise
  // same-type entities as a fallback for vaults without connection data.
  const neighbors: VaultContextEntityExcerpt[] = [];
  if (safeSource) {
    if (connectedIds && connectedIds.size > 0) {
      // ⚡ Bolt Optimization: Replace chained .map().filter().slice().map() with an imperative loop
      for (const id of connectedIds) {
        if (neighbors.length >= MAX_NEIGHBORS) break;
        const e = allEntities[id];
        if (canUse(e)) neighbors.push(toExcerpt(e));
      }
    } else {
      // ⚡ Bolt Optimization: Replace inline Object.values().filter().slice().map()
      // with imperative loop and early exit
      for (const id in allEntities) {
        if (neighbors.length >= MAX_NEIGHBORS) break;
        if (!Object.hasOwn(allEntities, id)) continue;
        const e = allEntities[id];
        if (canUse(e) && e.id !== safeSource.id && e.type === safeSource.type) {
          neighbors.push(toExcerpt(e));
        }
      }
    }
  }

  // World sample: positive grounding for the AI, in priority order:
  //   1. search-relevant entities (ranked by the non-AI search engine)
  //   2. same-type entities (matching tone for the category being generated)
  //   3. events (timeline/world context useful for any new entity)
  //   4. other entities
  //   5. notes (lowest priority — usually meta, not world canon)
  // Excludes the source and already-listed neighbors. Order is significant.
  const seen = new Set<string>();
  if (safeSource) seen.add(safeSource.id);
  for (const n of neighbors) seen.add(n.id);
  const ordered: Entity[] = [];
  const consider = (e: Entity | undefined) => {
    // ⚡ Bolt Optimization: Early exit if we have enough items
    if (ordered.length >= MAX_WORLD_SAMPLE) return;
    if (canUse(e) && !seen.has(e.id)) {
      seen.add(e.id);
      ordered.push(e);
    }
  };

  for (const id of relevantIds ?? []) consider(allEntities[id]);

  const passes: Array<(e: Entity) => boolean> = [
    ...(targetEntityType ? [(e: Entity) => e.type === targetEntityType] : []),
    (e) => e.type === EVENT_TYPE,
    (e) => e.type !== NOTE_TYPE,
    () => true,
  ];
  for (const matches of passes) {
    for (const id in allEntities) {
      if (ordered.length >= MAX_WORLD_SAMPLE) break;
      if (!Object.hasOwn(allEntities, id)) continue;
      const e = allEntities[id];
      if (matches(e)) consider(e);
    }
  }

  const worldSample = ordered.map((e) => toExcerpt(e));

  const languageEntity = primaryLanguageId
    ? allEntities[primaryLanguageId]
    : undefined;
  const languageCategories = languageCategoryIds(categoryLabels);
  const selectedLanguage =
    canUse(languageEntity) &&
    isLanguageEntity(languageEntity, languageCategories)
      ? {
          ...toExcerpt(languageEntity, true),
          languageProfile: languageEntity.languageProfile,
          languageProfileVersion: languageEntity.languageProfileVersion,
          legacy: !(
            languageEntity.languageProfileVersion === 1 &&
            languageEntity.languageProfile
          ),
        }
      : undefined;

  const includedContext: GeneratorVaultContext["includedContext"] = [
    "categories",
  ];
  if (themeId && themeId !== "workspace") includedContext.push("theme");
  if (safeSource) includedContext.push("source");
  if (neighbors.length) includedContext.push("neighbors");
  if (worldSample.length) includedContext.push("world");
  if (existingTitles.length) includedContext.push("titles");
  if (labelSuggestions.length) includedContext.push("labels");
  if (selectedLanguage) includedContext.push("languages");

  return {
    themeId,
    themeName,
    themeDescription,
    currentDate,
    targetEntityType,
    categoryLabels,
    sourceEntity: safeSource ? toExcerpt(safeSource, true) : undefined,
    neighbors,
    worldSample,
    existingTitles,
    ...(hiddenTitles.length ? { hiddenTitles } : {}),
    overusedNamePatterns,
    nameExamples: culture.nameExamples,
    cultureNaming: culture.cultureNaming,
    bannedNames: [...BANNED_NAMES],
    labelSuggestions,
    applyTemplate,
    templateOutline,
    includedContext,
    selectedLanguage,
  };
}
