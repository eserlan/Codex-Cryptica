import {
  assemblePortraitPromptText,
  preserveRequestedContextInSubject,
} from "../../schema/src/npc-portrait-identity";
import type { ArtworkAsset, IntendedPortraitComposition } from "./catalogue";
import {
  inspectPortraitCollectionCoverage,
  type PortraitCollectionCoverage,
} from "./portrait-diversity-coverage";
import {
  extractExplicitPortraitConstraints,
  GENERAL_POSE_IDS,
  LIGHTING_LABELS,
  ROLE_POSE_POOL,
  type ExplicitPortraitConstraints,
  type PortraitProposalInput,
} from "./portrait-diversity-roles";
import {
  genreStyleBucket,
  PORTRAIT_AGES,
  PORTRAIT_CAMERA_ANGLES,
  PORTRAIT_EXPRESSIONS,
  PORTRAIT_FRAMINGS,
  PORTRAIT_GENDER_PRESENTATIONS,
  PORTRAIT_LIGHTING_MOODS,
  PORTRAIT_PHYSIQUES,
  PORTRAIT_POSES,
  type GenreStyleBucket,
  type PortraitAxisOption,
  type PortraitLightingOption,
  type PortraitPoseOption,
} from "./portrait-diversity-tables";

export {
  PORTRAIT_AGES,
  PORTRAIT_CAMERA_ANGLES,
  PORTRAIT_EXPRESSIONS,
  PORTRAIT_FRAMINGS,
  PORTRAIT_GENDER_PRESENTATIONS,
  PORTRAIT_LIGHTING_MOODS,
  PORTRAIT_PHYSIQUES,
  PORTRAIT_POSES,
  type GenreStyleBucket,
  type PortraitAxisOption,
  type PortraitLightingOption,
  type PortraitPoseOption,
} from "./portrait-diversity-tables";
export {
  extractExplicitPortraitConstraints,
  type ExplicitPortraitConstraints,
  type PortraitProposalInput,
} from "./portrait-diversity-roles";
export {
  inspectPortraitCollectionCoverage,
  type PortraitCollectionCoverage,
} from "./portrait-diversity-coverage";

export interface PortraitCompositionOptions {
  readonly catalogue?: readonly ArtworkAsset[];
  readonly variantIndex?: number;
  readonly seed?: string;
  readonly lockedAxes?: Partial<
    Pick<IntendedPortraitComposition, "age" | "physique" | "genderPresentation">
  >;
}

export type PortraitCompositionAxis =
  keyof Required<IntendedPortraitComposition>;

export interface PortraitCompositionChip {
  readonly axis: PortraitCompositionAxis;
  readonly axisLabel: string;
  readonly value: string;
  readonly label: string;
}

export interface PortraitCompositionPlan {
  readonly composition: Required<IntendedPortraitComposition>;
  readonly genreBucket: GenreStyleBucket;
  readonly explicit: ExplicitPortraitConstraints;
  readonly clauses: {
    readonly pose: string;
    readonly framing: string;
    readonly cameraAngle: string;
    readonly expression: string;
    readonly age: string | null;
    readonly physique: string;
    readonly genderPresentation: string | null;
    readonly lightingMood: string | null;
  };
  readonly chips: readonly PortraitCompositionChip[];
}

function hashFnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function rankAndPick<T extends { readonly id: string }>(
  options: readonly T[],
  scoreOf: (option: T) => number,
  seed: string,
  axis: string,
  index: number,
): T {
  const ordered = [...options].sort(
    (a, b) =>
      scoreOf(a) - scoreOf(b) ||
      hashFnv1a(`${seed}:${axis}:${a.id}`) -
        hashFnv1a(`${seed}:${axis}:${b.id}`),
  );
  return ordered[index % ordered.length]!;
}

const OWN_BEARING_POSE_ID = "own-bearing";

/** The pose the character's own bearing cues describe, if they have any. */
function ownBearingPose(
  proposal: PortraitProposalInput,
): PortraitPoseOption | null {
  if (!proposal.bearingCues?.length) return null;
  const cues = proposal.bearingCues.map((cue) => cue.replaceAll("-", " "));
  const prompt = `in their own posture and gesture: ${cues.join(", ")}`;
  return {
    id: OWN_BEARING_POSE_ID,
    label: "Own bearing",
    // Tighter crops would cut off the hands.
    incompatibleFramings: ["close-up", "medium-close"],
    prompt: { tech: prompt, historical: prompt },
  };
}

function resolvePosePool(
  explicit: ExplicitPortraitConstraints,
): readonly PortraitPoseOption[] {
  const byId = new Map(PORTRAIT_POSES.map((pose) => [pose.id, pose]));
  const rolePoseIds: string[] = [];
  for (const role of explicit.roles) {
    for (const poseId of ROLE_POSE_POOL[role] ?? []) {
      if (!rolePoseIds.includes(poseId)) rolePoseIds.push(poseId);
    }
  }
  const initialIds = rolePoseIds.length > 0 ? rolePoseIds : GENERAL_POSE_IDS;
  const filterBySetting = (ids: readonly string[]) =>
    ids
      .map((id) => byId.get(id))
      .filter((pose): pose is PortraitPoseOption => {
        if (!pose) return false;
        if (explicit.setting === "exterior" && pose.interiorOnly) return false;
        return true;
      });

  const filtered = filterBySetting(initialIds);
  if (filtered.length > 0) return filtered;
  const fallback = filterBySetting(GENERAL_POSE_IDS);
  return fallback.length > 0 ? fallback : PORTRAIT_POSES;
}

function resolveFramingPool(
  pose: PortraitPoseOption,
): readonly PortraitAxisOption[] {
  const blocked = new Set(pose.incompatibleFramings ?? []);
  const compatible = PORTRAIT_FRAMINGS.filter((item) => !blocked.has(item.id));
  return compatible.length > 0 ? compatible : PORTRAIT_FRAMINGS;
}

function resolvePhysiquePool(
  explicit: ExplicitPortraitConstraints,
): readonly PortraitAxisOption[] {
  if (explicit.ancestry === "dwarf") {
    return PORTRAIT_PHYSIQUES.filter((item) => item.id !== "lean-wiry");
  }
  if (explicit.ancestry === "elf") {
    return PORTRAIT_PHYSIQUES.filter(
      (item) => item.id !== "broad-stocky" && item.id !== "heavy-set",
    );
  }
  return PORTRAIT_PHYSIQUES;
}

function applyLockedAxis(
  pool: readonly PortraitAxisOption[],
  lockedId: string | undefined,
): readonly PortraitAxisOption[] {
  if (!lockedId) return pool;
  const matched = pool.filter((item) => item.id === lockedId);
  return matched.length > 0 ? matched : pool;
}

function resolveAgePool(
  explicit: ExplicitPortraitConstraints,
  lockedAgeId: string | undefined,
): readonly PortraitAxisOption[] {
  if (explicit.age) {
    return PORTRAIT_AGES.filter((item) => item.id === explicit.age);
  }
  const selectableAges = PORTRAIT_AGES.filter(
    (item) =>
      (item.id !== "child" || lockedAgeId === "child") &&
      (item.id !== "teen" || lockedAgeId === "teen"),
  );
  return applyLockedAxis(selectableAges, lockedAgeId);
}

function resolveLightingPool(
  explicit: ExplicitPortraitConstraints,
): readonly PortraitLightingOption[] {
  const filtered = PORTRAIT_LIGHTING_MOODS.filter((option) => {
    if (explicit.setting === "exterior" && option.interiorOnly) return false;
    if (explicit.setting === "interior" && option.exteriorOnly) return false;
    if (explicit.daypart === "day" && option.dayCompatible === false) {
      return false;
    }
    if (explicit.daypart === "night" && option.nightCompatible === false) {
      return false;
    }
    return true;
  });
  return filtered.length > 0 ? filtered : PORTRAIT_LIGHTING_MOODS;
}

function labelFor(
  value: string,
  table: readonly { id: string; label: string }[],
): string {
  return (
    table.find((item) => item.id === value)?.label ?? value.replaceAll("-", " ")
  );
}

function buildChips(
  composition: Required<IntendedPortraitComposition>,
  lightingLabel: string,
): PortraitCompositionChip[] {
  return [
    {
      axis: "pose",
      axisLabel: "Pose",
      value: composition.pose,
      label: labelFor(composition.pose, PORTRAIT_POSES),
    },
    {
      axis: "framing",
      axisLabel: "Framing",
      value: composition.framing,
      label: labelFor(composition.framing, PORTRAIT_FRAMINGS),
    },
    {
      axis: "cameraAngle",
      axisLabel: "Angle",
      value: composition.cameraAngle,
      label: labelFor(composition.cameraAngle, PORTRAIT_CAMERA_ANGLES),
    },
    {
      axis: "expression",
      axisLabel: "Expression",
      value: composition.expression,
      label: labelFor(composition.expression, PORTRAIT_EXPRESSIONS),
    },
    {
      axis: "age",
      axisLabel: "Age",
      value: composition.age,
      label: labelFor(composition.age, PORTRAIT_AGES),
    },
    {
      axis: "physique",
      axisLabel: "Build",
      value: composition.physique,
      label: labelFor(composition.physique, PORTRAIT_PHYSIQUES),
    },
    {
      axis: "genderPresentation",
      axisLabel: "Presentation",
      value: composition.genderPresentation,
      label: labelFor(
        composition.genderPresentation,
        PORTRAIT_GENDER_PRESENTATIONS,
      ),
    },
    {
      axis: "lightingMood",
      axisLabel: "Lighting",
      value: composition.lightingMood,
      label: lightingLabel,
    },
  ];
}

function selectLighting(
  explicit: ExplicitPortraitConstraints,
  coverage: PortraitCollectionCoverage,
  genreBucket: GenreStyleBucket,
  seed: string,
  variantIndex: number,
): { id: string; label: string; prompt: string | null } {
  if (explicit.lighting) {
    return {
      id: explicit.lighting,
      label: LIGHTING_LABELS[explicit.lighting] ?? explicit.lighting,
      prompt: null,
    };
  }
  const picked = rankAndPick(
    resolveLightingPool(explicit),
    (candidate) => coverage.lightingMoodCounts[candidate.id] ?? 0,
    seed,
    "lightingMood",
    variantIndex,
  );
  return {
    id: picked.id,
    label: picked.label,
    prompt: picked.prompt[genreBucket],
  };
}

function resolvePromptClause(
  options: readonly { id: string; prompt: string }[],
  id: string,
): string {
  return (
    options.find((item) => item.id === id)?.prompt ?? id.replaceAll("-", " ")
  );
}

/** Builds a `PortraitCompositionPlan` directly from an explicit 8-axis composition and proposal. */
export function planForNpcComposition(
  proposal: PortraitProposalInput,
  composition: Required<IntendedPortraitComposition>,
): PortraitCompositionPlan {
  const genreBucket = genreStyleBucket(proposal.genre);
  const explicit = extractExplicitPortraitConstraints(proposal);
  const pose =
    composition.pose === OWN_BEARING_POSE_ID
      ? ownBearingPose(proposal)
      : PORTRAIT_POSES.find((item) => item.id === composition.pose);
  const lightingOption = PORTRAIT_LIGHTING_MOODS.find(
    (item) => item.id === composition.lightingMood,
  );
  const lightingLabel =
    lightingOption?.label ??
    LIGHTING_LABELS[composition.lightingMood] ??
    composition.lightingMood.replaceAll("-", " ");

  return {
    composition,
    genreBucket,
    explicit,
    clauses: {
      pose: pose?.prompt[genreBucket] ?? composition.pose.replaceAll("-", " "),
      framing: resolvePromptClause(PORTRAIT_FRAMINGS, composition.framing),
      cameraAngle: resolvePromptClause(
        PORTRAIT_CAMERA_ANGLES,
        composition.cameraAngle,
      ),
      expression: resolvePromptClause(
        PORTRAIT_EXPRESSIONS,
        composition.expression,
      ),
      age: explicit.age
        ? null
        : resolvePromptClause(PORTRAIT_AGES, composition.age),
      physique: resolvePromptClause(PORTRAIT_PHYSIQUES, composition.physique),
      genderPresentation: explicit.genderPresentation
        ? null
        : resolvePromptClause(
            PORTRAIT_GENDER_PRESENTATIONS,
            composition.genderPresentation,
          ),
      lightingMood: explicit.lighting
        ? null
        : (lightingOption?.prompt[genreBucket] ?? null),
    },
    chips: buildChips(composition, lightingLabel),
  };
}

/** Plans a deterministic, role-compatible, genre-appropriate and collection-aware composition across all 8 portrait axes. */
export function planNpcPortraitComposition(
  proposal: PortraitProposalInput,
  options: PortraitCompositionOptions = {},
): PortraitCompositionPlan {
  const genreBucket = genreStyleBucket(proposal.genre);
  const explicit = extractExplicitPortraitConstraints(proposal);
  const coverage = inspectPortraitCollectionCoverage(
    options.catalogue ?? [],
    proposal.genre,
  );
  const rawVariantIndex = options.variantIndex ?? 0;
  const variantIndex = Number.isFinite(rawVariantIndex)
    ? Math.max(0, Math.floor(rawVariantIndex))
    : 0;
  const seed =
    options.seed ??
    (proposal.key?.trim() ||
      [
        proposal.genre,
        proposal.archetype,
        proposal.requiredPrimary.join("+"),
        proposal.requiredDemographic.join("+"),
      ].join(":"));

  const ownPose = ownBearingPose(proposal);
  const posePool = ownPose ? [ownPose] : resolvePosePool(explicit);
  const pose = rankAndPick(
    posePool,
    (candidate) => {
      const framings = resolveFramingPool(candidate);
      const minPairCount = Math.min(
        ...framings.map(
          (f) => coverage.poseFramingCounts[`${candidate.id}|${f.id}`] ?? 0,
        ),
      );
      return (coverage.poseCounts[candidate.id] ?? 0) * 10 + minPairCount * 20;
    },
    seed,
    "pose",
    variantIndex,
  );

  const framingPool = resolveFramingPool(pose);
  // One fixed pose never cycles, so every variant already moves the framing.
  const framingShift = ownPose ? 0 : Math.floor(variantIndex / posePool.length);
  const framing = rankAndPick(
    framingPool,
    (candidate) =>
      (coverage.framingCounts[candidate.id] ?? 0) * 8 +
      (coverage.poseFramingCounts[`${pose.id}|${candidate.id}`] ?? 0) * 20,
    seed,
    "framing",
    variantIndex + framingShift,
  );

  const angleShift = Math.floor(variantIndex / framingPool.length);
  const cameraAngle = rankAndPick(
    PORTRAIT_CAMERA_ANGLES,
    (candidate) =>
      (coverage.cameraAngleCounts[candidate.id] ?? 0) * 8 +
      (coverage.angleFramingCounts[`${candidate.id}|${framing.id}`] ?? 0) * 18,
    seed,
    "cameraAngle",
    variantIndex + angleShift,
  );

  const expression = rankAndPick(
    applyLockedAxis(PORTRAIT_EXPRESSIONS, explicit.expression ?? undefined),
    (candidate) => coverage.expressionCounts[candidate.id] ?? 0,
    seed,
    "expression",
    variantIndex,
  );

  const age = rankAndPick(
    resolveAgePool(explicit, options.lockedAxes?.age),
    (candidate) => coverage.ageCounts[candidate.id] ?? 0,
    seed,
    "age",
    variantIndex,
  );

  const physique = rankAndPick(
    applyLockedAxis(
      resolvePhysiquePool(explicit),
      options.lockedAxes?.physique,
    ),
    (candidate) => coverage.physiqueCounts[candidate.id] ?? 0,
    seed,
    "physique",
    variantIndex,
  );

  const baseGenderPool = explicit.genderPresentation
    ? PORTRAIT_GENDER_PRESENTATIONS.filter(
        (item) => item.id === explicit.genderPresentation,
      )
    : PORTRAIT_GENDER_PRESENTATIONS;
  const genderPresentation = rankAndPick(
    applyLockedAxis(baseGenderPool, options.lockedAxes?.genderPresentation),
    (candidate) => coverage.genderPresentationCounts[candidate.id] ?? 0,
    seed,
    "genderPresentation",
    variantIndex,
  );

  const lighting = selectLighting(
    explicit,
    coverage,
    genreBucket,
    seed,
    variantIndex,
  );

  const composition: Required<IntendedPortraitComposition> = {
    pose: pose.id,
    framing: framing.id,
    cameraAngle: cameraAngle.id,
    expression: expression.id,
    age: age.id,
    physique: physique.id,
    genderPresentation: genderPresentation.id,
    lightingMood: lighting.id,
  };

  return {
    composition,
    genreBucket,
    explicit,
    clauses: {
      pose: pose.prompt[genreBucket],
      framing: framing.prompt,
      cameraAngle: cameraAngle.prompt,
      expression: expression.prompt,
      age: explicit.age ? null : age.prompt,
      physique: physique.prompt,
      genderPresentation: explicit.genderPresentation
        ? null
        : genderPresentation.prompt,
      lightingMood: lighting.prompt,
    },
    chips: buildChips(composition, lighting.label),
  };
}

const SUBJECT_AGE_WORD_RE =
  /\b(child|kid|teen|teenager|adolescent|youth|young|adult|aged|elder|elderly|senior|middle[- ]aged)\b/i;
const SUBJECT_GENDER_WORD_RE =
  /\b(female|male|androgynous|woman|man|non[- ]?binary)\b/i;

/** Formats an NPC portrait prompt from a proposal, subject line and diversity plan without duplicating explicit cues. */
export function formatNpcPortraitPrompt(
  proposal: PortraitProposalInput,
  subjectText: string,
  options: PortraitCompositionOptions = {},
): { prompt: string; plan: PortraitCompositionPlan } {
  const plan = planNpcPortraitComposition(proposal, options);
  const baseSubject =
    subjectText.trim() ||
    proposal.archetype.replaceAll("+", " ").replaceAll("-", " ") ||
    "character";
  const subject = preserveRequestedContextInSubject(proposal, baseSubject);

  const ageClause =
    plan.clauses.age && !SUBJECT_AGE_WORD_RE.test(subject)
      ? plan.clauses.age
      : null;

  const genderClause =
    plan.clauses.genderPresentation && !SUBJECT_GENDER_WORD_RE.test(subject)
      ? plan.clauses.genderPresentation
      : null;

  const prompt = assemblePortraitPromptText(
    proposal.genre,
    plan.clauses.lightingMood,
    [
      subject,
      ageClause,
      genderClause,
      plan.clauses.physique,
      plan.clauses.expression,
      plan.clauses.pose,
      plan.clauses.framing,
      plan.clauses.cameraAngle,
    ],
  );
  return { prompt, plan };
}
