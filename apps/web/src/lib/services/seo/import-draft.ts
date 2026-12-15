import { z } from "zod";

export const ImportDraftSchema = z.object({
  type: z.enum([
    "character",
    "creature",
    "location",
    "item",
    "event",
    "faction",
    "quest",
    "species",
    "note",
  ]),
  /** Vault entity sub-kind (e.g. "language" on notes), used by vault scans. */
  kind: z.string().optional(),
  title: z.string().min(1),
  content: z.string().default(""),
  lore: z.string().optional(),
  labels: z.array(z.string()).default(["imported-draft"]),
  status: z.enum(["active", "draft"]).default("active"),
  references: z.array(z.string()).optional(),
  relationships: z
    .array(
      z.object({
        title: z.string().min(1),
        type: z.string().optional(),
        label: z.string().optional(),
      }),
    )
    .optional(),
  parentReference: z.string().optional(),
  assets: z
    .array(
      z.object({
        originalName: z.string().min(1),
        mimeType: z.string().min(1),
        dataUrl: z.string().startsWith("data:"),
      }),
    )
    .optional(),
  discoverySource: z.string().optional(),
  /** Transient handoff hint from public generators; never persisted to OPFS. */
  sourceGeneratorType: z.string().optional(),
  systemId: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  /**
   * A rasterized diagram (e.g. the star-system generator's orbital diagram)
   * as a `data:image/png` URL, linked to the created entity's Map tab on
   * import (#1935 follow-up). localStorage can only hold strings, hence the
   * data-URL encoding rather than passing a Blob/File directly.
   */
  mapImageDataUrl: z.string().startsWith("data:image/").optional(),
});

export type ImportDraft = z.infer<typeof ImportDraftSchema>;

export function parseDrafts(payload: string): ImportDraft[] | null {
  try {
    const rawData = JSON.parse(payload);
    const drafts = Array.isArray(rawData)
      ? z.array(ImportDraftSchema).parse(rawData)
      : [ImportDraftSchema.parse(rawData)];
    return drafts.length > 0 ? drafts : null;
  } catch (err) {
    console.error("Failed to parse pending SEO draft:", err);
    return null;
  }
}
