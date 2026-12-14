import { z } from "zod";

/**
 * Bounded, reviewed lexicons for explicit fictional NPC identity and visual
 * appearance facets.
 *
 * Governance & Release Compatibility (#5959 / #5960+):
 * - Kept strictly separate from `BUNDLED_ARTWORK_VOCABULARY` (`vocabulary/bundled.ts`)
 *   so `BUNDLED_ARTWORK_VOCABULARY_FINGERPRINT` and `ARTWORK_MATCHER_VERSION` (11)
 *   remain invariant until matcher rules adopt identity facets.
 * - Canonical words and aliases follow the exact `word` (`/^[a-z]+(?:-[a-z]+)*$/`,
 *   2..32 chars) and `synonym` (`/^[a-z]+(?:[ -][a-z]+)*$/`, 2..40 chars) rules in
 *   `vocabulary/schema.ts` so dynamic `artwork-vocabulary` releases can ship additive
 *   or retired identity overlays without breaking validation.
 * - `nationality`, `culturalHeritage`, and `visualAppearance` (`complexion`,
 *   `hairColour`, `hairTexture`) are disjoint from fantasy `ancestry` (`human`,
 *   `elf`, `dwarf`, etc.) and occupational `specific-role` / `generic-role` cues.
 * - Multi-value facets (`nationality`, `culturalHeritage`, `hairColour`) are capped
 *   at 3 canonical terms per NPC record; `complexion` and `hairTexture` are single-value.
 * - Seeded initial vocabulary stays compact (`<= 120` canonical entries total across
 *   all five dimensions) for future release expansion.
 */

export const NPC_IDENTITY_VOCABULARY_VERSION = 1;
export const MAX_INITIAL_IDENTITY_TERMS = 120;
export const MAX_NATIONALITY_VALUES = 3;
export const MAX_CULTURAL_HERITAGE_VALUES = 3;
export const MAX_HAIR_COLOUR_VALUES = 3;

export const IDENTITY_DIMENSIONS = [
  "nationality",
  "culturalHeritage",
  "complexion",
  "hairColour",
  "hairTexture",
] as const;
export type IdentityDimension = (typeof IDENTITY_DIMENSIONS)[number];

export const NPC_IDENTITY_LIMITS = Object.freeze({
  version: NPC_IDENTITY_VOCABULARY_VERSION,
  maxInitialTerms: MAX_INITIAL_IDENTITY_TERMS,
  maxValuesPerDimension: Object.freeze({
    nationality: MAX_NATIONALITY_VALUES,
    culturalHeritage: MAX_CULTURAL_HERITAGE_VALUES,
    complexion: 1,
    hairColour: MAX_HAIR_COLOUR_VALUES,
    hairTexture: 1,
  }),
  maxTermChars: 32,
  maxSynonymChars: 40,
});

const CanonicalWordSchema = z
  .string()
  .regex(/^[a-z]+(?:-[a-z]+)*$/)
  .min(2)
  .max(32);

const SynonymWordSchema = z
  .string()
  .regex(/^[a-z]+(?:[ -][a-z]+)*$/)
  .min(2)
  .max(40);

export const NpcIdentityLexiconEntrySchema = z.strictObject({
  word: CanonicalWordSchema,
  synonyms: z.array(SynonymWordSchema).max(24),
});
export interface NpcIdentityLexiconEntry {
  readonly word: string;
  readonly synonyms: readonly string[];
}

const DimensionEntriesSchema = z.array(NpcIdentityLexiconEntrySchema).max(200);
const DimensionRetiredSchema = z.array(CanonicalWordSchema).max(200);

export const NpcIdentityVocabularyOverlaySchema = z.strictObject({
  version: z.literal(1),
  releaseLabel: z.string().trim().min(1).max(64),
  additions: z
    .strictObject({
      nationality: DimensionEntriesSchema.optional(),
      culturalHeritage: DimensionEntriesSchema.optional(),
      complexion: DimensionEntriesSchema.optional(),
      hairColour: DimensionEntriesSchema.optional(),
      hairTexture: DimensionEntriesSchema.optional(),
    })
    .default({}),
  retired: z
    .strictObject({
      nationality: DimensionRetiredSchema.optional(),
      culturalHeritage: DimensionRetiredSchema.optional(),
      complexion: DimensionRetiredSchema.optional(),
      hairColour: DimensionRetiredSchema.optional(),
      hairTexture: DimensionRetiredSchema.optional(),
    })
    .default({}),
});
export type NpcIdentityVocabularyOverlay = z.input<
  typeof NpcIdentityVocabularyOverlaySchema
>;

export interface BundledNpcIdentityVocabulary {
  readonly version: 1;
  readonly nationality: readonly NpcIdentityLexiconEntry[];
  readonly culturalHeritage: readonly NpcIdentityLexiconEntry[];
  readonly complexion: readonly NpcIdentityLexiconEntry[];
  readonly hairColour: readonly NpcIdentityLexiconEntry[];
  readonly hairTexture: readonly NpcIdentityLexiconEntry[];
}

export const DISALLOWED_IDENTITY_ANCESTRIES: ReadonlySet<string> = new Set([
  "human",
  "elf",
  "dwarf",
  "halfling",
  "half-elf",
  "half-orc",
  "orc",
  "tiefling",
  "dragonborn",
  "gnome",
  "goblin",
  "aasimar",
  "goliath",
  "dhampir",
  "revenant",
  "android",
  "synthetic-android",
  "cyborg",
  "alien",
  "mutant",
]);

function entry(
  word: string,
  synonyms: readonly string[] = [],
): NpcIdentityLexiconEntry {
  return Object.freeze({ word, synonyms: Object.freeze([...synonyms]) });
}

export const BUNDLED_NPC_IDENTITY_VOCABULARY: BundledNpcIdentityVocabulary =
  Object.freeze({
    version: 1,
    nationality: Object.freeze([
      entry("american", ["us", "usa", "united states"]),
      entry("argentine", ["argentinian"]),
      entry("australian", ["aussie"]),
      entry("brazilian"),
      entry("british", ["uk", "united kingdom"]),
      entry("canadian"),
      entry("chinese", ["prc"]),
      entry("colombian"),
      entry("egyptian"),
      entry("ethiopian"),
      entry("filipino", ["filipina", "philippine"]),
      entry("french"),
      entry("german"),
      entry("ghanaian"),
      entry("greek"),
      entry("indian"),
      entry("indonesian"),
      entry("irish"),
      entry("italian"),
      entry("japanese"),
      entry("kenyan"),
      entry("korean", ["south korean"]),
      entry("mexican"),
      entry("moroccan"),
      entry("nigerian"),
      entry("pakistani"),
      entry("polish"),
      entry("portuguese"),
      entry("russian"),
      entry("south-african", ["south african"]),
      entry("spanish"),
      entry("turkish"),
      entry("ukrainian"),
      entry("vietnamese"),
    ]),
    culturalHeritage: Object.freeze([
      entry("afro-caribbean", ["afro caribbean"]),
      entry("arab", ["arabic"]),
      entry("ashkenazi"),
      entry("bengali"),
      entry("brazilian"),
      entry("caribbean"),
      entry("celtic"),
      entry("chinese", ["han", "han chinese"]),
      entry("cuban"),
      entry("east-african", ["east african"]),
      entry("east-asian", ["east asian"]),
      entry("egyptian"),
      entry("ethiopian"),
      entry("filipino", ["filipina", "tagalog", "visayan"]),
      entry("ghanaian"),
      entry("greek"),
      entry("hispanic", ["latino", "latina", "latine", "latin american"]),
      entry("indian"),
      entry("indigenous", ["first nations", "native american"]),
      entry("irish"),
      entry("italian"),
      entry("japanese"),
      entry("jewish"),
      entry("korean"),
      entry("maori"),
      entry("mediterranean"),
      entry("mexican"),
      entry("middle-eastern", ["middle eastern"]),
      entry("moroccan"),
      entry("nigerian", ["yoruba", "igbo"]),
      entry("nordic", ["scandinavian", "norse"]),
      entry("north-african", ["north african"]),
      entry("pacific-islander", [
        "pacific islander",
        "polynesian",
        "samoan",
        "hawaiian",
      ]),
      entry("persian", ["iranian"]),
      entry("polish"),
      entry("puerto-rican", ["puerto rican"]),
      entry("romani"),
      entry("scottish"),
      entry("sephardic"),
      entry("south-asian", ["south asian"]),
      entry("southeast-asian", ["southeast asian"]),
      entry("spanish"),
      entry("turkish"),
      entry("ukrainian"),
      entry("vietnamese"),
      entry("west-african", ["west african"]),
    ]),
    complexion: Object.freeze([
      entry("pale", ["very pale", "alabaster", "porcelain"]),
      entry("fair", ["light", "light skinned"]),
      entry("rosy", ["ruddy", "flushed"]),
      entry("olive", ["warm olive"]),
      entry("golden", ["golden tan", "warm tan"]),
      entry("tan", ["tanned", "sun tanned", "weathered tan"]),
      entry("medium-brown", [
        "medium brown",
        "warm brown",
        "caramel",
        "amber",
        "bronze",
        "brown",
      ]),
      entry("dark-brown", [
        "dark brown",
        "deep brown",
        "rich brown",
        "mahogany",
      ]),
      entry("deep", ["dark", "dark skinned", "ebony", "obsidian"]),
      entry("freckled", ["freckles"]),
      entry("weathered", ["sun weathered", "windburned"]),
      entry("ashen", ["sallow", "pallid"]),
    ]),
    hairColour: Object.freeze([
      entry("black", ["jet black", "raven", "ebony black"]),
      entry("dark-brown", ["dark brown", "espresso", "chestnut brown"]),
      entry("brown", ["brunette", "medium brown", "chestnut"]),
      entry("light-brown", ["light brown", "sandy brown", "mousy"]),
      entry("auburn", ["reddish brown"]),
      entry("red", ["ginger", "copper", "strawberry blonde", "crimson"]),
      entry("blonde", [
        "blond",
        "golden blonde",
        "platinum",
        "platinum blonde",
        "flaxen",
      ]),
      entry("dirty-blonde", ["dirty blonde", "sandy blonde", "ash blonde"]),
      entry("grey", ["gray", "charcoal grey", "salt and pepper"]),
      entry("silver", ["silver haired", "silvery"]),
      entry("white", ["snow white", "chalk white"]),
      entry("dyed-blue", ["dyed blue", "blue dyed", "cobalt hair"]),
      entry("dyed-pink", ["dyed pink", "pink dyed", "magenta hair"]),
      entry("dyed-green", ["dyed green", "green dyed", "emerald hair"]),
    ]),
    hairTexture: Object.freeze([
      entry("straight", ["sleek", "pin straight"]),
      entry("wavy", ["loose waves"]),
      entry("curly", ["curls", "ringlet", "ringlets"]),
      entry("coily", ["kinky", "tight coils", "afro textured"]),
      entry("braided", ["braids", "plaited", "box braids", "cornrows"]),
      entry("locs", ["dreadlocks", "locked"]),
      entry("coarse", ["wiry", "thick coarse"]),
      entry("fine", ["silky", "wispy"]),
      entry("cropped", ["buzzcut", "close cropped"]),
      entry("bald", ["shaved", "shaved head", "clean shaven head"]),
    ]),
  });

export interface CompiledDimensionLexicon {
  readonly canonical: ReadonlySet<string>;
  readonly aliases: ReadonlyMap<string, string>;
}

export interface CompiledNpcIdentityVocabulary {
  readonly version: 1;
  readonly releaseLabel: string;
  readonly dimensions: Readonly<
    Record<IdentityDimension, CompiledDimensionLexicon>
  >;
}

/** Normalises user or structured identity tokens into lowercase hyphen/space forms. */
export function normalizeIdentityToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " ");
}

function aliasLookupKeys(raw: string): string[] {
  const spaced = normalizeIdentityToken(raw);
  if (!spaced) return [];
  const hyphenated = spaced.replace(/ /g, "-");
  const unhyphenated = spaced.replace(/-/g, " ");
  return [...new Set([spaced, hyphenated, unhyphenated])];
}

function registerSynonyms(
  item: NpcIdentityLexiconEntry,
  aliases: Map<string, string>,
): void {
  for (const key of aliasLookupKeys(item.word)) {
    aliases.set(key, item.word);
  }
  for (const syn of item.synonyms) {
    if (DISALLOWED_IDENTITY_ANCESTRIES.has(syn.replace(/ /g, "-"))) {
      throw new Error(
        `Identity vocabulary synonym "${syn}" collides with fantasy ancestry`,
      );
    }
    for (const key of aliasLookupKeys(syn)) {
      const existingOwner = aliases.get(key);
      if (existingOwner !== undefined && existingOwner !== item.word) {
        throw new Error(
          `Identity synonym "${syn}" collides between "${existingOwner}" and "${item.word}"`,
        );
      }
      aliases.set(key, item.word);
    }
  }
}

function compileDimension(
  base: readonly NpcIdentityLexiconEntry[],
  additions: readonly NpcIdentityLexiconEntry[] = [],
  retired: readonly string[] = [],
): CompiledDimensionLexicon {
  const retiredSet = new Set(retired);
  const canonical = new Set<string>();
  const aliases = new Map<string, string>();
  const merged = new Map<string, NpcIdentityLexiconEntry>();

  for (const item of base) {
    if (!retiredSet.has(item.word)) merged.set(item.word, item);
  }
  for (const item of additions) {
    if (DISALLOWED_IDENTITY_ANCESTRIES.has(item.word)) {
      throw new Error(
        `Identity vocabulary cannot include fantasy ancestry "${item.word}"`,
      );
    }
    if (retiredSet.has(item.word)) continue;
    const prev = merged.get(item.word);
    merged.set(
      item.word,
      prev
        ? {
            word: item.word,
            synonyms: [...new Set([...prev.synonyms, ...item.synonyms])],
          }
        : item,
    );
  }

  for (const item of merged.values()) {
    canonical.add(item.word);
    registerSynonyms(item, aliases);
  }

  return Object.freeze({ canonical, aliases });
}

/** Compiles the bundled identity vocabulary with an optional validated release overlay. */
export function createNpcIdentityVocabulary(
  overlay?: NpcIdentityVocabularyOverlay,
): CompiledNpcIdentityVocabulary {
  const parsed = overlay
    ? NpcIdentityVocabularyOverlaySchema.parse(overlay)
    : undefined;

  const dimensions = Object.fromEntries(
    IDENTITY_DIMENSIONS.map((dimension) => [
      dimension,
      compileDimension(
        BUNDLED_NPC_IDENTITY_VOCABULARY[dimension],
        parsed?.additions[dimension],
        parsed?.retired[dimension],
      ),
    ]),
  ) as Record<IdentityDimension, CompiledDimensionLexicon>;

  return Object.freeze({
    version: 1,
    releaseLabel: parsed?.releaseLabel ?? "bundled-identity-v1",
    dimensions: Object.freeze(dimensions),
  });
}

export const BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY: CompiledNpcIdentityVocabulary =
  createNpcIdentityVocabulary();

/** Resolves a raw string to a reviewed canonical term within a single identity dimension. */
export function resolveIdentityTerm(
  dimension: IdentityDimension,
  raw: string,
  vocab: CompiledNpcIdentityVocabulary = BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
): string | undefined {
  const lexicon = vocab.dimensions[dimension];
  for (const key of aliasLookupKeys(raw)) {
    if (DISALLOWED_IDENTITY_ANCESTRIES.has(key.replace(/ /g, "-"))) {
      return undefined;
    }
    const resolved = lexicon.aliases.get(key);
    if (resolved !== undefined) return resolved;
  }
  return undefined;
}

/** Checks whether a canonical word belongs to a given identity dimension. */
export function isSupportedIdentityTerm(
  dimension: IdentityDimension,
  term: string,
  vocab: CompiledNpcIdentityVocabulary = BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
): boolean {
  return vocab.dimensions[dimension].canonical.has(term);
}

/** Counts total canonical entries across all five identity dimensions. */
export function countCanonicalIdentityTerms(
  vocab: CompiledNpcIdentityVocabulary = BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
): number {
  return IDENTITY_DIMENSIONS.reduce(
    (sum, dimension) => sum + vocab.dimensions[dimension].canonical.size,
    0,
  );
}
