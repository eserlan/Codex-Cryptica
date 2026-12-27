import {
  isNpcAgeCue,
  isNpcGenderCue,
  normalizeArtworkCue,
} from "@codex/adventure-artwork-engine/cues";
import {
  sanitizePublicGeneratorCues,
  suppressCoveredComponentCues,
} from "@codex/adventure-artwork-engine/public-generator-cues";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import type {
  PublicGeneratorSubject,
  PublicSubjectType,
} from "./generator-artwork-subjects";

type GenderCue = "female" | "male" | "androgynous";
type AgeCue = "young" | "adult" | "aged";

/**
 * Extracts canonical demographic cues (`GENDER_CUES` / `AGE_CUES`) from labels
 * or visual cues via open alias resolution without widening `DEMOGRAPHIC_CUES`.
 */
export function extractDemographicCues(
  labels: readonly unknown[],
): Array<GenderCue | AgeCue> {
  const cues = labels
    .filter((raw): raw is string => typeof raw === "string")
    .map((raw) => normalizeArtworkCue(raw))
    .filter((cue): cue is string => cue !== undefined);
  const gender = cues.find(isNpcGenderCue) as GenderCue | undefined;
  const age = cues.find(isNpcAgeCue) as AgeCue | undefined;
  return [...(gender ? [gender] : []), ...(age ? [age] : [])];
}

/**
 * Scrubs curated fields and untrusted model `visualCues` against title,
 * explicit blocked names, prose proper names, and `userText`.
 */
export function scrubCuratedAndVisual(
  type: PublicSubjectType,
  curatedFields: readonly unknown[],
  visualCues: readonly unknown[] | undefined,
  output: GeneratorOutput,
  userText: readonly string[],
  blockedNames: readonly unknown[],
  allowSpaceToKebab = false,
  customConceptText: readonly string[] = [],
): string[] {
  return sanitizePublicGeneratorCues({
    type,
    curatedFields,
    visualCues,
    title: output.title,
    blockedNames,
    generatedText: [output.title, output.summary, output.content, output.lore],
    userText,
    ...(customConceptText.length > 0 ? { customConceptText } : {}),
    ...(allowSpaceToKebab ? { allowSpaceToKebab } : {}),
  });
}

export type CategorizedCueFields = Pick<
  PublicGeneratorSubject,
  "featureCues" | "settingCues" | "moodCues" | "timeCues"
>;

const CATEGORIZED_FIELD_PAIRS = [
  ["features", "featureCues"],
  ["setting", "settingCues"],
  ["mood", "moodCues"],
  ["time", "timeCues"],
] as const;

/**
 * Scrubs and normalises grouped `features`, `setting`, `mood`, and `time` cue
 * buckets for a single subject projection.
 */
export function collectCategorizedFields(
  type: PublicSubjectType,
  groups: GeneratorOutput["visualCueGroups"],
  output: GeneratorOutput,
  userText: readonly string[],
  customConceptText: readonly string[] = [],
): CategorizedCueFields {
  if (!groups) return {};
  const result: CategorizedCueFields = {};
  for (const [groupKey, subjectKey] of CATEGORIZED_FIELD_PAIRS) {
    const values = groups[groupKey];
    if (!values?.length) continue;
    const scrubbed = scrubCuratedAndVisual(
      type,
      [],
      values,
      output,
      userText,
      [],
      true,
      customConceptText,
    ).filter((cue) => normalizeArtworkCue(cue) !== undefined);
    if (scrubbed.length) result[subjectKey] = scrubbed;
  }
  return result;
}

/**
 * Filters raw scrubbed cues to valid kebab-case slugs and removes demographic
 * gender/age tokens from non-monster `cues` so they stay in `demographicCues`.
 */
export function filterSubjectCues(
  type: PublicSubjectType,
  rawCues: readonly string[],
): string[] {
  return rawCues.filter((cue) => {
    if (normalizeArtworkCue(cue) === undefined) return false;
    return type === "monster" || (!isNpcGenderCue(cue) && !isNpcAgeCue(cue));
  });
}

/**
 * Suppresses redundant sub-span component cues on non-monster subjects while
 * keeping monster relational anatomy cues intact.
 */
export function dedupeNonMonsterCues(
  type: PublicSubjectType,
  cues: readonly string[],
): string[] {
  return type === "monster" ? [...cues] : suppressCoveredComponentCues(cues);
}
