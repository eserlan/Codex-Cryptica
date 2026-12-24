import type { ArtworkAsset } from "./catalogue";
import { isNpcAncestryCue, isNpcGenericRoleCue } from "./cues";
import type { CueEvidence } from "./matching";
import { isSpecificRole } from "./matching-compatibility";
import { KNOWN_ROLE_CUES } from "./static-lexicon";

/** Weight of one matched NPC visual feature. Below a demographic (12), so a
 * feature can break a tie between portraits but never outrank identity. */
const FEATURE_SCORE = 6;
const MONSTER_PREFERRED_SCORE = 6;

function scoreNpcPrimary(cue: string): number {
  if (isNpcAncestryCue(cue)) return 8;
  if (isNpcGenericRoleCue(cue)) return 64;
  return 256;
}

function isNpcIdentityCue(cue: string): boolean {
  return (
    isNpcAncestryCue(cue) ||
    isNpcGenericRoleCue(cue) ||
    KNOWN_ROLE_CUES.has(cue) ||
    isSpecificRole(cue)
  );
}

function unmatchedPrimaryPenalty(
  asset: ArtworkAsset,
  counted: ReadonlySet<string>,
): number {
  if (asset.type === "monster") {
    return asset.primaryCues.filter((cue) => !counted.has(cue)).length;
  }
  if (asset.type !== "npc") {
    return asset.primaryCues.length - counted.size;
  }
  // Only unmatched NPC identity cues (ancestry or role) penalize a portrait;
  // extra non-identity props/flavor cues must not block tied-match rotation.
  return asset.primaryCues.filter(
    (cue) => !counted.has(cue) && isNpcIdentityCue(cue),
  ).length;
}

export function scoreEvidence(
  asset: ArtworkAsset,
  evidence: CueEvidence,
  identityBonus = 0,
): number {
  const {
    matchedPrimary,
    matchedPreferred,
    matchedSetting,
    matchedMood,
    matchedTime,
    matchedDemographic,
    matchedFeature,
  } = evidence;
  const primaryScore =
    asset.type === "npc"
      ? matchedPrimary.reduce((total, cue) => total + scoreNpcPrimary(cue), 0)
      : matchedPrimary.length * 16;
  const counted = new Set([...matchedPrimary, ...matchedPreferred]);
  const secondaryCount = (values: readonly string[]) =>
    values.filter((cue) => !counted.has(cue)).length;
  return (
    primaryScore +
    matchedPreferred.length * MONSTER_PREFERRED_SCORE +
    secondaryCount(matchedSetting) * 4 +
    secondaryCount(matchedMood) * 2 +
    secondaryCount(matchedTime) * 4 +
    matchedDemographic.length * 12 +
    matchedFeature.length * FEATURE_SCORE +
    identityBonus -
    unmatchedPrimaryPenalty(asset, counted)
  );
}
