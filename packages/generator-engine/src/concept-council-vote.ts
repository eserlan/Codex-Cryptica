import type { ConceptChoice } from "./concept-catalogue";
import { rollBiasedConcept } from "./concept-selection";
import { type Rng, defaultRng } from "./random-utils";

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
