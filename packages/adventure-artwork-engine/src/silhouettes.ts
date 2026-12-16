import { SILHOUETTES, SILHOUETTE_MAP, type SilhouetteDefinition } from "schema";
import {
  classifyEntityForVisuals,
  type EntityVisualClassification,
  type EntityVisualClassificationInput,
  type EntityVisualClassificationOptions,
} from "./entity-classification";

export type SilhouetteInferenceInput = EntityVisualClassificationInput;
export type SilhouetteInferenceOptions = EntityVisualClassificationOptions;

const FEMALE_MARKERS = ["female", "lady", "countess", "witch"] as const;
const MALE_MARKERS = ["male", "lord", "count", "wizard", "sir"] as const;

function hasGenderSignal(
  classification: EntityVisualClassification,
  demographic: ReadonlySet<string>,
  gender: "female" | "male",
): boolean {
  if (demographic.has(gender)) return true;
  const markers = gender === "female" ? FEMALE_MARKERS : MALE_MARKERS;
  return markers.some(
    (marker) =>
      classification.titleTokens.has(marker) ||
      classification.labelTokens.has(marker),
  );
}

function scoreWorldStyleMatch(
  silhouetteGenres: SilhouetteDefinition["genres"],
  worldStyle: EntityVisualClassification["worldStyle"],
): number {
  if (silhouetteGenres.includes(worldStyle)) return 6;
  // Vampire / Urban Noir ("modern") shares gothic vampire & occult silhouettes
  // while preserving a slight tie-break edge for exact "modern" silhouettes.
  if (worldStyle === "modern" && silhouetteGenres.includes("gothic")) return 5;
  return 0;
}

function scoreSilhouetteTags(
  tags: readonly string[],
  classification: EntityVisualClassification,
): number {
  let score = 0;
  for (const tag of tags) {
    const lowerTag = tag.toLowerCase();
    if (classification.labelTokens.has(lowerTag)) score += 8;
    if (classification.kindTokens.has(lowerTag)) score += 6;
    if (classification.titleTokens.has(lowerTag)) score += 5;
    if (classification.proseTokens.has(lowerTag)) score += 2;
  }
  return score;
}

function scoreSilhouetteCandidate(
  silhouette: SilhouetteDefinition,
  classification: EntityVisualClassification,
  demographic: ReadonlySet<string>,
): number {
  let score = 0;

  if (
    classification.category &&
    silhouette.category === classification.category
  ) {
    score += 10;
  }

  score += scoreWorldStyleMatch(silhouette.genres, classification.worldStyle);
  score += scoreSilhouetteTags(silhouette.tags, classification);

  if (
    (silhouette.gender === "female" || silhouette.gender === "male") &&
    hasGenderSignal(classification, demographic, silhouette.gender)
  ) {
    score += 7;
  }

  return score;
}

/**
 * Deterministically resolves the best silhouette for an entity using the shared
 * guarded visual classifier and permissive fallback policy.
 * If `entity.silhouette` is set and valid, returns it immediately.
 */
export function resolveEntitySilhouette(
  entity: SilhouetteInferenceInput,
  options?: SilhouetteInferenceOptions,
): SilhouetteDefinition {
  if (entity.silhouette) {
    const direct = SILHOUETTE_MAP.get(entity.silhouette);
    if (direct) return direct;
  }

  const classification = classifyEntityForVisuals(entity, options);
  const demographic = new Set(classification.typedCues?.demographicCues ?? []);

  let bestSilhouette: SilhouetteDefinition = SILHOUETTE_MAP.get(
    "generic-humanoid-unknown",
  )!;
  let highestScore = -1;

  for (const silhouette of SILHOUETTES) {
    if (
      classification.category &&
      silhouette.category !== classification.category
    ) {
      continue;
    }

    const score = scoreSilhouetteCandidate(
      silhouette,
      classification,
      demographic,
    );
    if (score > highestScore) {
      highestScore = score;
      bestSilhouette = silhouette;
    }
  }

  return bestSilhouette;
}
