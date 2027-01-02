import { computeVaultTag, SCOPED_REVISION_PREFIX } from "./chat-bridge-scope";
import { z } from "zod";
import { isPrivateArtworkSnapshotPath } from "./adventure-artwork";
import { IMAGE_FOCUS_VALUES, type ImageFocus } from "./image-focus";

export const ENTITY_IMAGE_ROLES = [
  "portrait",
  "exterior",
  "interior",
  "floorplan",
  "handout",
  "other",
] as const;

export const EntityImageRoleSchema = z.enum(ENTITY_IMAGE_ROLES);
export type EntityImageRole = z.infer<typeof EntityImageRoleSchema>;

export const ENTITY_IMAGE_PROVENANCE_KINDS = [
  "generated",
  "external",
  "commissioned",
  "unknown",
] as const;

export const EntityImageProvenanceKindSchema = z.enum(
  ENTITY_IMAGE_PROVENANCE_KINDS,
);
export type EntityImageProvenanceKind = z.infer<
  typeof EntityImageProvenanceKindSchema
>;

export const ENTITY_IMAGE_MIME_TYPES = [
  "image/webp",
  "image/png",
  "image/jpeg",
] as const;

export const EntityImageMimeTypeSchema = z.enum(ENTITY_IMAGE_MIME_TYPES);
export type EntityImageMimeType = z.infer<typeof EntityImageMimeTypeSchema>;

export const ENTITY_IMAGE_VISIBILITIES = ["visible", "hidden"] as const;
export const EntityImageVisibilitySchema = z.enum(ENTITY_IMAGE_VISIBILITIES);
export type EntityImageVisibility = z.infer<typeof EntityImageVisibilitySchema>;

export const MAX_ENTITY_IMAGES = 32;
export const LEGACY_PRIMARY_IMAGE_ID = "legacy-primary";

const SafePublicUrlSchema = z
  .string()
  .max(2048)
  .refine((val) => {
    try {
      const url = new URL(val);
      return (
        (url.protocol === "https:" || url.protocol === "http:") &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }, "Must be an http(s) URL without embedded credentials");

const Sha256HexSchema = z.string().regex(/^[a-f0-9]{64}$/i);

export const EntityImageProvenanceSchema = z.object({
  kind: EntityImageProvenanceKindSchema,
  /** Public attribution URL where the asset originated; never fetched by CC. */
  sourceUrl: SafePublicUrlSchema.optional(),
  /** Free-text source label (e.g. "Watabou One Page Dungeon"). */
  sourceLabel: z.string().max(200).optional(),
  creator: z.string().max(200).optional(),
  license: z.string().max(200).optional(),
  attribution: z.string().max(500).optional(),
  /** Generator metadata for AI- or tool-produced assets. */
  generator: z.string().max(120).optional(),
  generatorVersion: z.string().max(64).optional(),
  seed: z.string().max(128).optional(),
  modifications: z.string().max(500).optional(),
  /** SHA-256 of the original intake bytes before CC WebP conversion. */
  sourceSha256: Sha256HexSchema.optional(),
  /** GM-only reproducibility notes / prompts; stripped in player-safe exports. */
  internalNotes: z.string().max(2000).optional(),
});

export type EntityImageProvenance = z.infer<typeof EntityImageProvenanceSchema>;

export const EntityImageAttachmentSchema = z.object({
  /** Stable opaque ID (e.g. "img_<uuid-short>" or "legacy-primary" for virtual legacy view). */
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
  /** Vault-relative asset path (e.g. "images/img_<entity>_<id>.webp"). */
  image: z.string().min(1).max(512),
  /** Optional vault-relative derived thumbnail path. */
  thumbnail: z.string().min(1).max(512).optional(),
  role: EntityImageRoleSchema.default("other"),
  /** Short display label (e.g. "Ground floor", "Cellar"). */
  label: z.string().max(120).optional(),
  caption: z.string().max(500).optional(),
  alt: z.string().max(300).optional(),
  /** Per-attachment visibility; effective visibility also requires parent entity visibility. */
  visibility: EntityImageVisibilitySchema.default("visible"),
  provenance: EntityImageProvenanceSchema.optional(),
  imageFocus: z.enum(IMAGE_FOCUS_VALUES).optional(),
  /** Stored asset dimensions in CSS pixels (post-transcode). */
  width: z.number().int().positive().max(16_384).optional(),
  height: z.number().int().positive().max(16_384).optional(),
  /** Stored asset MIME type (normally "image/webp"). */
  mimeType: EntityImageMimeTypeSchema.optional(),
  /** SHA-256 of the stored vault asset bytes (post-transcode). */
  sha256: Sha256HexSchema.optional(),
  /** Epoch ms timestamps. */
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export type EntityImageAttachment = z.infer<typeof EntityImageAttachmentSchema>;

export interface LegacyArtDirectionInput {
  prompt?: string;
  negativePrompt?: string;
  provider?: string;
  model?: string;
}

export interface EntityImageSource {
  id?: string;
  type?: string;
  image?: string;
  thumbnail?: string;
  imageFocus?: ImageFocus;
  imageArtDirection?: LegacyArtDirectionInput;
  images?: readonly EntityImageAttachment[];
  createdAt?: number;
  updatedAt?: number;
}

export interface ResolvedEntityImage extends EntityImageAttachment {
  isPrimary: boolean;
  isLegacyVirtual?: boolean;
}

export interface SafeEntityImageMetadata {
  id: string;
  role: EntityImageRole;
  isPrimary: boolean;
  label?: string;
  caption?: string;
  alt?: string;
  visibility: EntityImageVisibility;
  hiddenFromPlayers?: boolean;
  imageFocus?: ImageFocus;
  mimeType?: EntityImageMimeType;
  width?: number;
  height?: number;
  sha256?: string;
  provenance?: EntityImageProvenance;
  createdAt: number;
  updatedAt: number;
}

function truncateText(value: string, maxLength: number): string {
  return value.length <= maxLength ? value : value.slice(0, maxLength);
}

/** Default attachment role inferred from an entity's category type. */
export function defaultRoleForEntityType(entityType?: string): EntityImageRole {
  return entityType === "character" || entityType === "creature"
    ? "portrait"
    : "other";
}

/** Derives a GM-only generated provenance record from legacy Art Direction inputs. */
export function provenanceFromArtDirection(
  artDirection?: LegacyArtDirectionInput,
): EntityImageProvenance | undefined {
  if (!artDirection) return undefined;
  const notesParts: string[] = [];
  if (artDirection.prompt) notesParts.push(`Prompt: ${artDirection.prompt}`);
  if (artDirection.negativePrompt) {
    notesParts.push(`Negative prompt: ${artDirection.negativePrompt}`);
  }
  const provenance: EntityImageProvenance = { kind: "generated" };
  if (artDirection.provider) {
    provenance.generator = truncateText(artDirection.provider, 120);
  }
  if (artDirection.model) {
    provenance.generatorVersion = truncateText(artDirection.model, 64);
  }
  if (notesParts.length > 0) {
    provenance.internalNotes = truncateText(notesParts.join("\n"), 2000);
  }
  return provenance;
}

const MAX_IMAGE_ID_LENGTH = 64;

/** The first free `<id>-2`, `<id>-3`, … so the same entry always gets the same answer. */
function nextFreeImageId(id: string, taken: ReadonlySet<string>): string {
  for (let n = 2; ; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${id.slice(0, MAX_IMAGE_ID_LENGTH - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * Gives every attachment its own ID, so an edit by ID cannot reach the wrong
 * image. Repaired here rather than rejected by `EntitySchema`: a rejected entry
 * would block publishing and stop guests opening worlds already published (#6602).
 * The first holder keeps the ID.
 */
function withUniqueImageIds(
  images: readonly EntityImageAttachment[],
): EntityImageAttachment[] {
  const taken = new Set(images.map((item) => item.id));
  if (taken.size === images.length) return [...images];
  const seen = new Set<string>();
  return images.map((item) => {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      return item;
    }
    const id = nextFreeImageId(item.id, taken);
    taken.add(id);
    return { ...item, id };
  });
}

/**
 * `legacy-primary`, unless an earlier cover already stored under that ID is
 * still in the gallery.
 */
function legacyPrimaryIdFor(images: readonly EntityImageAttachment[]): string {
  const taken = new Set(images.map((item) => item.id));
  return taken.has(LEGACY_PRIMARY_IMAGE_ID)
    ? nextFreeImageId(LEGACY_PRIMARY_IMAGE_ID, taken)
    : LEGACY_PRIMARY_IMAGE_ID;
}

function buildLegacyVirtualAttachment(
  entity: EntityImageSource,
  legacyImage: string,
  existing: readonly EntityImageAttachment[],
  now?: number,
): EntityImageAttachment {
  const provenance = provenanceFromArtDirection(entity.imageArtDirection);
  const createdAt = entity.createdAt ?? now ?? 0;
  const updatedAt = entity.updatedAt ?? entity.createdAt ?? now ?? 0;
  return {
    id: legacyPrimaryIdFor(existing),
    image: legacyImage,
    ...(entity.thumbnail ? { thumbnail: entity.thumbnail } : {}),
    role: defaultRoleForEntityType(entity.type),
    visibility: "visible",
    ...(entity.imageFocus ? { imageFocus: entity.imageFocus } : {}),
    ...(provenance ? { provenance } : {}),
    createdAt,
    updatedAt,
  };
}

/**
 * Returns a read-only normalised attachment list for an entity without mutating it.
 * Synthesises a virtual `legacy-primary` entry when `entity.image` is present and
 * not yet materialised in `entity.images`.
 */
export function resolveEntityImages(
  entity: EntityImageSource,
): ResolvedEntityImage[] {
  const existing = withUniqueImageIds(entity.images ?? []);
  const legacyImage =
    typeof entity.image === "string" && entity.image.length > 0
      ? entity.image
      : undefined;

  const hasLegacyMaterialised =
    legacyImage !== undefined &&
    existing.some((item) => item.image === legacyImage);

  const resolved: ResolvedEntityImage[] = [];
  if (legacyImage && !hasLegacyMaterialised) {
    resolved.push({
      ...buildLegacyVirtualAttachment(entity, legacyImage, existing),
      isPrimary: true,
      isLegacyVirtual: true,
    });
  }

  let primaryAssigned = resolved.length > 0;
  for (const item of existing) {
    const matchesPrimary =
      !primaryAssigned &&
      legacyImage !== undefined &&
      item.image === legacyImage;
    if (matchesPrimary) primaryAssigned = true;
    resolved.push({
      ...item,
      isPrimary: matchesPrimary,
    });
  }

  return resolved;
}

/** Resolves the primary/cover image attachment for an entity, if any. */
export function resolvePrimaryEntityImage(
  entity: EntityImageSource,
): ResolvedEntityImage | undefined {
  return resolveEntityImages(entity).find((item) => item.isPrimary);
}

/**
 * Materialises a legacy `entity.image` into `entity.images[0]` prior to a
 * multi-image write so existing primary media and Art Direction metadata are preserved.
 */
export function normalizeEntityImagesForWrite(
  entity: EntityImageSource,
  now: number,
): EntityImageAttachment[] {
  const existing = withUniqueImageIds(entity.images ?? []).map((item) => ({
    ...item,
  }));
  const legacyImage =
    typeof entity.image === "string" && entity.image.length > 0
      ? entity.image
      : undefined;
  if (legacyImage && !existing.some((item) => item.image === legacyImage)) {
    if (existing.length >= MAX_ENTITY_IMAGES) {
      throw new Error(
        `Cannot materialise legacy primary image: entity already has ${existing.length} image attachments (maximum ${MAX_ENTITY_IMAGES})`,
      );
    }
    existing.unshift(
      buildLegacyVirtualAttachment(entity, legacyImage, existing, now),
    );
  } else if (existing.length > MAX_ENTITY_IMAGES) {
    throw new Error(
      `Entity image attachments (${existing.length}) exceed maximum of ${MAX_ENTITY_IMAGES}`,
    );
  }
  return existing;
}

function copyDefinedFields<T extends Record<string, unknown>>(
  source: Record<string, unknown>,
  keys: readonly string[],
): T {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out as T;
}

const PUBLIC_PROVENANCE_KEYS = [
  "kind",
  "sourceUrl",
  "sourceLabel",
  "creator",
  "license",
  "attribution",
  "generator",
  "generatorVersion",
  "modifications",
] as const;

const GM_PROVENANCE_EXTRA_KEYS = [
  ...PUBLIC_PROVENANCE_KEYS,
  "seed",
  "sourceSha256",
] as const;

function sanitizeSafeProvenanceUrl(rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== "string") return undefined;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return undefined;
    }
    if (url.username || url.password || url.search) {
      return undefined;
    }
    url.hash = "";
    return url.toString();
  } catch {
    return undefined;
  }
}

function copySafeProvenance(
  provenance: EntityImageProvenance | undefined,
  keys: readonly string[],
): EntityImageProvenance | undefined {
  if (!provenance) return undefined;
  const out = copyDefinedFields<EntityImageProvenance>(
    provenance as Record<string, unknown>,
    keys,
  );
  if (Object.hasOwn(out, "sourceUrl")) {
    const cleanUrl = sanitizeSafeProvenanceUrl(out.sourceUrl);
    if (cleanUrl === undefined) {
      delete out.sourceUrl;
    } else {
      out.sourceUrl = cleanUrl;
    }
  }
  return out;
}

/** Strips GM-only provenance fields (`internalNotes`, `sourceSha256`, `seed`) and unsafe URLs for player-safe exports. */
export function projectPlayerSafeImageProvenance(
  provenance?: EntityImageProvenance,
): EntityImageProvenance | undefined {
  return copySafeProvenance(provenance, PUBLIC_PROVENANCE_KEYS);
}

const SAFE_ATTACHMENT_OPTIONAL_KEYS = [
  "label",
  "caption",
  "alt",
  "imageFocus",
  "mimeType",
  "width",
  "height",
  "sha256",
] as const;

/**
 * Safe metadata projection for MCP / public inspection: never includes OPFS file paths
 * (`image` / `thumbnail`) or `internalNotes`, and strips `seed` / `sourceSha256` unless
 * `includeSourceSha256` is enabled for the paired GM client.
 */
export function projectSafeEntityImageMetadata(
  attachment: EntityImageAttachment | ResolvedEntityImage,
  options?: {
    isPrimary?: boolean;
    hiddenFromPlayers?: boolean;
    includeSourceSha256?: boolean;
  },
): SafeEntityImageMetadata {
  const provenanceKeys = options?.includeSourceSha256
    ? GM_PROVENANCE_EXTRA_KEYS
    : PUBLIC_PROVENANCE_KEYS;
  const safeProvenance = copySafeProvenance(
    attachment.provenance,
    provenanceKeys,
  );

  const isPrimary =
    options?.isPrimary ??
    ("isPrimary" in attachment ? Boolean(attachment.isPrimary) : false);

  const optionalFields = copyDefinedFields<Partial<SafeEntityImageMetadata>>(
    attachment as Record<string, unknown>,
    SAFE_ATTACHMENT_OPTIONAL_KEYS,
  );

  return {
    id: attachment.id,
    role: attachment.role ?? "other",
    isPrimary,
    visibility: attachment.visibility ?? "visible",
    ...(options?.hiddenFromPlayers !== undefined
      ? { hiddenFromPlayers: options.hiddenFromPlayers }
      : {}),
    ...optionalFields,
    ...(safeProvenance !== undefined ? { provenance: safeProvenance } : {}),
    createdAt: attachment.createdAt,
    updatedAt: attachment.updatedAt,
  };
}

const DERIVED_THUMB_SOURCE_EXT_RE = /\.(webp|png|jpg|jpeg)$/i;
const THUMB_SUFFIX_RE = /_thumb\.(?:webp|png|jpg|jpeg)$/i;
const IMAGE_URI_SCHEME_RE = /^(?:https?:|data:|blob:|file:)/i;

/**
 * Normalizes a vault-relative image path for consistent cross-layer comparison
 * (hidden-path checks, legacy aliases, P2P allowlists, backup, and publishing).
 */
export function normalizeImagePathKey(rawPath: unknown): string | undefined {
  if (typeof rawPath !== "string") return undefined;
  const trimmed = rawPath.trim();
  if (!trimmed) return undefined;
  if (IMAGE_URI_SCHEME_RE.test(trimmed)) return trimmed;
  const normalized = trimmed
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^(?:\.\/|\/)+/, "")
    .replace(/\/(?:\.\/)+/g, "/");
  return normalized.length > 0 ? normalized : undefined;
}

/** Checks whether a path (after canonical normalization) points at a private artwork snapshot. */
export function isPrivateImagePath(rawPath: unknown): boolean {
  const key = normalizeImagePathKey(rawPath);
  return key !== undefined && isPrivateArtworkSnapshotPath(key);
}

function deriveThumbPathKey(pathKey: string): string | undefined {
  if (
    !DERIVED_THUMB_SOURCE_EXT_RE.test(pathKey) ||
    THUMB_SUFFIX_RE.test(pathKey)
  ) {
    return undefined;
  }
  return pathKey.replace(DERIVED_THUMB_SOURCE_EXT_RE, "_thumb.webp");
}

export interface EntityImagePathVisibilityItem {
  image?: string;
  thumbnail?: string;
  visibility?: EntityImageVisibility;
}

function collectVisibleImagePathKeys(
  images: readonly EntityImagePathVisibilityItem[],
): Set<string> {
  const visible = new Set<string>();
  for (const img of images) {
    if (!img || img.visibility === "hidden") continue;
    const imageKey = normalizeImagePathKey(img.image);
    if (!imageKey || isPrivateArtworkSnapshotPath(imageKey)) continue;
    visible.add(imageKey);
    const derived = deriveThumbPathKey(imageKey);
    if (derived) visible.add(derived);
    const thumbKey = normalizeImagePathKey(img.thumbnail);
    if (thumbKey && !isPrivateArtworkSnapshotPath(thumbKey)) {
      visible.add(thumbKey);
    }
  }
  return visible;
}

function addHiddenCandidatePath(
  hidden: Set<string>,
  visible: ReadonlySet<string>,
  rawPath: unknown,
  includeDerivedThumb: boolean,
): void {
  const key = normalizeImagePathKey(rawPath);
  if (!key) return;
  if (!visible.has(key)) hidden.add(key);
  if (!includeDerivedThumb) return;
  const derived = deriveThumbPathKey(key);
  if (derived && !visible.has(derived)) hidden.add(derived);
}

/**
 * Returns normalized vault-relative paths (including derived `_thumb.webp`
 * candidates) that belong to hidden or private-snapshot attachments and are
 * not simultaneously referenced by any player-visible attachment.
 */
export function collectHiddenEntityImagePaths(
  images: readonly EntityImagePathVisibilityItem[] | undefined,
): Set<string> {
  const hidden = new Set<string>();
  if (!Array.isArray(images) || images.length === 0) return hidden;

  const visible = collectVisibleImagePathKeys(images);
  for (const img of images) {
    if (!img) continue;
    const imageKey = normalizeImagePathKey(img.image);
    const isHiddenImage =
      img.visibility === "hidden" ||
      (imageKey !== undefined && isPrivateArtworkSnapshotPath(imageKey));
    if (isHiddenImage) {
      addHiddenCandidatePath(hidden, visible, img.image, true);
      addHiddenCandidatePath(hidden, visible, img.thumbnail, false);
    } else if (isPrivateImagePath(img.thumbnail)) {
      addHiddenCandidatePath(hidden, visible, img.thumbnail, false);
    }
  }

  return hidden;
}

export function isHiddenEntityImagePath(
  rawPath: unknown,
  hiddenPaths: ReadonlySet<string>,
): boolean {
  const key = normalizeImagePathKey(rawPath);
  return key !== undefined && hiddenPaths.has(key);
}

/**
 * Filters and projects `entity.images` for player-safe exports: removes `hidden`
 * attachments and private artwork snapshot paths, and strips GM-only provenance fields.
 */
export function sanitizePlayerSafeEntityImages(
  images: readonly EntityImageAttachment[] | undefined,
): EntityImageAttachment[] | undefined {
  if (!Array.isArray(images)) return undefined;
  const safe: EntityImageAttachment[] = [];
  for (const img of images) {
    if (!img || img.visibility === "hidden") continue;
    if (isPrivateImagePath(img.image)) continue;

    const copy: EntityImageAttachment = { ...img };
    if (isPrivateImagePath(copy.thumbnail)) {
      delete copy.thumbnail;
    }
    if (copy.provenance) {
      copy.provenance = projectPlayerSafeImageProvenance(copy.provenance);
    }
    safe.push(copy);
  }
  return safe.length > 0 ? safe : undefined;
}

const CANONICAL_PROVENANCE_KEYS = [
  "kind",
  "sourceUrl",
  "sourceLabel",
  "creator",
  "license",
  "attribution",
  "generator",
  "generatorVersion",
  "seed",
  "modifications",
  "sourceSha256",
  "internalNotes",
] as const;

const CANONICAL_ATTACHMENT_STR_KEYS = [
  "id",
  "image",
  "thumbnail",
  "label",
  "caption",
  "alt",
  "imageFocus",
  "mimeType",
  "sha256",
] as const;

function canonicalizeProvenance(provenance?: EntityImageProvenance): unknown {
  if (!provenance) return null;
  const record = provenance as Record<string, unknown>;
  return CANONICAL_PROVENANCE_KEYS.map((key) => record[key] ?? "");
}

function canonicalizeAttachment(item: EntityImageAttachment): unknown[] {
  const record = item as Record<string, unknown>;
  return [
    ...CANONICAL_ATTACHMENT_STR_KEYS.map((key) => record[key] ?? ""),
    item.role ?? "other",
    item.visibility ?? "visible",
    item.width ?? null,
    item.height ?? null,
    item.createdAt,
    item.updatedAt,
    canonicalizeProvenance(item.provenance),
  ];
}

/** Produces a canonical, property-order-independent representation of attachments for hashing. */
export function canonicalizeAttachmentsForRevision(
  images: readonly EntityImageAttachment[],
): unknown[] {
  return images.map(canonicalizeAttachment);
}

/**
 * Deterministic SHA-256 revision token covering all image fields of an entity.
 * Decoupled from text/label `revisionOf` so prose edits and image edits never
 * invalidate each other's revisions.
 */
export async function computeImageRevision(
  entity: EntityImageSource,
): Promise<string> {
  const payload = JSON.stringify([
    entity.id ?? "",
    entity.image ?? "",
    entity.thumbnail ?? "",
    entity.imageFocus ?? "",
    canonicalizeAttachmentsForRevision(resolveEntityImages(entity)),
  ]);
  const bytes = new TextEncoder().encode(payload);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/**
 * Vault-scoped SHA-256 image revision token (`v2:<vaultTag16>:<sha256>`)
 * binding the revision to a specific vault so identical entities across vaults
 * never share image revisions.
 */
export async function computeScopedImageRevision(
  vaultId: string,
  entity: EntityImageSource,
): Promise<string> {
  const [vaultTag, contentHash] = await Promise.all([
    computeVaultTag(vaultId),
    computeImageRevision(entity),
  ]);
  return `${SCOPED_REVISION_PREFIX}${vaultTag}:${contentHash}`;
}
