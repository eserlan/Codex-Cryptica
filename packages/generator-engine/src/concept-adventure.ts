import type { ConceptChoice } from "./concept-catalogue";
import { rollSubtypeConcept } from "./concept-subtype";
import { type Rng, defaultRng } from "./random-utils";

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
 * Rolls creative dimensions tailored to a specific adventure or one-shot emphasis.
 */
export function rollAdventureConcept(
  genre: string,
  tone: string,
  emphasis?: string,
  rng: Rng = defaultRng,
  avoidIds: ReadonlySet<string> = new Set(),
): ConceptChoice[] {
  return rollSubtypeConcept(
    genre,
    tone,
    emphasis,
    {
      situations: ADVENTURE_EMPHASIS_SITUATIONS,
      conflicts: ADVENTURE_EMPHASIS_CONFLICTS,
    },
    { rng, avoidIds },
  );
}
