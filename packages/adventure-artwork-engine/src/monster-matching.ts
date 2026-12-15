import {
  isCreatureAnchor,
  isCreatureCue,
  isCreatureFamily,
  isCreatureForm,
  isCreatureSize,
  isCreatureSpecies,
} from "./creature-cues";
import { isArtworkCue, isKnownArtworkCue } from "./cues";

const specificFamily = (cue: string) =>
  isCreatureFamily(cue) && cue !== "creature";

const isOpenMonsterCue = (cue: string) =>
  isArtworkCue(cue) && !isKnownArtworkCue(cue) && !isCreatureCue(cue);

export function validMonsterIdentity(cues: readonly string[]): boolean {
  return (
    cues.every((cue) => isCreatureCue(cue) || isOpenMonsterCue(cue)) &&
    cues.some(
      (cue) =>
        (isCreatureAnchor(cue) && cue !== "creature") || isOpenMonsterCue(cue),
    ) &&
    cues.filter(isCreatureSpecies).length <= 1 &&
    cues.filter(specificFamily).length <= 1 &&
    cues.filter(isCreatureSize).length <= 1
  );
}

/** An unknown species must never be replaced by an arbitrary member of its family. */
export function compatibleMonsterIdentity(
  requested: readonly string[],
  available: readonly string[],
  unmapped?: boolean,
): boolean {
  if (!validMonsterIdentity(requested) || !validMonsterIdentity(available))
    return false;
  if (unmapped) return false;
  const species = requested.find(isCreatureSpecies);
  const family = requested.find(specificFamily);
  const assetSpecies = available.find(isCreatureSpecies);
  const assetFamily = available.find(specificFamily);
  if (species !== assetSpecies) return false;
  const openRequested = requested.filter(isOpenMonsterCue);
  const openAvailable = available.filter(isOpenMonsterCue);
  if (
    openRequested.length > 0 &&
    !openRequested.every((cue) => available.includes(cue))
  ) {
    return false;
  }
  if (!species && openRequested.length === 0 && openAvailable.length > 0) {
    return false;
  }
  if (family && assetFamily !== family) return false;
  return requested
    .filter((cue) => isCreatureSize(cue) || isCreatureForm(cue))
    .every((cue) => available.includes(cue));
}
