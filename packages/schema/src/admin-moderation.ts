import { z } from "zod";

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
    kind: z.enum(["backup", "published", "report", "artwork"]),
    id: z.string().trim().min(1).max(200),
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
