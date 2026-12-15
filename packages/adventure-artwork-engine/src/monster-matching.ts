import {
  isCreatureAnchor,
  isCreatureCue,
  isCreatureFamily,
  isCreatureSize,
  isCreatureSpecies,
} from "./creature-cues";
import {
  classifyMonsterCue,
  hasMonsterConflict,
  isOpenMonsterCue,
  monsterAnatomySignature,
  signaturesCompatible,
} from "./monster-anatomy";

const specificFamily = (cue: string) =>
  isCreatureFamily(cue) && cue !== "creature";

function hasRequiredMonsterAnchor(cues: readonly string[]): boolean {
  return cues.some(
    (cue) =>
      (isCreatureAnchor(cue) && cue !== "creature") ||
      (isOpenMonsterCue(cue) && classifyMonsterCue(cue) === "required"),
  );
}

export function validMonsterIdentity(cues: readonly string[]): boolean {
  if (
    !cues.every(
      (cue) =>
        isCreatureCue(cue) ||
        isOpenMonsterCue(cue) ||
        classifyMonsterCue(cue) === "preferred",
    )
  ) {
    return false;
  }
  if (!hasRequiredMonsterAnchor(cues)) return false;
  if (
    cues.filter(isCreatureSpecies).length > 1 ||
    cues.filter(specificFamily).length > 1 ||
    cues.filter(isCreatureSize).length > 1
  ) {
    return false;
  }
  return !hasMonsterConflict(monsterAnatomySignature(cues));
}

/** An unknown species or relational anatomy must never be replaced by an arbitrary member of its family or wrong counts/placements. */
export function compatibleMonsterIdentity(
  requested: readonly string[],
  available: readonly string[],
  unmapped?: boolean,
): boolean {
  if (!validMonsterIdentity(requested) || !validMonsterIdentity(available)) {
    return false;
  }
  if (unmapped) return false;

  const species = requested.find(isCreatureSpecies);
  const family = requested.find(specificFamily);
  const assetSpecies = available.find(isCreatureSpecies);
  const assetFamily = available.find(specificFamily);
  if (species !== assetSpecies) return false;
  if (family && assetFamily !== family) return false;

  const reqSig = monsterAnatomySignature(requested);
  const availSig = monsterAnatomySignature(available);
  if (!signaturesCompatible(reqSig, availSig)) return false;

  if (
    !species &&
    reqSig.requiredOpenCues.length === 0 &&
    availSig.requiredOpenCues.length > 0
  ) {
    return false;
  }

  return requested
    .filter(
      (cue) =>
        cue !== "creature" &&
        !isCreatureSpecies(cue) &&
        !specificFamily(cue) &&
        classifyMonsterCue(cue) === "required",
    )
    .every((cue) => available.includes(cue));
}
