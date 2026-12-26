import { z } from "zod";
import { GeneratorShareAdventureTopologySchema } from "./generator-share-adventure";
import { createShareListQueryFields } from "./share-query-helpers";
import {
  MAX_GENERATOR_SHARE_ID_LENGTH,
  isAllowedLegacyShareImageUrl,
  isAllowedPortraitAssetUrl,
  isAllowedPublicAssetUrl,
} from "./generator-share-og";

/** Limits for anonymous, text-only generator result sharing. */
export { MAX_GENERATOR_SHARE_ID_LENGTH };

export const GENERATOR_SHARE_LIMITS = {
  maxPayloadBytes: 64 * 1024,
  maxGeneratorIdLength: 80,
  maxTitleLength: 200,
  maxDescriptionLength: 280,
  maxContentLength: 64 * 1024,
  maxLabels: 8,
  maxLabelLength: 40,
  maxThemeLength: 80,
  maxPathLength: 200,
  maxImageUrlLength: 500,
  maxPortraitAltLength: 240,
  maxImageDimension: 4096,
} as const;

const safeGeneratorId = z
  .string()
  .trim()
  .min(1)
  .max(GENERATOR_SHARE_LIMITS.maxGeneratorIdLength)
  .regex(/^[a-z0-9][a-z0-9-]*$/);

const safeRootRelativePath = z
  .string()
  .trim()
  .min(1)
  .max(GENERATOR_SHARE_LIMITS.maxPathLength)
  .regex(/^\/(?:generators|tools)\/[a-z0-9][a-z0-9-]*(?:\?.*)?$/);

const safePublicImageUrl = z
  .string()
  .max(GENERATOR_SHARE_LIMITS.maxImageUrlLength)
  .refine(
    (value) => isAllowedPublicAssetUrl(value),
    "Image URL must be an allowlisted Codex Cryptica public asset",
  );

const safeReadImageUrl = z
  .string()
  .max(GENERATOR_SHARE_LIMITS.maxImageUrlLength)
  .refine(
    (value) => isAllowedLegacyShareImageUrl(value),
    "Image URL must be an allowlisted Codex Cryptica asset",
  );

const safePortraitUrl = z
  .string()
  .max(GENERATOR_SHARE_LIMITS.maxImageUrlLength)
  .refine(
    (value) => isAllowedPortraitAssetUrl(value),
    "Portrait URL must be an allowlisted Codex Cryptica portrait asset",
  );

const safeImageDimension = z
  .number()
  .int()
  .min(1)
  .max(GENERATOR_SHARE_LIMITS.maxImageDimension);

const safeSilhouetteId = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9-]*$/);

function buildGeneratorShareMetadataSchema(imageSchema: z.ZodType<string>) {
  return z
    .object({
      description: z
        .string()
        .trim()
        .max(GENERATOR_SHARE_LIMITS.maxDescriptionLength)
        .optional(),
      theme: z
        .string()
        .trim()
        .max(GENERATOR_SHARE_LIMITS.maxThemeLength)
        .optional(),
      labels: z
        .array(
          z.string().trim().min(1).max(GENERATOR_SHARE_LIMITS.maxLabelLength),
        )
        .max(GENERATOR_SHARE_LIMITS.maxLabels)
        .optional(),
      generatorPath: safeRootRelativePath,
      imageUrl: imageSchema.optional(),
      portraitUrl: safePortraitUrl.optional(),
      portraitAlt: z
        .string()
        .trim()
        .min(1)
        .max(GENERATOR_SHARE_LIMITS.maxPortraitAltLength)
        .optional(),
      imageWidth: safeImageDimension.optional(),
      imageHeight: safeImageDimension.optional(),
      /**
       * Catalog id from `SILHOUETTES` (see silhouettes.ts), resolved at share
       * creation time via `resolveEntitySilhouette` so the share page can show
       * matching artwork without re-deriving it (and without ever inlining the
       * SVG itself into the share payload).
       */
      silhouette: safeSilhouetteId.optional(),
      illustrationId: z
        .string()
        .max(100)
        .regex(/^[a-z0-9][a-z0-9-]*$/)
        .optional(),
      adventureTopology: GeneratorShareAdventureTopologySchema.optional(),
    })
    .strict();
}

export const GeneratorShareMetadataSchema =
  buildGeneratorShareMetadataSchema(safePublicImageUrl);

export const GeneratorShareReadMetadataSchema =
  buildGeneratorShareMetadataSchema(safeReadImageUrl);

export const SHARE_MODERATION_STATUSES = [
  "none",
  "pending",
  "approved",
  "hidden",
] as const;

export const ShareModerationStatusSchema = z.enum(SHARE_MODERATION_STATUSES);

export type ShareModerationStatus = z.infer<typeof ShareModerationStatusSchema>;

/**
 * Whether a share carries D1-backed visibility metadata and supports creator
 * visibility toggling (legacy R2-only fallback shares omit both fields).
 */
export function supportsShareVisibility(share: {
  isPublic?: boolean;
  moderationStatus?: ShareModerationStatus;
}): boolean {
  return (
    typeof share.isPublic === "boolean" && share.moderationStatus !== undefined
  );
}

export const GeneratorShareCreateSchema = z
  .object({
    generatorId: safeGeneratorId,
    title: z.string().trim().min(1).max(GENERATOR_SHARE_LIMITS.maxTitleLength),
    content: z.string().min(1).max(GENERATOR_SHARE_LIMITS.maxContentLength),
    metadata: GeneratorShareMetadataSchema,
    isPublic: z.boolean().optional(),
  })
  .strict();

const shareId = z
  .string()
  .min(1)
  .max(MAX_GENERATOR_SHARE_ID_LENGTH)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/i,
    "Share ID must be alphanumeric with hyphens",
  );

export const GeneratorShareSchema = z
  .object({
    shareId,
    generatorId: safeGeneratorId,
    title: z.string().trim().min(1).max(GENERATOR_SHARE_LIMITS.maxTitleLength),
    content: z.string().min(1).max(GENERATOR_SHARE_LIMITS.maxContentLength),
    metadata: GeneratorShareReadMetadataSchema,
    createdAt: z.string().datetime(),
    isPublic: z.boolean().optional(),
    moderationStatus: ShareModerationStatusSchema.optional(),
  })
  .strict();

export const GeneratorShareVisibilityPatchSchema = z
  .object({
    isPublic: z.boolean(),
  })
  .strict();

export const GeneratorShareVisibilityResponseSchema = z
  .object({
    shareId,
    isPublic: z.boolean(),
    moderationStatus: ShareModerationStatusSchema,
  })
  .strict();

export const PublicShareGalleryQuerySchema = z
  .object({
    ...createShareListQueryFields(50, 24),
  })
  .strict();

export const PublicShareGalleryItemSchema = z
  .object({
    shareId,
    generatorId: safeGeneratorId,
    title: z.string().trim().min(1).max(GENERATOR_SHARE_LIMITS.maxTitleLength),
    createdAt: z.string().datetime(),
    viewCount: z.number().int().min(0),
    featured: z.boolean(),
    metadata: GeneratorShareReadMetadataSchema,
  })
  .strict();

export const PublicShareGalleryResponseSchema = z
  .object({
    items: z.array(PublicShareGalleryItemSchema),
    cursor: z.string().nullable(),
  })
  .strict();

export const PublicShareGeneratorCountsResponseSchema = z
  .object({
    counts: z.record(safeGeneratorId, z.number().int().min(0)),
  })
  .strict();

export type GeneratorShareCreate = z.infer<typeof GeneratorShareCreateSchema>;
export type GeneratorShare = z.infer<typeof GeneratorShareSchema>;
export type GeneratorShareVisibilityPatch = z.infer<
  typeof GeneratorShareVisibilityPatchSchema
>;
export type GeneratorShareVisibilityResponse = z.infer<
  typeof GeneratorShareVisibilityResponseSchema
>;
export type PublicShareGalleryQuery = z.infer<
  typeof PublicShareGalleryQuerySchema
>;
export type PublicShareGalleryItem = z.infer<
  typeof PublicShareGalleryItemSchema
>;
export type PublicShareGalleryResponse = z.infer<
  typeof PublicShareGalleryResponseSchema
>;
export type PublicShareGeneratorCountsResponse = z.infer<
  typeof PublicShareGeneratorCountsResponseSchema
>;
