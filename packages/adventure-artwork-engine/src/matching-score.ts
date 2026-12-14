import type { ArtworkAsset } from "./catalogue";
import { isNpcAncestryCue, isNpcGenericRoleCue } from "./cues";
import type { CueEvidence } from "./matching";

/** Weight of one matched NPC visual feature. Below a demographic (12), so a
 * feature can break a tie between portraits but never outrank identity. */
const FEATURE_SCORE = 6;

function scoreNpcPrimary(cue: string): number {
  if (isNpcAncestryCue(cue)) return 8;
  if (isNpcGenericRoleCue(cue)) return 64;
  return 256;
}

export function scoreEvidence(
  asset: ArtworkAsset,
  evidence: CueEvidence,
  identityBonus = 0,
): number {
  const {
    matchedPrimary,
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
  const counted = new Set(matchedPrimary);
  const secondaryCount = (values: readonly string[]) =>
    values.filter((cue) => !counted.has(cue)).length;
  return (
    primaryScore +
    secondaryCount(matchedSetting) * 4 +
    secondaryCount(matchedMood) * 2 +
    secondaryCount(matchedTime) * 4 +
    matchedDemographic.length * 12 +
    matchedFeature.length * FEATURE_SCORE +
    identityBonus -
    (asset.primaryCues.length - matchedPrimary.length)
  );
}
