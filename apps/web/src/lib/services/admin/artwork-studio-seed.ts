import {
  classifyMonsterCues,
  isCreatureBearingCue,
  isSoundCue,
  monsterGroupSize,
  monsterIdentityCues,
  monsterIdentityFirst,
  isKnownArtworkCue,
  isMoodCue,
  isNpcAgeCue,
  isNpcFeatureCue,
  isNpcGenderCue,
  isPortraitExpressionCue,
  partitionVisualCues,
  type IntendedPortraitComposition,
  type IntendedPortraitIdentity,
  type NpcVisualIdentityProvenance,
  type ReviewedPortraitIdentity,
} from "@codex/adventure-artwork-engine";
import {
  assembleNpcPortraitPrompt,
  buildNpcSubjectText,
  type NpcVisualIdentity,
  type PortraitCompositionPlan,
} from "@codex/adventure-artwork-engine/curation";
import {
  MAX_CATEGORY_CUES,
  isArtworkCue,
  validateOpenCatalogueAsset,
  type ArtworkCatalogueGenre,
  type ArtworkGapType,
  type IdentityHints,
  type OpenCatalogueAsset,
} from "@codex/adventure-artwork-engine/gaps-contract";
import type { ArtworkOrientation, ProposalIdentityContextData } from "schema";
import type { ArtworkGapRow } from "./artwork-gaps";
import { listFacet, singleFacet } from "./artwork-studio-cultural-context";
import {
  detailCues,
  toIntendedIdentityProvenance,
  type StudioIdentityProposal,
} from "./artwork-studio-identity";

const ARTWORK_MODEL = "gpt-image-2";

const ID_PREFIX: Record<ArtworkGapType, string> = {
  npc: "npc",
  location: "loc",
  scene: "scene",
  atmosphere: "atmo",
  monster: "monster",
};

export interface PublishedVariant {
  readonly key: string;
  readonly url: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly existed: boolean;
}

export interface StudioSeed {
  readonly key: string;
  readonly gapKey?: string;
  readonly type: ArtworkGapType;
  readonly genre: ArtworkCatalogueGenre;
  readonly primaryCues: readonly string[];
  readonly demographicCues: readonly string[];
  readonly settingCues: readonly string[];
  readonly moodCues: readonly string[];
  readonly timeCues: readonly string[];
  readonly featureCues: readonly string[];
  readonly excludes: readonly string[];
  readonly identityContext?: ProposalIdentityContextData;
  readonly alt?: string;
  readonly prompt?: string;
}

export function orientationFor(type: ArtworkGapType): ArtworkOrientation {
  return type === "npc" || type === "monster" ? "portrait" : "landscape";
}

export function parseCueInput(raw: string): {
  cues: string[];
  invalid: string[];
} {
  const cues: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const token of raw
    .split(/[\s,]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)) {
    if (seen.has(token)) continue;
    seen.add(token);
    if (isArtworkCue(token)) cues.push(token);
    else invalid.push(token);
  }
  return { cues, invalid };
}

export function parseStudioCrop(
  xRaw: string,
  yRaw: string,
): { x: number; y: number } | undefined {
  if (!xRaw.trim() && !yRaw.trim()) return undefined;
  const x = Number(xRaw);
  const y = Number(yRaw);
  return Number.isFinite(x) &&
    Number.isFinite(y) &&
    x >= 0 &&
    x <= 1 &&
    y >= 0 &&
    y <= 1
    ? { x, y }
    : undefined;
}

function identityHintsToContext(
  hints: IdentityHints | null | undefined,
): ProposalIdentityContextData | undefined {
  if (!hints) return undefined;
  return {
    version: 1,
    variantMode: "requested-identity",
    signalOrigin: "public-generator",
    representativeVariantSuggested: false,
    nonDeterministicContext: true,
    facets: {
      nationality: listFacet(hints.nationality),
      culturalHeritage: listFacet(hints.culturalHeritage),
      complexion: singleFacet(hints.complexion),
      hairColour: listFacet(hints.hairColour),
      hairTexture: singleFacet(hints.hairTexture),
    },
  };
}

function mergeNpcDemographicCues(
  persisted: readonly string[],
  partitioned: readonly string[],
  excluded: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  let hasGender = false;
  let hasAge = false;
  for (const cue of [...persisted, ...partitioned]) {
    if (excluded.has(cue)) continue;
    if (isNpcGenderCue(cue)) {
      if (hasGender) continue;
      hasGender = true;
      out.push(cue);
    } else if (isNpcAgeCue(cue)) {
      if (hasAge) continue;
      hasAge = true;
      out.push(cue);
    }
  }
  return out;
}

export function gapToStudioSeed(gap: ArtworkGapRow): StudioSeed {
  const isNpc = gap.type === "npc";
  const partitioned = partitionVisualCues(gap.type, gap.requestedCues);
  // OpenCatalogueAssetSchema forbids FEATURE_CUES in npc primaryCues (they must route to featureCues).
  const primaryCues =
    partitioned.primaryCues.length > 0
      ? partitioned.primaryCues
      : isNpc
        ? gap.requestedCues.filter((cue) => !isNpcFeatureCue(cue))
        : [...gap.requestedCues];

  const seen = new Set<string>(primaryCues);
  const demographicCues = isNpc
    ? mergeNpcDemographicCues(
        gap.demographicCues,
        partitioned.demographicCues,
        seen,
      )
    : [];
  for (const cue of demographicCues) seen.add(cue);

  const takeDisjoint = (
    persisted: readonly string[] | undefined,
    fallback: readonly string[],
    categoryCap: number,
    allowCue?: (cue: string) => boolean,
  ): string[] => {
    const out: string[] = [];
    for (const cue of [...(persisted ?? []), ...fallback]) {
      if (out.length >= categoryCap) break;
      if (seen.has(cue) || (allowCue && !allowCue(cue))) continue;
      seen.add(cue);
      out.push(cue);
    }
    return out;
  };

  const validNpcFeature = (cue: string) =>
    isNpcFeatureCue(cue) || !isKnownArtworkCue(cue);
  const notNpcFeature = (cue: string) => !isNpc || !isNpcFeatureCue(cue);
  const optionalCap = isNpc ? MAX_CATEGORY_CUES : 24;

  const featureCues = isNpc
    ? takeDisjoint(
        gap.featureCues,
        partitioned.featureCues ?? [],
        MAX_CATEGORY_CUES,
        validNpcFeature,
      )
    : [];
  const settingCues = takeDisjoint(
    gap.settingCues,
    partitioned.settingCues,
    optionalCap,
    notNpcFeature,
  );
  const moodCues = takeDisjoint(
    gap.moodCues,
    partitioned.moodCues,
    optionalCap,
    notNpcFeature,
  );
  const timeCues = takeDisjoint(
    gap.timeCues,
    partitioned.timeCues,
    optionalCap,
    notNpcFeature,
  );
  const identityContext = isNpc
    ? identityHintsToContext(gap.identityHints)
    : undefined;

  return {
    key: `gap:${gap.gapKey}`,
    gapKey: gap.gapKey,
    type: gap.type,
    genre: gap.genre,
    primaryCues:
      gap.type === "monster" ? monsterIdentityFirst(primaryCues) : primaryCues,
    demographicCues,
    settingCues,
    moodCues,
    timeCues,
    featureCues,
    excludes: [],
    ...(identityContext ? { identityContext } : {}),
  };
}

export function assetToStudioSeed(asset: OpenCatalogueAsset): StudioSeed {
  return {
    key: `clone:${asset.id}`,
    type: asset.type,
    genre: asset.genres[0] ?? "fantasy",
    primaryCues: [...asset.primaryCues],
    demographicCues: [...(asset.demographicCues ?? [])],
    settingCues: [...asset.settingCues],
    moodCues: [...asset.moodCues],
    timeCues: [...asset.timeCues],
    featureCues: [...(asset.featureCues ?? [])],
    excludes: [...asset.excludes],
    ...(asset.provenance.intendedIdentity
      ? {
          identityContext: asset.provenance
            .intendedIdentity as ProposalIdentityContextData,
        }
      : {}),
    alt: asset.alt,
    prompt: asset.provenance.prompt,
  };
}

export function blankStudioSeed(
  type: ArtworkGapType = "npc",
  genre: ArtworkCatalogueGenre = "fantasy",
): StudioSeed {
  return {
    key: `new:${type}:${genre}`,
    type,
    genre,
    primaryCues: [],
    demographicCues: [],
    settingCues: [],
    moodCues: [],
    timeCues: [],
    featureCues: [],
    excludes: [],
  };
}

/**
 * The posture and hands cues, which the generator only sends next to a named
 * expression. Older mood cues describe a tone, so they never set the pose.
 */
function seedBearingCues(seed: StudioSeed): string[] {
  if (seed.type !== "npc" || !seed.moodCues.some(isPortraitExpressionCue)) {
    return [];
  }
  return seed.moodCues.filter(
    (cue) => !isPortraitExpressionCue(cue) && !isMoodCue(cue),
  );
}

export function studioSeedToProposal(seed: StudioSeed): StudioIdentityProposal {
  const bearingCues = seedBearingCues(seed);
  return {
    key: seed.key,
    type: seed.type,
    genre: seed.genre,
    archetype: seed.primaryCues.join("+") || seed.type,
    requiredPrimary: [...seed.primaryCues],
    requiredDemographic: [...seed.demographicCues],
    optionalCues: [
      ...seed.settingCues,
      ...seed.moodCues,
      ...seed.timeCues,
      ...seed.featureCues,
    ],
    ...(bearingCues.length ? { bearingCues } : {}),
    ...(seed.identityContext ? { identityContext: seed.identityContext } : {}),
  };
}

export interface HousePromptOptions {
  readonly catalogue?: readonly OpenCatalogueAsset[];
  readonly variantIndex?: number;
  readonly identity?: NpcVisualIdentity | null;
  readonly composition?: Required<IntendedPortraitComposition>;
  readonly lockedAxes?: Partial<
    Pick<IntendedPortraitComposition, "age" | "physique" | "genderPresentation">
  >;
}

export function planNpcHousePrompt(
  seed: StudioSeed,
  options: HousePromptOptions = {},
): { prompt: string; plan: PortraitCompositionPlan } {
  const proposal = studioSeedToProposal(seed);
  return assembleNpcPortraitPrompt(
    proposal,
    buildNpcSubjectText(
      { ...proposal, optionalCues: detailCues(proposal) },
      {
        includeExplicitAppearance: !options.identity,
      },
    ),
    options as never,
  );
}

/** The creature's own temperament and pose, stated apart from its anatomy. */
function monsterBearing(seed: StudioSeed): string {
  const bearing = seed.primaryCues.filter(isCreatureBearingCue);
  return bearing.length
    ? ` Pose and temperament: ${bearing.map((cue) => cue.replaceAll("-", " ")).join(", ")}.`
    : "";
}

function formatMonsterSubject(seed: StudioSeed): string {
  const { required, preferred } = classifyMonsterCues(seed.primaryCues);
  return [
    ...required,
    ...preferred.filter((cue) => !isCreatureBearingCue(cue)),
    ...seed.settingCues,
    ...seed.moodCues,
    ...seed.timeCues,
  ]
    .filter((cue) => !isSoundCue(cue))
    .map((cue) => cue.replaceAll("-", " "))
    .join(", ")
    .trim();
}

function clampAltText(text: string, max = 240): string {
  if (text.length <= max) return text;
  const budget = max - 1;
  const slice = text.slice(0, budget);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > 24 ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,;\s-]+$/g, "")}.`;
}

export function housePrompt(
  seed: StudioSeed,
  options: HousePromptOptions = {},
): string {
  if (seed.type === "npc") return planNpcHousePrompt(seed, options).prompt;
  const tail = `Atmospheric lighting, cohesive ${seed.genre.replaceAll("-", " ")} palette. No text, watermarks, borders or UI.`;
  if (seed.type === "monster") {
    const subject = formatMonsterSubject(seed) || seed.type;
    const group = seed.primaryCues.some(monsterGroupSize)
      ? " Show the whole group together, every member full-body."
      : "";
    return `Painterly tabletop RPG creature illustration, vertical 3:4 portrait, clear full-body silhouette: ${subject}.${group}${monsterBearing(seed)} ${tail}`;
  }
  const subject =
    buildNpcSubjectText(studioSeedToProposal(seed)).trim() || seed.type;
  return `Painterly tabletop RPG environment illustration, wide 16:9 scene: ${subject}. ${tail}`;
}

export function suggestedAlt(seed: StudioSeed): string {
  const subject =
    seed.type === "monster"
      ? (() => {
          const { required, preferred } = classifyMonsterCues(seed.primaryCues);
          return [...required, ...preferred, ...seed.settingCues]
            .filter((cue) => !isSoundCue(cue))
            .map((cue) => cue.replaceAll("-", " "))
            .join(", ")
            .trim();
        })()
      : buildNpcSubjectText(studioSeedToProposal(seed)).trim();
  const genre = seed.genre.replaceAll("-", " ").trim();
  if (!subject) return "";
  const prefix =
    orientationFor(seed.type) === "portrait" ? "Portrait of" : "Scene of";
  return clampAltText(
    `${prefix} ${genre ? `${genre} ${subject}` : subject}.`,
    240,
  );
}

export const MAX_CATALOGUE_ID_LENGTH = 100;

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function truncateSlugAtHyphen(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  const cut = value.slice(0, maxLength + 1).lastIndexOf("-");
  return cut > 0 ? value.slice(0, cut) : value.slice(0, maxLength);
}

function findFreeSuffix(
  base: string,
  existingIds: ReadonlySet<string>,
): string | null {
  for (let n = 1; n < 100; n++) {
    const id = `${base}-${String(n).padStart(2, "0")}`;
    if (!existingIds.has(id)) return id;
  }
  return null;
}

export function nextFreeId(
  seed: Pick<StudioSeed, "type" | "genre" | "primaryCues">,
  existingIds: ReadonlySet<string>,
): string {
  const prefix = ID_PREFIX[seed.type];
  const maxGenreLength = MAX_CATALOGUE_ID_LENGTH - prefix.length - 6;
  const genreSlug = truncateSlugAtHyphen(
    slug(seed.genre) || "neutral",
    maxGenreLength,
  );
  const head = `${prefix}-${genreSlug}`;
  const maxCueLength = MAX_CATALOGUE_ID_LENGTH - head.length - 4;
  const idCues =
    seed.type === "monster"
      ? monsterIdentityCues(seed.primaryCues)
      : seed.primaryCues;
  const rawCueSlug = slug(idCues.join("-")) || "artwork";
  const cueSlug = truncateSlugAtHyphen(rawCueSlug, maxCueLength);
  const primary = findFreeSuffix(`${head}-${cueSlug}`, existingIds);
  if (primary) return primary;

  for (let group = 2; ; group++) {
    const tag = String(group);
    let disambiguatedCue: string;
    if (maxCueLength >= tag.length + 2) {
      const trimmedCue = truncateSlugAtHyphen(
        rawCueSlug,
        maxCueLength - tag.length - 1,
      );
      disambiguatedCue = `${trimmedCue}-${tag}`;
    } else {
      const compactTag = group.toString(36);
      if (compactTag.length > maxCueLength) {
        throw new Error(`No free catalogue ID available for "${head}".`);
      }
      disambiguatedCue = compactTag;
    }
    const candidate = findFreeSuffix(
      `${head}-${disambiguatedCue}`,
      existingIds,
    );
    if (candidate) return candidate;
  }
}

export interface BuildCatalogueAssetInput {
  readonly seed: StudioSeed;
  readonly id: string;
  readonly alt: string;
  readonly prompt: string;
  readonly model?: string | null;
  readonly reviewer?: string;
  readonly date: string;
  readonly preview: PublishedVariant;
  readonly display: PublishedVariant;
  readonly crop?: { x: number; y: number };
  readonly intendedComposition?: IntendedPortraitComposition | null;
  readonly intendedIdentity?: IntendedPortraitIdentity | null;
  readonly visualIdentity?: NpcVisualIdentityProvenance | null;
  readonly identityReview?: ReviewedPortraitIdentity | null;
}

const variantOf = (p: PublishedVariant) => ({
  url: p.url,
  mime: "image/webp" as const,
  width: p.width,
  height: p.height,
  bytes: p.bytes,
  sha256: p.sha256,
});

function buildStudioProvenance(input: BuildCatalogueAssetInput, model: string) {
  const { seed } = input;
  const isNpc = seed.type === "npc";
  const intendedIdentity = isNpc
    ? (input.intendedIdentity ??
      toIntendedIdentityProvenance(seed.identityContext))
    : undefined;
  return {
    tool: "OpenAI image generation",
    model,
    generatedAt: input.date,
    prompt: input.prompt.trim(),
    creator: "Codex Cryptica Team",
    distributionBasis: "First-party team-generated artwork",
    referencePermissions: "None required",
    attribution: "Codex Cryptica Team (AI-assisted)",
    ...(isNpc && input.intendedComposition
      ? { intendedComposition: input.intendedComposition }
      : {}),
    ...(intendedIdentity ? { intendedIdentity } : {}),
    ...(isNpc && input.visualIdentity
      ? { visualIdentity: input.visualIdentity }
      : {}),
  };
}

export function buildStudioCatalogueAsset(
  input: BuildCatalogueAssetInput,
): OpenCatalogueAsset {
  const { seed } = input;
  const reviewer = input.reviewer?.trim() || "Codex Cryptica Team";
  const model =
    typeof input.model === "string" && input.model.trim()
      ? input.model.trim()
      : ARTWORK_MODEL;
  const isNpc = seed.type === "npc";
  return {
    id: input.id.trim(),
    version: 1,
    type: seed.type,
    genres: [seed.genre],
    primaryCues: [...seed.primaryCues],
    settingCues: [...seed.settingCues],
    moodCues: [...seed.moodCues],
    timeCues: [...seed.timeCues],
    ...(isNpc && seed.demographicCues.length
      ? { demographicCues: [...seed.demographicCues] }
      : {}),
    ...(isNpc && seed.featureCues.length
      ? { featureCues: [...seed.featureCues] }
      : {}),
    excludes: [...seed.excludes],
    alt: input.alt.trim(),
    variants: {
      preview: variantOf(input.preview),
      display: variantOf(input.display),
    },
    ...(input.crop ? { crop: input.crop } : {}),
    origin: "team-generated-ai",
    provenance: buildStudioProvenance(input, model),
    review: {
      status: "approved",
      reviewer,
      date: input.date,
      notes: "Published from Studio.",
      ...(isNpc && input.identityReview
        ? { identityReview: input.identityReview }
        : {}),
    },
  };
}

export function checkStudioAsset(
  asset: OpenCatalogueAsset,
  existingIds: ReadonlySet<string>,
): string | null {
  if (existingIds.has(asset.id))
    return `Duplicate artwork asset id: ${asset.id}`;
  const validated = validateOpenCatalogueAsset(asset);
  return validated.ok ? null : validated.message;
}
