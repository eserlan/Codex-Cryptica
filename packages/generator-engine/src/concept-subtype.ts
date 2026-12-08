import type { ConceptChoice } from "./concept-catalogue";
import {
  type BiasedConceptOptions,
  rollBiasedConcept,
  rollConcept,
} from "./concept-selection";

/** Normalise a scenario subtype and apply its situation/conflict preferences. */
export function rollSubtypeConcept(
  genre: string,
  tone: string,
  subtype: string | undefined,
  preferences: {
    situations: Record<string, readonly string[]>;
    conflicts: Record<string, readonly string[]>;
  },
  options: Pick<BiasedConceptOptions, "rng" | "avoidIds">,
): ConceptChoice[] {
  const key = subtype?.trim().toLowerCase();
  if (!key) return rollConcept(genre, tone, options.rng, options.avoidIds);
  return rollBiasedConcept(genre, tone, {
    preferredSituations: preferences.situations[key],
    preferredConflicts: preferences.conflicts[key],
    ...options,
  });
}
