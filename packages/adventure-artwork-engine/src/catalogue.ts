import { z } from "zod";
import {
  isArtworkCue,
  isKnownArtworkCue,
  isSettingCue,
  isMoodCue,
  isTimeCue,
  isNpcAgeCue,
  isNpcDemographicCue,
  isNpcGenderCue,
  isNpcFeatureCue,
  type ArtworkAliases,
} from "./cues";

import { isCreatureCue } from "./creature-cues";
import { ARTWORK_GENRES } from "./genres";
import { validMonsterIdentity } from "./monster-matching";
import { classifyMonsterCue } from "./monster-anatomy";
import {
  INTENDED_IDENTITY_MAX_BYTES,
  IntendedPortraitCompositionSchema,
  IntendedPortraitIdentitySchema,
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  NPC_VISUAL_IDENTITY_SUPPORTED_PROMPT_VERSIONS,
  NpcVisualIdentityProvenanceSchema,
  NpcVisualIdentitySchema,
  REVIEWED_IDENTITY_MAX_BYTES,
  REVIEWED_IDENTITY_STATES,
  ReviewedIdentityVisibleFeaturesSchema,
  ReviewedPortraitIdentitySchema,
  type IntendedPortraitComposition,
  type IntendedPortraitIdentity,
  type NpcVisualIdentity,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentityPromptVersion,
  type NpcVisualIdentityProvenance,
  type NpcVisualIdentitySource,
  type ReviewedIdentityState,
  type ReviewedIdentityVisibleFeatures,
  type ReviewedPortraitIdentity,
} from "./portrait-identity-schema";

export {
  INTENDED_IDENTITY_MAX_BYTES,
  IntendedPortraitCompositionSchema,
  IntendedPortraitIdentitySchema,
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  NPC_VISUAL_IDENTITY_SUPPORTED_PROMPT_VERSIONS,
  NpcVisualIdentityProvenanceSchema,
  NpcVisualIdentitySchema,
  REVIEWED_IDENTITY_MAX_BYTES,
  REVIEWED_IDENTITY_STATES,
  ReviewedIdentityVisibleFeaturesSchema,
  ReviewedPortraitIdentitySchema,
  type IntendedPortraitComposition,
  type IntendedPortraitIdentity,
  type NpcVisualIdentity,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentityPromptVersion,
  type NpcVisualIdentityProvenance,
  type NpcVisualIdentitySource,
  type ReviewedIdentityState,
  type ReviewedIdentityVisibleFeatures,
  type ReviewedPortraitIdentity,
};

const safeUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      url.origin === "https://assets.codexcryptica.com" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname.startsWith("/adventure-artwork/") &&
      /^\/adventure-artwork\/[a-zA-Z0-9_/-]+\.webp$/.test(url.pathname) &&
      !value.includes("%")
    );
  } catch {
    return false;
  }
});
const identifier = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const cue = identifier.max(64);
const variant = z
  .object({
    url: safeUrl,
    mime: z.literal("image/webp"),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    bytes: z.number().int().positive(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
const text = z.string().trim().min(1);
const DISPLAY_LIMITS = {
  portrait: { width: 768, height: 1024, bytes: 256 * 1024 },
  landscape: { width: 1280, height: 720, bytes: 384 * 1024 },
} as const;

type VariantDimensions = z.infer<typeof variant>;

function validateAssetCues(
  asset: {
    type: string;
    primaryCues: readonly string[];
    settingCues: readonly string[];
    moodCues: readonly string[];
    timeCues: readonly string[];
    demographicCues?: readonly string[];
    featureCues?: readonly string[];
    excludes: readonly string[];
  },
  ctx: z.RefinementCtx,
): void {
  const cues = [
    ...asset.primaryCues,
    ...asset.settingCues,
    ...asset.moodCues,
    ...asset.timeCues,
    ...(asset.demographicCues ?? []),
    ...(asset.featureCues ?? []),
    ...asset.excludes,
  ];
  const badCues = cues.filter(
    (value) =>
      !isArtworkCue(value) &&
      !(asset.type === "monster" && isCreatureCue(value)),
  );
  if (
    cues.length > 24 ||
    new Set(cues).size !== cues.length ||
    badCues.length > 0
  ) {
    const detail = badCues.length
      ? `: ${[...new Set(badCues)].join(", ")}`
      : new Set(cues).size !== cues.length
        ? " (duplicate cue)"
        : " (too many cues)";
    ctx.addIssue({ code: "custom", message: `Invalid cues${detail}` });
  }
  if (asset.type === "monster" && !validMonsterMetadata(asset)) {
    ctx.addIssue({ code: "custom", message: "Invalid monster metadata" });
  }
}

function validateNonMonsterCues(
  asset: { type: string; primaryCues: readonly string[] },
  ctx: z.RefinementCtx,
): void {
  if (asset.type === "npc" && asset.primaryCues.some(isCreatureCue)) {
    ctx.addIssue({
      code: "custom",
      message: "Creature cue cannot be used on NPC primaryCues",
    });
  }
}

function validMonsterMetadata(asset: {
  primaryCues: readonly string[];
  settingCues: readonly string[];
  moodCues: readonly string[];
  timeCues: readonly string[];
}): boolean {
  return (
    validMonsterIdentity(asset.primaryCues) &&
    asset.settingCues.every(
      (cue) =>
        isArtworkCue(cue) &&
        !isCreatureCue(cue) &&
        (!isKnownArtworkCue(cue) || isSettingCue(cue)),
    ) &&
    asset.moodCues.every(
      (cue) => isArtworkCue(cue) && (!isKnownArtworkCue(cue) || isMoodCue(cue)),
    ) &&
    asset.timeCues.every(
      (cue) => isArtworkCue(cue) && (!isKnownArtworkCue(cue) || isTimeCue(cue)),
    )
  );
}

function validateDemographics(
  asset: { type: string; demographicCues?: readonly string[] },
  ctx: z.RefinementCtx,
): void {
  const cues = asset.demographicCues ?? [];
  if (
    (asset.type !== "npc" && cues.length > 0) ||
    cues.some((value) => !isNpcDemographicCue(value)) ||
    cues.filter(isNpcGenderCue).length > 1 ||
    cues.filter(isNpcAgeCue).length > 1
  ) {
    ctx.addIssue({ code: "custom", message: "Invalid NPC demographic cues" });
  }
}

/** Features belong in `featureCues` on portraits, and nowhere else. */
function validateFeatures(
  asset: {
    type: string;
    primaryCues: readonly string[];
    settingCues: readonly string[];
    moodCues: readonly string[];
    timeCues: readonly string[];
    demographicCues?: readonly string[];
    featureCues?: readonly string[];
    excludes: readonly string[];
  },
  ctx: z.RefinementCtx,
): void {
  const features = asset.featureCues ?? [];
  const elsewhere = [
    ...asset.primaryCues,
    ...asset.settingCues,
    ...asset.moodCues,
    ...asset.timeCues,
    ...(asset.demographicCues ?? []),
    ...asset.excludes,
  ];
  if (
    (asset.type !== "npc" && features.length > 0) ||
    features.some(
      (value) =>
        !isArtworkCue(value) ||
        (isKnownArtworkCue(value) && !isNpcFeatureCue(value)),
    ) ||
    elsewhere.some(
      (value) =>
        isNpcFeatureCue(value) &&
        !(
          asset.type === "monster" &&
          asset.primaryCues.includes(value) &&
          classifyMonsterCue(value) === "preferred"
        ),
    )
  ) {
    ctx.addIssue({ code: "custom", message: "Invalid NPC feature cues" });
  }
}

function validateAssetGenres(
  asset: { genres: readonly string[] },
  ctx: z.RefinementCtx,
): void {
  if (new Set(asset.genres).size !== asset.genres.length) {
    ctx.addIssue({ code: "custom", message: "Duplicate genres" });
  }
}

function validatePreviewVariant(
  preview: VariantDimensions,
  ctx: z.RefinementCtx,
): void {
  if (
    Math.max(preview.width, preview.height) > 320 ||
    preview.bytes > 32 * 1024
  ) {
    ctx.addIssue({ code: "custom", message: "Preview exceeds budget" });
  }
}

function validateDisplayVariant(
  display: VariantDimensions,
  isPortrait: boolean,
  ctx: z.RefinementCtx,
): void {
  const limits = isPortrait
    ? DISPLAY_LIMITS.portrait
    : DISPLAY_LIMITS.landscape;
  if (
    display.width > limits.width ||
    display.height > limits.height ||
    display.bytes > limits.bytes
  ) {
    ctx.addIssue({ code: "custom", message: "Display exceeds budget" });
  }
}

// IntendedPortraitCompositionSchema imported from ./portrait-identity-schema

function validateNpcIdentityMetadata(
  asset: {
    type: string;
    provenance: {
      intendedComposition?: IntendedPortraitComposition;
      intendedIdentity?: IntendedPortraitIdentity;
      visualIdentity?: NpcVisualIdentityProvenance;
    };
    review: {
      identityReview?: ReviewedPortraitIdentity;
    };
  },
  ctx: z.RefinementCtx,
): void {
  if (asset.type === "npc") return;
  if (asset.provenance.intendedComposition !== undefined) {
    ctx.addIssue({
      code: "custom",
      message: "Intended portrait composition is only valid for NPC assets",
    });
  }
  if (asset.provenance.intendedIdentity !== undefined) {
    ctx.addIssue({
      code: "custom",
      message: "Intended portrait identity is only valid for NPC assets",
    });
  }
  if (asset.provenance.visualIdentity !== undefined) {
    ctx.addIssue({
      code: "custom",
      message: "Visual identity provenance is only valid for NPC assets",
    });
  }
  if (asset.review.identityReview !== undefined) {
    ctx.addIssue({
      code: "custom",
      message: "Portrait identity review is only valid for NPC assets",
    });
  }
}

const assetSchema = z
  .object({
    id: identifier.max(100),
    version: z.number().int().positive(),
    type: z.enum(["location", "npc", "scene", "atmosphere", "monster"]),
    genres: z.array(z.enum(ARTWORK_GENRES)).min(1),
    primaryCues: z.array(cue),
    settingCues: z.array(cue),
    moodCues: z.array(cue),
    timeCues: z.array(cue),
    demographicCues: z.array(cue).optional(),
    featureCues: z.array(cue).max(4).optional(),
    excludes: z.array(cue),
    alt: text.max(240),
    variants: z.object({ preview: variant, display: variant }).strict(),
    crop: z
      .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
      .strict()
      .optional(),
    origin: z.literal("team-generated-ai"),
    provenance: z
      .object({
        tool: text,
        model: text,
        generatedAt: text,
        prompt: text,
        creator: text,
        distributionBasis: text,
        referencePermissions: text,
        attribution: text,
        intendedComposition: IntendedPortraitCompositionSchema.optional(),
        intendedIdentity: IntendedPortraitIdentitySchema.optional(),
        visualIdentity: NpcVisualIdentityProvenanceSchema.optional(),
      })
      .strict(),
    review: z
      .object({
        status: z.literal("approved"),
        reviewer: text,
        date: text,
        notes: text,
        identityReview: ReviewedPortraitIdentitySchema.optional(),
      })
      .strict(),
    withdrawn: z.boolean().optional(),
  })
  .strict()
  // fallow-ignore-next-line complexity -- Adventure artwork orchestration; branches are validation and fallback guards covered by feature tests.
  .superRefine((asset, ctx) => {
    validateAssetCues(asset, ctx);
    validateNonMonsterCues(asset, ctx);
    validateDemographics(asset, ctx);
    validateFeatures(asset, ctx);
    validateAssetGenres(asset, ctx);
    validatePreviewVariant(asset.variants.preview, ctx);
    validateDisplayVariant(
      asset.variants.display,
      asset.type === "npc" || asset.type === "monster",
      ctx,
    );
    validateNpcIdentityMetadata(asset, ctx);
  });
export type ArtworkAsset = z.infer<typeof assetSchema>;
/** The bundled seed plus what releases add stays within these. */
export const MAX_CATALOGUE_ASSETS = 600;
export const MAX_CATALOGUE_BYTES = 1024 * 1024;

export function parseCatalogue(input: unknown): ArtworkAsset[] {
  if (
    new TextEncoder().encode(JSON.stringify(input)).length > MAX_CATALOGUE_BYTES
  )
    throw new Error("Catalogue exceeds budget");
  const assets = z.array(assetSchema).max(MAX_CATALOGUE_ASSETS).parse(input);
  if (new Set(assets.map((asset) => asset.id)).size !== assets.length)
    throw new Error("Duplicate asset ID");
  return assets;
}

export function publicArtworkIds(
  assets: readonly ArtworkAsset[],
): ReadonlySet<string> {
  return new Set(
    assets
      .filter((asset) => !asset.withdrawn && asset.review.status === "approved")
      .map((asset) => asset.id),
  );
}

function sortedAliasPairs(
  aliases: ArtworkAliases | undefined,
): Array<[string, string]> {
  if (!aliases) return [];
  const entries =
    aliases instanceof Map
      ? [...aliases.entries()]
      : Object.entries(aliases as Readonly<Record<string, string>>);
  return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Deterministic SHA-256 fingerprint of public catalogue assets (and optional runtime aliases). */
export async function computeCatalogueVersion(
  assets: readonly ArtworkAsset[],
  aliases?: ArtworkAliases,
): Promise<string> {
  const sorted = [...assets].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const aliasPairs = sortedAliasPairs(aliases);
  const payload =
    aliasPairs.length > 0
      ? JSON.stringify({ assets: sorted, aliases: aliasPairs })
      : JSON.stringify(sorted);
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload)),
  );
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export interface ReadyArtworkCatalogue {
  status: "ready";
  catalogueVersion: string;
  publicAssetIds: ReadonlySet<string>;
  publicAssets: ReadonlyMap<string, ArtworkAsset>;
}

/** Build deterministic readiness metadata for an already-parsed asset list. */
export async function buildArtworkCatalogueReadiness(
  assets: readonly ArtworkAsset[],
  options: {
    readonly fingerprintAssets?: readonly ArtworkAsset[];
    readonly catalogueVersion?: string;
    readonly aliases?: ArtworkAliases;
  } = {},
): Promise<ReadyArtworkCatalogue> {
  const catalogueVersion =
    options.catalogueVersion ??
    (await computeCatalogueVersion(
      options.fingerprintAssets ?? assets,
      options.aliases,
    ));
  const publicAssetIds = publicArtworkIds(assets);
  const publicAssets = new Map(
    assets
      .filter((asset) => !asset.withdrawn && asset.review.status === "approved")
      .map((asset) => [asset.id, asset]),
  );
  return {
    status: "ready",
    catalogueVersion,
    publicAssetIds,
    publicAssets,
  };
}
