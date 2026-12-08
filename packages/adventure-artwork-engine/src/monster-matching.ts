import {
  isCreatureAnchor,
  isCreatureCue,
  isCreatureFamily,
  isCreatureForm,
  isCreatureSize,
  isCreatureSpecies,
} from "./creature-cues";

const specificFamily = (cue: string) =>
  isCreatureFamily(cue) && cue !== "creature";

export function validMonsterIdentity(cues: readonly string[]): boolean {
  return (
    cues.every(isCreatureCue) &&
    cues.some((cue) => isCreatureAnchor(cue) && cue !== "creature") &&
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
  if (family && assetFamily !== family) return false;
  return requested
    .filter((cue) => isCreatureSize(cue) || isCreatureForm(cue))
    .every((cue) => available.includes(cue));
}
