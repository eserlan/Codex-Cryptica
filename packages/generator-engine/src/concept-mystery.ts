import type { ConceptChoice } from "./concept-catalogue";
import { rollSubtypeConcept } from "./concept-subtype";
import { type Rng, defaultRng } from "./random-utils";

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
  return rollSubtypeConcept(
    genre,
    tone,
    mysteryType,
    { situations: MYSTERY_SITUATIONS, conflicts: MYSTERY_CONFLICTS },
    { rng, avoidIds },
  );
}
