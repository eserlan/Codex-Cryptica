import type { ArtworkAsset } from "./catalogue";
import type { ArtworkDemandType } from "./demand-telemetry";
import {
  BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
  isSupportedIdentityTerm,
  NPC_IDENTITY_LIMITS,
  type CompiledNpcIdentityVocabulary,
} from "./npc-identity-vocabulary";
import {
  roleCueFromKnownCues,
  type IdentityDemandFacet,
} from "./vocabulary/identity-demand";
import { partitionVisualCues } from "./visual-cues";
import {
  isNpcAgeCue,
  isNpcAncestryCue,
  isNpcGenderCue,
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
  return roleCueFromKnownCues(primary) || null;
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

export type ProposalIdentityRequirement = "requested" | "optional" | "unknown";
export type ProposalIdentityVariantMode =
  | "requested-identity"
  | "representative-diversity"
  | "legacy-unknown";
export type ProposalIdentityFacetStatus =
  | "explicit"
  | "unspecified"
  | "ambiguous"
  | "contradictory"
  | "historical-unknown";

export interface ProposalIdentityFacetList {
  readonly requirement: ProposalIdentityRequirement;
  readonly values: readonly string[];
  readonly status: ProposalIdentityFacetStatus;
}

export interface ProposalIdentityFacetSingle {
  readonly requirement: ProposalIdentityRequirement;
  readonly value: string | null;
  readonly status: ProposalIdentityFacetStatus;
}

export interface ProposalIdentityAppearanceHint {
  readonly facet: "complexion" | "hairColour" | "hairTexture";
  readonly value: string;
}

export interface ProposalIdentityContext {
  readonly version: 1;
  readonly variantMode: ProposalIdentityVariantMode;
  readonly signalOrigin: "public-generator" | "unknown";
  readonly representativeVariantSuggested: boolean;
  readonly nonDeterministicContext: true;
  readonly facets: {
    readonly nationality: ProposalIdentityFacetList;
    readonly culturalHeritage: ProposalIdentityFacetList;
    readonly complexion: ProposalIdentityFacetSingle;
    readonly hairColour: ProposalIdentityFacetList;
    readonly hairTexture: ProposalIdentityFacetSingle;
  };
  /** Approved visual-appearance inspiration hints from coarseItems when demand is generic (never claims source nationality/heritage). */
  readonly representativeAppearanceHints?: readonly ProposalIdentityAppearanceHint[];
}

export interface ReviewedAssetIdentity {
  readonly nationality: readonly string[];
  readonly culturalHeritage: readonly string[];
  readonly complexion: string | null;
  readonly hairColour: readonly string[];
  readonly hairTexture: string | null;
}

function extractFacetArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object" && "values" in raw) {
    const { values } = raw as { values: unknown };
    if (Array.isArray(values)) return values;
  }
  return [];
}

function readMultiReviewedFacet(
  raw: unknown,
  facet: "nationality" | "culturalHeritage" | "hairColour",
  vocab: CompiledNpcIdentityVocabulary,
): string[] {
  const seen = new Set<string>();
  const max = NPC_IDENTITY_LIMITS.maxValuesPerDimension[facet];
  for (const item of extractFacetArray(raw)) {
    if (typeof item !== "string") continue;
    if (!isSupportedIdentityTerm(facet, item, vocab)) continue;
    seen.add(item);
    if (seen.size >= max) break;
  }
  return [...seen].sort();
}

function readSingleReviewedFacet(
  raw: unknown,
  facet: "complexion" | "hairTexture",
  vocab: CompiledNpcIdentityVocabulary,
): string | null {
  const candidate =
    typeof raw === "string"
      ? raw
      : raw && typeof raw === "object" && "value" in raw
        ? (raw as { value: unknown }).value
        : null;
  return typeof candidate === "string" &&
    isSupportedIdentityTerm(facet, candidate, vocab)
    ? candidate
    : null;
}

function compactReviewedIdentity(
  nationality: readonly string[],
  culturalHeritage: readonly string[],
  complexion: string | null,
  hairColour: readonly string[],
  hairTexture: string | null,
): ReviewedAssetIdentity | null {
  if (
    !nationality.length &&
    !culturalHeritage.length &&
    complexion === null &&
    !hairColour.length &&
    hairTexture === null
  ) {
    return null;
  }
  return {
    nationality,
    culturalHeritage,
    complexion,
    hairColour,
    hairTexture,
  };
}

function readLegacyReviewedRecord(
  record: Record<string, unknown>,
  vocab: CompiledNpcIdentityVocabulary,
): ReviewedAssetIdentity | null {
  return compactReviewedIdentity(
    readMultiReviewedFacet(record.nationality, "nationality", vocab),
    readMultiReviewedFacet(record.culturalHeritage, "culturalHeritage", vocab),
    readSingleReviewedFacet(record.complexion, "complexion", vocab),
    readMultiReviewedFacet(record.hairColour, "hairColour", vocab),
    readSingleReviewedFacet(record.hairTexture, "hairTexture", vocab),
  );
}

function readExplicitRequestedList(
  facet:
    | {
        readonly requirement: string;
        readonly status: string;
        readonly values: readonly string[];
      }
    | undefined,
  key: "nationality" | "culturalHeritage",
  vocab: CompiledNpcIdentityVocabulary,
): readonly string[] {
  if (
    !facet ||
    facet.requirement !== "requested" ||
    facet.status !== "explicit"
  ) {
    return [];
  }
  return readMultiReviewedFacet(facet, key, vocab);
}

function readOptionalVisibleSingle(
  raw: string | undefined,
  key: "complexion" | "hairTexture",
  vocab: CompiledNpcIdentityVocabulary,
): string | null {
  return raw ? readSingleReviewedFacet(raw, key, vocab) : null;
}

function readThreeLayerReviewedIdentity(
  asset: ArtworkAsset,
  vocab: CompiledNpcIdentityVocabulary,
): ReviewedAssetIdentity | null {
  const identityReview = asset.review.identityReview;
  const intendedIdentity = asset.provenance.intendedIdentity;
  if (
    (!identityReview && !intendedIdentity) ||
    identityReview?.reviewState === "unverified"
  ) {
    return null;
  }
  const visible = identityReview?.visibleFeatures;
  return compactReviewedIdentity(
    readExplicitRequestedList(
      intendedIdentity?.facets.nationality,
      "nationality",
      vocab,
    ),
    readExplicitRequestedList(
      intendedIdentity?.facets.culturalHeritage,
      "culturalHeritage",
      vocab,
    ),
    readOptionalVisibleSingle(visible?.complexion, "complexion", vocab),
    visible?.hairColour
      ? readMultiReviewedFacet([visible.hairColour], "hairColour", vocab)
      : [],
    readOptionalVisibleSingle(visible?.hairTexture, "hairTexture", vocab),
  );
}

/**
 * Strict structural reader for optional reviewed identity metadata on an asset.
 * Reads legacy `reviewedIdentity` or separated `#5963` `provenance.intendedIdentity`
 * + `review.identityReview.visibleFeatures`. Never scrapes `alt`, `prompt`,
 * `visualIdentity` prose, or fantasy ancestry / demographic tags.
 */
export function assetReviewedIdentity(
  asset: ArtworkAsset,
  vocab: CompiledNpcIdentityVocabulary = BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
): ReviewedAssetIdentity | null {
  if (asset.type !== "npc") return null;
  const legacy =
    (asset as { reviewedIdentity?: unknown }).reviewedIdentity ??
    (asset.provenance as { reviewedIdentity?: unknown }).reviewedIdentity;
  if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
    const parsed = readLegacyReviewedRecord(
      legacy as Record<string, unknown>,
      vocab,
    );
    if (parsed) return parsed;
  }
  return readThreeLayerReviewedIdentity(asset, vocab);
}

function baseFacets(
  status: "unspecified" | "historical-unknown",
): ProposalIdentityContext["facets"] {
  return {
    nationality: { requirement: "unknown", values: [], status },
    culturalHeritage: { requirement: "unknown", values: [], status },
    complexion: { requirement: "unknown", value: null, status },
    hairColour: { requirement: "unknown", values: [], status },
    hairTexture: { requirement: "unknown", value: null, status },
  };
}

export function legacyUnknownIdentityContext(
  status: "historical-unknown" | "unspecified" = "historical-unknown",
): ProposalIdentityContext {
  return {
    version: 1,
    variantMode: "legacy-unknown",
    signalOrigin: "unknown",
    representativeVariantSuggested: false,
    nonDeterministicContext: true,
    facets: baseFacets(status),
  };
}

export function requestedIdentityContext(
  facet: IdentityDemandFacet,
  value: string,
  options: { representativeVariantSuggested?: boolean } = {},
): ProposalIdentityContext {
  const facets = baseFacets("unspecified");
  const updatedFacets: ProposalIdentityContext["facets"] = {
    ...facets,
    ...(facet === "nationality"
      ? {
          nationality: {
            requirement: "requested" as const,
            values: [value],
            status: "explicit" as const,
          },
        }
      : facet === "culturalHeritage"
        ? {
            culturalHeritage: {
              requirement: "requested" as const,
              values: [value],
              status: "explicit" as const,
            },
          }
        : facet === "hairColour"
          ? {
              hairColour: {
                requirement: "requested" as const,
                values: [value],
                status: "explicit" as const,
              },
            }
          : facet === "complexion"
            ? {
                complexion: {
                  requirement: "requested" as const,
                  value,
                  status: "explicit" as const,
                },
              }
            : {
                hairTexture: {
                  requirement: "requested" as const,
                  value,
                  status: "explicit" as const,
                },
              }),
  };
  return {
    version: 1,
    variantMode: "requested-identity",
    signalOrigin: "public-generator",
    representativeVariantSuggested:
      options.representativeVariantSuggested ?? false,
    nonDeterministicContext: true,
    facets: updatedFacets,
  };
}

export function representativeIdentityContext(
  options: {
    status?: "unspecified" | "historical-unknown";
    hints?: readonly ProposalIdentityAppearanceHint[];
  } = {},
): ProposalIdentityContext {
  const facets = baseFacets(options.status ?? "unspecified");
  const uniqueHints: ProposalIdentityAppearanceHint[] = [];
  const seen = new Set<ProposalIdentityAppearanceHint["facet"]>();
  for (const hint of options.hints ?? []) {
    if (seen.has(hint.facet)) continue;
    seen.add(hint.facet);
    uniqueHints.push(hint);
  }
  const complexionHint = uniqueHints.find((h) => h.facet === "complexion");
  const hairColourHint = uniqueHints.find((h) => h.facet === "hairColour");
  const hairTextureHint = uniqueHints.find((h) => h.facet === "hairTexture");

  return {
    version: 1,
    variantMode: "representative-diversity",
    signalOrigin: "public-generator",
    representativeVariantSuggested: true,
    nonDeterministicContext: true,
    facets: {
      // Nationality and cultural heritage must never be invented from generic demand.
      nationality: facets.nationality,
      culturalHeritage: facets.culturalHeritage,
      complexion: complexionHint
        ? {
            requirement: "optional",
            value: complexionHint.value,
            status: "explicit",
          }
        : facets.complexion,
      hairColour: hairColourHint
        ? {
            requirement: "optional",
            values: [hairColourHint.value],
            status: "explicit",
          }
        : facets.hairColour,
      hairTexture: hairTextureHint
        ? {
            requirement: "optional",
            value: hairTextureHint.value,
            status: "explicit",
          }
        : facets.hairTexture,
    },
    ...(uniqueHints.length > 0
      ? { representativeAppearanceHints: uniqueHints }
      : {}),
  };
}

export function buildIdentityContextSummary(
  context: ProposalIdentityContext,
): string {
  const facetEntries = [
    ["nationality", context.facets.nationality.values],
    ["cultural heritage", context.facets.culturalHeritage.values],
    [
      "complexion",
      context.facets.complexion.value ? [context.facets.complexion.value] : [],
    ],
    ["hair colour", context.facets.hairColour.values],
    [
      "hair texture",
      context.facets.hairTexture.value
        ? [context.facets.hairTexture.value]
        : [],
    ],
  ] as const;
  return facetEntries
    .filter(([, vals]) => vals.length > 0)
    .map(([name, vals]) => `${name}: ${vals.join(", ")}`)
    .join("; ");
}
