import { z } from "zod";
import { ARTWORK_GENRES } from "../genres";

export const MAX_CATALOGUE_ASSETS = 600;
export const MAX_CATALOGUE_BYTES = 1024 * 1024;

export const DISPLAY_LIMITS = {
  portrait: { width: 768, height: 1024, bytes: 256 * 1024 },
  landscape: { width: 1280, height: 720, bytes: 384 * 1024 },
} as const;

const SAFE_URL_PATTERN =
  /^https:\/\/assets\.codexcryptica\.com\/adventure-artwork\/[a-zA-Z0-9_/-]+\.webp$/;
const IDENTIFIER_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const safeUrl = z.string().regex(SAFE_URL_PATTERN);
const identifier = z.string().regex(IDENTIFIER_PATTERN);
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

/**
 * Pure structural schema for a catalogue asset (no active-vocabulary
 * refinement, so release documents can embed assets alongside new words and
 * generate clean Draft 2020-12 JSON Schema).
 */
export const ArtworkAssetBaseSchema = z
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
      })
      .strict(),
    review: z
      .object({
        status: z.literal("approved"),
        reviewer: text,
        date: text,
        notes: text,
      })
      .strict(),
    withdrawn: z.boolean().optional(),
  })
  .strict();

export type ArtworkAsset = z.infer<typeof ArtworkAssetBaseSchema>;
export type VariantDimensions = z.infer<typeof variant>;
