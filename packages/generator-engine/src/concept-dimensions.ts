/**
 * Rolls a few creative dimensions in code before a story generator writes
 * anything, so the model does not reach for its most familiar concept. Pure
 * functions; the random source is injected, following `villain-diversity.ts`.
 *
 * Genre fit works in three layers:
 * 1. Most entries describe a shape, not a setting, so they fit any genre.
 * 2. Concrete entries are tagged with genre families, not individual genres.
 * 3. The prompt asks the model to express the choices in the genre's terms.
 */

import { type Rng, defaultRng, pickFrom } from "./random-utils";
import {
  CONCEPT_DIMENSIONS,
  type ConceptChoice,
  type ConceptDimension,
  type ConceptEntry,
} from "./concept-catalogue";
import { conceptPool } from "./concept-pool";

export {
  CONCEPT_DIMENSIONS,
  type GenreFamily,
  type ConceptDimension,
  type ConceptEntry,
  type ConceptChoice,
} from "./concept-catalogue";
export { conceptPool, genreFamily } from "./concept-pool";
export { formatConceptBlock } from "./concept-format";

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
  return (Object.keys(CONCEPT_DIMENSIONS) as ConceptDimension[]).map(
    (dimension) => {
      const pool = conceptPool(dimension, genre, tone);
      const fresh = pool.filter((item) => !avoidIds.has(item.id));
      const picked = pickFrom(fresh.length ? fresh : pool, rng);
      return {
        dimension,
        id: picked.id,
        label: picked.label,
        guidance: picked.guidance,
      };
    },
  );
}

const MYSTERY_SITUATIONS: Record<string, readonly string[]> = {
  theft: [
    "routine-task-reveals",
    "shared-resource-failing",
    "two-communities-one-need",
  ],
  murder: [
    "staged-mishap",
    "expert-error-covered",
    "blame-on-wrong-people",
    "false-accusation-deflection",
  ],
  disappearance: [
    "vanishing-without-trace",
    "rescue-against-deadline",
    "someone-not-who-they-claim",
    "unverifiable-newcomer",
  ],
  conspiracy: [
    "secret-pact-fracturing",
    "someone-not-who-they-claim",
    "routine-task-reveals",
    "disputed-succession-tampering",
  ],
  "strange phenomenon": [
    "unexplained-manifestation",
    "shared-resource-failing",
    "machine-misbehaves",
    "machine-misbehaves-space",
    "machine-misbehaves-post",
  ],
  other: [
    "staged-mishap",
    "false-accusation-deflection",
    "disputed-succession-tampering",
    "unexplained-manifestation",
    "secret-pact-fracturing",
    "two-communities-one-need",
    "old-promise-called-in",
    "expert-error-covered",
  ],
};

const MYSTERY_CONFLICTS: Record<string, readonly string[]> = {
  murder: [
    "personal-rivalry",
    "rival-ambition",
    "secret-kept-too-long",
    "blackmail-pressure",
  ],
  disappearance: [
    "hidden-loyalty",
    "blackmail-pressure",
    "personal-rivalry",
    "supernatural-oath",
  ],
  conspiracy: [
    "institution-rules",
    "hidden-loyalty",
    "ideological-sabotage",
    "jurisdictional-standoff",
  ],
  "strange phenomenon": [
    "natural-forces",
    "curse-or-spirit",
    "uncontrolled-contagion-anomaly",
    "machine-misbehaves",
  ],
  other: [
    "competing-claims",
    "ideological-sabotage",
    "blackmail-pressure",
    "jurisdictional-standoff",
    "institution-rules",
    "secret-kept-too-long",
  ],
};

export interface BiasedConceptOptions {
  preferredSituations?: readonly string[];
  preferredConflicts?: readonly string[];
  rng?: Rng;
  avoidIds?: ReadonlySet<string>;
}

function preferredPool(
  pool: readonly ConceptEntry[],
  dimension: ConceptDimension,
  options: BiasedConceptOptions,
): readonly ConceptEntry[] {
  const preferredIds =
    dimension === "situation"
      ? options.preferredSituations
      : dimension === "conflictSource"
        ? options.preferredConflicts
        : undefined;
  if (!preferredIds?.length) return pool;
  const matches = pool.filter((item) => preferredIds.includes(item.id));
  return matches.length ? matches : pool;
}

function rollBiasedDimension(
  dimension: ConceptDimension,
  genre: string,
  tone: string,
  options: BiasedConceptOptions,
): ConceptChoice {
  const pool = conceptPool(dimension, genre, tone);
  const candidatePool = preferredPool(pool, dimension, options);
  const fresh = candidatePool.filter((item) => !options.avoidIds?.has(item.id));
  const available = fresh.length
    ? fresh
    : pool.filter((item) => !options.avoidIds?.has(item.id));
  const candidates = available.length ? available : pool;
  const picked = pickFrom(
    candidates.length ? candidates : pool,
    options.rng ?? defaultRng,
  );
  return {
    dimension,
    id: picked.id,
    label: picked.label,
    guidance: picked.guidance,
  };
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
  const hasPreferences =
    Boolean(options.preferredSituations?.length) ||
    Boolean(options.preferredConflicts?.length);
  if (!hasPreferences) {
    return rollConcept(
      genre,
      tone,
      options.rng ?? defaultRng,
      options.avoidIds,
    );
  }
  return (Object.keys(CONCEPT_DIMENSIONS) as ConceptDimension[]).map(
    (dimension) => rollBiasedDimension(dimension, genre, tone, options),
  );
}

/**
 * Preferred situations per one-shot / adventure emphasis.
 */
export const ADVENTURE_EMPHASIS_SITUATIONS: Record<string, readonly string[]> =
  {
    "investigation / mystery": [
      "routine-task-reveals",
      "someone-not-who-they-claim",
      "staged-mishap",
      "vanishing-without-trace",
    ],
    exploration: [
      "unexplained-manifestation",
      "unverifiable-newcomer",
      "rescue-against-deadline",
    ],
    action: [
      "rescue-against-deadline",
      "settlement-splitting",
      "staged-mishap",
      "blame-on-wrong-people",
    ],
    intrigue: [
      "secret-pact-fracturing",
      "false-accusation-deflection",
      "disputed-succession-tampering",
      "someone-not-who-they-claim",
    ],
    survival: [
      "shared-resource-failing",
      "settlement-splitting",
      "two-communities-one-need",
    ],
  };

/**
 * Preferred conflict sources per one-shot / adventure emphasis.
 */
export const ADVENTURE_EMPHASIS_CONFLICTS: Record<string, readonly string[]> = {
  "investigation / mystery": [
    "secret-kept-too-long",
    "blackmail-pressure",
    "rival-ambition",
  ],
  exploration: ["natural-forces", "uncontrolled-contagion-anomaly"],
  action: ["competing-claims", "rival-ambition", "ideological-sabotage"],
  intrigue: [
    "blackmail-pressure",
    "jurisdictional-standoff",
    "institution-rules",
    "hidden-loyalty",
  ],
  survival: [
    "natural-forces",
    "uncontrolled-contagion-anomaly",
    "competing-claims",
  ],
};

/**
 * Preferred situations per heist type.
 */
export const HEIST_SITUATIONS: Record<string, readonly string[]> = {
  theft: [
    "audit-about-to-expose",
    "routine-task-reveals",
    "competing-claims",
    "expert-error-covered",
    "false-accusation-deflection",
    "secret-pact-fracturing",
  ],
  rescue: [
    "rescue-against-deadline",
    "someone-not-who-they-claim",
    "blame-on-wrong-people",
  ],
  sabotage: [
    "staged-mishap",
    "uncontrolled-contagion-anomaly",
    "shared-resource-failing",
    "ideological-sabotage",
  ],
  extraction: [
    "someone-not-who-they-claim",
    "rescue-against-deadline",
    "secret-pact-fracturing",
  ],
  information: [
    "audit-about-to-expose",
    "routine-task-reveals",
    "false-accusation-deflection",
    "disputed-succession-tampering",
  ],
  "plant evidence": [
    "false-accusation-deflection",
    "secret-pact-fracturing",
    "blame-on-wrong-people",
  ],
  assassination: [
    "staged-mishap",
    "procedure-due-before-deadline",
    "someone-not-who-they-claim",
  ],
};

/**
 * Preferred conflict sources per heist type.
 */
export const HEIST_CONFLICTS: Record<string, readonly string[]> = {
  theft: [
    "competing-claims",
    "blackmail-pressure",
    "rival-ambition",
    "secret-kept-too-long",
  ],
  rescue: ["hidden-loyalty", "jurisdictional-standoff", "institution-rules"],
  sabotage: ["ideological-sabotage", "rival-ambition", "competing-claims"],
  extraction: [
    "hidden-loyalty",
    "jurisdictional-standoff",
    "institution-rules",
  ],
  information: [
    "secret-kept-too-long",
    "blackmail-pressure",
    "institution-rules",
  ],
  "plant evidence": [
    "blackmail-pressure",
    "institution-rules",
    "jurisdictional-standoff",
  ],
  assassination: [
    "rival-ambition",
    "ideological-sabotage",
    "secret-kept-too-long",
  ],
};

/**
 * Rolls creative dimensions tailored to a specific heist type.
 */
export function rollHeistConcept(
  genre: string,
  tone: string,
  heistType?: string,
  rng: Rng = defaultRng,
  avoidIds: ReadonlySet<string> = new Set(),
): ConceptChoice[] {
  const norm = heistType?.trim().toLowerCase();
  if (!norm) return rollConcept(genre, tone, rng, avoidIds);
  return rollBiasedConcept(genre, tone, {
    preferredSituations: HEIST_SITUATIONS[norm],
    preferredConflicts: HEIST_CONFLICTS[norm],
    rng,
    avoidIds,
  });
}

/**
 * Preferred situations for political council vote scenarios.
 */
export const COUNCIL_VOTE_SITUATIONS: readonly string[] = [
  "disputed-succession-tampering",
  "two-communities-one-need",
  "secret-pact-fracturing",
  "shared-resource-failing",
  "settlement-splitting",
  "false-accusation-deflection",
  "audit-about-to-expose",
];

/**
 * Preferred conflict sources for political council vote scenarios.
 */
export const COUNCIL_VOTE_CONFLICTS: readonly string[] = [
  "institution-rules",
  "jurisdictional-standoff",
  "blackmail-pressure",
  "secret-pact-fracturing",
  "competing-claims",
  "rival-ambition",
  "hidden-loyalty",
];

/**
 * Rolls creative dimensions tailored to a contentious council vote.
 */
export function rollCouncilVoteConcept(
  genre: string,
  tone: string,
  rng: Rng = defaultRng,
  avoidIds: ReadonlySet<string> = new Set(),
): ConceptChoice[] {
  return rollBiasedConcept(genre, tone, {
    preferredSituations: COUNCIL_VOTE_SITUATIONS,
    preferredConflicts: COUNCIL_VOTE_CONFLICTS,
    rng,
    avoidIds,
  });
}

/**
 * Rolls creative dimensions tailored to a specific adventure or one-shot emphasis.
 */
export function rollAdventureConcept(
  genre: string,
  tone: string,
  emphasis?: string,
  rng: Rng = defaultRng,
  avoidIds: ReadonlySet<string> = new Set(),
): ConceptChoice[] {
  const norm = emphasis?.trim().toLowerCase();
  if (!norm) return rollConcept(genre, tone, rng, avoidIds);
  return rollBiasedConcept(genre, tone, {
    preferredSituations: ADVENTURE_EMPHASIS_SITUATIONS[norm],
    preferredConflicts: ADVENTURE_EMPHASIS_CONFLICTS[norm],
    rng,
    avoidIds,
  });
}

/**
 * Rolls creative dimensions tailored to a specific mystery type, preventing
 * non-theft investigations from defaulting to stolen-object structures.
 */
export function rollMysteryConcept(
  genre: string,
  tone: string,
  mysteryType?: string,
  rng: Rng = defaultRng,
  avoidIds: ReadonlySet<string> = new Set(),
): ConceptChoice[] {
  const normType = mysteryType?.trim().toLowerCase();
  if (!normType) {
    return rollConcept(genre, tone, rng, avoidIds);
  }
  return rollBiasedConcept(genre, tone, {
    preferredSituations: MYSTERY_SITUATIONS[normType],
    preferredConflicts: MYSTERY_CONFLICTS[normType],
    rng,
    avoidIds,
  });
}
