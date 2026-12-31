import { z } from "zod";
import { ConnectionSchema } from "./connection";
import { LanguageProfileV1Schema } from "./language-profile";
import { StatSheetSchema } from "./stat-sheet";
import { BiomeProfileSchema } from "./biome";
import {
  TraitPackageDefinitionSchema,
  TraitSelectionsSchema,
} from "./trait-package";
import { IMAGE_FOCUS_VALUES } from "./image-focus";
import { EntityImageAttachmentSchema, MAX_ENTITY_IMAGES } from "./entity-image";

export const DEFAULT_ICON = "lucide:circle";

export const CategorySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Invalid hex color"),
  icon: z.string().default(DEFAULT_ICON),
});

export type Category = z.infer<typeof CategorySchema>;

export const DatePrecisionSchema = z.enum(["year", "unit", "day", "anchor"]);

export const DateSelectionSchema = z
  .object({
    precision: DatePrecisionSchema,
    year: z.number().int(),
    unitId: z.string().optional(),
    day: z.number().int().optional(),
    anchorId: z.string().optional(),
    label: z.string().optional(),
    calendarRevision: z.number().int().min(1),
  })
  .superRefine((data, ctx) => {
    if (data.precision === "unit" && !data.unitId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "unitId is required when precision is 'unit'",
        path: ["unitId"],
      });
    }
    if (data.precision === "day") {
      if (!data.unitId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "unitId is required when precision is 'day'",
          path: ["unitId"],
        });
      }
      if (data.day === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "day is required when precision is 'day'",
          path: ["day"],
        });
      }
    }
    if (data.precision === "anchor" && !data.anchorId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "anchorId is required when precision is 'anchor'",
        path: ["anchorId"],
      });
    }
  });

export const LegacyTemporalMetadataSchema = z.object({
  year: z.number(),
  month: z.number().min(1).max(12).optional(),
  day: z.number().min(1).max(31).optional(),
  label: z.string().optional(),
});

export const TemporalMetadataSchema = z.union([
  DateSelectionSchema,
  LegacyTemporalMetadataSchema,
]);

export type TemporalMetadata = z.infer<typeof TemporalMetadataSchema>;

export const EraSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  start_year: z.number(),
  end_year: z.number().optional(),
  color: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, "Invalid hex color")
    .optional(),
});

export type Era = z.infer<typeof EraSchema>;

export const EntityTypeSchema = z.string();

export const SoundBiteSchema = z.object({
  transcript: z.string(),
  audioFile: z.string().optional(), // vault-relative path e.g. "audio/{id}_soundbite.wav"
  audioData: z.string().optional(), // legacy base64 fallback
  voiceMode: z.enum(["entity", "scholar"]),
  scholarName: z.string().optional(),
  scholarTitle: z.string().optional(),
  voiceProfile: z
    .object({
      gender: z.enum(["male", "female", "neutral"]),
      ageRange: z.enum(["child", "young-adult", "middle-aged", "elder"]),
      accent: z.string().nullable().optional(),
      tone: z.string(),
    })
    .optional(),
  generatedAt: z.number().optional(),
});

export type SoundBite = z.infer<typeof SoundBiteSchema>;

export const GuestChatConfigSchema = z.object({
  isEnabled: z.boolean().default(false),
  contextScope: z.enum(["public", "hybrid"]).default("public"),
  extraInstructions: z.string().optional(),
  isHostReviewable: z.boolean().default(true),
  keepMemory: z.boolean().default(true),
});

export type GuestChatConfig = z.infer<typeof GuestChatConfigSchema>;

export const GuestChatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  cue: z.string().optional(),
  timestamp: z.number(),
});

export const GuestChatTranscriptSchema = z.object({
  id: z.string(),
  guestId: z.string(),
  guestName: z.string(),
  speakerCharacterId: z.string().optional(),
  characterId: z.string(),
  characterTitle: z.string(),
  messages: z.array(GuestChatMessageSchema),
  lastUpdated: z.number(),
});

export type GuestChatMessage = z.infer<typeof GuestChatMessageSchema>;
export type GuestChatTranscript = z.infer<typeof GuestChatTranscriptSchema>;

/**
 * Reproducibility record for a generated image: the Art Direction inputs plus
 * the exact prompts sent to the provider.
 */
export const ImageArtDirectionRecordSchema = z.object({
  artDirectionVersion: z.number(),
  prompt: z.string(),
  negativePrompt: z.string().optional(),
  categoryId: z.string().optional(),
  themeId: z.string().optional(),
  cameraPresetId: z.string().optional(),
  cameraVariant: z.string().optional(),
  styleReferenceMode: z.string().optional(),
  styleOverridden: z.boolean().optional(),
  styleOverrideMode: z.string().optional(),
  statureId: z.string().optional(),
  statureSource: z.string().optional(),
  figureInFrame: z.boolean().optional(),
  aspectRatio: z.string().optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
  generatedAt: z.number().optional(),
  enrichmentMode: z.enum(["llm-authored", "deterministic-fallback"]).optional(),
  fallbackReason: z
    .enum([
      "ai-disabled",
      "no-context",
      "timeout",
      "validation-failed",
      "upstream-error",
      "aborted",
    ])
    .optional(),
  themeResolutionSource: z
    .enum([
      "entity-override",
      "inherited-override",
      "explicit-theme",
      "context-inferred",
      "neutral-editorial",
    ])
    .optional(),
  visualAnchors: z.array(z.string()).optional(),
});

export type ImageArtDirectionRecord = z.infer<
  typeof ImageArtDirectionRecordSchema
>;

export const ReportProvenanceSchema = z.object({
  origin: z.enum(["canvas", "graph", "table"]),
  canvasId: z.string().optional(),
  selection: z.enum(["entire", "selected"]).optional(),
  entityIds: z.array(z.string()).optional(),
  include: z.object({
    descriptions: z.boolean(),
    relationships: z.boolean(),
    factionsAffiliations: z.boolean(),
    portraits: z.boolean(),
    notes: z.boolean(),
    gmOnlySecrets: z.boolean(),
    // Added later; reports saved before then include both kinds.
    canvasConnections: z.boolean().optional(),
    graphConnections: z.boolean().optional(),
  }),
  // "detailed" is legacy: still accepted so previously saved reports load.
  detail: z.enum(["brief", "standard", "detailed"]),
  generatedAt: z.number(),
  contentHash: z.string(),
});

export type ReportProvenance = z.infer<typeof ReportProvenanceSchema>;

/** Where a materialised or imported adventure entry came from. */
export const AdventureSourceSchema = z.object({
  packageId: z.string(),
  packageVersion: z.string(),
  packageHash: z.string(),
  actorIds: z.array(z.string()),
  encounterIds: z.array(z.string()),
  sourceTitle: z.string(),
  sourceAuthors: z.array(z.string()).optional(),
  sourceLicense: z.string().optional(),
  artCredit: z.string().optional(),
  sourceId: z.string().optional(),
  sourceFormat: z
    .enum([
      "adventure-json/v1",
      "one-shot/v1",
      "legacy-source-package",
      "adventure-scenario/v1",
    ])
    .optional(),
  sourceRole: z
    .enum([
      "root",
      "scene",
      "actor",
      "location",
      "faction",
      "item",
      "clue",
      "ending",
      "gm-briefing",
    ])
    .optional(),
  adventureLabel: z.string().optional(),
  order: z.number().int().min(0).optional(),
});

export type AdventureSource = z.infer<typeof AdventureSourceSchema>;

export const EntitySchema = z.object({
  id: z.string().min(1),
  type: EntityTypeSchema,
  title: z.string().min(1),
  labels: z.array(z.string()).default([]),
  aliases: z.array(z.string().trim().min(1)).default([]),
  connections: z.array(ConnectionSchema).default([]),

  content: z.string().default(""), // Markdown content, default empty
  lore: z.string().optional(), // Extended lore & rich notes
  artDirection: z.string().optional(),
  /** Opaque owner-only extension; validate before use and retain for recovery. */
  adventureArtwork: z.unknown().optional(),
  /** Owner-only provenance for entries created from an approved adventure package. */
  adventureSource: AdventureSourceSchema.optional(),
  image: z.string().optional(),
  silhouette: z.string().optional(),
  illustrationId: z.string().max(100).optional(),
  thumbnail: z.string().optional(),
  /** Which part of `image` to keep in view when it's cropped to a shape
   * (graph node, VTT token) that doesn't match its aspect ratio. */
  imageFocus: z.enum(IMAGE_FOCUS_VALUES).optional(),
  /**
   * Art Direction inputs and composed prompts for the current image, kept so a
   * generation can be reproduced or explained. Absent on images generated
   * before Art Direction v2; those need no migration.
   */
  imageArtDirection: ImageArtDirectionRecordSchema.optional(),
  /** Ordered native multi-image attachments with per-image roles, visibility, and provenance. */
  images: z
    .array(EntityImageAttachmentSchema)
    .max(MAX_ENTITY_IMAGES)
    .optional(),
  date: TemporalMetadataSchema.optional(),
  start_date: TemporalMetadataSchema.optional(),
  end_date: TemporalMetadataSchema.optional(),
  metadata: z
    .object({
      coordinates: z.object({ x: z.number(), y: z.number() }).optional(),
      width: z.number().optional(),
      height: z.number().optional(),
      adventureScenario: z.unknown().optional(),
    })
    .optional(),
  status: z.enum(["active", "draft"]).optional().default("active"),
  discoverySource: z.string().optional(),
  lastUpdated: z.number().optional(),
  updatedAt: z.number().optional(),
  // Epoch ms. createdAt is set once at creation and preserved across edits;
  // modifiedAt is refreshed on every mutation (kept alongside updatedAt, which
  // remains the load-bearing field for sync scanning).
  createdAt: z.number().optional(),
  modifiedAt: z.number().optional(),
  _path: z.union([z.string(), z.array(z.string())]).optional(),
  parent: z.string().optional(),
  soundBite: SoundBiteSchema.optional(),
  guestChatConfig: GuestChatConfigSchema.optional(),
  visibility: z.enum(["visible", "hidden"]).optional(),
  kind: z.string().optional(),
  languageProfileVersion: z.literal(1).optional(),
  languageProfile: LanguageProfileV1Schema.optional(),
  statSheet: StatSheetSchema.optional(),
  report: ReportProvenanceSchema.optional(),
  biome: BiomeProfileSchema.optional(),
  traitPackage: TraitPackageDefinitionSchema.optional(),
  traitSelections: TraitSelectionsSchema.optional(),
  member_template: z.string().optional(),
  systemId: z.string().optional(),
});

export type Entity = z.infer<typeof EntitySchema>;
export type EntityType = z.infer<typeof EntityTypeSchema>;

export const DEFAULT_ENTITY_TYPE = "note";

export const DEFAULT_CATEGORIES: Category[] = [
  {
    id: "character",
    label: "Character",
    color: "#60a5fa",
    icon: "lucide:user",
  },
  {
    id: "creature",
    label: "Creature",
    color: "#f87171",
    icon: "lucide:paw-print",
  },
  {
    id: "location",
    label: "Location",
    color: "#4ade80",
    icon: "lucide:map-pin",
  },
  { id: "item", label: "Item", color: "#facc15", icon: "lucide:package" },
  { id: "event", label: "Event", color: "#e879f9", icon: "lucide:calendar" },
  { id: "faction", label: "Faction", color: "#fb923c", icon: "lucide:users" },
  { id: "note", label: "Note", color: "#94a3b8", icon: "lucide:file-text" },
];
