import { z } from "zod";
import { PUBLISH_LIMITS } from "./publishing-guest";

const ListingLabelSchema = z
  .string()
  .trim()
  .min(1)
  .max(PUBLISH_LIMITS.maxListingLabelLength);

const SafeGuestUrlSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (value) => !/(^|\/)(vault|world|editor)\b/i.test(value),
    "Guest URL must not point to an editable route",
  );

const ListingTextShape = {
  title: z.string().trim().min(1).max(PUBLISH_LIMITS.maxListingTitleLength),
  description: z
    .string()
    .trim()
    .min(1)
    .max(PUBLISH_LIMITS.maxListingDescriptionLength),
  labels: z
    .array(ListingLabelSchema)
    .min(1)
    .max(PUBLISH_LIMITS.maxListingLabels),
};

const ListingAttributionShape = {
  coverImageAlt: z
    .string()
    .trim()
    .max(PUBLISH_LIMITS.maxListingCoverAltLength)
    .optional(),
  ownerDisplayName: z
    .string()
    .trim()
    .min(1)
    .max(PUBLISH_LIMITS.maxListingOwnerNameLength)
    .optional(),
};

export const ListingDraftSchema = z
  .object({
    publishId: z.string().trim().min(1),
    ...ListingTextShape,
    coverImageAssetId: z
      .string()
      .trim()
      .min(1)
      .max(PUBLISH_LIMITS.maxAssetIdLength)
      .optional(),
    ...ListingAttributionShape,
    rightsAcknowledged: z.literal(true),
    fanContent: z.boolean().optional().default(false),
    fanContentDisclaimer: z.string().trim().max(500).optional(),
  })
  .strict();

export type ListingDraft = z.infer<typeof ListingDraftSchema>;

export const PublicListingSchema = z
  .object({
    schemaVersion: z.literal(1),
    publishId: z.string().trim().min(1),
    guestUrl: SafeGuestUrlSchema,
    ...ListingTextShape,
    coverImageAssetId: z
      .string()
      .trim()
      .min(1)
      .max(PUBLISH_LIMITS.maxAssetIdLength)
      .optional(),
    ...ListingAttributionShape,
    visibleEntityCount: z.number().int().min(0),
    snapshotPublishedAt: z.string().datetime(),
    listingCreatedAt: z.string().datetime(),
    listingUpdatedAt: z.string().datetime(),
    rightsAcknowledgedAt: z.string().datetime().optional(),
    fanContent: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) => !value.labels.some((label) => /^tags?$/i.test(label.trim())),
    "Labels must use labels terminology",
  );

export type PublicListing = z.infer<typeof PublicListingSchema>;

export const DirectoryQuerySchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(PUBLISH_LIMITS.maxDirectorySearchLength)
      .optional(),
    labels: z
      .array(ListingLabelSchema)
      .max(PUBLISH_LIMITS.maxListingLabels)
      .optional(),
    cursor: z.string().trim().min(1).optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(PUBLISH_LIMITS.maxDirectoryPageSize)
      .default(PUBLISH_LIMITS.defaultDirectoryPageSize),
  })
  .strict();

export type DirectoryQuery = z.infer<typeof DirectoryQuerySchema>;

export const DirectoryResultSchema = z
  .object({
    publishId: z.string().trim().min(1),
    guestUrl: SafeGuestUrlSchema,
    ...ListingTextShape,
    coverImageUrl: z.string().trim().min(1).optional(),
    ...ListingAttributionShape,
    visibleEntityCount: z.number().int().min(0),
    listingUpdatedAt: z.string().datetime(),
  })
  .strict();

export type DirectoryResult = z.infer<typeof DirectoryResultSchema>;

export const DirectoryPageSchema = z
  .object({
    results: z.array(DirectoryResultSchema),
    nextCursor: z.string().trim().min(1).optional(),
  })
  .strict();

export type DirectoryPage = z.infer<typeof DirectoryPageSchema>;
