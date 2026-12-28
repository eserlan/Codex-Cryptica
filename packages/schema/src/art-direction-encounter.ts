/**
 * Art Direction v2 — encounter detection.
 *
 * Encounters are saved as notes or events, whose strategies illustrate a
 * symbol or a disaster. An encounter picture has to show people in conflict.
 */

import { resolveCategoryId } from "./art-direction-catalogue";

const ENCOUNTER_TEXT_RE =
  /\bencounter type\b|\b(?:social|combat|exploration|environmental|mixed|roadside|urban|wilderness|random|optional|playable) encounter\b/i;

/** Sentences about running the game rather than about what is in the scene. */
const EDITORIAL_RE =
  /\b(?:system[- ]neutral|(?:social|combat|optional|playable|this) encounter|encounter type|predetermined|the (?:gm|dm|game master|players?|party|pcs?)|player characters?|worldbuilding|saving throws?|hit points|dc \d+|\d*d\d+)\b/i;

export interface ArtCategorySource {
  type?: string;
  categoryId?: string;
  kind?: string;
  labels?: readonly string[];
  /** Notes to read when neither kind nor labels say what the entry is. */
  text?: string;
}

/** Resolves an entry to an art category by what it depicts, not only its type. */
export function resolveEntityArtCategory(
  source: ArtCategorySource,
): string | undefined {
  const category = resolveCategoryId(source.categoryId || source.type);
  if (category && category !== "note" && category !== "event") return category;

  const markers = [source.kind, ...(source.labels || [])].map((marker) =>
    (marker || "").trim().toLowerCase(),
  );
  const isEncounter =
    markers.includes("encounter") || ENCOUNTER_TEXT_RE.test(source.text || "");
  return isEncounter ? "encounter" : category;
}

export function isEditorialSentence(sentence: string): boolean {
  return EDITORIAL_RE.test(sentence);
}
