import { z } from "zod";
import { ProposalIdentityContextSchema } from "./proposal-identity-context";

export * from "./proposal-identity-context";

/**
 * Contract shared by the admin artwork routes (oracle-proxy) and the operator
 * console (#5977). Sizes and budgets mirror what the artwork catalogue accepts
 * for each variant.
 */

export type ArtworkOrientation = "portrait" | "landscape";
export type ArtworkVariantName = "preview" | "display";

export const ARTWORK_VARIANT_SIZES: Record<
  ArtworkOrientation,
  Record<ArtworkVariantName, { width: number; height: number; bytes: number }>
> = {
  portrait: {
    preview: { width: 240, height: 320, bytes: 32 * 1024 },
    display: { width: 768, height: 1024, bytes: 256 * 1024 },
  },
  landscape: {
    preview: { width: 320, height: 180, bytes: 32 * 1024 },
    display: { width: 1280, height: 720, bytes: 384 * 1024 },
  },
};

/** `<prefix>-<genre>-<name>-NN`, as catalogue ids are written. */
export const ARTWORK_ID_PATTERN =
  /^(npc|loc|scene|atmo|monster)-[a-z0-9]+(?:-[a-z0-9]+)*-\d{2}$/;

export const NON_NPC_ARTWORK_TYPES = [
  "monster",
  "location",
  "scene",
  "atmosphere",
] as const;
export type NonNpcArtworkType = (typeof NON_NPC_ARTWORK_TYPES)[number];
export const NON_NPC_PROMPT_VERSION = 1 as const;
export const NON_NPC_PROMPT_MIN_CHARS = 100;
export const NON_NPC_PROMPT_MAX_CHARS = 1500;

/** People and creatures are portraits; places and moods are landscapes. */
export function artworkOrientationForId(id: string): ArtworkOrientation {
  return id.startsWith("npc-") || id.startsWith("monster-")
    ? "portrait"
    : "landscape";
}

const cue = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64);
export const NPC_VISUAL_IDENTITY_SCHEMA_VERSION = 1 as const;
export const NPC_VISUAL_IDENTITY_SUPPORTED_PROMPT_VERSIONS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9,
] as const;
export const NPC_VISUAL_IDENTITY_PROMPT_VERSION = 9 as const;
export type NpcVisualIdentityPromptVersion =
  (typeof NPC_VISUAL_IDENTITY_SUPPORTED_PROMPT_VERSIONS)[number];
export const NPC_VISUAL_IDENTITY_MAX_BYTES = 1400;
export const NPC_PORTRAIT_PROMPT_MIN_CHARS = 120;
export const NPC_PORTRAIT_PROMPT_MAX_CHARS = 1400;
export const NPC_PREVIOUS_IDENTITY_SUMMARY_MAX_CHARS = 400;
export const NPC_COLLECTION_SUMMARY_MAX_CHARS = 600;
export const NPC_VISUAL_IDENTITY_SOURCES = ["llm", "fallback"] as const;
export type NpcVisualIdentitySource =
  (typeof NPC_VISUAL_IDENTITY_SOURCES)[number];
export const NPC_VISUAL_IDENTITY_FALLBACK_REASONS = [
  "unconfigured",
  "timeout",
  "upstream-error",
  "validation-failed",
] as const;
export type NpcVisualIdentityFallbackReason =
  (typeof NPC_VISUAL_IDENTITY_FALLBACK_REASONS)[number];

const identityField = (max: number) => z.string().trim().min(1).max(max);

export const AdminNpcVisualIdentitySchema = z
  .object({
    apparentAge: identityField(60),
    physique: identityField(80),
    presentation: identityField(60),
    faceMorphology: identityField(160),
    hairAndGrooming: identityField(140),
    complexionAndMarks: identityField(140),
    attireAndAccessories: identityField(180),
    speciesTraits: identityField(240).optional(),
  })
  .strict()
  .superRefine((identity, ctx) => {
    if (
      new TextEncoder().encode(JSON.stringify(identity)).length >
      NPC_VISUAL_IDENTITY_MAX_BYTES
    ) {
      ctx.addIssue({
        code: "custom",
        message: `Visual identity exceeds ${NPC_VISUAL_IDENTITY_MAX_BYTES}-byte JSON budget`,
      });
    }
  });
export type AdminNpcVisualIdentity = z.infer<
  typeof AdminNpcVisualIdentitySchema
>;

const adminArtworkMetaTrailerFields = {
  source: z.enum(NPC_VISUAL_IDENTITY_SOURCES),
  model: z.string().trim().min(1).max(120).optional(),
  fallbackReason: z.enum(NPC_VISUAL_IDENTITY_FALLBACK_REASONS).optional(),
} as const;

export const AdminNpcVisualIdentityMetaSchema = z
  .object({
    schemaVersion: z.literal(NPC_VISUAL_IDENTITY_SCHEMA_VERSION),
    promptVersion: z.union([
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(5),
      z.literal(6),
      z.literal(7),
      z.literal(8),
      z.literal(9),
    ]),
    ...adminArtworkMetaTrailerFields,
    fallbackDetails: z.array(z.string().min(1)).optional(),
  })
  .strict();
export type AdminNpcVisualIdentityMeta = z.infer<
  typeof AdminNpcVisualIdentityMetaSchema
>;

export const NpcIdentityCompositionSchema = z
  .object({
    pose: cue,
    framing: cue,
    cameraAngle: cue,
    expression: cue,
    age: cue,
    physique: cue,
    genderPresentation: cue,
    lightingMood: cue,
  })
  .strict();

export const NpcIdentityProposalSchema = z
  .object({
    key: z.string().regex(/^[a-z0-9:+_-]{1,512}$/),
    genre: cue,
    archetype: z
      .string()
      .regex(/^[a-z0-9]+(?:[+_-][a-z0-9]+)*$/)
      .max(128),
    requiredPrimary: z.array(cue).max(8),
    requiredDemographic: z.array(cue).max(4),
    // Four categories of eight cues each (#6369).
    optionalCues: z.array(cue).max(32),
    identityContext: ProposalIdentityContextSchema.optional(),
  })
  .strict();

export function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

const noControlChars = (value: string): boolean => !hasControlChars(value);

export const NpcIdentityClausesSchema = z
  .object({
    pose: identityField(240),
    framing: identityField(160),
    cameraAngle: identityField(160),
    expression: identityField(160),
    age: identityField(100).nullable().optional(),
    physique: identityField(120).optional(),
    genderPresentation: identityField(80).nullable().optional(),
    lightingMood: identityField(160).nullable().optional(),
  })
  .strict();

export const NpcIdentityCandidateSchema = z
  .object({
    proposal: NpcIdentityProposalSchema,
    composition: NpcIdentityCompositionSchema,
    clauses: NpcIdentityClausesSchema.optional(),
    previousIdentitySummary: z
      .string()
      .trim()
      .min(1)
      .max(NPC_PREVIOUS_IDENTITY_SUMMARY_MAX_CHARS)
      .optional(),
    collectionSummary: z
      .string()
      .trim()
      .min(1)
      .max(NPC_COLLECTION_SUMMARY_MAX_CHARS)
      .refine(noControlChars, {
        message: "Collection summary cannot contain control characters",
      })
      .optional(),
    preservedIdentity: AdminNpcVisualIdentitySchema.optional(),
  })
  .strict();
export type NpcIdentityCandidateInput = z.infer<
  typeof NpcIdentityCandidateSchema
>;

export const ArtworkIdentityRequestSchema = NpcIdentityCandidateSchema.extend({
  reviewer: z.string().max(200).optional(),
}).strict();
export type ArtworkIdentityRequest = z.infer<
  typeof ArtworkIdentityRequestSchema
>;

const nonNpcPromptCandidateShape = {
  key: z.string().regex(/^[a-z0-9:+_-]{1,512}$/),
  type: z.enum(NON_NPC_ARTWORK_TYPES),
  genre: cue,
  primaryCues: z.array(cue).max(16),
  requiredAnatomyCues: z.array(cue).max(16).optional(),
  preferredCues: z.array(cue).max(16).optional(),
  settingCues: z.array(cue).max(16).default([]),
  moodCues: z.array(cue).max(16).default([]),
  timeCues: z.array(cue).max(16).default([]),
  excludes: z.array(cue).max(16).default([]),
  currentPrompt: z.string().trim().min(1).max(4000).optional(),
  promptEdited: z.boolean().optional(),
} as const;

function validateNonNpcPromptCandidate(
  candidate: {
    type: NonNpcArtworkType;
    requiredAnatomyCues?: readonly string[];
    preferredCues?: readonly string[];
  },
  ctx: z.RefinementCtx,
): void {
  if (
    candidate.type !== "monster" &&
    (candidate.requiredAnatomyCues !== undefined ||
      candidate.preferredCues !== undefined)
  ) {
    ctx.addIssue({
      code: "custom",
      message:
        "requiredAnatomyCues and preferredCues are only valid for monster prompt candidates",
    });
  }
}

export const NonNpcPromptCandidateSchema = z
  .object(nonNpcPromptCandidateShape)
  .strict()
  .superRefine(validateNonNpcPromptCandidate);
export type NonNpcPromptCandidate = z.infer<typeof NonNpcPromptCandidateSchema>;
export type NonNpcPromptCandidateInput = z.input<
  typeof NonNpcPromptCandidateSchema
>;

export const ArtworkPromptEnhanceRequestSchema = z
  .object({
    ...nonNpcPromptCandidateShape,
    reviewer: z.string().max(200).optional(),
  })
  .strict()
  .superRefine(validateNonNpcPromptCandidate);
export type ArtworkPromptEnhanceRequest = z.infer<
  typeof ArtworkPromptEnhanceRequestSchema
>;
export type ArtworkPromptEnhanceRequestInput = z.input<
  typeof ArtworkPromptEnhanceRequestSchema
>;

export const AdminArtworkPromptMetaSchema = z
  .object({
    promptVersion: z.literal(NON_NPC_PROMPT_VERSION),
    ...adminArtworkMetaTrailerFields,
  })
  .strict();
export type AdminArtworkPromptMeta = z.infer<
  typeof AdminArtworkPromptMetaSchema
>;

export const ArtworkGenerateRequestSchema = z
  .object({
    prompt: z.string().trim().min(1).max(4000),
    promptEdited: z.boolean().optional(),
    orientation: z.enum(["portrait", "landscape"]),
    quality: z.enum(["medium", "high"]),
    proposalKey: z.string().trim().min(1).max(512),
    reviewer: z.string().max(200).optional(),
    npcCandidate: NpcIdentityCandidateSchema.optional(),
    visualIdentity: AdminNpcVisualIdentitySchema.optional(),
    visualIdentityMeta: AdminNpcVisualIdentityMetaSchema.optional(),
    promptCandidate: NonNpcPromptCandidateSchema.optional(),
    promptMeta: AdminArtworkPromptMetaSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.promptCandidate && (data.npcCandidate || data.visualIdentity)) {
      ctx.addIssue({
        code: "custom",
        message: "promptCandidate cannot be combined with NPC identity fields",
      });
    }
  });
export type ArtworkGenerateRequest = z.infer<
  typeof ArtworkGenerateRequestSchema
>;

export const ArtworkCueSlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Cue must be 2-64 char kebab-case");

export const AdminArtworkAliasUpsertSchema = z
  .object({
    alias: ArtworkCueSlugSchema,
    canonicalCue: ArtworkCueSlugSchema,
    reviewer: z.string().max(200).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.alias === data.canonicalCue) {
      ctx.addIssue({
        code: "custom",
        path: ["canonicalCue"],
        message: "Alias and canonical cue must differ",
      });
    }
  });
export type AdminArtworkAliasUpsert = z.infer<
  typeof AdminArtworkAliasUpsertSchema
>;

/** Normalizes an optional operator/reviewer name to a single-line <=64-char audit actor. */
export function normalizeAdminActor(
  ...candidates: unknown[]
): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const normalized = Array.from(candidate, (ch) => {
      const code = ch.charCodeAt(0);
      return code < 0x20 || code === 0x7f ? " " : ch;
    })
      .join("")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 64)
      .trim();
    if (normalized.length > 0) return normalized;
  }
  return undefined;
}
