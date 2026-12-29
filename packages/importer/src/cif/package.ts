import { z } from "zod";

/** Versions the app imports by default. */
export const SUPPORTED_CIF_VERSIONS = ["1.0"] as const;
/**
 * Versions this package can read. 1.1 must be asked for by name until the
 * import review can confirm privacy changes (#6679).
 */
export const CIF_VERSIONS = ["1.0", "1.1"] as const;
export type CifVersion = (typeof CIF_VERSIONS)[number];
export const CIF_FORMAT = "codex-world-interchange" as const;

const nonEmptyString = z.string().min(1);
const stringList = z.array(nonEmptyString);

export const CifRecordSourceSchema = z.object({
  system: nonEmptyString.optional(),
  worldKey: nonEmptyString.optional(),
  exportedAt: z.string().optional(),
  name: nonEmptyString.optional(),
  version: nonEmptyString.optional(),
  id: nonEmptyString.optional(),
  url: z.string().optional(),
  extensions: z.record(z.string(), z.unknown()).optional(),
});
export type CifRecordSource = z.infer<typeof CifRecordSourceSchema>;

export const CifSourceSchema = CifRecordSourceSchema.extend({
  system: nonEmptyString,
});
export type CifSource = z.infer<typeof CifSourceSchema>;

export const CifWorldSchema = z.object({
  title: nonEmptyString,
  description: z.string().optional(),
  labels: stringList.optional(),
  extensions: z.record(z.string(), z.unknown()).optional(),
});
export type CifWorld = z.infer<typeof CifWorldSchema>;

export const CifMarkdownContentSchema = z.object({
  format: z.literal("markdown"),
  body: z.string(),
});

export const CifDateSchema = z.object({
  value: nonEmptyString,
  precision: z.enum(["year", "month", "day"]),
});
export type CifDate = z.infer<typeof CifDateSchema>;

export const CifDatesSchema = z.object({
  start: CifDateSchema.optional(),
  end: CifDateSchema.optional(),
});
export type CifDates = z.infer<typeof CifDatesSchema>;

export const CifMediaRefSchema = z.object({
  assetKey: nonEmptyString,
  role: nonEmptyString.optional(),
});
export type CifMediaRef = z.infer<typeof CifMediaRefSchema>;

export const CifEntitySchema = z.object({
  key: nonEmptyString,
  kind: nonEmptyString,
  title: nonEmptyString,
  summary: z.string().optional(),
  content: CifMarkdownContentSchema,
  labels: stringList.optional(),
  aliases: stringList.optional(),
  parent: nonEmptyString.optional(),
  dates: CifDatesSchema.optional(),
  media: z.array(CifMediaRefSchema).optional(),
  source: CifRecordSourceSchema.optional(),
  extensions: z.record(z.string(), z.unknown()).optional(),
});

export const CifRelationshipSchema = z.object({
  key: nonEmptyString.optional(),
  from: nonEmptyString,
  to: nonEmptyString,
  kind: nonEmptyString,
  label: z.string().optional(),
  directed: z.boolean().default(true),
  source: CifRecordSourceSchema.optional(),
  extensions: z.record(z.string(), z.unknown()).optional(),
});

const CifAssetFieldsSchema = z.object({
  key: nonEmptyString,
  path: nonEmptyString.optional(),
  url: z.string().optional(),
  mediaType: z.string().regex(/^[^/\s]+\/[^/\s]+$/),
  sha256: z
    .string()
    .regex(/^[A-Fa-f0-9]{64}$/)
    .optional(),
  title: nonEmptyString.optional(),
  source: CifRecordSourceSchema.optional(),
  extensions: z.record(z.string(), z.unknown()).optional(),
});

const hasAssetLocation = (a: {
  path?: string;
  sha256?: string;
  url?: string;
}) => (a.path !== undefined && a.sha256 !== undefined) || a.url !== undefined;
const ASSET_LOCATION_ERROR = {
  message: "Asset must have either (path and sha256) or url",
};

export const CifAssetSchema = CifAssetFieldsSchema.refine(
  hasAssetLocation,
  ASSET_LOCATION_ERROR,
);
export type CifAsset = z.infer<typeof CifAssetSchema>;

export const CifManifestSchema = z.object({
  format: z.literal(CIF_FORMAT),
  version: z.literal("1.0"),
  source: CifSourceSchema,
  world: CifWorldSchema,
  entities: z.array(CifEntitySchema),
  relationships: z.array(CifRelationshipSchema),
  assets: z.array(CifAssetSchema),
  extensions: z.record(z.string(), z.unknown()).optional(),
});

/**
 * CIF 1.1 (#6679) adds GM-only text and visibility. Its objects are strict: a
 * misspelt privacy field must stop the import, never be dropped.
 */
const CifVisibilitySchema = z.enum(["visible", "hidden"]);
export type CifVisibility = z.infer<typeof CifVisibilitySchema>;

const StrictRecordSourceSchema = CifRecordSourceSchema.strict();
const StrictMarkdownSchema = CifMarkdownContentSchema.strict();
const StrictDateSchema = CifDateSchema.strict();

const CifEntityV1_1Schema = CifEntitySchema.extend({
  content: StrictMarkdownSchema,
  /** Only the GM sees this. An empty body clears existing GM Notes. */
  gmOnlyLore: StrictMarkdownSchema.optional(),
  visibility: CifVisibilitySchema.optional(),
  dates: z
    .strictObject({
      start: StrictDateSchema.optional(),
      end: StrictDateSchema.optional(),
    })
    .optional(),
  media: z.array(CifMediaRefSchema.strict()).optional(),
  source: StrictRecordSourceSchema.optional(),
}).strict();
export type CifEntity = z.infer<typeof CifEntityV1_1Schema>;

const CifRelationshipV1_1Schema = CifRelationshipSchema.extend({
  visibility: CifVisibilitySchema.optional(),
  source: StrictRecordSourceSchema.optional(),
}).strict();
export type CifRelationship = z.infer<typeof CifRelationshipV1_1Schema>;

export const CifManifestV1_1Schema = CifManifestSchema.extend({
  version: z.literal("1.1"),
  source: CifSourceSchema.strict(),
  world: CifWorldSchema.strict(),
  entities: z.array(CifEntityV1_1Schema),
  relationships: z.array(CifRelationshipV1_1Schema),
  assets: z.array(
    CifAssetFieldsSchema.extend({
      source: StrictRecordSourceSchema.optional(),
    })
      .strict()
      .refine(hasAssetLocation, ASSET_LOCATION_ERROR),
  ),
}).strict();

/** A parsed package of any version. Only 1.1 can carry the private fields. */
export type CifManifest = Omit<
  z.infer<typeof CifManifestV1_1Schema>,
  "version"
> & { version: CifVersion };

/** Package-blocking validation/parse error (FR-003): always names the rule and, where identifiable, the record. */
export interface CifValidationError {
  code: string;
  message: string;
  recordKey?: string;
}
