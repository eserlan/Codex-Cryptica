import {
  ENTITY_IMAGE_ROLES,
  MAX_ENTITY_IMAGES,
  defaultRoleForEntityType,
  isImageVisibleToPlayers,
  isPrivateImagePath,
  normalizeEntityImagesForWrite,
  projectPlayerSafeImageProvenance,
  resolveEntityImages,
  type Entity,
  type EntityImageAttachment,
  type EntityImageProvenanceKind,
  type EntityImageRole,
  type EntityImageVisibility,
  type ResolvedEntityImage,
  type VisibilitySettings,
} from "schema";
import { vault } from "#lib/stores/vault.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { debugStore } from "#lib/stores/debug.svelte.js";
import { systemClock } from "#lib/utils/runtime-deps.js";
import { getImageDimensions } from "#lib/utils/image-processing.js";
import { assetIOAdapter } from "#lib/stores/vault/adapters.svelte.js";

/** Largest gallery upload; the same size the vault importer accepts per image. */
export const MAX_GALLERY_IMAGE_BYTES = 25 * 1024 * 1024;
/** Room for a full-size "50 megapixel" phone photo (up to 8192 x 6144). */
export const MAX_GALLERY_IMAGE_PIXELS = 50 * 1024 * 1024;

export const ENTITY_IMAGE_ROLE_LABELS: Record<EntityImageRole, string> = {
  portrait: "Portrait",
  exterior: "Exterior",
  interior: "Interior",
  floorplan: "Floorplan",
  handout: "Handout",
  other: "Other",
};

const ENTITY_IMAGE_PROVENANCE_KIND_LABELS: Record<
  EntityImageProvenanceKind,
  string
> = {
  generated: "Generated",
  external: "External",
  commissioned: "Commissioned",
  unknown: "Unknown",
};

export { ENTITY_IMAGE_ROLES };

const EXTERNAL_IMAGE_URL = /^(?:https?:)?\/\//i;
const URI_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Returns true only for vault-local asset paths (not remote URLs or non-local
 * schemes), so gallery auto-resolution never issues unsolicited network requests.
 */
export function isVaultLocalImagePath(rawPath?: string | null): boolean {
  const trimmed = rawPath?.trim() ?? "";
  if (!trimmed) return false;
  if (EXTERNAL_IMAGE_URL.test(trimmed)) return false;
  if (URI_SCHEME.test(trimmed)) return false;
  return true;
}

/** Returns true when a non-empty image reference points outside the vault. */
export function isExternalImageReference(rawPath?: string | null): boolean {
  const trimmed = rawPath?.trim() ?? "";
  return Boolean(trimmed) && !isVaultLocalImagePath(trimmed);
}

export interface SavedGalleryVaultImage {
  image: string;
  thumbnail?: string;
  sha256?: string;
  mimeType?: "image/webp" | "image/png" | "image/jpeg";
  width?: number;
  height?: number;
}

export type EntityImagePatch = Partial<
  Pick<
    Entity,
    "image" | "thumbnail" | "imageFocus" | "imageArtDirection" | "images"
  >
>;

export interface EntityGalleryDeps {
  saveImageToVault: (
    file: Blob,
    entityId: string,
    originalName?: string,
    options?: {
      uniqueSuffix?: string;
      includeMetadata?: boolean;
      vaultHandle?: FileSystemDirectoryHandle;
    },
  ) => Promise<SavedGalleryVaultImage>;
  /** Reads the size in pixels from the file, before it is drawn or converted. */
  readDimensions: (
    file: Blob,
  ) => Promise<{ width: number; height: number } | undefined>;
  getActiveVaultHandle: () => Promise<FileSystemDirectoryHandle | undefined>;
  deleteVaultFile: (
    path: string,
    vaultHandle: FileSystemDirectoryHandle,
  ) => Promise<void>;
  updateEntity: (id: string, updates: EntityImagePatch) => Promise<unknown>;
  notify: (message: string, type: "success" | "info" | "error") => void;
  now: () => number;
  createId: () => string;
  canUpdate?: () => boolean;
  getActiveVaultId: () => string | null;
}

function defaultCreateAttachmentId(): string {
  if (typeof crypto !== "undefined") {
    if (typeof crypto.randomUUID === "function") {
      return `img_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    }
    if (typeof crypto.getRandomValues === "function") {
      const bytes = new Uint8Array(6);
      crypto.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      return `img_${hex}`;
    }
  }
  return `img_${Date.now().toString(36)}`;
}

const defaultDeps: EntityGalleryDeps = {
  saveImageToVault: (file, id, name, options) =>
    vault.saveImageToVault(file, id, name, options),
  readDimensions: getImageDimensions,
  getActiveVaultHandle: () => vault.getActiveVaultHandle(),
  deleteVaultFile: async (path, vaultHandle) => {
    await assetIOAdapter.deleteFile?.(
      path.split("/"),
      vaultHandle,
      vaultHandle.name,
    );
  },
  updateEntity: (id, updates) => vault.updateEntity(id, updates),
  notify: (message, type) => notificationStore.notify(message, type),
  now: () => systemClock.now(),
  createId: defaultCreateAttachmentId,
  getActiveVaultId: () => vault.activeVaultId ?? null,
};

/**
 * Resolves attachments visible to the current viewer. In guest mode, enforces
 * parent entity visibility, strips `hidden` / private-snapshot entries, and
 * projects provenance to player-safe fields.
 */
export function getVisibleGalleryImages(
  entity: Entity,
  options: {
    isGuest: boolean;
    defaultVisibility: VisibilitySettings["defaultVisibility"];
  },
): ResolvedEntityImage[] {
  const resolved = resolveEntityImages(entity);
  if (!options.isGuest) {
    return resolved;
  }
  const safe: ResolvedEntityImage[] = [];
  for (const img of resolved) {
    if (!isImageVisibleToPlayers(entity, img, options.defaultVisibility)) {
      continue;
    }
    const safeProvenance = img.provenance
      ? projectPlayerSafeImageProvenance(img.provenance)
      : undefined;
    safe.push({
      ...img,
      ...(isPrivateImagePath(img.thumbnail) ? { thumbnail: undefined } : {}),
      ...(safeProvenance ? { provenance: safeProvenance } : {}),
    });
  }
  return safe;
}

/**
 * Legacy entities with 0 or 1 virtual primary image keep the gallery collapsed
 * by default so existing single-image views remain uncluttered.
 */
export function shouldAutoExpandGallery(
  entity: Pick<Entity, "images">,
  visibleImages: readonly ResolvedEntityImage[],
): boolean {
  return (entity.images?.length ?? 0) > 0 || visibleImages.length > 1;
}

export interface AddGalleryImageOptions {
  role?: EntityImageRole;
  label?: string;
  caption?: string;
  alt?: string;
  visibility?: EntityImageVisibility;
  setAsPrimary?: boolean;
}

export type AddGalleryImageResult =
  | { ok: true; attachment: EntityImageAttachment; isPrimary: boolean }
  | { ok: false; error: string };

function cleanOptionalText(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function validateGalleryFile(file: File): string | null {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
    return "Choose a PNG, JPEG, or WebP image file.";
  }
  if (file.size > MAX_GALLERY_IMAGE_BYTES) {
    return "This image is too large. Choose one under 25 MB.";
  }
  return null;
}

async function checkPixelBudget(
  file: File,
  readDimensions: EntityGalleryDeps["readDimensions"],
): Promise<string | null> {
  const size = await readDimensions(file).catch(() => undefined);
  if (!size) return "This image could not be read. Try a different file.";
  return size.width * size.height > MAX_GALLERY_IMAGE_PIXELS
    ? "This image has too many pixels. Choose one under 50 megapixels."
    : null;
}

/** Removes a new upload that no entry links to. Failing to is not an error. */
async function discardSavedImage(
  saved: SavedGalleryVaultImage,
  vaultHandle: FileSystemDirectoryHandle | undefined,
  deleteVaultFile: EntityGalleryDeps["deleteVaultFile"],
): Promise<void> {
  if (!vaultHandle) return;
  for (const path of [saved.thumbnail, saved.image]) {
    if (!path) continue;
    await deleteVaultFile(path, vaultHandle).catch((err) =>
      debugStore.error(
        "[entity-image-gallery] Failed to remove unused image:",
        err,
      ),
    );
  }
}

function pickOptionalAttachmentFields(
  saved: SavedGalleryVaultImage,
  options: AddGalleryImageOptions,
): Partial<EntityImageAttachment> {
  const out: Partial<EntityImageAttachment> = {};
  const label = cleanOptionalText(options.label);
  const caption = cleanOptionalText(options.caption);
  const alt = cleanOptionalText(options.alt);
  if (saved.thumbnail) out.thumbnail = saved.thumbnail;
  if (label) out.label = label;
  if (caption) out.caption = caption;
  if (alt) out.alt = alt;
  if (saved.width) out.width = saved.width;
  if (saved.height) out.height = saved.height;
  if (saved.mimeType) out.mimeType = saved.mimeType;
  if (saved.sha256) out.sha256 = saved.sha256;
  return out;
}

function buildGalleryAttachment(
  attachmentId: string,
  saved: SavedGalleryVaultImage,
  entityType: string,
  options: AddGalleryImageOptions,
  now: number,
): EntityImageAttachment {
  return {
    id: attachmentId,
    image: saved.image,
    role: options.role ?? defaultRoleForEntityType(entityType),
    visibility: options.visibility ?? "visible",
    createdAt: now,
    updatedAt: now,
    ...pickOptionalAttachmentFields(saved, options),
  };
}

function buildAddImagePatch(
  nextImages: EntityImageAttachment[],
  attachment: EntityImageAttachment,
  setAsPrimary: boolean,
): EntityImagePatch {
  const patch: EntityImagePatch = { images: nextImages };
  if (setAsPrimary) {
    patch.image = attachment.image;
    patch.thumbnail = attachment.thumbnail;
    patch.imageFocus = attachment.imageFocus;
    patch.imageArtDirection = undefined;
  }
  return patch;
}

function checkImageCapacity(entity: Entity, now: number): string | null {
  try {
    const existingCount = normalizeEntityImagesForWrite(entity, now).length;
    if (existingCount >= MAX_ENTITY_IMAGES) {
      return `This entity already has the maximum of ${MAX_ENTITY_IMAGES} images.`;
    }
    return null;
  } catch (err) {
    return err instanceof Error
      ? err.message
      : "Could not prepare image gallery.";
  }
}

/** Saves a local image file to the vault and appends it to `entity.images`. */
export async function addEntityGalleryImage(
  entity: Entity,
  file: File,
  options: AddGalleryImageOptions = {},
  overrides: Partial<EntityGalleryDeps> = {},
): Promise<AddGalleryImageResult> {
  const deps: EntityGalleryDeps = { ...defaultDeps, ...overrides };
  const startingVaultId = deps.getActiveVaultId();
  const now = deps.now();
  const rejection =
    validateGalleryFile(file) ??
    checkImageCapacity(entity, now) ??
    (await checkPixelBudget(file, deps.readDimensions));
  if (rejection) {
    deps.notify(rejection, "error");
    return { ok: false, error: rejection };
  }

  const assertSameVault = () => {
    if (
      deps.getActiveVaultId() !== startingVaultId ||
      (deps.canUpdate && !deps.canUpdate())
    ) {
      throw new Error("The active Vault changed while saving the image.");
    }
  };

  const attachmentId = deps.createId();
  let vaultHandle: FileSystemDirectoryHandle | undefined;
  let unlinked: SavedGalleryVaultImage | undefined;
  try {
    vaultHandle = await deps.getActiveVaultHandle();
    assertSameVault();
    const saved = await deps.saveImageToVault(file, entity.id, file.name, {
      uniqueSuffix: attachmentId,
      includeMetadata: true,
      vaultHandle,
    });
    unlinked = saved;
    assertSameVault();

    const baseImages = normalizeEntityImagesForWrite(entity, now);
    if (baseImages.length >= MAX_ENTITY_IMAGES) {
      throw new Error(
        `This entity already has the maximum of ${MAX_ENTITY_IMAGES} images.`,
      );
    }

    const attachment = buildGalleryAttachment(
      attachmentId,
      saved,
      entity.type,
      options,
      now,
    );
    const setAsPrimary = Boolean(options.setAsPrimary);
    const patch = buildAddImagePatch(
      [...baseImages, attachment],
      attachment,
      setAsPrimary,
    );

    // If the update throws, the open entry already links to the image and a
    // later save can store that link, so the files must stay. Only `false`
    // (no such entry) means that nothing uses them.
    unlinked = undefined;
    const updated = await deps.updateEntity(entity.id, patch);
    if (updated === false) {
      unlinked = saved;
      throw new Error("The entity no longer exists.");
    }
    return { ok: true, attachment, isPrimary: setAsPrimary };
  } catch (err) {
    debugStore.error(
      "[entity-image-gallery] Failed to add gallery image:",
      err,
    );
    if (unlinked) {
      await discardSavedImage(unlinked, vaultHandle, deps.deleteVaultFile);
    }
    const error = "Failed to add gallery image. Please try again.";
    deps.notify(error, "error");
    return { ok: false, error };
  }
}

async function runAttachmentMutation<T>(
  entity: Entity,
  imageId: string,
  errorLabel: string,
  fallbackMessage: string,
  overrides: Partial<EntityGalleryDeps>,
  mutate: (ctx: {
    images: EntityImageAttachment[];
    index: number;
    target: EntityImageAttachment;
    now: number;
  }) => { patch: EntityImagePatch; result: T },
): Promise<(T & { ok: true }) | { ok: false; error: string }> {
  const deps: EntityGalleryDeps = { ...defaultDeps, ...overrides };
  const now = deps.now();
  try {
    const images = normalizeEntityImagesForWrite(entity, now);
    const index = images.findIndex((item) => item.id === imageId);
    if (index === -1) {
      return { ok: false, error: "Image attachment not found." };
    }
    const { patch, result } = mutate({
      images,
      index,
      target: images[index],
      now,
    });
    const updated = await deps.updateEntity(entity.id, patch);
    if (updated === false) {
      throw new Error("The entity no longer exists.");
    }
    return { ok: true, ...result };
  } catch (err) {
    debugStore.error(`[entity-image-gallery] ${errorLabel}:`, err);
    deps.notify(fallbackMessage, "error");
    return { ok: false, error: fallbackMessage };
  }
}

/** Toggles an attachment between player-visible and GM-only (`hidden`). */
export function toggleEntityImageVisibility(
  entity: Entity,
  imageId: string,
  overrides: Partial<EntityGalleryDeps> = {},
) {
  return runAttachmentMutation(
    entity,
    imageId,
    "Failed to toggle visibility",
    "Could not update image visibility.",
    overrides,
    ({ images, index, target, now }) => {
      const visibility: EntityImageVisibility =
        target.visibility === "hidden" ? "visible" : "hidden";
      images[index] = { ...target, visibility, updatedAt: now };
      return {
        patch: { images },
        result: { visibility },
      };
    },
  );
}

/** Promotes an attachment to be the entity's mirrored primary cover image. */
export function setPrimaryEntityImage(
  entity: Entity,
  imageId: string,
  overrides: Partial<EntityGalleryDeps> = {},
) {
  return runAttachmentMutation(
    entity,
    imageId,
    "Failed to set primary image",
    "Could not set primary image.",
    overrides,
    ({ images, index, target, now }) => {
      images[index] = { ...target, updatedAt: now };
      const patch: EntityImagePatch = {
        images,
        image: target.image,
        thumbnail: target.thumbnail,
        imageFocus: target.imageFocus,
      };
      if (target.provenance?.kind !== "generated") {
        patch.imageArtDirection = undefined;
      }
      return {
        patch,
        result: { image: target.image },
      };
    },
  );
}

/**
 * Unlinks an attachment from `entity.images` without deleting the vault file.
 * Clears `entity.image` if the detached attachment was the primary cover,
 * without silently promoting another image.
 */
export function detachEntityImage(
  entity: Entity,
  imageId: string,
  overrides: Partial<EntityGalleryDeps> = {},
) {
  return runAttachmentMutation(
    entity,
    imageId,
    "Failed to detach image",
    "Could not detach image.",
    overrides,
    ({ images }) => {
      const primaryId = resolveEntityImages(entity).find(
        (img) => img.isPrimary,
      )?.id;
      const nextImages = images.filter((item) => item.id !== imageId);
      const clearedPrimary = primaryId === imageId;
      const patch: EntityImagePatch = {
        images: nextImages.length > 0 ? nextImages : undefined,
      };
      if (clearedPrimary) {
        patch.image = undefined;
        patch.thumbnail = undefined;
        patch.imageFocus = undefined;
        patch.imageArtDirection = undefined;
      }
      return {
        patch,
        result: { clearedPrimary, remainingCount: nextImages.length },
      };
    },
  );
}

export interface ProvenanceRow {
  label: string;
  value: string;
  href?: string;
  mono?: boolean;
  breakAll?: boolean;
  preWrap?: boolean;
  fullWidth?: boolean;
  title?: string;
  ddClass?: string;
}

function withRowClass(row: ProvenanceRow): ProvenanceRow {
  const classes = [
    row.mono ? "font-mono" : "",
    row.breakAll ? "break-all" : "break-words",
    row.preWrap ? "whitespace-pre-wrap" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return { ...row, ddClass: classes };
}

function formatShortSha256(sha?: string): string | null {
  if (!sha) return null;
  return sha.length > 16 ? `${sha.slice(0, 8)}…${sha.slice(-8)}` : sha;
}

function pushRowIf(
  rows: ProvenanceRow[],
  condition: unknown,
  row: ProvenanceRow,
): void {
  if (condition) rows.push(row);
}

const PUBLIC_PROVENANCE_TEXT_FIELDS: readonly (readonly [
  keyof NonNullable<ResolvedEntityImage["provenance"]>,
  string,
  boolean?,
])[] = [
  ["creator", "Creator"],
  ["license", "License"],
  ["attribution", "Attribution", true],
  ["modifications", "Modifications", true],
];

function formatSourceRow(
  p: NonNullable<ResolvedEntityImage["provenance"]>,
): ProvenanceRow | null {
  if (!p.sourceLabel && !p.sourceUrl) return null;
  return {
    label: "Source",
    value: p.sourceLabel || p.sourceUrl || "",
    ...(p.sourceUrl ? { href: p.sourceUrl } : {}),
  };
}

function formatGeneratorRow(
  p: NonNullable<ResolvedEntityImage["provenance"]>,
): ProvenanceRow | null {
  if (!p.generator) return null;
  return {
    label: "Generator",
    value: p.generatorVersion
      ? `${p.generator} (${p.generatorVersion})`
      : p.generator,
  };
}

function pushProvenancePublicRows(
  rows: ProvenanceRow[],
  p: NonNullable<ResolvedEntityImage["provenance"]>,
): void {
  rows.push({
    label: "Kind",
    value: ENTITY_IMAGE_PROVENANCE_KIND_LABELS[p.kind] ?? p.kind,
  });
  for (const [key, label, fullWidth] of PUBLIC_PROVENANCE_TEXT_FIELDS) {
    const val = p[key];
    if (val)
      rows.push({ label, value: val, ...(fullWidth ? { fullWidth } : {}) });
  }
  const sourceRow = formatSourceRow(p);
  if (sourceRow) rows.push(sourceRow);
  const generatorRow = formatGeneratorRow(p);
  if (generatorRow) rows.push(generatorRow);
}

function pushTechnicalRows(
  rows: ProvenanceRow[],
  attachment: ResolvedEntityImage,
): void {
  pushRowIf(rows, attachment.width && attachment.height, {
    label: "Dimensions",
    value: `${attachment.width} × ${attachment.height} px`,
  });
  pushRowIf(rows, attachment.mimeType, {
    label: "Format",
    value: attachment.mimeType ?? "",
  });
  const shortSha = formatShortSha256(attachment.sha256);
  pushRowIf(rows, shortSha, {
    label: "Stored SHA-256",
    value: shortSha ?? "",
    mono: true,
    title: attachment.sha256,
  });
}

function pushGmProvenanceRows(
  rows: ProvenanceRow[],
  p: NonNullable<ResolvedEntityImage["provenance"]>,
): void {
  pushRowIf(rows, p.seed, {
    label: "Seed",
    value: p.seed ?? "",
    mono: true,
    breakAll: true,
  });
  const shortSourceSha = formatShortSha256(p.sourceSha256);
  pushRowIf(rows, shortSourceSha, {
    label: "Source SHA-256",
    value: shortSourceSha ?? "",
    mono: true,
    title: p.sourceSha256,
  });
  pushRowIf(rows, p.internalNotes, {
    label: "GM notes",
    value: p.internalNotes ?? "",
    preWrap: true,
    fullWidth: true,
  });
}

/** Builds display rows for the expandable provenance panel, redacting GM fields for guests. */
export function buildProvenanceRows(
  attachment: ResolvedEntityImage,
  isGuest: boolean,
): ProvenanceRow[] {
  const rows: ProvenanceRow[] = [];
  if (attachment.provenance) {
    pushProvenancePublicRows(rows, attachment.provenance);
  }
  pushTechnicalRows(rows, attachment);
  if (!isGuest && attachment.provenance) {
    pushGmProvenanceRows(rows, attachment.provenance);
  }
  return rows.map(withRowClass);
}
