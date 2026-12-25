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
  isDefiningAnatomyCue,
  isOpenMonsterCue,
  monsterAnatomySignature,
  signaturesCompatible,
} from "./monster-anatomy";
import { monsterKind } from "./monster-details";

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

/** Whether `cues` name this cue, or the same kind of creature in other words. */
const describes = (cues: readonly string[], cue: string): boolean =>
  cues.includes(cue) ||
  cues.some((other) => monsterKind(other) === monsterKind(cue));

/** Anatomy that is simply normal, so a picture may show it unasked. */
const NORMAL_ANATOMY_RE = /^(?:wingless|four-legged.*|(?:one|single)-head.*)$/;

/** A picture must not show wings, horns or extra heads nobody asked for. */
const showsUnrequestedAnatomy = (
  requested: readonly string[],
  available: readonly string[],
): boolean =>
  available.some(
    (cue) =>
      isDefiningAnatomyCue(cue) &&
      !NORMAL_ANATOMY_RE.test(cue) &&
      !requested.includes(cue),
  );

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

  if (showsUnrequestedAnatomy(requested, available)) return false;

  // Without a stated size, "mouse-sized-cat" and "horse-sized-cat" must differ.
  const sizeStated = requested.some(isCreatureSize);
  return requested
    .filter(
      (cue) =>
        cue !== "creature" &&
        !isCreatureSpecies(cue) &&
        !specificFamily(cue) &&
        classifyMonsterCue(cue) === "required",
    )
    .every((cue) =>
      sizeStated ? describes(available, cue) : available.includes(cue),
    );
}
