import {
  CONCEPT_DIMENSIONS,
  type ConceptChoice,
  type ConceptDimension,
  type ConceptEntry,
} from "./concept-catalogue";
import { conceptPool } from "./concept-pool";
import { type Rng, defaultRng, pickFrom } from "./random-utils";

/**
 * One choice per dimension. Entries in `avoidIds` are skipped while others
 * remain; if every entry is avoided, the full pool is used rather than none.
 */
export function rollConcept(
  genre: string,
  tone: string,
  rng: Rng = defaultRng,
  avoidIds: ReadonlySet<string> = new Set(),
): ConceptChoice[] {
  return rollBiasedConcept(genre, tone, { rng, avoidIds });
}

export interface BiasedConceptOptions {
  preferredSituations?: readonly string[];
  preferredConflicts?: readonly string[];
  rng?: Rng;
  avoidIds?: ReadonlySet<string>;
}

function preferredIds(
  dimension: ConceptDimension,
  options: BiasedConceptOptions,
): readonly string[] | undefined {
  if (dimension === "situation") return options.preferredSituations;
  if (dimension === "conflictSource") return options.preferredConflicts;
  return undefined;
}

function preferredPool(
  pool: readonly ConceptEntry[],
  ids: readonly string[] | undefined,
): readonly ConceptEntry[] {
  if (!ids?.length) return pool;
  const matches = pool.filter((item) => ids.includes(item.id));
  return matches.length ? matches : pool;
}

function freshPool(
  pool: readonly ConceptEntry[],
  avoidIds: ReadonlySet<string> | undefined,
): ConceptEntry[] {
  return pool.filter((item) => !avoidIds?.has(item.id));
}

/** Prefer fresh matches, then any fresh entry, then the full eligible pool. */
function availablePool(
  pool: readonly ConceptEntry[],
  ids: readonly string[] | undefined,
  avoidIds: ReadonlySet<string> | undefined,
): readonly ConceptEntry[] {
  const preferred = freshPool(preferredPool(pool, ids), avoidIds);
  if (preferred.length) return preferred;
  const available = freshPool(pool, avoidIds);
  return available.length ? available : pool;
}

function pickConceptChoice(
  dimension: ConceptDimension,
  pool: readonly ConceptEntry[],
  rng: Rng,
): ConceptChoice {
  const picked = pickFrom(pool, rng);
  return {
    dimension,
    id: picked.id,
    label: picked.label,
    guidance: picked.guidance,
  };
}

function rollDimension(
  dimension: ConceptDimension,
  genre: string,
  tone: string,
  options: BiasedConceptOptions,
): ConceptChoice {
  const pool = conceptPool(dimension, genre, tone);
  const candidates = availablePool(
    pool,
    preferredIds(dimension, options),
    options.avoidIds,
  );
  return pickConceptChoice(dimension, candidates, options.rng ?? defaultRng);
}

/**
 * Rolls creative dimensions with optional preferred situations and conflict mechanisms,
 * while allowing other dimensions to draw naturally from the genre and tone pool.
 */
export function rollBiasedConcept(
  genre: string,
  tone: string,
  options: BiasedConceptOptions = {},
): ConceptChoice[] {
  return (Object.keys(CONCEPT_DIMENSIONS) as ConceptDimension[]).map(
    (dimension) => rollDimension(dimension, genre, tone, options),
  );
}
