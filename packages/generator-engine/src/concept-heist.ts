import type { ConceptChoice } from "./concept-catalogue";
import { rollSubtypeConcept } from "./concept-subtype";
import { type Rng, defaultRng } from "./random-utils";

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
  return rollSubtypeConcept(
    genre,
    tone,
    heistType,
    { situations: HEIST_SITUATIONS, conflicts: HEIST_CONFLICTS },
    { rng, avoidIds },
  );
}
