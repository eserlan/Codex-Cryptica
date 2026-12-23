import { z } from "zod";
import {
  MAX_GENERATOR_SHARE_ID_LENGTH,
  ShareModerationStatusSchema,
} from "./generator-share";
import { createShareListQueryFields } from "./share-query-helpers";

/**
 * Operator console records (docs/plans/admin-world-console.mini-spec.md).
 *
 * Both schemas are strict so nothing beyond the listed fields — in particular
 * no owner code, vault key, write token or admin token — can be stored in them.
 */

export const ADMIN_AUDIT_ACTIONS = [
  "backup.delete",
  "backup.reissue-code",
  "published.delist",
  "published.disable",
  "published.restore",
  "published.delete",
  "report.resolve",
  "report.reopen",
  "artwork.identity",
  "artwork.prompt",
  "artwork.generate",
  "artwork.upload",
  "artwork.candidate-ignore",
  "artwork.candidate-add",
  "artwork.candidate-reset",
  "artwork.vocabulary-edit",
  "artwork.tags-edit",
  "artwork.release-publish",
  "artwork.release-rollback",
  "artwork.catalogue-add",
  "artwork.catalogue-remove",
  "artwork.catalogue-update",
  "artwork.catalogue-withdraw",
  "artwork.catalogue-reinstate",
  "artwork.gap-status",
  "artwork.alias",
  "share.revoke",
  "share.approve",
  "share.hide",
  "share.feature",
  "share.unfeature",
  "config.flag",
  "config.variable",
] as const;

export type AdminAuditAction = (typeof ADMIN_AUDIT_ACTIONS)[number];

export const ADMIN_MODERATION_REASONS = [
  "Copyright concern",
  "Policy review",
  "Owner request",
] as const;

export type AdminModerationReason = (typeof ADMIN_MODERATION_REASONS)[number];

export const AdminAuditTargetSchema = z
  .object({
    kind: z.enum([
      "backup",
      "published",
      "report",
      "artwork",
      "share",
      "config",
    ]),
    id: z.string().trim().min(1).max(256),
    title: z.string().max(300).optional(),
  })
  .strict();

export const AdminAuditEntrySchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().min(1).max(100),
    at: z.string().datetime(),
    action: z.enum(ADMIN_AUDIT_ACTIONS),
    target: AdminAuditTargetSchema,
    // Read compatibility: older audit records allowed free-text reasons.
    reason: z.string().trim().max(500).optional(),
    // Optional so older entries still read; set by operator artwork/vocabulary routes.
    actor: z.string().trim().min(1).max(64).optional(),
    // Content-addressed R2 object key and digest for uploaded artwork variants.
    key: z.string().trim().min(1).max(256).optional(),
    sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    // Old and new value, for runtime flag and variable changes.
    change: z
      .object({ from: z.string().max(2000), to: z.string().max(2000) })
      .strict()
      .optional(),
  })
  .strict();

export type AdminAuditEntry = z.infer<typeof AdminAuditEntrySchema>;

/** New audit writes use only the current moderation reason allowlist. */
export const AdminAuditWriteEntrySchema = AdminAuditEntrySchema.extend({
  reason: z.enum(ADMIN_MODERATION_REASONS).optional(),
}).strict();

export const REPORT_STATUSES = ["open", "resolved"] as const;

export type ReportStatusValue = (typeof REPORT_STATUSES)[number];

/** Stored beside a copyright report; the report itself is never rewritten. */
export const ReportStatusSchema = z
  .object({
    schemaVersion: z.literal(1),
    reportId: z.string().min(1),
    status: z.enum(REPORT_STATUSES),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type ReportStatus = z.infer<typeof ReportStatusSchema>;

export const ADMIN_SHARE_STATUSES = ["active", "revoked", "all"] as const;

export const AdminShareStatusSchema = z.enum(ADMIN_SHARE_STATUSES);

export type AdminShareStatus = z.infer<typeof AdminShareStatusSchema>;

export const ADMIN_SHARE_VISIBILITY_FILTERS = [
  "all",
  "public",
  "unlisted",
  "pending",
  "approved",
  "hidden",
  "featured",
] as const;

export const AdminShareVisibilityFilterSchema = z.enum(
  ADMIN_SHARE_VISIBILITY_FILTERS,
);

export type AdminShareVisibilityFilter = z.infer<
  typeof AdminShareVisibilityFilterSchema
>;

export const AdminSharesQuerySchema = z
  .object({
    status: AdminShareStatusSchema.default("all"),
    visibility: AdminShareVisibilityFilterSchema.default("all"),
    ...createShareListQueryFields(100, 50),
  })
  .strict();

export type AdminSharesQuery = z.infer<typeof AdminSharesQuerySchema>;

export const AdminShareListItemSchema = z
  .object({
    shareId: z
      .string()
      .min(1)
      .max(MAX_GENERATOR_SHARE_ID_LENGTH)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
    generatorId: z.string().min(1).max(80),
    title: z.string().min(1).max(200),
    theme: z.string().max(80).nullable(),
    createdAt: z.string().datetime(),
    revokedAt: z.string().datetime().nullable(),
    viewCount: z.number().int().min(0),
    lastViewedAt: z.string().datetime().nullable(),
    status: z.enum(["active", "revoked"]),
    isPublic: z.boolean(),
    moderationStatus: ShareModerationStatusSchema,
    featured: z.boolean(),
    moderatedAt: z.string().datetime().nullable(),
  })
  .strict();

export type AdminShareListItem = z.infer<typeof AdminShareListItemSchema>;

export const AdminShareModerationPatchSchema = z
  .object({
    moderationStatus: z.enum(["approved", "hidden"]).optional(),
    featured: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.moderationStatus !== undefined || value.featured !== undefined,
    {
      message:
        "At least one moderation field (moderationStatus or featured) is required",
    },
  );

export type AdminShareModerationPatch = z.infer<
  typeof AdminShareModerationPatchSchema
>;

export const AdminShareModerateResponseSchema = z
  .object({
    shareId: z
      .string()
      .min(1)
      .max(MAX_GENERATOR_SHARE_ID_LENGTH)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
    isPublic: z.boolean(),
    moderationStatus: ShareModerationStatusSchema,
    featured: z.boolean(),
    moderatedAt: z.string().datetime(),
    auditFailed: z.literal(true).optional(),
  })
  .strict();

export type AdminShareModerateResponse = z.infer<
  typeof AdminShareModerateResponseSchema
>;

export const AdminSharesResponseSchema = z
  .object({
    items: z.array(AdminShareListItemSchema),
    cursor: z.string().nullable(),
  })
  .strict();

export type AdminSharesResponse = z.infer<typeof AdminSharesResponseSchema>;

export const AdminShareDeleteResponseSchema = z
  .object({
    revoked: z.literal(true),
    alreadyRevoked: z.boolean().optional(),
    revokedAt: z.string().datetime().nullable().optional(),
    source: z.enum(["d1", "r2"]),
    auditFailed: z.literal(true).optional(),
  })
  .strict();

export type AdminShareDeleteResponse = z.infer<
  typeof AdminShareDeleteResponseSchema
>;
