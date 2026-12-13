import { z } from "zod";

/**
 * Contract shared by the admin artwork routes (oracle-proxy) and the operator
 * console (docs/plans/admin-artwork-curation.mini-spec.md). Sizes and budgets
 * mirror what the artwork catalogue accepts for each variant.
 */

export const CURATION_REVIEW_STATES = [
  "pending",
  "approved",
  "deferred",
  "rejected",
] as const;
export type CurationReviewState = (typeof CURATION_REVIEW_STATES)[number];

/** Review decisions keyed by anonymous proposal key. */
export const CurationReviewsSchema = z.record(
  z.string().regex(/^[a-z0-9:+-]{1,512}$/),
  z.enum(CURATION_REVIEW_STATES),
);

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

/** People and creatures are portraits; places and moods are landscapes. */
export function artworkOrientationForId(id: string): ArtworkOrientation {
  return id.startsWith("npc-") || id.startsWith("monster-")
    ? "portrait"
    : "landscape";
}

export const ArtworkGenerateRequestSchema = z
  .object({
    prompt: z.string().trim().min(1).max(4000),
    orientation: z.enum(["portrait", "landscape"]),
    quality: z.enum(["medium", "high"]),
    proposalKey: z.string().trim().min(1).max(512),
    reviewer: z.string().max(200).optional(),
  })
  .strict();
export type ArtworkGenerateRequest = z.infer<
  typeof ArtworkGenerateRequestSchema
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
