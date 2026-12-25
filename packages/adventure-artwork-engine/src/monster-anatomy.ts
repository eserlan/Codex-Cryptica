import {
  isCreatureAnchor,
  isCreatureCue,
  isCreatureFamily,
  isCreatureForm,
  isCreatureSize,
  normalizeCreatureCue,
} from "./creature-cues";
import {
  isArtworkCue,
  isKnownArtworkCue,
  isMoodCue,
  isNpcDemographicCue,
  isSettingCue,
  isTimeCue,
  lookupArtworkAlias,
  type ArtworkAliases,
} from "./cues";
import { isCreatureBearingCue } from "./creature-bearing";
import {
  isMonsterDetailCue,
  namesCommonKind,
  NUMBER_WORDS,
} from "./monster-details";
import { NON_CUE_META_LABELS } from "./static-lexicon";

export type MonsterCueTier = "required" | "preferred" | "optional" | "setting";

const TIER_PRIORITY: Readonly<Record<MonsterCueTier, number>> = {
  required: 0,
  setting: 1,
  preferred: 2,
  optional: 3,
};

const MAX_MONSTER_WORDS = 6;
const SAFE_MONSTER_PHRASE = /^[a-z]+(?:[ -][a-z]+)*$/;

const STRUCTURAL_ANATOMY_RE =
  /(?:^|-)(?:head|heads|headed|skull|face|faces|snout|beak|maw|jaw|jaws|horn|horns|horned|antler|antlers|antlered|crest|forebody|hindbody|torso|thorax|abdomen|carapace|shell|spine|spinal|tail|tails|tailed|wing|wings|winged|wingless|limb|limbs|limbed|leg|legs|legged|arm|arms|armed|hoof|hooves|hoofed|claw|claws|clawed|talon|talons|taloned|pincer|pincers|tentacle|tentacles|tentacled|fin|fins|finned|fang|fangs|fanged|tusk|tusks|tusked|gill|gills|eye|eyes|eyed|mandible|mandibles|stinger|proboscis|neck|necks|total)$/;

const COUNT_COMPOUND_RE =
  /^(?:one|single|sole|two|twin|dual|double|three|triple|tri|four|quad|five|six|seven|eight|nine|ten|twelve|many|multi|multiple)-(?:head|heads|headed|eye|eyes|eyed|arm|arms|armed|leg|legs|legged|wing|wings|winged|tail|tails|tailed|horn|horns|horned|tentacle|tentacles|limbed|limb|limbs|claw|claws|jaw|jaws|mouth|mouths|neck|necks|face|faces|segment|segments|ring|rings)(?:-[a-z]+)*$/;

const PREFERRED_MONSTER_CUES: ReadonlySet<string> = new Set([
  "sapient",
  "observant",
  "cunning",
  "feral",
  "docile",
  "serene",
  "predatory",
  "regal",
  "curious",
  "ancient",
  "blind",
  "vigilant",
  "stoic",
  "playful",
  "territorial",
  "solitary",
  "brooding",
  "alert",
  "bioluminescent",
  "translucent",
  "iridescent",
  "chitinous",
  "luminous",
  "phosphorescent",
  "ethereal",
  "crystalline",
  "scarred",
  "weathered",
  "mottled",
  "striped",
  "spotted",
  "speckled",
  "dappled",
  "banded",
  "marbled",
  "glossy",
  "matte",
  "rusty",
  "tarnished",
  "scorched",
  "charred",
  "mossy",
  "barnacle-encrusted",
  "lichen-crusted",
  "frost-rimed",
  "ash-dusted",
]);

const PREFERRED_SUFFIX_RE =
  /-(?:fur|pelt|hide|skin|coat|plumage|flanks|scales|scaled|chitin|markings|stripes|striped|spots|spotted|mottled|patina|sheen|colour|color|tint|hue|dappled|freckled|feathers|covered|encrusted|dusted|rimed|shimmer|aura|glow|mist|haze|smoke|steam|vapour|vapor|spores|sparks|embers|flame|frost|static|crackling|ripple|radiance|halo|halos|trail|wreathed|drip|oozing)$/;

const EXCLUSIVE_BODY_PLANS: ReadonlyMap<string, string> = new Map([
  ["quadruped", "quadruped"],
  ["four-legged", "quadruped"],
  ["biped", "biped"],
  ["bipedal", "biped"],
  ["two-legged", "biped"],
  ["hexapod", "hexapod"],
  ["six-legged", "hexapod"],
  ["octopod", "octopod"],
  ["eight-legged", "octopod"],
  ["serpentine", "serpentine"],
  ["amorphous", "amorphous"],
  ["centauroid", "centauroid"],
]);

export const isOpenMonsterCue = (cue: string): boolean =>
  isArtworkCue(cue) && !isKnownArtworkCue(cue) && !isCreatureCue(cue);

/**
 * Normalizes a structured monster input (category, size, habitat, or relational
 * visual cue) into canonical lowercase kebab-case cue(s), expanding safe
 * space-separated anatomy phrases up to 6 words and 64 chars with zero digits.
 */
export function normalizeMonsterCue(
  raw: string,
  aliases?: ArtworkAliases,
): string[] {
  const collapsed = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!collapsed || /\d/.test(collapsed)) return [];

  const creature = normalizeCreatureCue(collapsed);
  if (creature.length > 0) return creature;

  const aliased = lookupArtworkAlias(collapsed, aliases);
  if (aliased !== undefined) {
    const target = aliased.trim().toLowerCase();
    // Do not map monster temperament cues like "ancient" to NPC demographic "aged".
    if (
      isArtworkCue(target) &&
      !NON_CUE_META_LABELS.has(target) &&
      !(collapsed === "ancient" && isNpcDemographicCue(target))
    ) {
      return [target];
    }
    if (collapsed !== "ancient") return [];
  }

  if (!SAFE_MONSTER_PHRASE.test(collapsed)) return [];
  const words = collapsed.split(/[ -]+/).filter(Boolean);
  if (words.length > MAX_MONSTER_WORDS) return [];
  const kebab = collapsed.replace(/ /g, "-");
  if (!isArtworkCue(kebab) || NON_CUE_META_LABELS.has(kebab)) return [];
  return [kebab];
}

export function classifyMonsterCue(cue: string): MonsterCueTier {
  if (isSettingCue(cue) && !isTimeCue(cue)) return "setting";
  if (isMoodCue(cue) || isTimeCue(cue)) return "optional";
  if (isCreatureBearingCue(cue) || isMonsterDetailCue(cue)) return "preferred";
  if (
    isCreatureAnchor(cue) ||
    isCreatureSize(cue) ||
    isCreatureForm(cue) ||
    COUNT_COMPOUND_RE.test(cue) ||
    STRUCTURAL_ANATOMY_RE.test(cue) ||
    cue.includes("-headed-")
  ) {
    return "required";
  }
  if (PREFERRED_MONSTER_CUES.has(cue) || PREFERRED_SUFFIX_RE.test(cue)) {
    return "preferred";
  }
  return "required";
}

export function classifyMonsterCues(cues: readonly string[]): {
  required: string[];
  preferred: string[];
  optional: string[];
  setting: string[];
} {
  const required: string[] = [];
  const preferred: string[] = [];
  const optional: string[] = [];
  const setting: string[] = [];
  for (const cue of cues) {
    const tier = classifyMonsterCue(cue);
    if (tier === "required") required.push(cue);
    else if (tier === "preferred") preferred.push(cue);
    else if (tier === "setting") setting.push(cue);
    else optional.push(cue);
  }
  return { required, preferred, optional, setting };
}

/** Pose and temperament go first among the details, so a creature with many
 * cues does not lose them to the cue limit. */
const cuePriority = (cue: string): number =>
  TIER_PRIORITY[classifyMonsterCue(cue)] -
  (isCreatureBearingCue(cue) ? 0.5 : 0);

export function compareMonsterCuePriority(a: string, b: string): number {
  return cuePriority(a) - cuePriority(b);
}

/** Whether a cue says what the creature is: "wolf", "three-pale-wraiths",
 * "wraith-trio". */
const namesCreature = (cue: string): boolean =>
  !isCreatureFamily(cue) &&
  namesCommonKind(cue.replace(/-(?:pair|trio|group|pack|swarm)$/, "")) &&
  classifyMonsterCue(cue) === "required";

const identityRank = (cue: string): number => {
  if (namesCreature(cue)) return 0;
  if (isCreatureFamily(cue)) return 1;
  return isCreatureSize(cue) ? 2 : 3;
};

/** The same cues with kind first, then family and size, then everything else. */
export const monsterIdentityFirst = (cues: readonly string[]): string[] =>
  [...cues].sort((a, b) => identityRank(a) - identityRank(b));

/** Just the kind, family and size; every cue when none names the kind. */
export const monsterIdentityCues = (cues: readonly string[]): string[] => {
  const ordered = monsterIdentityFirst(cues);
  return cues.some(namesCreature)
    ? ordered.filter((cue) => identityRank(cue) < 3)
    : ordered;
};

/** A cue naming a counted or structural body part, such as "bone-antlers". */
export const isDefiningAnatomyCue = (cue: string): boolean =>
  classifyMonsterCue(cue) === "required" &&
  (COUNT_COMPOUND_RE.test(cue) || STRUCTURAL_ANATOMY_RE.test(cue));

export interface MonsterAnatomySignature {
  readonly headCount?: number;
  readonly headCountConflict: boolean;
  readonly winged?: boolean;
  readonly wingConflict: boolean;
  readonly bodyPlan?: string;
  readonly bodyPlanConflict: boolean;
  readonly hasHeadPlacement: boolean;
  readonly requiredOpenCues: readonly string[];
}

function parseHeadCountCue(cue: string): number | undefined {
  if (cue === "headless") return 0;
  const match = /^([a-z]+)-(?:heads?-total|headed)$/.exec(cue);
  return match ? NUMBER_WORDS.get(match[1]!) : undefined;
}

function isHeadPartCue(cue: string): boolean {
  return (
    /(?:^|-)(?:head|heads|skull|face|faces)$/.test(cue) ||
    cue.includes("-headed-")
  );
}

function isWingCue(cue: string): boolean {
  if (cue === "winged") return true;
  const match = /^([a-z]+)-(?:winged|wings?)$/.exec(cue);
  return Boolean(match && (NUMBER_WORDS.get(match[1]!) ?? 1) > 0);
}

function collectAnatomySignals(cues: readonly string[]) {
  const headCounts = new Set<number>();
  const bodyPlans = new Set<string>();
  const requiredOpenCues: string[] = [];
  let hasWinged = false;
  let hasWingless = false;
  let hasHeadPlacement = false;

  for (const cue of cues) {
    const count = parseHeadCountCue(cue);
    if (count !== undefined) headCounts.add(count);
    else if (isHeadPartCue(cue)) hasHeadPlacement = true;

    hasWingless ||= cue === "wingless";
    hasWinged ||= cue !== "wingless" && isWingCue(cue);

    const plan = EXCLUSIVE_BODY_PLANS.get(cue);
    if (plan) bodyPlans.add(plan);

    if (isOpenMonsterCue(cue) && classifyMonsterCue(cue) === "required") {
      requiredOpenCues.push(cue);
    }
  }
  return {
    headCounts,
    bodyPlans,
    requiredOpenCues,
    hasWinged,
    hasWingless,
    hasHeadPlacement,
  };
}

export function monsterAnatomySignature(
  cues: readonly string[],
): MonsterAnatomySignature {
  const signals = collectAnatomySignals(cues);
  return {
    headCount:
      signals.headCounts.size === 1 ? [...signals.headCounts][0] : undefined,
    headCountConflict:
      signals.headCounts.size > 1 ||
      (signals.headCounts.has(0) && signals.hasHeadPlacement),
    winged:
      signals.hasWinged !== signals.hasWingless ? signals.hasWinged : undefined,
    wingConflict: signals.hasWinged && signals.hasWingless,
    bodyPlan:
      signals.bodyPlans.size === 1 ? [...signals.bodyPlans][0] : undefined,
    bodyPlanConflict: signals.bodyPlans.size > 1,
    hasHeadPlacement: signals.hasHeadPlacement,
    requiredOpenCues: signals.requiredOpenCues,
  };
}

export function hasMonsterConflict(sig: MonsterAnatomySignature): boolean {
  return sig.headCountConflict || sig.wingConflict || sig.bodyPlanConflict;
}

export function signaturesCompatible(
  requested: MonsterAnatomySignature,
  available: MonsterAnatomySignature,
): boolean {
  if (hasMonsterConflict(requested) || hasMonsterConflict(available)) {
    return false;
  }
  if (
    requested.headCount !== undefined &&
    available.headCount !== undefined &&
    requested.headCount !== available.headCount
  ) {
    return false;
  }
  if (
    requested.bodyPlan !== undefined &&
    available.bodyPlan !== undefined &&
    requested.bodyPlan !== available.bodyPlan
  ) {
    return false;
  }
  if (
    requested.winged !== undefined &&
    available.winged !== undefined &&
    requested.winged !== available.winged
  ) {
    return false;
  }
  return true;
}
