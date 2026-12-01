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

import { type Rng, defaultRng } from "./random-utils";
import type { ConceptChoice } from "./concept-catalogue";
import { rollConcept, rollBiasedConcept } from "./concept-selection";

export {
  CONCEPT_DIMENSIONS,
  type GenreFamily,
  type ConceptDimension,
  type ConceptEntry,
  type ConceptChoice,
} from "./concept-catalogue";
export { conceptPool, genreFamily } from "./concept-pool";
export { formatConceptBlock } from "./concept-format";
export {
  rollConcept,
  rollBiasedConcept,
  type BiasedConceptOptions,
} from "./concept-selection";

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
