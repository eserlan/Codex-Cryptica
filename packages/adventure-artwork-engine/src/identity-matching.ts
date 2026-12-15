import type { ArtworkAsset } from "./catalogue";
import {
  BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
  MAX_CULTURAL_HERITAGE_VALUES,
  MAX_HAIR_COLOUR_VALUES,
  MAX_NATIONALITY_VALUES,
  resolveIdentityTerm,
  type CompiledNpcIdentityVocabulary,
} from "./npc-identity-vocabulary";
import type { ApprovedNpcIdentityHandoff } from "./npc-identity-schema";

export type NpcIdentityFacetStatus =
  | "explicit"
  | "unspecified"
  | "ambiguous"
  | "contradictory";

export interface NpcIdentityQuery {
  readonly nationality?: readonly string[];
  readonly nationalityStatus?: NpcIdentityFacetStatus;
  readonly culturalHeritage?: readonly string[];
  readonly culturalHeritageStatus?: NpcIdentityFacetStatus;
  readonly complexion?: string | null;
  readonly complexionStatus?: NpcIdentityFacetStatus;
  readonly hairColour?: readonly string[];
  readonly hairColourStatus?: NpcIdentityFacetStatus;
  readonly hairTexture?: string | null;
  readonly hairTextureStatus?: NpcIdentityFacetStatus;
}

export interface ApprovedAssetIdentity {
  readonly reviewState: "approved" | "adjusted";
  readonly nationality: readonly string[];
  readonly culturalHeritage: readonly string[];
  readonly complexion: string | null;
  readonly hairColour: readonly string[];
  readonly hairTexture: string | null;
}

export type IdentityCoverageStatus =
  | "not-requested"
  | "unlabelled"
  | "partial"
  | "complete";

type VisualFeatureCompatibility =
  | "uncompared"
  | "exact"
  | "adjacent"
  | "incompatible";

export interface EvaluatedNpcIdentity {
  readonly conflict: boolean;
  readonly bonus: number;
  readonly adjacentVisualMatches: number;
  readonly matchedVisualIdentity: readonly string[];
  readonly missingVisualIdentity: readonly string[];
  readonly matchedCulturalContext: readonly string[];
  readonly missingCulturalContext: readonly string[];
  readonly identityCoverage: IdentityCoverageStatus;
}

const COMPLEXION_TONE_BAND: Readonly<Record<string, number>> = {
  pale: 0,
  fair: 1,
  rosy: 1,
  olive: 2,
  golden: 2,
  tan: 2,
  "medium-brown": 3,
  "dark-brown": 4,
  deep: 4,
};

const HAIR_COLOUR_ADJACENT: Readonly<Record<string, readonly string[]>> = {
  black: ["dark-brown"],
  "dark-brown": ["black", "brown"],
  brown: ["dark-brown", "light-brown", "auburn"],
  "light-brown": ["brown", "dirty-blonde", "auburn"],
  auburn: ["red", "brown", "light-brown"],
  red: ["auburn"],
  blonde: ["dirty-blonde"],
  "dirty-blonde": ["blonde", "light-brown"],
  grey: ["silver", "white"],
  silver: ["grey", "white"],
  white: ["grey", "silver"],
};

const HAIR_TEXTURE_ADJACENT: Readonly<Record<string, readonly string[]>> = {
  straight: ["wavy", "fine"],
  wavy: ["straight", "curly", "fine", "coarse"],
  curly: ["wavy", "coily", "coarse", "braided"],
  coily: ["curly", "braided", "locs", "coarse"],
  braided: ["coily", "locs", "curly"],
  locs: ["coily", "braided", "coarse"],
  coarse: ["wavy", "curly", "coily", "locs"],
  fine: ["straight", "wavy"],
  cropped: ["bald"],
  bald: ["cropped"],
};

function resolveList(
  raw: readonly string[] | undefined,
  dimension: "nationality" | "culturalHeritage" | "hairColour",
  max: number,
  vocab: CompiledNpcIdentityVocabulary,
): string[] {
  const seen = new Set<string>();
  for (const item of raw ?? []) {
    const term = resolveIdentityTerm(dimension, item, vocab);
    if (term) seen.add(term);
    if (seen.size >= max) break;
  }
  return [...seen].sort();
}

function resolveSingle(
  raw: string | null | undefined,
  dimension: "complexion" | "hairColour" | "hairTexture",
  vocab: CompiledNpcIdentityVocabulary,
): string | null {
  if (typeof raw !== "string") return null;
  return resolveIdentityTerm(dimension, raw, vocab) ?? null;
}

/** Projects an `ApprovedNpcIdentityHandoff` into a matcher `NpcIdentityQuery`. */
export function npcIdentityQueryFromDemand(
  demand: ApprovedNpcIdentityHandoff | undefined,
): NpcIdentityQuery | undefined {
  if (!demand) return undefined;
  return {
    nationality: [...demand.nationality.values],
    nationalityStatus: demand.nationality.status,
    culturalHeritage: [...demand.culturalHeritage.values],
    culturalHeritageStatus: demand.culturalHeritage.status,
    complexion: demand.visualAppearance.complexion.value,
    complexionStatus: demand.visualAppearance.complexion.status,
    hairColour: [...demand.visualAppearance.hairColour.values],
    hairColourStatus: demand.visualAppearance.hairColour.status,
    hairTexture: demand.visualAppearance.hairTexture.value,
    hairTextureStatus: demand.visualAppearance.hairTexture.status,
  };
}

/**
 * Reads approved/adjusted `#5963` identity metadata from an approved, active NPC asset.
 * Ignores `unverified` reviews and never reads `provenance.visualIdentity` prose.
 */
export function readApprovedAssetIdentity(
  asset: ArtworkAsset,
  vocab: CompiledNpcIdentityVocabulary = BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
): ApprovedAssetIdentity | null {
  if (
    asset.type !== "npc" ||
    asset.withdrawn ||
    asset.review.status !== "approved"
  ) {
    return null;
  }
  const identityReview = asset.review.identityReview;
  if (
    !identityReview ||
    (identityReview.reviewState !== "approved" &&
      identityReview.reviewState !== "adjusted")
  ) {
    return null;
  }
  const intended = asset.provenance.intendedIdentity?.facets;
  const natFacet = intended?.nationality;
  const heritageFacet = intended?.culturalHeritage;
  const visible = identityReview.visibleFeatures;
  const hairColourTerm = resolveSingle(visible.hairColour, "hairColour", vocab);
  return {
    reviewState: identityReview.reviewState,
    nationality:
      natFacet?.requirement === "requested" && natFacet.status === "explicit"
        ? resolveList(
            natFacet.values,
            "nationality",
            MAX_NATIONALITY_VALUES,
            vocab,
          )
        : [],
    culturalHeritage:
      heritageFacet?.requirement === "requested" &&
      heritageFacet.status === "explicit"
        ? resolveList(
            heritageFacet.values,
            "culturalHeritage",
            MAX_CULTURAL_HERITAGE_VALUES,
            vocab,
          )
        : [],
    complexion: resolveSingle(visible.complexion, "complexion", vocab),
    hairColour: hairColourTerm ? [hairColourTerm] : [],
    hairTexture: resolveSingle(visible.hairTexture, "hairTexture", vocab),
  };
}

function complexionCompatibility(
  queryVal: string,
  assetVal: string,
): VisualFeatureCompatibility {
  if (queryVal === assetVal) return "exact";
  const qBand = COMPLEXION_TONE_BAND[queryVal];
  const aBand = COMPLEXION_TONE_BAND[assetVal];
  if (qBand === undefined || aBand === undefined) {
    return (queryVal === "ashen" && assetVal === "rosy") ||
      (queryVal === "rosy" && assetVal === "ashen")
      ? "incompatible"
      : "uncompared";
  }
  return Math.abs(qBand - aBand) <= 1 ? "adjacent" : "incompatible";
}

function listCompatibility(
  queryValues: readonly string[],
  assetValues: readonly string[],
  adjacentMap: Readonly<Record<string, readonly string[]>>,
): VisualFeatureCompatibility {
  if (queryValues.some((q) => assetValues.includes(q))) return "exact";
  if (
    queryValues.some((q) =>
      assetValues.some((a) => adjacentMap[q]?.includes(a)),
    )
  ) {
    return "adjacent";
  }
  return "incompatible";
}

function visualFeatureCompatibility(
  dimension: "complexion" | "hairColour" | "hairTexture",
  queryValues: readonly string[],
  assetValues: readonly string[],
): VisualFeatureCompatibility {
  if (!queryValues.length || !assetValues.length) return "uncompared";
  if (dimension === "complexion") {
    return complexionCompatibility(queryValues[0]!, assetValues[0]!);
  }
  return listCompatibility(
    queryValues,
    assetValues,
    dimension === "hairColour" ? HAIR_COLOUR_ADJACENT : HAIR_TEXTURE_ADJACENT,
  );
}

interface ActiveQueryFacets {
  readonly nationality: readonly string[];
  readonly culturalHeritage: readonly string[];
  readonly complexion: readonly string[];
  readonly hairColour: readonly string[];
  readonly hairTexture: readonly string[];
}

function activeQueryFacets(
  query: NpcIdentityQuery | undefined,
  vocab: CompiledNpcIdentityVocabulary,
): ActiveQueryFacets {
  const complexion =
    query?.complexionStatus === "explicit"
      ? resolveSingle(query.complexion, "complexion", vocab)
      : null;
  const hairTexture =
    query?.hairTextureStatus === "explicit"
      ? resolveSingle(query.hairTexture, "hairTexture", vocab)
      : null;
  return {
    nationality:
      query?.nationalityStatus === "explicit"
        ? resolveList(
            query.nationality,
            "nationality",
            MAX_NATIONALITY_VALUES,
            vocab,
          )
        : [],
    culturalHeritage:
      query?.culturalHeritageStatus === "explicit"
        ? resolveList(
            query.culturalHeritage,
            "culturalHeritage",
            MAX_CULTURAL_HERITAGE_VALUES,
            vocab,
          )
        : [],
    complexion: complexion ? [complexion] : [],
    hairColour:
      query?.hairColourStatus === "explicit"
        ? resolveList(
            query.hairColour,
            "hairColour",
            MAX_HAIR_COLOUR_VALUES,
            vocab,
          )
        : [],
    hairTexture: hairTexture ? [hairTexture] : [],
  };
}

function labelAll(prefix: string, values: readonly string[]): string[] {
  return values.map((v) => `${prefix}:${v}`);
}

const NOT_REQUESTED: EvaluatedNpcIdentity = {
  conflict: false,
  bonus: 0,
  adjacentVisualMatches: 0,
  matchedVisualIdentity: [],
  missingVisualIdentity: [],
  matchedCulturalContext: [],
  missingCulturalContext: [],
  identityCoverage: "not-requested",
};

const VISUAL_WEIGHTS = {
  complexion: { exact: 10, adjacent: 4 },
  hairColour: { exact: 6, adjacent: 2 },
  hairTexture: { exact: 4, adjacent: 2 },
} as const;

function evaluateVisualFacets(
  active: ActiveQueryFacets,
  approved: ApprovedAssetIdentity,
):
  | { conflict: true }
  | {
      conflict: false;
      bonus: number;
      adjacentVisualMatches: number;
      matchedVisualIdentity: string[];
      missingVisualIdentity: string[];
    } {
  const matchedVisualIdentity: string[] = [];
  const missingVisualIdentity: string[] = [];
  let bonus = 0;
  let adjacentVisualMatches = 0;

  const visualChecks: ReadonlyArray<
    readonly [
      "complexion" | "hairColour" | "hairTexture",
      readonly string[],
      readonly string[],
    ]
  > = [
    [
      "complexion",
      active.complexion,
      approved.complexion ? [approved.complexion] : [],
    ],
    ["hairColour", active.hairColour, approved.hairColour],
    [
      "hairTexture",
      active.hairTexture,
      approved.hairTexture ? [approved.hairTexture] : [],
    ],
  ];

  for (const [dim, qVals, aVals] of visualChecks) {
    if (!qVals.length) continue;
    const compat = visualFeatureCompatibility(dim, qVals, aVals);
    if (compat === "incompatible") return { conflict: true };
    if (compat === "uncompared") {
      missingVisualIdentity.push(...labelAll(dim, qVals));
      continue;
    }
    bonus += VISUAL_WEIGHTS[dim][compat];
    if (compat === "adjacent") adjacentVisualMatches += 1;
    const matched =
      dim === "hairColour" && compat === "exact"
        ? qVals.filter((v) => aVals.includes(v))
        : aVals;
    matchedVisualIdentity.push(...labelAll(dim, matched));
  }
  return {
    conflict: false,
    bonus,
    adjacentVisualMatches,
    matchedVisualIdentity,
    missingVisualIdentity,
  };
}

function evaluateCulturalFacets(
  active: ActiveQueryFacets,
  approved: ApprovedAssetIdentity,
) {
  const matchedCulturalContext: string[] = [];
  const missingCulturalContext: string[] = [];
  let bonus = 0;
  for (const [dim, qVals, aVals] of [
    ["nationality", active.nationality, approved.nationality],
    ["culturalHeritage", active.culturalHeritage, approved.culturalHeritage],
  ] as const) {
    if (!qVals.length) continue;
    let matchedCount = 0;
    for (const q of qVals) {
      if (aVals.includes(q)) {
        matchedCulturalContext.push(`${dim}:${q}`);
        matchedCount += 1;
      } else {
        missingCulturalContext.push(`${dim}:${q}`);
      }
    }
    if (matchedCount > 0) bonus += matchedCount * 5;
    else if (aVals.length > 0) bonus -= 2;
  }
  return { bonus, matchedCulturalContext, missingCulturalContext };
}

/** Evaluates reviewed NPC visual features and cultural context without conflating them. */
export function evaluateNpcIdentity(
  asset: ArtworkAsset,
  query: NpcIdentityQuery | undefined,
  vocab: CompiledNpcIdentityVocabulary = BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
): EvaluatedNpcIdentity {
  if (asset.type !== "npc" || !query) return NOT_REQUESTED;
  const active = activeQueryFacets(query, vocab);
  const requestedVisual = [
    ...labelAll("complexion", active.complexion),
    ...labelAll("hairColour", active.hairColour),
    ...labelAll("hairTexture", active.hairTexture),
  ];
  const requestedCultural = [
    ...labelAll("nationality", active.nationality),
    ...labelAll("culturalHeritage", active.culturalHeritage),
  ];
  if (!requestedVisual.length && !requestedCultural.length) {
    return NOT_REQUESTED;
  }

  const approved = readApprovedAssetIdentity(asset, vocab);
  if (!approved) {
    return {
      conflict: false,
      bonus: 0,
      adjacentVisualMatches: 0,
      matchedVisualIdentity: [],
      missingVisualIdentity: requestedVisual,
      matchedCulturalContext: [],
      missingCulturalContext: requestedCultural,
      identityCoverage: "unlabelled",
    };
  }

  const visual = evaluateVisualFacets(active, approved);
  if (visual.conflict) {
    return { ...NOT_REQUESTED, conflict: true, identityCoverage: "partial" };
  }
  const cultural = evaluateCulturalFacets(active, approved);
  const identityCoverage: IdentityCoverageStatus =
    visual.missingVisualIdentity.length === 0 &&
    cultural.missingCulturalContext.length === 0 &&
    visual.adjacentVisualMatches === 0
      ? "complete"
      : "partial";

  return {
    conflict: false,
    bonus: visual.bonus + cultural.bonus,
    adjacentVisualMatches: visual.adjacentVisualMatches,
    matchedVisualIdentity: visual.matchedVisualIdentity.sort(),
    missingVisualIdentity: visual.missingVisualIdentity.sort(),
    matchedCulturalContext: cultural.matchedCulturalContext.sort(),
    missingCulturalContext: cultural.missingCulturalContext.sort(),
    identityCoverage,
  };
}

/** Ensures core primary and demographic satisfaction outranks identity bonuses. */
export function npcCoreSatisfactionComparison(
  type: ArtworkAsset["type"],
  candidate: {
    missingPrimary: readonly string[];
    missingDemographic: readonly string[];
    identityCoverage: IdentityCoverageStatus;
  },
  best: {
    missingPrimary: readonly string[];
    missingDemographic: readonly string[];
    identityCoverage: IdentityCoverageStatus;
  },
): boolean | null {
  if (type !== "npc") return null;
  if (
    candidate.identityCoverage === "not-requested" &&
    best.identityCoverage === "not-requested"
  )
    return null;
  const cMissP = candidate.missingPrimary.length;
  const bMissP = best.missingPrimary.length;
  const cMissD = candidate.missingDemographic.length;
  const bMissD = best.missingDemographic.length;
  if ((cMissP + cMissD === 0) !== (bMissP + bMissD === 0)) {
    return cMissP + cMissD === 0;
  }
  if (cMissP === bMissP && cMissD !== bMissD) return cMissD < bMissD;
  return null;
}
