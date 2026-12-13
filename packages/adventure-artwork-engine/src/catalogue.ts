import { z } from "zod";
import {
  isArtworkCue,
  isSettingCue,
  isMoodCue,
  isTimeCue,
  isNpcAgeCue,
  isNpcDemographicCue,
  isNpcGenderCue,
  isNpcFeatureCue,
} from "./cues";

import { isCreatureCue } from "./creature-cues";
import { validMonsterIdentity } from "./monster-matching";
import {
  ArtworkAssetBaseSchema,
  DISPLAY_LIMITS,
  MAX_CATALOGUE_ASSETS,
  MAX_CATALOGUE_BYTES,
  type ArtworkAsset,
  type VariantDimensions,
} from "./vocabulary/asset-schema";

export { MAX_CATALOGUE_ASSETS, MAX_CATALOGUE_BYTES };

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
  if (
    cues.length > 24 ||
    new Set(cues).size !== cues.length ||
    cues.some(
      (value) =>
        !isArtworkCue(value) &&
        !(asset.type === "monster" && isCreatureCue(value)),
    )
  ) {
    ctx.addIssue({ code: "custom", message: "Invalid cues" });
  }
  if (asset.type === "monster" && !validMonsterMetadata(asset)) {
    ctx.addIssue({ code: "custom", message: "Invalid monster metadata" });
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
      (cue) => isSettingCue(cue) && !isCreatureCue(cue),
    ) &&
    asset.moodCues.every(isMoodCue) &&
    asset.timeCues.every(isTimeCue)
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
    features.some((value) => !isNpcFeatureCue(value)) ||
    elsewhere.some(isNpcFeatureCue)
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

const assetSchema = ArtworkAssetBaseSchema
  // fallow-ignore-next-line complexity -- Adventure artwork orchestration; branches are validation and fallback guards covered by feature tests.
  .superRefine((asset, ctx) => {
    validateAssetCues(asset, ctx);
    validateDemographics(asset, ctx);
    validateFeatures(asset, ctx);
    validateAssetGenres(asset, ctx);
    validatePreviewVariant(asset.variants.preview, ctx);
    validateDisplayVariant(
      asset.variants.display,
      asset.type === "npc" || asset.type === "monster",
      ctx,
    );
  });
export type { ArtworkAsset };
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
