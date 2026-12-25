import { z } from "zod";
import {
  ARTWORK_ID_PATTERN,
  ARTWORK_VARIANT_SIZES,
  artworkOrientationForId,
} from "schema";
import { ARTWORK_GENRES, type ArtworkCatalogueGenre } from "./genres";
export { ARTWORK_GENRES, type ArtworkCatalogueGenre };
import {
  IntendedPortraitCompositionSchema,
  IntendedPortraitIdentitySchema,
  NpcVisualIdentityProvenanceSchema,
  ReviewedPortraitIdentitySchema,
} from "./portrait-identity-schema";
import { FEATURE_CUES, KNOWN_ARTWORK_CUES } from "./static-lexicon";

/**
 * Shared public-generator gap & direct-catalogue validation contract (#5977).
 * Framework-free so browser, tests, and Cloudflare Worker share one contract.
 */

export const ARTWORK_GAP_TYPES = [
  "location",
  "npc",
  "scene",
  "atmosphere",
  "monster",
] as const;
export type ArtworkGapType = (typeof ARTWORK_GAP_TYPES)[number];

export const GAP_OUTCOMES = ["missing", "fallback", "partial"] as const;
export type GapOutcome = (typeof GAP_OUTCOMES)[number];

export const GAP_STATUSES = ["open", "resolved", "ignored"] as const;
export type GapStatus = (typeof GAP_STATUSES)[number];

export const GAP_ENVIRONMENTS = ["production", "staging"] as const;
export type GapEnvironment = (typeof GAP_ENVIRONMENTS)[number];

export const ARTWORK_CUE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isArtworkCue(value: string): boolean {
  return (
    value.length >= 2 && value.length <= 64 && ARTWORK_CUE_PATTERN.test(value)
  );
}

/** Most cues in each optional category (features, setting, mood, time) (#6369). */
export const MAX_CATEGORY_CUES = 8;

/** Most cues on one catalogue asset: four full categories and the subject. */
export const MAX_ASSET_CUES = 40;

/**
 * An age the matcher groups under "adult" but a portrait must still show. It
 * travels as a feature, because demographics allow one matching age (#6369).
 */
export const APPARENT_AGE_CUE = "middle-aged";

const cueSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(ARTWORK_CUE_PATTERN, "Cue must be 2-64 char kebab-case");

export const DEMOGRAPHIC_CUES = [
  "female",
  "male",
  "androgynous",
  "child",
  "teen",
  "young",
  "adult",
  "aged",
] as const;
export type DemographicCue = (typeof DEMOGRAPHIC_CUES)[number];

const NPC_GENDER_CUES = new Set<string>(["female", "male", "androgynous"]);
const NPC_AGE_CUES = new Set<string>([
  "child",
  "teen",
  "young",
  "adult",
  "aged",
]);

const demographicCueSchema = z.enum(DEMOGRAPHIC_CUES);

const hintTermSchema = z
  .string()
  .min(2)
  .max(32)
  .regex(ARTWORK_CUE_PATTERN, "Identity hint term must be kebab-case");

export const IDENTITY_HINTS_MAX_BYTES = 512;

export const IdentityHintsSchema = z
  .object({
    nationality: z.array(hintTermSchema).min(1).max(2).optional(),
    culturalHeritage: z.array(hintTermSchema).min(1).max(2).optional(),
    complexion: hintTermSchema.optional(),
    hairColour: z.array(hintTermSchema).min(1).max(2).optional(),
    hairTexture: hintTermSchema.optional(),
  })
  .strict()
  .superRefine((hints, ctx) => {
    const hasField =
      hints.nationality !== undefined ||
      hints.culturalHeritage !== undefined ||
      hints.complexion !== undefined ||
      hints.hairColour !== undefined ||
      hints.hairTexture !== undefined;
    if (!hasField) {
      ctx.addIssue({
        code: "custom",
        message: "Identity hints must include at least one facet",
      });
    }
    if (
      new TextEncoder().encode(JSON.stringify(hints)).length >
      IDENTITY_HINTS_MAX_BYTES
    ) {
      ctx.addIssue({
        code: "custom",
        message: `Identity hints exceed ${IDENTITY_HINTS_MAX_BYTES}-byte limit`,
      });
    }
  });
export type IdentityHints = z.infer<typeof IdentityHintsSchema>;

export const ArtworkGapReportSchema = z
  .object({
    genre: z.enum(ARTWORK_GENRES),
    type: z.enum(ARTWORK_GAP_TYPES),
    requestedCues: z.array(cueSchema).min(1).max(16),
    demographicCues: z.array(demographicCueSchema).max(6).default([]),
    featureCues: z.array(cueSchema).max(MAX_CATEGORY_CUES).default([]),
    settingCues: z.array(cueSchema).max(MAX_CATEGORY_CUES).default([]),
    moodCues: z.array(cueSchema).max(MAX_CATEGORY_CUES).default([]),
    timeCues: z.array(cueSchema).max(MAX_CATEGORY_CUES).default([]),
    matchedAssetId: z
      .string()
      .regex(ARTWORK_ID_PATTERN)
      .nullable()
      .default(null),
    outcome: z.enum(GAP_OUTCOMES),
    identityHints: IdentityHintsSchema.optional(),
  })
  .strict()
  .superRefine((report, ctx) => {
    if (report.identityHints !== undefined && report.type !== "npc") {
      ctx.addIssue({
        code: "custom",
        message: "identityHints is only valid for npc gap reports",
      });
    }
    if (report.outcome === "missing" && report.matchedAssetId !== null) {
      ctx.addIssue({
        code: "custom",
        message: "matchedAssetId must be null when outcome is missing",
      });
    }
    if (report.type !== "npc" && report.demographicCues.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: "demographicCues is only valid for npc gap reports",
      });
    }
    if (report.type !== "npc" && report.featureCues.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: "featureCues is only valid for npc gap reports",
      });
    }
  });
export type ArtworkGapReport = z.infer<typeof ArtworkGapReportSchema>;

export const ArtworkGapStatusUpdateSchema = z
  .object({
    status: z.enum(GAP_STATUSES),
    reviewer: z.string().max(200).optional(),
  })
  .strict();
export type ArtworkGapStatusUpdate = z.infer<
  typeof ArtworkGapStatusUpdateSchema
>;

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

export function canonicalizeIdentityHints(
  hints: IdentityHints | undefined,
): IdentityHints | undefined {
  if (!hints) return undefined;
  const normalized: Record<string, unknown> = {};
  for (const key of [
    "nationality",
    "culturalHeritage",
    "hairColour",
  ] as const) {
    const list = hints[key];
    if (list?.length) normalized[key] = sortedUnique(list);
  }
  if (hints.complexion) normalized.complexion = hints.complexion;
  if (hints.hairTexture) normalized.hairTexture = hints.hairTexture;
  return Object.keys(normalized).length > 0
    ? (normalized as IdentityHints)
    : undefined;
}

function takeUniqueCategorized(
  values: readonly string[] | undefined,
  seen: Set<string>,
): string[] {
  const out: string[] = [];
  for (const cue of sortedUnique(values ?? [])) {
    if (seen.has(cue)) continue;
    seen.add(cue);
    out.push(cue);
  }
  return out;
}

function normalizeGapCues(input: {
  readonly requestedCues: readonly string[];
  readonly demographicCues?: readonly string[];
  readonly featureCues?: readonly string[];
  readonly settingCues?: readonly string[];
  readonly moodCues?: readonly string[];
  readonly timeCues?: readonly string[];
}) {
  const requestedCues = sortedUnique(input.requestedCues);
  const seen = new Set<string>(requestedCues);
  const rawDemographics = sortedUnique(input.demographicCues ?? []);
  const disjointDemographics = takeUniqueCategorized(
    input.demographicCues,
    seen,
  );
  const featureCues = takeUniqueCategorized(input.featureCues, seen);
  const settingCues = takeUniqueCategorized(input.settingCues, seen);
  const moodCues = takeUniqueCategorized(input.moodCues, seen);
  const timeCues = takeUniqueCategorized(input.timeCues, seen);
  const hasCategorized =
    featureCues.length > 0 ||
    settingCues.length > 0 ||
    moodCues.length > 0 ||
    timeCues.length > 0;
  return {
    requestedCues,
    demographicCues: (hasCategorized
      ? disjointDemographics
      : rawDemographics) as DemographicCue[],
    featureCues,
    settingCues,
    moodCues,
    timeCues,
    hasCategorized,
  };
}

export function canonicalizeGapReport(
  report: ArtworkGapReport,
): ArtworkGapReport {
  const identityHints = canonicalizeIdentityHints(report.identityHints);
  const {
    requestedCues,
    demographicCues,
    featureCues,
    settingCues,
    moodCues,
    timeCues,
  } = normalizeGapCues(report);
  return {
    genre: report.genre,
    type: report.type,
    requestedCues,
    demographicCues,
    featureCues,
    settingCues,
    moodCues,
    timeCues,
    matchedAssetId: report.matchedAssetId ?? null,
    outcome: report.outcome,
    ...(identityHints ? { identityHints } : {}),
  };
}

export interface GapKeyInput {
  readonly environment: GapEnvironment;
  readonly genre: ArtworkCatalogueGenre;
  readonly type: ArtworkGapType;
  readonly requestedCues: readonly string[];
  readonly demographicCues?: readonly string[];
  readonly featureCues?: readonly string[];
  readonly settingCues?: readonly string[];
  readonly moodCues?: readonly string[];
  readonly timeCues?: readonly string[];
  readonly matchedAssetId?: string | null;
  readonly outcome: GapOutcome;
  readonly identityHints?: IdentityHints;
}

export async function computeGapKey(input: GapKeyInput): Promise<string> {
  const {
    requestedCues,
    demographicCues,
    featureCues,
    settingCues,
    moodCues,
    timeCues,
    hasCategorized,
  } = normalizeGapCues(input);
  const hints = canonicalizeIdentityHints(input.identityHints);
  const canonicalHints = hints ? JSON.stringify(hints) : "";
  const parts = [
    input.environment,
    input.genre,
    input.type,
    requestedCues.join(","),
    demographicCues.join(","),
    input.matchedAssetId ?? "",
    input.outcome,
    canonicalHints,
  ];
  if (hasCategorized) {
    parts.push(
      featureCues.join(","),
      settingCues.join(","),
      moodCues.join(","),
      timeCues.join(","),
    );
  }
  const canonical = parts.join("|");
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

const safeVariantUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      url.origin === "https://assets.codexcryptica.com" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname.startsWith("/adventure-artwork/") &&
      /^\/adventure-artwork\/[a-zA-Z0-9_/-]+\.webp$/.test(url.pathname) &&
      !value.includes("%")
    );
  } catch {
    return false;
  }
});

const openVariantSchema = z
  .object({
    url: safeVariantUrl,
    mime: z.literal("image/webp"),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    bytes: z.number().int().positive(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();

const nonEmptyText = z.string().trim().min(1);

export const OpenCatalogueAssetSchema = z
  .object({
    id: z.string().regex(ARTWORK_ID_PATTERN).max(100),
    version: z.number().int().positive(),
    type: z.enum(ARTWORK_GAP_TYPES),
    genres: z.array(z.enum(ARTWORK_GENRES)).min(1),
    primaryCues: z.array(cueSchema),
    settingCues: z.array(cueSchema),
    moodCues: z.array(cueSchema),
    timeCues: z.array(cueSchema),
    demographicCues: z.array(cueSchema).optional(),
    featureCues: z.array(cueSchema).max(MAX_CATEGORY_CUES).optional(),
    excludes: z.array(cueSchema),
    alt: nonEmptyText.max(240),
    variants: z
      .object({ preview: openVariantSchema, display: openVariantSchema })
      .strict(),
    crop: z
      .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
      .strict()
      .optional(),
    origin: z.literal("team-generated-ai"),
    provenance: z
      .object({
        tool: nonEmptyText,
        model: nonEmptyText,
        generatedAt: nonEmptyText,
        prompt: nonEmptyText,
        creator: nonEmptyText,
        distributionBasis: nonEmptyText,
        referencePermissions: nonEmptyText,
        attribution: nonEmptyText,
        intendedComposition: IntendedPortraitCompositionSchema.optional(),
        intendedIdentity: IntendedPortraitIdentitySchema.optional(),
        visualIdentity: NpcVisualIdentityProvenanceSchema.optional(),
      })
      .strict(),
    review: z
      .object({
        status: z.literal("approved"),
        reviewer: nonEmptyText,
        date: nonEmptyText,
        notes: nonEmptyText,
        identityReview: ReviewedPortraitIdentitySchema.optional(),
      })
      .strict(),
    withdrawn: z.boolean().optional(),
  })
  .strict()
  // fallow-ignore-next-line complexity -- Direct catalogue validation checks cue uniqueness, budgets, and NPC-only constraints.
  .superRefine((asset, ctx) => {
    const orientation = artworkOrientationForId(asset.id);
    const isPortraitAsset = asset.type === "npc" || asset.type === "monster";
    if ((orientation === "portrait") !== isPortraitAsset) {
      ctx.addIssue({
        code: "custom",
        message: `Asset id ${asset.id} prefix does not match type ${asset.type}`,
      });
    }

    const allCues = [
      ...asset.primaryCues,
      ...asset.settingCues,
      ...asset.moodCues,
      ...asset.timeCues,
      ...(asset.demographicCues ?? []),
      ...(asset.featureCues ?? []),
      ...asset.excludes,
    ];
    const badCues = allCues.filter((value) => !isArtworkCue(value));
    if (badCues.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: `Invalid cues: ${[...new Set(badCues)].join(", ")}`,
      });
    }
    if (allCues.length > MAX_ASSET_CUES) {
      ctx.addIssue({
        code: "custom",
        message: `Too many cues (max ${MAX_ASSET_CUES})`,
      });
    }
    if (new Set(allCues).size !== allCues.length) {
      ctx.addIssue({ code: "custom", message: "Duplicate cue across fields" });
    }
    if (asset.primaryCues.length < 1) {
      ctx.addIssue({
        code: "custom",
        message:
          asset.type === "monster"
            ? "Monster assets require at least one primaryCue"
            : "Assets require at least one primaryCue",
      });
    }

    const demographics = asset.demographicCues ?? [];
    if (
      (asset.type !== "npc" && demographics.length > 0) ||
      demographics.some(
        (c) => !NPC_GENDER_CUES.has(c) && !NPC_AGE_CUES.has(c),
      ) ||
      demographics.filter((c) => NPC_GENDER_CUES.has(c)).length > 1 ||
      demographics.filter((c) => NPC_AGE_CUES.has(c)).length > 1
    ) {
      ctx.addIssue({ code: "custom", message: "Invalid NPC demographic cues" });
    }

    const features = asset.featureCues ?? [];
    if (asset.type !== "npc" && features.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: "featureCues is only valid for npc assets",
      });
    } else if (asset.type === "npc") {
      const elsewhere = [
        ...asset.primaryCues,
        ...asset.settingCues,
        ...asset.moodCues,
        ...asset.timeCues,
        ...(asset.demographicCues ?? []),
        ...asset.excludes,
      ];
      if (
        features.some(
          (value) => KNOWN_ARTWORK_CUES.has(value) && !FEATURE_CUES.has(value),
        ) ||
        elsewhere.some((value) => FEATURE_CUES.has(value))
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Invalid NPC feature cues (features belong in featureCues)",
        });
      }
    }

    if (new Set(asset.genres).size !== asset.genres.length) {
      ctx.addIssue({ code: "custom", message: "Duplicate genres" });
    }

    const limits = ARTWORK_VARIANT_SIZES[orientation];
    const { preview, display } = asset.variants;
    if (
      preview.width > limits.preview.width ||
      preview.height > limits.preview.height ||
      preview.bytes > limits.preview.bytes
    ) {
      ctx.addIssue({ code: "custom", message: "Preview exceeds budget" });
    }
    if (
      display.width > limits.display.width ||
      display.height > limits.display.height ||
      display.bytes > limits.display.bytes
    ) {
      ctx.addIssue({ code: "custom", message: "Display exceeds budget" });
    }

    if (
      asset.type !== "npc" &&
      (asset.provenance.intendedComposition !== undefined ||
        asset.provenance.intendedIdentity !== undefined ||
        asset.provenance.visualIdentity !== undefined ||
        asset.review.identityReview !== undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "NPC identity metadata is only valid for npc assets",
      });
    }
  });
export type OpenCatalogueAsset = z.infer<typeof OpenCatalogueAssetSchema>;

export function validateOpenCatalogueAsset(
  input: unknown,
): { ok: true; asset: OpenCatalogueAsset } | { ok: false; message: string } {
  const parsed = OpenCatalogueAssetSchema.safeParse(input);
  if (parsed.success) return { ok: true, asset: parsed.data };
  const messages = [
    ...new Set(parsed.error.issues.map((issue) => issue.message)),
  ];
  return { ok: false, message: messages.join("; ") || "Invalid artwork asset" };
}
