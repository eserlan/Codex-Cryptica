import { z } from "zod";
import type { $RefinementCtx } from "zod/v4/core";
import {
  StatSheetEntityCategorySchema,
  StatSheetFieldKeySchema,
} from "./stat-sheet";

const TemplateLabelSchema = z.string().trim().min(1).max(40);
const TemplateColumnSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    label: z.string().trim().min(1).max(200),
    type: z.enum(["text", "number", "dice", "counter", "checkbox", "money"]),
  })
  .strict();
const TemplateFieldSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    // #3180: user-friendly key travels with public packages.
    key: StatSheetFieldKeySchema.optional(),
    label: z.string().trim().min(1).max(200),
    type: z.enum([
      "counter",
      "number",
      "text",
      "longtext",
      "heading",
      "dice",
      "item-table",
    ]),
    formula: z.string().trim().max(120).optional(),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    step: z.number().finite().positive().optional(),
    // Counter start, e.g. 0 for Tales of the Valiant Luck (absent: full).
    startValue: z.number().finite().optional(),
    columns: z.array(TemplateColumnSchema).max(30).optional(),
    linkVaultItems: z.boolean().optional(),
    stockLedger: z.boolean().optional(),
    modifierSource: z.string().trim().max(120).optional(),
  })
  .strict();

const TemplateMetadataShape = {
  description: z.string().trim().min(1).max(500),
  system: z.string().trim().max(120).optional(),
  category: StatSheetEntityCategorySchema.optional(),
  labels: z.array(TemplateLabelSchema).max(8).default([]),
};

const TemplateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    ...TemplateMetadataShape,
    fields: z.array(TemplateFieldSchema).min(1).max(200),
  })
  .strict();

type Template = z.infer<typeof TemplateSchema>;

const hasEarlierFieldWithKey = (
  fields: ReadonlyArray<{ key?: string }>,
  index: number,
  key: string,
): boolean =>
  fields.some((other, otherIndex) => otherIndex < index && other.key === key);

const hasOtherFieldWithId = (
  fields: ReadonlyArray<{ id: string }>,
  index: number,
  key: string,
): boolean =>
  fields.some((other, otherIndex) => otherIndex !== index && other.id === key);

const validateTemplateFieldRange = (
  field: Template["fields"][number],
  index: number,
  ctx: $RefinementCtx<Template>,
): void => {
  if (
    field.min !== undefined &&
    field.max !== undefined &&
    field.min > field.max
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Field minimum cannot exceed maximum",
      path: ["fields", index],
    });
  }
};

const validateTemplateFieldKey = (
  field: Template["fields"][number],
  index: number,
  fields: Template["fields"],
  ctx: $RefinementCtx<Template>,
): void => {
  if (!field.key) return;

  if (hasEarlierFieldWithKey(fields, index, field.key)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Field keys must be unique within a template",
      path: ["fields", index, "key"],
    });
  }

  if (hasOtherFieldWithId(fields, index, field.key)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Field key must not reuse another field's stable ID",
      path: ["fields", index, "key"],
    });
  }
};

const validateTemplateClassification = (
  value: { system?: string; category?: string },
  ctx: $RefinementCtx<{ system?: string; category?: string }>,
): void => {
  if (!value.system && !value.category) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "A system or entity category is required",
      path: ["system"],
    });
  }
};

const validateTemplate = (
  template: Template,
  ctx: $RefinementCtx<Template>,
): void => {
  validateTemplateClassification(template, ctx);

  template.fields.forEach((field, index) => {
    validateTemplateFieldRange(field, index, ctx);
    validateTemplateFieldKey(field, index, template.fields, ctx);
  });
};

export const PublicTemplatePackageSchema = z
  .object({
    schemaVersion: z.literal(1),
    template: TemplateSchema.superRefine(validateTemplate),
    publishedAt: z.string().datetime().optional(),
  })
  .strict();

export type PublicTemplatePackage = z.infer<typeof PublicTemplatePackageSchema>;

export const CommunityTemplateListingSchema = z
  .object({
    schemaVersion: z.literal(1),
    listingId: z.string().trim().min(1),
    title: z.string().trim().min(1).max(120),
    ...TemplateMetadataShape,
    ownerDisplayName: z.string().trim().min(1).max(80).optional(),
    packageVersion: z.number().int().positive(),
    listingCreatedAt: z.string().datetime(),
    listingUpdatedAt: z.string().datetime(),
    importCount: z.number().int().min(0).optional(),
  })
  .strict()
  .superRefine(validateTemplateClassification);

export type CommunityTemplateListing = z.infer<
  typeof CommunityTemplateListingSchema
>;

export const TemplateDirectoryQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    system: z.string().trim().max(120).optional(),
    category: StatSheetEntityCategorySchema.optional(),
    labels: z.array(TemplateLabelSchema).max(8).optional(),
    cursor: z.string().trim().min(1).optional(),
    limit: z.number().int().min(1).max(48).default(24),
  })
  .strict();

export type TemplateDirectoryQuery = z.infer<
  typeof TemplateDirectoryQuerySchema
>;

export const TemplateDirectoryResultSchema =
  CommunityTemplateListingSchema.extend({
    fieldPreview: z.array(TemplateFieldSchema).max(200),
  }).strict();

export type TemplateDirectoryResult = z.infer<
  typeof TemplateDirectoryResultSchema
>;

export const TemplateDirectoryPageSchema = z
  .object({
    results: z.array(TemplateDirectoryResultSchema),
    nextCursor: z.string().trim().min(1).optional(),
  })
  .strict();

export type TemplateDirectoryPage = z.infer<typeof TemplateDirectoryPageSchema>;
