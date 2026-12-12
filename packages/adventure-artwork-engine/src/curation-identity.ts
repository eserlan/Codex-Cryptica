import type { ArtworkDemandType } from "./demand-telemetry";
import { partitionVisualCues } from "./visual-cues";
import {
  isNpcAgeCue,
  isNpcAncestryCue,
  isNpcGenderCue,
  isNpcGenericRoleCue,
  isWeatherCue,
  isLightingCue,
  isMoodCue,
} from "./cues";
import { isCreatureFamily, isCreatureSpecies } from "./creature-cues";
import { validMonsterIdentity } from "./monster-matching";

export interface CurationIdentity {
  archetype: string;
  requiredPrimary: string[];
  requiredDemographic: string[];
  optionalCues: string[];
}

function npcArchetype(
  primary: readonly string[],
  demographic: readonly string[],
): string | null {
  if (
    [isNpcAncestryCue, isNpcAgeCue, isNpcGenderCue].some(
      (rule) => [...primary, ...demographic].filter(rule).length > 1,
    )
  )
    return null;
  const roles = primary.filter((cue) => !isNpcAncestryCue(cue));
  const specific = roles.filter((cue) => !isNpcGenericRoleCue(cue));
  const anchors = specific.length ? specific : roles;
  return anchors.length === 1 ? anchors[0]! : null;
}

function monsterArchetype(primary: readonly string[]): string | null {
  if (!validMonsterIdentity(primary)) return null;
  return (
    primary.find(isCreatureSpecies) ??
    primary.find((cue) => cue !== "creature" && isCreatureFamily(cue)) ??
    null
  );
}

// Physical destinations take precedence over the geographical context around
// them, while weather/lighting define reusable atmosphere subjects. These are
// curation grouping rules only; every mandatory matcher facet is retained.
const builtPlaces = new Set([
  "town-hall",
  "castle",
  "temple",
  "tavern",
  "market",
  "farm",
  "harbour",
  "road",
  "space-station",
  "starship",
  "laboratory",
  "industrial",
  "ruins",
]);

function placeArchetype(primary: readonly string[]): string | null {
  const places = primary.filter((cue) => builtPlaces.has(cue));
  return (places.length ? places : primary).join("+") || null;
}

function atmosphereArchetype(primary: readonly string[]): string | null {
  if (!primary.some((cue) => cue !== "day")) return null;
  for (const category of [isWeatherCue, isLightingCue, isMoodCue]) {
    const anchors = primary.filter(category);
    if (anchors.length) return anchors.join("+");
  }
  return primary.join("+");
}

function archetypeOf(
  type: ArtworkDemandType,
  primary: readonly string[],
  demographic: readonly string[],
): string | null {
  switch (type) {
    case "npc":
      return npcArchetype(primary, demographic);
    case "monster":
      return monsterArchetype(primary);
    case "atmosphere":
      return atmosphereArchetype(primary);
    case "location":
      return placeArchetype(primary);
    default:
      return primary.length ? primary.join("+") : null;
  }
}

const sorted = (cues: readonly string[]) => [...new Set(cues)].sort();

/** Use the same typed facets as matching. Optional setting/mood/time never
 * creates another NPC/monster/scene archetype. Ambiguous identity needs review. */
export function curationIdentity(
  type: ArtworkDemandType,
  knownCues: readonly string[],
  demographicCues: readonly string[],
): CurationIdentity | null {
  const typed = partitionVisualCues(type, knownCues);
  const requiredPrimary = sorted(typed.primaryCues);
  const requiredDemographic = sorted([
    ...typed.demographicCues,
    ...demographicCues,
  ]);
  const archetype = archetypeOf(type, requiredPrimary, requiredDemographic);
  if (!archetype) return null;
  const mandatory = new Set([...requiredPrimary, ...requiredDemographic]);
  const optionalCues = sorted([
    ...typed.settingCues,
    ...typed.moodCues,
    ...typed.timeCues,
    ...(typed.featureCues ?? []),
  ]).filter((cue) => !mandatory.has(cue));
  return { archetype, requiredPrimary, requiredDemographic, optionalCues };
}

/** Conservative metadata coverage estimate. A more specific observed variant
 * can cover a less-specific request; conflicting hard facets never merge. */
export function coversIdentity(
  proposal: CurationIdentity,
  request: CurationIdentity,
): boolean {
  return (
    request.requiredPrimary.every((cue) =>
      proposal.requiredPrimary.includes(cue),
    ) &&
    request.requiredDemographic.every((cue) =>
      proposal.requiredDemographic.includes(cue),
    )
  );
}
