import {
  computeImageRevision,
  isPlayerSafeEntity,
  MAX_ENTITY_IMAGES,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  normalizeEntityImagesForWrite,
  resolveEntityImages,
  type AddEntityImageErrorCode,
  type AddEntityImageInput,
  type DetachEntityImageInput,
  type DetachEntityImageOutput,
  type EntityImageAttachment,
  type EntityImageMutationErrorCode,
  type EntityImageProvenance,
  type EntityImageVisibility,
  type ImageTransferRole,
  type UpdateEntityImageInput,
  type UpdateEntityImageOutput,
} from "schema";
import type {
  CommitEntityImage,
  DetachEntityImage,
  EntityImageMutationResult,
  EntityImageSnapshot,
  PrepareEntityImageResult,
  StagedTransferPayload,
  UpdateEntityImage,
} from "chat-bridge-engine";
import type { SavedVaultImageResult } from "@codex/vault-engine";
import { notificationStore } from "./ui/notification.svelte";
import { assetIOAdapter } from "./vault/adapters.svelte";
import type { LocalEntity } from "./vault/types";
import type { VaultStore } from "./vault.svelte";

export type VaultImageWriteTarget = Pick<
  VaultStore,
  | "activeVaultId"
  | "defaultVisibility"
  | "isGuest"
  | "isInitialized"
  | "entities"
  | "loadEntityContent"
  | "isContentVerified"
  | "commitEntityConditionally"
  | "saveImageToVault"
  | "getActiveVaultHandle"
>;

type VaultEntity = VaultImageWriteTarget["entities"][string];

export type UndoEntityImageTarget = Pick<
  VaultImageWriteTarget,
  | "activeVaultId"
  | "isGuest"
  | "isInitialized"
  | "entities"
  | "loadEntityContent"
  | "isContentVerified"
  | "commitEntityConditionally"
  | "getActiveVaultHandle"
>;

export interface PreviousPrimaryFields {
  image?: string;
  thumbnail?: string;
  imageFocus?: VaultEntity["imageFocus"];
  imageArtDirection?: VaultEntity["imageArtDirection"];
}

export interface AddedEntityImageUndoInfo {
  vaultId: string;
  entityId: string;
  entityTitle: string;
  role: AddEntityImageInput["role"];
  addedImageId: string;
  addedImagePath: string;
  previousPrimary: PreviousPrimaryFields;
}

export interface UpdatedEntityImageUndoInfo {
  vaultId: string;
  entityId: string;
  entityTitle: string;
  imageId: string;
  role: ImageTransferRole;
  replacedBytes: boolean;
  previousAttachment: EntityImageAttachment;
  writtenAttachment: EntityImageAttachment;
  writtenImagePath: string;
  previousPrimary: PreviousPrimaryFields;
  writtenPrimary: PreviousPrimaryFields;
  changedPrimary: boolean;
  wasLegacyVirtual: boolean;
  previousIndex: number;
  writtenIndex: number;
}

export interface DetachedEntityImageUndoInfo {
  vaultId: string;
  entityId: string;
  entityTitle: string;
  role: ImageTransferRole;
  detachedAttachment: EntityImageAttachment;
  originalIndex: number;
  clearedPrimary: boolean;
  previousPrimary: PreviousPrimaryFields;
  writtenPrimary: PreviousPrimaryFields;
}

export interface VaultEntityImageWriterOptions {
  deleteFile?: (
    path: string[],
    root: FileSystemDirectoryHandle,
    vaultId?: string,
  ) => Promise<void>;
  readStoredBlob?: (
    path: string[],
    root: FileSystemDirectoryHandle,
  ) => Promise<Blob>;
  now?: () => number;
  createImageId?: () => string;
  createReplacementSuffix?: (imageId: string) => string;
  onAdded?: (undo: AddedEntityImageUndoInfo) => void;
  onUpdated?: (undo: UpdatedEntityImageUndoInfo) => void;
  onDetached?: (undo: DetachedEntityImageUndoInfo) => void;
}

function defaultCreateImageId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return (
    "img_" +
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  );
}

function defaultReplacementSuffix(imageId: string): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${imageId}_r${hex}`;
}

function toPathSegments(path: string): string[] {
  return path
    .replace(/^(\.\/|\/)+/, "")
    .split("/")
    .filter((segment) => segment.length > 0 && segment !== ".");
}

function applyEntityPatch(
  live: VaultEntity,
  patch: Partial<LocalEntity>,
  timestamp: number,
): LocalEntity {
  const next = {
    ...live,
    ...patch,
    content: patch.content !== undefined ? patch.content : live.content,
    lore: patch.lore !== undefined ? patch.lore : live.lore,
    updatedAt: timestamp,
    modifiedAt: timestamp,
  } as LocalEntity;
  for (const key of Object.keys(patch) as (keyof LocalEntity)[]) {
    if (patch[key] === undefined) delete next[key];
  }
  return next;
}

async function cleanupSavedFiles(
  paths: readonly (string | undefined)[],
  vaultHandle: FileSystemDirectoryHandle | undefined,
  vaultId: string,
  deleteFile: NonNullable<VaultEntityImageWriterOptions["deleteFile"]>,
): Promise<void> {
  if (!vaultHandle) return;
  for (const path of paths) {
    if (!path) continue;
    const segments = toPathSegments(path);
    if (segments.length === 0) continue;
    await deleteFile(segments, vaultHandle, vaultId).catch(() => undefined);
  }
}

function toSnapshot(
  live: VaultEntity,
  defaultVisibility: "visible" | "hidden",
): EntityImageSnapshot {
  return {
    id: live.id,
    type: live.type,
    title: live.title,
    image: live.image,
    thumbnail: live.thumbnail,
    imageFocus: live.imageFocus,
    imageArtDirection: live.imageArtDirection,
    images: live.images ? live.images.map((item) => ({ ...item })) : undefined,
    createdAt: live.createdAt,
    updatedAt: live.updatedAt,
    hidden: !isPlayerSafeEntity(live, defaultVisibility),
  };
}

function isVaultEntityReady(
  notes: Pick<
    VaultImageWriteTarget,
    "isInitialized" | "isGuest" | "activeVaultId" | "entities"
  >,
  entityId: string,
): boolean {
  return (
    notes.isInitialized &&
    !notes.isGuest &&
    Boolean(notes.activeVaultId) &&
    Object.hasOwn(notes.entities, entityId)
  );
}

function checkEntityPrepBlocker(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  entityId: string,
  current: () => boolean,
  requireVerified: boolean,
): PrepareEntityImageResult | null {
  if (!current() || !notes.isInitialized || notes.isGuest) {
    return {
      ok: false,
      outcome: "unavailable",
      message: "Nothing was changed. The vault is not available.",
    };
  }
  if (!Object.hasOwn(notes.entities, entityId)) {
    return {
      ok: false,
      outcome: "invalid",
      message:
        "Nothing was changed. No entity with that ID exists in the active vault.",
    };
  }
  if (editing(entityId)) {
    return {
      ok: false,
      outcome: "editing",
      message: "Nothing was changed. This entry is currently open for editing.",
    };
  }
  if (
    requireVerified &&
    (!notes.activeVaultId || !notes.isContentVerified(entityId))
  ) {
    return {
      ok: false,
      outcome: "unavailable",
      message:
        "Nothing was changed. The entry could not be verified for saving.",
    };
  }
  return null;
}

function buildAttachment(params: {
  imageId: string;
  saved: SavedVaultImageResult;
  command: AddEntityImageInput;
  staged: StagedTransferPayload;
  visibility: EntityImageVisibility;
  now: number;
}): {
  attachment: EntityImageAttachment;
  mimeType: "image/webp" | "image/png" | "image/jpeg";
  width: number;
  height: number;
  sha256: string;
} {
  const mimeType = params.saved.mimeType ?? "image/webp";
  const width = params.saved.width ?? params.staged.asset.width;
  const height = params.saved.height ?? params.staged.asset.height;
  const sha256 = params.saved.sha256 ?? params.staged.asset.sourceSha256;
  const provenance: EntityImageProvenance = {
    ...(params.command.provenance ?? { kind: "unknown" }),
    sourceSha256: params.staged.asset.sourceSha256,
  };
  const attachment: EntityImageAttachment = {
    id: params.imageId,
    image: params.saved.image,
    ...(params.saved.thumbnail ? { thumbnail: params.saved.thumbnail } : {}),
    role: params.command.role,
    ...(params.command.label !== undefined
      ? { label: params.command.label }
      : {}),
    ...(params.command.caption !== undefined
      ? { caption: params.command.caption }
      : {}),
    ...(params.command.alt !== undefined ? { alt: params.command.alt } : {}),
    visibility: params.visibility,
    provenance,
    mimeType,
    width,
    height,
    sha256,
    createdAt: params.now,
    updatedAt: params.now,
  };
  return { attachment, mimeType, width, height, sha256 };
}

function buildAddPatch(
  liveNow: VaultEntity,
  baseImages: EntityImageAttachment[],
  attachment: EntityImageAttachment,
  setAsPrimary: boolean,
): Partial<LocalEntity> {
  const patch: Partial<LocalEntity> = {
    images: [...baseImages, attachment],
    content: liveNow.content ?? "",
  };
  if (setAsPrimary) {
    patch.image = attachment.image;
    patch.thumbnail = attachment.thumbnail;
    patch.imageFocus = undefined;
    if (attachment.provenance?.kind !== "generated") {
      patch.imageArtDirection = undefined;
    }
  }
  return patch;
}

async function checkStoredSizeCap(
  imagePath: string,
  vaultHandle: FileSystemDirectoryHandle,
  overrideRead?: VaultEntityImageWriterOptions["readStoredBlob"],
): Promise<
  | { ok: true }
  | {
      ok: false;
      code: "converted_exceeds_backup_limit" | "persistence_failed";
      message: string;
    }
> {
  const hasDirHandle =
    typeof (vaultHandle as Partial<FileSystemDirectoryHandle>)
      ?.getDirectoryHandle === "function";
  const readBlob =
    overrideRead ??
    (hasDirHandle
      ? (path: string[], root: FileSystemDirectoryHandle) =>
          assetIOAdapter.readOpfsBlob(path, root)
      : undefined);
  if (!readBlob) return { ok: true };
  try {
    const storedBlob = await readBlob(toPathSegments(imagePath), vaultHandle);
    if (storedBlob.size > MAX_IMAGE_TRANSFER_STORED_BYTES) {
      return {
        ok: false,
        code: "converted_exceeds_backup_limit",
        message:
          "Converted image exceeds the 5 MiB vault backup limit. Newly written files were rolled back; stage a smaller image and try again.",
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      code: "persistence_failed",
      message:
        "Could not verify stored image file in the vault. Newly written files were rolled back; stage a new transfer to retry.",
    };
  }
}

function validatePreCommitState(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  entityId: string,
  stagedBytes: number,
  current: () => boolean,
): EntityImageMutationResult | null {
  if (
    !current() ||
    !isVaultEntityReady(notes, entityId) ||
    !notes.isContentVerified(entityId)
  ) {
    return {
      outcome: "unavailable",
      code: "persistence_failed",
      message:
        "Could not save image attachment because the vault is unavailable. Stage a new image transfer to retry.",
    };
  }
  if (editing(entityId)) {
    return {
      outcome: "editing",
      message:
        "Nothing was changed. This entry is currently open for editing; stage a new image transfer when done.",
    };
  }
  if (stagedBytes > MAX_IMAGE_TRANSFER_STORED_BYTES) {
    return {
      outcome: "unavailable",
      code: "converted_exceeds_backup_limit",
      message:
        "Converted image exceeds the 5 MiB vault backup limit. Stage a smaller image and try again.",
    };
  }
  return null;
}

function tryMaterialiseImages(
  live: VaultEntity,
  timestamp: number,
): EntityImageAttachment[] | null {
  try {
    const baseImages = normalizeEntityImagesForWrite(live, timestamp);
    return baseImages.length < MAX_ENTITY_IMAGES ? baseImages : null;
  } catch {
    return null;
  }
}

async function saveStagedBlobToVault(
  notes: VaultImageWriteTarget,
  entityId: string,
  imageId: string,
  staged: StagedTransferPayload,
  vaultHandle: FileSystemDirectoryHandle,
): Promise<SavedVaultImageResult | null> {
  const copy = new Uint8Array(staged.bytes.byteLength);
  copy.set(staged.bytes);
  try {
    return await notes.saveImageToVault(
      new Blob([copy], { type: staged.asset.mimeType }),
      entityId,
      undefined,
      { uniqueSuffix: imageId, includeMetadata: true, vaultHandle },
    );
  } catch {
    return null;
  }
}

function mapAbortedAddOutcome(reason: string): {
  outcome: "unavailable" | "editing" | "conflict" | "invalid";
  code?: EntityImageMutationErrorCode;
  message: string;
} {
  if (reason === "editing") {
    return {
      outcome: "editing",
      message:
        "Entry was opened for editing while saving the image. Newly written files were rolled back; stage a new transfer when done.",
    };
  }
  if (reason === "conflict") {
    return {
      outcome: "conflict",
      message:
        "Entity images changed while saving the image. Newly written files were rolled back; read list_entity_images and stage a new transfer.",
    };
  }
  if (reason === "image_not_found") {
    return {
      outcome: "invalid",
      code: "image_not_found",
      message:
        "Nothing was changed. No image attachment with that ID exists on this entry.",
    };
  }
  if (reason === "capacity_exceeded") {
    return {
      outcome: "conflict",
      code: "capacity_exceeded",
      message: `Entity already has the maximum of ${MAX_ENTITY_IMAGES} images.`,
    };
  }
  if (reason === "concurrent-memory-change") {
    return {
      outcome: "conflict",
      message:
        "Entry changed concurrently while preparing the image attachment. Newly written files were rolled back; read list_entity_images and stage a new transfer.",
    };
  }
  return {
    outcome: "unavailable",
    code: "persistence_failed",
    message:
      "Active vault or share changed while saving the image. Newly written files were rolled back; stage a new transfer to retry.",
  };
}

interface PreparedAttachmentCommit {
  entityTitle: string;
  visibility: EntityImageVisibility;
  attachment: EntityImageAttachment;
  mimeType: "image/webp" | "image/png" | "image/jpeg";
  width: number;
  height: number;
  sha256: string;
  setAsPrimary: boolean;
  previousPrimary: AddedEntityImageUndoInfo["previousPrimary"];
}

const UNKNOWN_SAVE_RESULT: EntityImageMutationResult = {
  outcome: "unknown",
  message:
    "The image attachment may have been saved to the vault. Read list_entity_images before retrying.",
};

async function prepareAttachmentCommit(
  live: VaultEntity,
  params: {
    notes: VaultImageWriteTarget;
    editing: (id: string) => boolean;
    entityId: string;
    imageId: string;
    saved: SavedVaultImageResult;
    command: AddEntityImageInput;
    staged: StagedTransferPayload;
    timestamp: number;
  },
): Promise<
  | {
      ok: true;
      next: LocalEntity;
      patch: Partial<LocalEntity>;
      meta: PreparedAttachmentCommit;
    }
  | { ok: false; reason: string }
> {
  if (params.editing(params.entityId)) return { ok: false, reason: "editing" };
  const liveRevision = await computeImageRevision(live);
  if (liveRevision !== params.command.expectedImageRevision.toLowerCase()) {
    return { ok: false, reason: "conflict" };
  }
  const baseImages = tryMaterialiseImages(live, params.timestamp);
  if (!baseImages) return { ok: false, reason: "capacity_exceeded" };

  const isParentHidden = !isPlayerSafeEntity(
    live,
    params.notes.defaultVisibility,
  );
  const visibility: EntityImageVisibility = isParentHidden
    ? "hidden"
    : (params.command.visibility ?? params.notes.defaultVisibility);
  const built = buildAttachment({
    imageId: params.imageId,
    saved: params.saved,
    command: params.command,
    staged: params.staged,
    visibility,
    now: params.timestamp,
  });
  const setAsPrimary = params.command.setAsPrimary === true;
  const patch = buildAddPatch(live, baseImages, built.attachment, setAsPrimary);
  const next = applyEntityPatch(live, patch, params.timestamp);
  if (!next.images?.some((item) => item.id === params.imageId)) {
    return { ok: false, reason: "persistence_failed" };
  }

  return {
    ok: true,
    next,
    patch,
    meta: {
      entityTitle: live.title,
      visibility,
      attachment: built.attachment,
      mimeType: built.mimeType,
      width: built.width,
      height: built.height,
      sha256: built.sha256,
      setAsPrimary,
      previousPrimary: {
        image: live.image,
        thumbnail: live.thumbnail,
        imageFocus: live.imageFocus,
        imageArtDirection: live.imageArtDirection,
      },
    },
  };
}

async function finalizeCommittedAttachment(
  params: {
    notes: VaultImageWriteTarget;
    entityId: string;
    startingVaultId: string;
    imageId: string;
    command: AddEntityImageInput;
    staged: StagedTransferPayload;
    current: () => boolean;
    options?: VaultEntityImageWriterOptions;
  },
  meta: PreparedAttachmentCommit,
): Promise<EntityImageMutationResult> {
  const persistedEntity = params.notes.entities[params.entityId];
  if (
    params.notes.activeVaultId !== params.startingVaultId ||
    !params.current() ||
    !persistedEntity?.images?.some((item) => item.id === params.imageId)
  ) {
    return UNKNOWN_SAVE_RESULT;
  }

  let imageRevision: string;
  try {
    imageRevision = await computeImageRevision(persistedEntity);
  } catch {
    return UNKNOWN_SAVE_RESULT;
  }
  if (
    params.notes.activeVaultId !== params.startingVaultId ||
    !params.current()
  ) {
    return UNKNOWN_SAVE_RESULT;
  }

  params.options?.onAdded?.({
    vaultId: params.startingVaultId,
    entityId: params.entityId,
    entityTitle: meta.entityTitle,
    role: params.command.role,
    addedImageId: params.imageId,
    addedImagePath: meta.attachment.image,
    previousPrimary: meta.previousPrimary,
  });

  return {
    outcome: "saved",
    entityId: params.entityId,
    imageId: params.imageId,
    imageRevision,
    isPrimary: meta.setAsPrimary,
    role: params.command.role,
    visibility: meta.visibility,
    mimeType: meta.mimeType,
    width: meta.width,
    height: meta.height,
    sourceSha256: params.staged.asset.sourceSha256,
    sha256: meta.sha256,
  };
}

async function persistAttachmentAfterSave(params: {
  notes: VaultImageWriteTarget;
  editing: (id: string) => boolean;
  entityId: string;
  startingVaultId: string;
  vaultHandle: FileSystemDirectoryHandle;
  imageId: string;
  saved: SavedVaultImageResult;
  command: AddEntityImageInput;
  staged: StagedTransferPayload;
  current: () => boolean;
  options?: VaultEntityImageWriterOptions;
  timestamp: number;
}): Promise<EntityImageMutationResult> {
  const { notes, editing, entityId, startingVaultId, saved } = params;
  const deleteFile =
    params.options?.deleteFile ??
    ((path, root, vaultId) => assetIOAdapter.deleteFile!(path, root, vaultId));

  // Only invoke when Vault A's entity file is confirmed NOT updated.
  const rollbackUncommittedFiles = async (
    outcome: "unavailable" | "editing" | "conflict" | "invalid",
    message: string,
    code?: EntityImageMutationErrorCode,
  ): Promise<EntityImageMutationResult> => {
    await cleanupSavedFiles(
      [saved.image, saved.thumbnail],
      params.vaultHandle,
      startingVaultId,
      deleteFile,
    );
    return {
      outcome,
      ...(code ? { code: code as AddEntityImageErrorCode } : {}),
      message,
    };
  };

  const sizeCheck = await checkStoredSizeCap(
    saved.image,
    params.vaultHandle,
    params.options?.readStoredBlob,
  );
  if (!sizeCheck.ok) {
    return rollbackUncommittedFiles(
      "unavailable",
      sizeCheck.message,
      sizeCheck.code,
    );
  }

  let preparedMeta: PreparedAttachmentCommit | null = null;
  const commitResult = await notes.commitEntityConditionally({
    entityId,
    vaultId: startingVaultId,
    vaultHandle: params.vaultHandle,
    canCommit: () =>
      params.current() &&
      isVaultEntityReady(notes, entityId) &&
      !editing(entityId) &&
      notes.isContentVerified(entityId),
    prepare: async (live) => {
      const prepared = await prepareAttachmentCommit(live, params);
      if (!prepared.ok) return prepared;
      preparedMeta = prepared.meta;
      return { ok: true, next: prepared.next, patch: prepared.patch };
    },
  });

  if (commitResult.status === "aborted") {
    const mapped = resolveAbortMapping(
      notes,
      startingVaultId,
      entityId,
      commitResult.reason,
      params.current,
      editing,
    );
    return rollbackUncommittedFiles(
      mapped.outcome,
      mapped.message,
      mapped.code,
    );
  }
  if (commitResult.status === "write-failed") {
    return rollbackUncommittedFiles(
      "unavailable",
      "Could not save the image attachment to the entry. Newly written files were rolled back; stage a new transfer to retry.",
      "persistence_failed",
    );
  }

  // From here onward the vault entity file was already written on disk:
  // NEVER delete `saved.image` or `saved.thumbnail`.
  if (commitResult.status === "ambiguous" || !preparedMeta) {
    return UNKNOWN_SAVE_RESULT;
  }
  return finalizeCommittedAttachment(params, preparedMeta);
}

async function prepareEntityForBridge(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  entityId: string,
  current: () => boolean,
): Promise<PrepareEntityImageResult> {
  const preBlocker = checkEntityPrepBlocker(
    notes,
    editing,
    entityId,
    current,
    false,
  );
  if (preBlocker) return preBlocker;

  await notes.loadEntityContent(entityId);

  const postBlocker = checkEntityPrepBlocker(
    notes,
    editing,
    entityId,
    current,
    true,
  );
  if (postBlocker) return postBlocker;

  return {
    ok: true,
    snapshot: toSnapshot(notes.entities[entityId], notes.defaultVisibility),
  };
}

function cloneArtDirection(
  value: VaultEntity["imageArtDirection"],
): VaultEntity["imageArtDirection"] {
  if (!value) return undefined;
  return {
    ...value,
    ...(value.visualAnchors ? { visualAnchors: [...value.visualAnchors] } : {}),
  };
}

function capturePrimaryFields(live: VaultEntity): PreviousPrimaryFields {
  return {
    image: live.image,
    thumbnail: live.thumbnail,
    imageFocus: live.imageFocus,
    imageArtDirection: cloneArtDirection(live.imageArtDirection),
  };
}

function stableSerializeRecord(obj: Record<string, unknown>): string {
  const sorted = Object.keys(obj)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      if (obj[key] !== undefined) acc[key] = obj[key];
      return acc;
    }, {});
  return JSON.stringify(sorted);
}

function sameOptionalRecord(
  a: object | undefined,
  b: object | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    stableSerializeRecord(a as Record<string, unknown>) ===
    stableSerializeRecord(b as Record<string, unknown>)
  );
}

function samePrimaryFields(
  entity: Pick<
    VaultEntity,
    "image" | "thumbnail" | "imageFocus" | "imageArtDirection"
  >,
  expected: PreviousPrimaryFields,
): boolean {
  return (
    entity.image === expected.image &&
    entity.thumbnail === expected.thumbnail &&
    entity.imageFocus === expected.imageFocus &&
    sameOptionalRecord(entity.imageArtDirection, expected.imageArtDirection)
  );
}

function cloneAttachment(item: EntityImageAttachment): EntityImageAttachment {
  return {
    ...item,
    ...(item.provenance ? { provenance: { ...item.provenance } } : {}),
  };
}

function sameAttachmentState(
  a: EntityImageAttachment,
  b: EntityImageAttachment,
): boolean {
  return (
    a.id === b.id &&
    a.image === b.image &&
    a.thumbnail === b.thumbnail &&
    (a.role ?? "other") === (b.role ?? "other") &&
    a.label === b.label &&
    a.caption === b.caption &&
    a.alt === b.alt &&
    (a.visibility ?? "visible") === (b.visibility ?? "visible") &&
    sameProvenance(a.provenance, b.provenance) &&
    a.imageFocus === b.imageFocus &&
    a.width === b.width &&
    a.height === b.height &&
    a.mimeType === b.mimeType &&
    a.sha256 === b.sha256 &&
    a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt
  );
}

function sameProvenance(
  a: EntityImageProvenance | undefined,
  b: EntityImageProvenance | undefined,
): boolean {
  return sameOptionalRecord(a, b);
}

function resolveAbortMapping(
  notes: VaultImageWriteTarget,
  startingVaultId: string,
  entityId: string,
  reason: string,
  current: () => boolean,
  editing: (id: string) => boolean,
) {
  const isNowEditing =
    reason === "not-allowed" &&
    notes.activeVaultId === startingVaultId &&
    current() &&
    editing(entityId);
  return mapAbortedAddOutcome(isNowEditing ? "editing" : reason);
}

function resolveReplacementProvenance(
  command: UpdateEntityImageInput,
  staged: StagedTransferPayload,
): { provenance: EntityImageProvenance; provenanceReset: boolean } {
  if (command.provenance && !command.clearProvenance) {
    return {
      provenance: {
        ...command.provenance,
        sourceSha256: staged.asset.sourceSha256,
      },
      provenanceReset: false,
    };
  }
  return {
    provenance: { kind: "unknown", sourceSha256: staged.asset.sourceSha256 },
    provenanceReset: true,
  };
}

function resolveMetadataOnlyProvenance(
  previous: EntityImageProvenance | undefined,
  command: UpdateEntityImageInput,
): { provenance?: EntityImageProvenance; provenanceReset: boolean } {
  if (command.clearProvenance === true) {
    if (!previous) return { provenance: undefined, provenanceReset: false };
    const resetTarget: EntityImageProvenance = {
      kind: "unknown",
      ...(previous.sourceSha256 ? { sourceSha256: previous.sourceSha256 } : {}),
    };
    return {
      provenance: resetTarget,
      provenanceReset: !sameProvenance(previous, resetTarget),
    };
  }
  if (command.provenance) {
    const keepNotes =
      command.provenance.kind === previous?.kind &&
      previous.internalNotes !== undefined;
    return {
      provenance: {
        ...command.provenance,
        ...(previous?.sourceSha256
          ? { sourceSha256: previous.sourceSha256 }
          : {}),
        ...(keepNotes ? { internalNotes: previous.internalNotes } : {}),
      },
      provenanceReset: false,
    };
  }
  return {
    provenance: previous ? { ...previous } : undefined,
    provenanceReset: false,
  };
}

function resolveUpdatedProvenance(
  previous: EntityImageProvenance | undefined,
  command: UpdateEntityImageInput,
  staged: StagedTransferPayload | undefined,
): { provenance?: EntityImageProvenance; provenanceReset: boolean } {
  return staged
    ? resolveReplacementProvenance(command, staged)
    : resolveMetadataOnlyProvenance(previous, command);
}

function isEffectiveMetadataSame(
  prev: EntityImageAttachment,
  next: EntityImageAttachment,
  wasPrimary: boolean,
  isPrimary: boolean,
): boolean {
  if (wasPrimary !== isPrimary) return false;
  if ((prev.role ?? "other") !== (next.role ?? "other")) return false;
  if ((prev.visibility ?? "visible") !== (next.visibility ?? "visible")) {
    return false;
  }
  return (
    prev.label === next.label &&
    prev.caption === next.caption &&
    prev.alt === next.alt &&
    sameProvenance(prev.provenance, next.provenance)
  );
}

interface PreparedUpdateCommit {
  entityTitle: string;
  previousAttachment: EntityImageAttachment;
  attachment: EntityImageAttachment;
  previousPrimary: PreviousPrimaryFields;
  writtenPrimary: PreviousPrimaryFields;
  changedPrimary: boolean;
  wasLegacyVirtual: boolean;
  previousIndex: number;
  writtenIndex: number;
  provenanceReset: boolean;
  noChangeRevision?: string;
  noChangeIsPrimary?: boolean;
}

function resolveNullableText(
  incoming: string | null | undefined,
  existing: string | undefined,
): string | undefined {
  if (incoming === null) return undefined;
  return incoming ?? existing;
}

function pickOptionalEntries<T extends object>(
  entries: Partial<T>,
): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(entries)) {
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

function buildUpdatedAttachment(params: {
  previous: EntityImageAttachment;
  command: UpdateEntityImageInput;
  saved?: SavedVaultImageResult;
  staged?: StagedTransferPayload;
  visibility: EntityImageVisibility;
  provenance?: EntityImageProvenance;
  timestamp: number;
}): EntityImageAttachment {
  const {
    previous,
    command,
    saved,
    staged,
    visibility,
    provenance,
    timestamp,
  } = params;
  const mediaFields = saved
    ? {
        image: saved.image,
        thumbnail: saved.thumbnail,
        mimeType: saved.mimeType ?? ("image/webp" as const),
        width: saved.width ?? staged?.asset.width,
        height: saved.height ?? staged?.asset.height,
        sha256: saved.sha256 ?? staged?.asset.sourceSha256,
      }
    : {
        image: previous.image,
        thumbnail: previous.thumbnail,
        mimeType: previous.mimeType,
        width: previous.width,
        height: previous.height,
        sha256: previous.sha256,
      };
  const optional = pickOptionalEntries<EntityImageAttachment>({
    thumbnail: mediaFields.thumbnail,
    label: resolveNullableText(command.label, previous.label),
    caption: resolveNullableText(command.caption, previous.caption),
    alt: resolveNullableText(command.alt, previous.alt),
    provenance,
    imageFocus: previous.imageFocus,
    width: mediaFields.width,
    height: mediaFields.height,
    mimeType: mediaFields.mimeType,
    sha256: mediaFields.sha256,
  });

  return {
    id: previous.id,
    image: mediaFields.image,
    role: command.role ?? previous.role ?? "other",
    visibility,
    ...optional,
    createdAt: previous.createdAt,
    updatedAt: timestamp,
  };
}

async function resolveTargetForRevision(
  live: VaultEntity,
  expectedImageRevision: string,
  imageId: string,
): Promise<
  | {
      ok: true;
      liveRevision: string;
      target: ReturnType<typeof resolveEntityImages>[number];
    }
  | { ok: false; reason: string }
> {
  const liveRevision = await computeImageRevision(live);
  if (liveRevision !== expectedImageRevision.toLowerCase()) {
    return { ok: false, reason: "conflict" };
  }
  const target = resolveEntityImages(live).find((item) => item.id === imageId);
  if (!target) return { ok: false, reason: "image_not_found" };
  return { ok: true, liveRevision, target };
}

function resolveUpdatedVisibility(
  live: VaultEntity,
  notes: VaultImageWriteTarget,
  requested: EntityImageVisibility | undefined,
  previous: EntityImageVisibility | undefined,
): EntityImageVisibility {
  if (requested === undefined) return previous ?? "visible";
  const isParentHidden = !isPlayerSafeEntity(live, notes.defaultVisibility);
  return isParentHidden ? "hidden" : requested;
}

function buildUpdateEntityPatch(
  live: VaultEntity,
  baseImages: EntityImageAttachment[],
  targetIndex: number,
  nextAttachment: EntityImageAttachment,
  options: {
    wasPrimary: boolean;
    isPrimary: boolean;
    saved: boolean;
    setAsPrimary?: true;
  },
): { patch: Partial<LocalEntity>; writtenIndex: number } {
  const nextImages = [...baseImages];
  nextImages[targetIndex] = nextAttachment;
  let writtenIndex = targetIndex;
  const promotesCover = !options.wasPrimary && options.setAsPrimary === true;
  if (promotesCover) {
    const firstSamePathIdx = nextImages.findIndex(
      (item, idx) => idx < targetIndex && item.image === nextAttachment.image,
    );
    if (firstSamePathIdx !== -1) {
      nextImages.splice(targetIndex, 1);
      nextImages.splice(firstSamePathIdx, 0, nextAttachment);
      writtenIndex = firstSamePathIdx;
    }
  }
  const patch: Partial<LocalEntity> = {
    images: nextImages,
    content: live.content ?? "",
  };
  if (options.isPrimary && (options.saved || promotesCover)) {
    patch.image = nextAttachment.image;
    patch.thumbnail = nextAttachment.thumbnail;
    patch.imageFocus = nextAttachment.imageFocus;
    if (nextAttachment.provenance?.kind !== "generated") {
      patch.imageArtDirection = undefined;
    }
  }
  return { patch, writtenIndex };
}

async function prepareUpdateCommit(
  live: VaultEntity,
  params: {
    notes: VaultImageWriteTarget;
    editing: (id: string) => boolean;
    entityId: string;
    command: UpdateEntityImageInput;
    saved?: SavedVaultImageResult;
    staged?: StagedTransferPayload;
    timestamp: number;
  },
): Promise<
  | {
      ok: true;
      next: LocalEntity;
      patch: Partial<LocalEntity>;
      meta: PreparedUpdateCommit;
    }
  | { ok: false; reason: string; meta?: PreparedUpdateCommit }
> {
  if (params.editing(params.entityId)) return { ok: false, reason: "editing" };
  const found = await resolveTargetForRevision(
    live,
    params.command.expectedImageRevision,
    params.command.imageId,
  );
  if (!found.ok) return found;

  let baseImages: EntityImageAttachment[];
  try {
    baseImages = normalizeEntityImagesForWrite(live, params.timestamp);
  } catch {
    return { ok: false, reason: "capacity_exceeded" };
  }
  const targetIndex = baseImages.findIndex(
    (item) => item.id === params.command.imageId,
  );
  if (targetIndex === -1) return { ok: false, reason: "image_not_found" };

  const previousAttachment = cloneAttachment(baseImages[targetIndex]);
  const wasPrimary = found.target.isPrimary;
  const isPrimary = wasPrimary || params.command.setAsPrimary === true;
  const visibility = resolveUpdatedVisibility(
    live,
    params.notes,
    params.command.visibility,
    previousAttachment.visibility,
  );
  const { provenance, provenanceReset } = resolveUpdatedProvenance(
    previousAttachment.provenance,
    params.command,
    params.staged,
  );
  const nextAttachment = buildUpdatedAttachment({
    previous: previousAttachment,
    command: params.command,
    saved: params.saved,
    staged: params.staged,
    visibility,
    provenance,
    timestamp: params.timestamp,
  });

  if (
    !params.saved &&
    isEffectiveMetadataSame(
      previousAttachment,
      nextAttachment,
      wasPrimary,
      isPrimary,
    )
  ) {
    return {
      ok: false,
      reason: "no_change",
      meta: {
        entityTitle: live.title,
        previousAttachment,
        attachment: previousAttachment,
        previousPrimary: capturePrimaryFields(live),
        writtenPrimary: capturePrimaryFields(live),
        changedPrimary: false,
        wasLegacyVirtual: Boolean(found.target.isLegacyVirtual),
        previousIndex: targetIndex,
        writtenIndex: targetIndex,
        provenanceReset: false,
        noChangeRevision: found.liveRevision,
        noChangeIsPrimary: wasPrimary,
      },
    };
  }

  const { patch, writtenIndex } = buildUpdateEntityPatch(
    live,
    baseImages,
    targetIndex,
    nextAttachment,
    {
      wasPrimary,
      isPrimary,
      saved: Boolean(params.saved),
      setAsPrimary: params.command.setAsPrimary,
    },
  );
  const promotesCover = !wasPrimary && params.command.setAsPrimary === true;
  const next = applyEntityPatch(live, patch, params.timestamp);

  return {
    ok: true,
    next,
    patch,
    meta: {
      entityTitle: live.title,
      previousAttachment,
      attachment: nextAttachment,
      previousPrimary: capturePrimaryFields(live),
      writtenPrimary: capturePrimaryFields(next),
      changedPrimary: promotesCover || (wasPrimary && Boolean(params.saved)),
      wasLegacyVirtual: Boolean(found.target.isLegacyVirtual),
      previousIndex: targetIndex,
      writtenIndex,
      provenanceReset,
    },
  };
}

function buildUpdateSuccessOutput(
  entityId: string,
  imageRevision: string,
  attachment: EntityImageAttachment,
  options: {
    outcome: "saved" | "no_change";
    replacedBytes: boolean;
    provenanceReset: boolean;
    isPrimary: boolean;
  },
): UpdateEntityImageOutput {
  type SuccessUpdate = Extract<UpdateEntityImageOutput, { entityId: string }>;
  const extra = pickOptionalEntries<SuccessUpdate>({
    provenanceReset: options.provenanceReset ? true : undefined,
    mimeType: attachment.mimeType,
    width: attachment.width,
    height: attachment.height,
    sourceSha256: attachment.provenance?.sourceSha256,
    sha256: attachment.sha256,
    message:
      options.replacedBytes && options.provenanceReset
        ? "Replaced image bytes; previous provenance was cleared and reset to 'unknown'."
        : undefined,
  });
  return {
    outcome: options.outcome,
    entityId,
    imageId: attachment.id,
    imageRevision,
    replacedBytes: options.replacedBytes,
    isPrimary: options.isPrimary,
    role: attachment.role ?? "other",
    visibility: attachment.visibility ?? "visible",
    ...extra,
  };
}

const UNKNOWN_UPDATE_RESULT: UpdateEntityImageOutput = {
  outcome: "unknown",
  message:
    "The image update may have been saved to the vault. Read list_entity_images before retrying.",
};

const UNKNOWN_DETACH_RESULT: DetachEntityImageOutput = {
  outcome: "unknown",
  message:
    "The image detach may have been saved to the vault. Read list_entity_images before retrying.",
};

function checkStorageBlocker(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  entityId: string,
  current: () => boolean,
  expectedVaultId?: string,
): {
  outcome: "unavailable" | "editing";
  code?: "persistence_failed";
  message: string;
} | null {
  const vaultChanged =
    expectedVaultId !== undefined && notes.activeVaultId !== expectedVaultId;
  if (
    !current() ||
    vaultChanged ||
    !isVaultEntityReady(notes, entityId) ||
    !notes.isContentVerified(entityId)
  ) {
    return {
      outcome: "unavailable",
      code: "persistence_failed",
      message: "Nothing was changed because the vault is unavailable.",
    };
  }
  if (editing(entityId)) {
    return {
      outcome: "editing",
      message: "Nothing was changed. This entry is currently open for editing.",
    };
  }
  return null;
}

async function verifyVaultStorageAccess(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  entityId: string,
  current: () => boolean,
): Promise<
  | {
      ok: true;
      startingVaultId: string;
      vaultHandle: FileSystemDirectoryHandle;
    }
  | {
      ok: false;
      reply: {
        outcome: "unavailable" | "editing";
        code?: "persistence_failed";
        message: string;
      };
    }
> {
  const pre = checkStorageBlocker(notes, editing, entityId, current);
  if (pre) return { ok: false, reply: pre };
  const startingVaultId = notes.activeVaultId!;
  const vaultHandle = await notes.getActiveVaultHandle();
  if (!vaultHandle) {
    return {
      ok: false,
      reply: {
        outcome: "unavailable",
        code: "persistence_failed",
        message: "Could not access vault storage.",
      },
    };
  }
  const post = checkStorageBlocker(
    notes,
    editing,
    entityId,
    current,
    startingVaultId,
  );
  if (post) return { ok: false, reply: post };
  return { ok: true, startingVaultId, vaultHandle };
}

async function saveAndVerifyReplacementMedia(params: {
  notes: VaultImageWriteTarget;
  entityId: string;
  imageId: string;
  staged: StagedTransferPayload;
  vaultHandle: FileSystemDirectoryHandle;
  startingVaultId: string;
  deleteFile: NonNullable<VaultEntityImageWriterOptions["deleteFile"]>;
  options?: VaultEntityImageWriterOptions;
}): Promise<
  | { ok: true; saved: SavedVaultImageResult }
  | { ok: false; reply: UpdateEntityImageOutput }
> {
  const suffix = (
    params.options?.createReplacementSuffix ?? defaultReplacementSuffix
  )(params.imageId);
  const written = await saveStagedBlobToVault(
    params.notes,
    params.entityId,
    suffix,
    params.staged,
    params.vaultHandle,
  );
  if (!written) {
    return {
      ok: false,
      reply: {
        outcome: "unavailable",
        code: "persistence_failed",
        message:
          "Could not encode and store replacement image files in the vault. Stage a new image transfer and try again.",
      },
    };
  }
  const sizeCheck = await checkStoredSizeCap(
    written.image,
    params.vaultHandle,
    params.options?.readStoredBlob,
  );
  if (!sizeCheck.ok) {
    await cleanupSavedFiles(
      [written.image, written.thumbnail],
      params.vaultHandle,
      params.startingVaultId,
      params.deleteFile,
    );
    return {
      ok: false,
      reply: {
        outcome: "unavailable",
        code: sizeCheck.code,
        message: sizeCheck.message,
      },
    };
  }
  return { ok: true, saved: written };
}

async function executeConditionalCommit<TMeta>(params: {
  notes: VaultImageWriteTarget;
  editing: (id: string) => boolean;
  entityId: string;
  startingVaultId: string;
  vaultHandle: FileSystemDirectoryHandle;
  current: () => boolean;
  prepareLive: (
    live: VaultEntity,
  ) => Promise<
    | { ok: true; next: LocalEntity; patch: Partial<LocalEntity>; meta: TMeta }
    | { ok: false; reason: string; meta?: TMeta }
  >;
}): Promise<
  | { status: "saved"; meta: TMeta }
  | { status: "aborted"; reason: string; noChangeMeta?: TMeta }
  | { status: "write-failed" }
  | { status: "ambiguous" }
> {
  let preparedMeta: TMeta | null = null;
  let noChangeMeta: TMeta | undefined;
  const commitResult = await params.notes.commitEntityConditionally({
    entityId: params.entityId,
    vaultId: params.startingVaultId,
    vaultHandle: params.vaultHandle,
    canCommit: () =>
      params.current() &&
      isVaultEntityReady(params.notes, params.entityId) &&
      !params.editing(params.entityId) &&
      params.notes.isContentVerified(params.entityId),
    prepare: async (live) => {
      const prepared = await params.prepareLive(live);
      if (!prepared.ok) {
        if (prepared.reason === "no_change" && prepared.meta) {
          noChangeMeta = prepared.meta;
        }
        return prepared;
      }
      preparedMeta = prepared.meta;
      return { ok: true, next: prepared.next, patch: prepared.patch };
    },
  });

  if (commitResult.status === "aborted") {
    return { status: "aborted", reason: commitResult.reason, noChangeMeta };
  }
  if (commitResult.status === "write-failed") return { status: "write-failed" };
  if (commitResult.status === "ambiguous" || !preparedMeta) {
    return { status: "ambiguous" };
  }
  return { status: "saved", meta: preparedMeta };
}

async function mapNonSavedCommitOutcome<
  TOut extends UpdateEntityImageOutput | DetachEntityImageOutput,
>(params: {
  commitOutcome:
    | { status: "aborted"; reason: string; noChangeMeta?: PreparedUpdateCommit }
    | { status: "write-failed" }
    | { status: "ambiguous" };
  notes: VaultImageWriteTarget;
  startingVaultId: string;
  vaultHandle: FileSystemDirectoryHandle;
  entityId: string;
  current: () => boolean;
  editing: (id: string) => boolean;
  saved?: SavedVaultImageResult;
  deleteFile: NonNullable<VaultEntityImageWriterOptions["deleteFile"]>;
  writeFailedMessage: string;
  unknownResult: TOut;
  onNoChange?: (meta: PreparedUpdateCommit) => TOut;
}): Promise<TOut> {
  if (params.commitOutcome.status === "ambiguous") return params.unknownResult;
  if (
    params.commitOutcome.status === "aborted" &&
    params.commitOutcome.reason === "no_change" &&
    params.commitOutcome.noChangeMeta &&
    params.onNoChange
  ) {
    return params.onNoChange(params.commitOutcome.noChangeMeta);
  }
  if (params.saved) {
    await cleanupSavedFiles(
      [params.saved.image, params.saved.thumbnail],
      params.vaultHandle,
      params.startingVaultId,
      params.deleteFile,
    );
  }
  if (params.commitOutcome.status === "write-failed") {
    return {
      outcome: "unavailable",
      code: "persistence_failed",
      message: params.writeFailedMessage,
    } as TOut;
  }
  const mapped = resolveAbortMapping(
    params.notes,
    params.startingVaultId,
    params.entityId,
    params.commitOutcome.reason,
    params.current,
    params.editing,
  );
  return {
    outcome: mapped.outcome,
    ...(mapped.code ? { code: mapped.code } : {}),
    message: mapped.message,
  } as TOut;
}

async function computePersistedRevisionIfCurrent(
  notes: VaultImageWriteTarget,
  entityId: string,
  startingVaultId: string,
  current: () => boolean,
  isValidEntity: (entity: VaultEntity) => boolean,
): Promise<string | null> {
  const persistedEntity = notes.entities[entityId];
  if (
    notes.activeVaultId !== startingVaultId ||
    !current() ||
    !persistedEntity ||
    !isValidEntity(persistedEntity)
  ) {
    return null;
  }
  try {
    const revision = await computeImageRevision(persistedEntity);
    return notes.activeVaultId === startingVaultId && current()
      ? revision
      : null;
  } catch {
    return null;
  }
}

async function finalizeCommittedUpdate(params: {
  notes: VaultImageWriteTarget;
  entityId: string;
  startingVaultId: string;
  command: UpdateEntityImageInput;
  staged: StagedTransferPayload | undefined;
  current: () => boolean;
  options?: VaultEntityImageWriterOptions;
  meta: PreparedUpdateCommit;
}): Promise<UpdateEntityImageOutput> {
  const {
    notes,
    entityId,
    startingVaultId,
    command,
    staged,
    current,
    options,
    meta,
  } = params;
  const imageRevision = await computePersistedRevisionIfCurrent(
    notes,
    entityId,
    startingVaultId,
    current,
    (entity) =>
      entity.images?.find((item) => item.id === command.imageId)?.image ===
      meta.attachment.image,
  );
  if (!imageRevision) return UNKNOWN_UPDATE_RESULT;

  const persistedEntity = notes.entities[entityId];
  options?.onUpdated?.({
    vaultId: startingVaultId,
    entityId,
    entityTitle: meta.entityTitle,
    imageId: command.imageId,
    role: meta.attachment.role ?? "other",
    replacedBytes: Boolean(staged),
    previousAttachment: meta.previousAttachment,
    writtenAttachment: cloneAttachment(meta.attachment),
    writtenImagePath: meta.attachment.image,
    previousPrimary: meta.previousPrimary,
    writtenPrimary: meta.writtenPrimary,
    changedPrimary: meta.changedPrimary,
    wasLegacyVirtual: meta.wasLegacyVirtual,
    previousIndex: meta.previousIndex,
    writtenIndex: meta.writtenIndex,
  });

  const resolvedTarget = resolveEntityImages(persistedEntity).find(
    (item) => item.id === command.imageId,
  );
  const isPrimary = Boolean(resolvedTarget?.isPrimary);
  return buildUpdateSuccessOutput(entityId, imageRevision, meta.attachment, {
    outcome: "saved",
    replacedBytes: Boolean(staged),
    provenanceReset: meta.provenanceReset,
    isPrimary,
  });
}

async function commitEntityUpdate(params: {
  notes: VaultImageWriteTarget;
  editing: (id: string) => boolean;
  snapshot: EntityImageSnapshot;
  command: UpdateEntityImageInput;
  staged: StagedTransferPayload | undefined;
  current: () => boolean;
  options?: VaultEntityImageWriterOptions;
  timestamp: number;
}): Promise<UpdateEntityImageOutput> {
  const {
    notes,
    editing,
    snapshot,
    command,
    staged,
    current,
    options,
    timestamp,
  } = params;
  if (staged && staged.bytes.byteLength > MAX_IMAGE_TRANSFER_STORED_BYTES) {
    return {
      outcome: "unavailable",
      code: "converted_exceeds_backup_limit",
      message:
        "Converted image exceeds the 5 MiB vault backup limit. Stage a smaller image and try again.",
    };
  }

  const access = await verifyVaultStorageAccess(
    notes,
    editing,
    snapshot.id,
    current,
  );
  if (!access.ok) return access.reply;
  const { startingVaultId, vaultHandle } = access;
  const deleteFile =
    options?.deleteFile ??
    ((path, root, vaultId) => assetIOAdapter.deleteFile!(path, root, vaultId));

  let saved: SavedVaultImageResult | undefined;
  if (staged) {
    const media = await saveAndVerifyReplacementMedia({
      notes,
      entityId: snapshot.id,
      imageId: command.imageId,
      staged,
      vaultHandle,
      startingVaultId,
      deleteFile,
      options,
    });
    if (!media.ok) return media.reply;
    saved = media.saved;
  }

  const commitOutcome = await executeConditionalCommit<PreparedUpdateCommit>({
    notes,
    editing,
    entityId: snapshot.id,
    startingVaultId,
    vaultHandle,
    current,
    prepareLive: (live) =>
      prepareUpdateCommit(live, {
        notes,
        editing,
        entityId: snapshot.id,
        command,
        saved,
        staged,
        timestamp,
      }),
  });

  if (commitOutcome.status !== "saved") {
    return mapNonSavedCommitOutcome({
      commitOutcome,
      notes,
      startingVaultId,
      vaultHandle,
      entityId: snapshot.id,
      current,
      editing,
      saved,
      deleteFile,
      writeFailedMessage: saved
        ? "Could not save the replacement image to the entry. Newly written files were rolled back; stage a new transfer to retry."
        : "Could not save the image metadata update to the entry.",
      unknownResult: UNKNOWN_UPDATE_RESULT,
      onNoChange: (nc) =>
        buildUpdateSuccessOutput(
          snapshot.id,
          nc.noChangeRevision ?? command.expectedImageRevision.toLowerCase(),
          nc.attachment,
          {
            outcome: "no_change",
            replacedBytes: false,
            provenanceReset: false,
            isPrimary: nc.noChangeIsPrimary ?? false,
          },
        ),
    });
  }

  return finalizeCommittedUpdate({
    notes,
    entityId: snapshot.id,
    startingVaultId,
    command,
    staged,
    current,
    options,
    meta: commitOutcome.meta,
  });
}

interface PreparedDetachCommit {
  entityTitle: string;
  detachedAttachment: EntityImageAttachment;
  originalIndex: number;
  clearedPrimary: boolean;
  previousPrimary: PreviousPrimaryFields;
  writtenPrimary: PreviousPrimaryFields;
}

function unlinkTargetAttachment(
  live: VaultEntity,
  targetResolved: ReturnType<typeof resolveEntityImages>[number],
  imageId: string,
  timestamp: number,
):
  | {
      ok: true;
      detachedAttachment: EntityImageAttachment;
      originalIndex: number;
      nextImages: EntityImageAttachment[];
    }
  | { ok: false; reason: string } {
  if (targetResolved.isLegacyVirtual) {
    const { isPrimary: _p, isLegacyVirtual: _v, ...plain } = targetResolved;
    return {
      ok: true,
      detachedAttachment: cloneAttachment(plain),
      originalIndex: 0,
      nextImages: live.images ? live.images.map(cloneAttachment) : [],
    };
  }
  let baseImages: EntityImageAttachment[];
  try {
    baseImages = normalizeEntityImagesForWrite(live, timestamp);
  } catch {
    return { ok: false, reason: "capacity_exceeded" };
  }
  const originalIndex = baseImages.findIndex((item) => item.id === imageId);
  if (originalIndex === -1) return { ok: false, reason: "image_not_found" };
  return {
    ok: true,
    detachedAttachment: cloneAttachment(baseImages[originalIndex]),
    originalIndex,
    nextImages: baseImages.filter((_, idx) => idx !== originalIndex),
  };
}

async function prepareDetachCommit(
  live: VaultEntity,
  params: {
    editing: (id: string) => boolean;
    entityId: string;
    command: DetachEntityImageInput;
    timestamp: number;
  },
): Promise<
  | {
      ok: true;
      next: LocalEntity;
      patch: Partial<LocalEntity>;
      meta: PreparedDetachCommit;
    }
  | { ok: false; reason: string }
> {
  if (params.editing(params.entityId)) return { ok: false, reason: "editing" };
  const found = await resolveTargetForRevision(
    live,
    params.command.expectedImageRevision,
    params.command.imageId,
  );
  if (!found.ok) return found;

  const unlinked = unlinkTargetAttachment(
    live,
    found.target,
    params.command.imageId,
    params.timestamp,
  );
  if (!unlinked.ok) return unlinked;

  const previousPrimary = capturePrimaryFields(live);
  const wasPrimary = found.target.isPrimary;
  const patch: Partial<LocalEntity> = {
    images: unlinked.nextImages.length > 0 ? unlinked.nextImages : undefined,
    content: live.content ?? "",
  };
  if (wasPrimary) {
    patch.image = undefined;
    patch.thumbnail = undefined;
    patch.imageFocus = undefined;
    patch.imageArtDirection = undefined;
  }

  const next = applyEntityPatch(live, patch, params.timestamp);

  return {
    ok: true,
    next,
    patch,
    meta: {
      entityTitle: live.title,
      detachedAttachment: unlinked.detachedAttachment,
      originalIndex: unlinked.originalIndex,
      clearedPrimary: wasPrimary,
      previousPrimary,
      writtenPrimary: capturePrimaryFields(next),
    },
  };
}

async function commitEntityDetach(params: {
  notes: VaultImageWriteTarget;
  editing: (id: string) => boolean;
  snapshot: EntityImageSnapshot;
  command: DetachEntityImageInput;
  current: () => boolean;
  options?: VaultEntityImageWriterOptions;
  timestamp: number;
}): Promise<DetachEntityImageOutput> {
  const { notes, editing, snapshot, command, current, options, timestamp } =
    params;
  const access = await verifyVaultStorageAccess(
    notes,
    editing,
    snapshot.id,
    current,
  );
  if (!access.ok) return access.reply;
  const { startingVaultId, vaultHandle } = access;

  const commitOutcome = await executeConditionalCommit<PreparedDetachCommit>({
    notes,
    editing,
    entityId: snapshot.id,
    startingVaultId,
    vaultHandle,
    current,
    prepareLive: (live) =>
      prepareDetachCommit(live, {
        editing,
        entityId: snapshot.id,
        command,
        timestamp,
      }),
  });

  if (commitOutcome.status !== "saved") {
    return mapNonSavedCommitOutcome({
      commitOutcome: commitOutcome as
        | { status: "aborted"; reason: string }
        | { status: "write-failed" }
        | { status: "ambiguous" },
      notes,
      startingVaultId,
      vaultHandle,
      entityId: snapshot.id,
      current,
      editing,
      deleteFile: () => Promise.resolve(),
      writeFailedMessage:
        "Could not detach the image attachment from the entry.",
      unknownResult: UNKNOWN_DETACH_RESULT,
    });
  }

  const meta = commitOutcome.meta;
  const imageRevision = await computePersistedRevisionIfCurrent(
    notes,
    snapshot.id,
    startingVaultId,
    current,
    (entity) =>
      !resolveEntityImages(entity).some((item) => item.id === command.imageId),
  );
  if (!imageRevision) return UNKNOWN_DETACH_RESULT;

  const persistedEntity = notes.entities[snapshot.id];
  options?.onDetached?.({
    vaultId: startingVaultId,
    entityId: snapshot.id,
    entityTitle: meta.entityTitle,
    role: meta.detachedAttachment.role ?? "other",
    detachedAttachment: meta.detachedAttachment,
    originalIndex: meta.originalIndex,
    clearedPrimary: meta.clearedPrimary,
    previousPrimary: meta.previousPrimary,
    writtenPrimary: meta.writtenPrimary,
  });

  return {
    outcome: "saved",
    entityId: snapshot.id,
    detachedImageId: command.imageId,
    clearedPrimary: meta.clearedPrimary,
    imageRevision,
    remainingCount: resolveEntityImages(persistedEntity).length,
  };
}

/** Vault-side `update_entity_image` handler (metadata edit & atomic byte replacement). */
export function vaultEntityImageUpdater(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  options?: VaultEntityImageWriterOptions,
): UpdateEntityImage {
  const now = options?.now ?? (() => Date.now());
  return (snapshot, command, staged, current) =>
    commitEntityUpdate({
      notes,
      editing,
      snapshot,
      command,
      staged,
      current,
      options,
      timestamp: now(),
    });
}

/** Vault-side `detach_entity_image` handler (non-destructive soft-unlink; OPFS files kept). */
export function vaultEntityImageDetacher(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  options?: VaultEntityImageWriterOptions,
): DetachEntityImage {
  const now = options?.now ?? (() => Date.now());
  return (snapshot, command, current) =>
    commitEntityDetach({
      notes,
      editing,
      snapshot,
      command,
      current,
      options,
      timestamp: now(),
    });
}

/**
 * Vault-side `CommitEntityImage` implementation with collision-free OPFS writes,
 * 5 MiB post-transcode size enforcement, and full OPFS + in-memory rollback.
 */
export function vaultEntityImageWriter(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  options?: VaultEntityImageWriterOptions,
): CommitEntityImage {
  const now = options?.now ?? (() => Date.now());
  const createImageId = options?.createImageId ?? defaultCreateImageId;
  const commitUpdate = vaultEntityImageUpdater(notes, editing, options);
  const commitDetach = vaultEntityImageDetacher(notes, editing, options);

  return {
    prepareEntity: (entityId, current) =>
      prepareEntityForBridge(notes, editing, entityId, current),

    async commitAdd(
      snapshot: EntityImageSnapshot,
      command: AddEntityImageInput,
      staged: StagedTransferPayload,
      current: () => boolean,
    ): Promise<EntityImageMutationResult> {
      const preError = validatePreCommitState(
        notes,
        editing,
        snapshot.id,
        staged.bytes.byteLength,
        current,
      );
      if (preError) return preError;

      const startingVaultId = notes.activeVaultId!;
      const vaultHandle = await notes.getActiveVaultHandle();
      if (!vaultHandle) {
        return {
          outcome: "unavailable",
          code: "persistence_failed",
          message:
            "Could not access vault storage. Stage a new image transfer and try again.",
        };
      }
      if (
        !current() ||
        notes.activeVaultId !== startingVaultId ||
        !isVaultEntityReady(notes, snapshot.id) ||
        !notes.isContentVerified(snapshot.id)
      ) {
        return {
          outcome: "unavailable",
          code: "persistence_failed",
          message:
            "Could not save image attachment because the vault or share is no longer active. Stage a new image transfer to retry.",
        };
      }
      if (editing(snapshot.id)) {
        return {
          outcome: "editing",
          message:
            "Nothing was changed. This entry is currently open for editing; stage a new image transfer when done.",
        };
      }

      const imageId = createImageId();
      const saved = await saveStagedBlobToVault(
        notes,
        snapshot.id,
        imageId,
        staged,
        vaultHandle,
      );
      if (!saved) {
        return {
          outcome: "unavailable",
          code: "persistence_failed",
          message:
            "Could not encode and store image files in the vault. Stage a new image transfer and try again.",
        };
      }

      return persistAttachmentAfterSave({
        notes,
        editing,
        entityId: snapshot.id,
        startingVaultId,
        vaultHandle,
        imageId,
        saved,
        command,
        staged,
        current,
        options,
        timestamp: now(),
      });
    },

    commitUpdate,
    commitDetach,
  };
}

function undoPrecheckFailure(
  notes: UndoEntityImageTarget,
  editing: (id: string) => boolean,
  target: { vaultId: string; entityId: string },
): string | null {
  if (
    !notes.isInitialized ||
    notes.isGuest ||
    notes.activeVaultId !== target.vaultId
  ) {
    return "Cannot undo: the active vault has changed.";
  }
  if (!Object.hasOwn(notes.entities, target.entityId)) {
    return "Cannot undo: this entry no longer exists.";
  }
  if (editing(target.entityId)) {
    return "Cannot undo while this entry is open for editing.";
  }
  return null;
}

function restorePrimaryFieldsPatch(
  patch: Partial<LocalEntity>,
  previousPrimary: PreviousPrimaryFields,
): void {
  patch.image = previousPrimary.image;
  patch.thumbnail = previousPrimary.thumbnail;
  patch.imageFocus = previousPrimary.imageFocus;
  patch.imageArtDirection = cloneArtDirection(
    previousPrimary.imageArtDirection,
  );
}

function buildUndoImageListPatch(
  live: VaultEntity,
  editing: (id: string) => boolean,
  entityId: string,
  transform: (
    existing: readonly EntityImageAttachment[],
  ) =>
    | { ok: true; images: EntityImageAttachment[] | undefined }
    | { ok: false; reason: string },
  shouldRestorePrimary: (live: VaultEntity) => boolean,
  previousPrimary: PreviousPrimaryFields,
  timestamp = Date.now(),
):
  | { ok: true; next: LocalEntity; patch: Partial<LocalEntity> }
  | { ok: false; reason: string } {
  if (editing(entityId)) return { ok: false, reason: "editing" };
  const transformed = transform(live.images ?? []);
  if (!transformed.ok) return transformed;
  const patch: Partial<LocalEntity> = {
    images: transformed.images,
    content: live.content ?? "",
  };
  if (shouldRestorePrimary(live)) {
    restorePrimaryFieldsPatch(patch, previousPrimary);
  }
  return { ok: true, next: applyEntityPatch(live, patch, timestamp), patch };
}

function buildUndoEntityUpdate(
  live: VaultEntity,
  editing: (id: string) => boolean,
  undo: AddedEntityImageUndoInfo,
) {
  return buildUndoImageListPatch(
    live,
    editing,
    undo.entityId,
    (existing) => {
      const nextImages = existing.filter(
        (item) => item.id !== undo.addedImageId,
      );
      if (nextImages.length === existing.length) {
        return { ok: false, reason: "already_removed" };
      }
      return {
        ok: true,
        images: nextImages.length > 0 ? nextImages : undefined,
      };
    },
    (current) => current.image === undo.addedImagePath,
    undo.previousPrimary,
  );
}

function buildUndoUpdatedImagePatch(
  live: VaultEntity,
  editing: (id: string) => boolean,
  undo: UpdatedEntityImageUndoInfo,
) {
  return buildUndoImageListPatch(
    live,
    editing,
    undo.entityId,
    (existing) => {
      const idx = existing.findIndex((item) => item.id === undo.imageId);
      if (idx === -1) return { ok: false, reason: "already_removed" };
      if (!sameAttachmentState(existing[idx], undo.writtenAttachment)) {
        return { ok: false, reason: "superseded" };
      }
      if (
        undo.changedPrimary &&
        (!samePrimaryFields(live, undo.writtenPrimary) ||
          resolveEntityImages(live).find((item) => item.isPrimary)?.id !==
            undo.imageId)
      ) {
        return { ok: false, reason: "superseded" };
      }
      const nextImages = [...existing];
      const restored = cloneAttachment(undo.previousAttachment);
      if (
        undo.previousIndex !== undo.writtenIndex &&
        idx === undo.writtenIndex
      ) {
        nextImages.splice(idx, 1);
        nextImages.splice(
          Math.min(undo.previousIndex, nextImages.length),
          0,
          restored,
        );
      } else {
        nextImages[idx] = restored;
      }
      return { ok: true, images: nextImages };
    },
    () => undo.changedPrimary,
    undo.previousPrimary,
  );
}

function buildUndoDetachedImagePatch(
  live: VaultEntity,
  editing: (id: string) => boolean,
  undo: DetachedEntityImageUndoInfo,
) {
  const timestamp = Date.now();
  return buildUndoImageListPatch(
    live,
    editing,
    undo.entityId,
    () => {
      let baseImages: EntityImageAttachment[];
      try {
        baseImages = normalizeEntityImagesForWrite(live, timestamp);
      } catch {
        return { ok: false, reason: "capacity_exceeded" };
      }
      if (baseImages.some((item) => item.id === undo.detachedAttachment.id)) {
        return { ok: false, reason: "already_present" };
      }
      if (baseImages.length >= MAX_ENTITY_IMAGES) {
        return { ok: false, reason: "capacity_exceeded" };
      }
      const nextImages = [...baseImages];
      nextImages.splice(
        Math.min(undo.originalIndex, nextImages.length),
        0,
        cloneAttachment(undo.detachedAttachment),
      );
      return { ok: true, images: nextImages };
    },
    (current) =>
      undo.clearedPrimary && samePrimaryFields(current, undo.writtenPrimary),
    undo.previousPrimary,
    timestamp,
  );
}

function undoAbortNotice(reason: string): {
  message: string;
  type: "info" | "error";
} {
  if (reason === "already_removed") {
    return {
      message: "That image attachment was already removed.",
      type: "info",
    };
  }
  if (reason === "already_present") {
    return {
      message: "That image attachment is already present.",
      type: "info",
    };
  }
  if (reason === "superseded") {
    return {
      message: "Cannot undo: this image was modified again more recently.",
      type: "info",
    };
  }
  if (reason === "capacity_exceeded") {
    return {
      message: `Cannot undo: entry already has ${MAX_ENTITY_IMAGES} images.`,
      type: "info",
    };
  }
  if (reason === "vault-changed") {
    return {
      message: "Cannot undo: the active vault has changed.",
      type: "info",
    };
  }
  if (reason === "editing") {
    return {
      message: "Cannot undo while this entry is open for editing.",
      type: "info",
    };
  }
  return { message: "Could not undo image change.", type: "error" };
}

async function runUndoCommit(
  notes: UndoEntityImageTarget,
  editing: (id: string) => boolean,
  target: { vaultId: string; entityId: string },
  prepare: (
    live: VaultEntity,
  ) =>
    | { ok: true; next: LocalEntity; patch: Partial<LocalEntity> }
    | { ok: false; reason: string },
  notify: (message: string, type: "success" | "info" | "error") => void,
): Promise<{ ok: true; entity: LocalEntity } | { ok: false }> {
  const initialFailure = undoPrecheckFailure(notes, editing, target);
  if (initialFailure) {
    notify(initialFailure, "info");
    return { ok: false };
  }

  await notes.loadEntityContent(target.entityId);
  const postLoadFailure = undoPrecheckFailure(notes, editing, target);
  if (postLoadFailure || !notes.isContentVerified(target.entityId)) {
    notify(
      postLoadFailure ?? "Cannot undo: the entry could not be verified.",
      "info",
    );
    return { ok: false };
  }

  const vaultHandle = await notes.getActiveVaultHandle();
  if (!vaultHandle) {
    notify("Could not access vault storage to undo image change.", "error");
    return { ok: false };
  }
  const postHandleFailure = undoPrecheckFailure(notes, editing, target);
  if (postHandleFailure || !notes.isContentVerified(target.entityId)) {
    notify(
      postHandleFailure ?? "Cannot undo: the entry could not be verified.",
      "info",
    );
    return { ok: false };
  }

  const result = await notes.commitEntityConditionally({
    entityId: target.entityId,
    vaultId: target.vaultId,
    vaultHandle,
    canCommit: () =>
      notes.isInitialized &&
      !notes.isGuest &&
      !editing(target.entityId) &&
      notes.isContentVerified(target.entityId),
    prepare,
  });

  if (result.status === "aborted") {
    const notice = undoAbortNotice(result.reason);
    notify(notice.message, notice.type);
    return { ok: false };
  }
  if (result.status !== "saved") {
    notify("Could not undo image change.", "error");
    return { ok: false };
  }
  return { ok: true, entity: result.entity };
}

async function executeUndoWithNotify(
  notes: UndoEntityImageTarget,
  editing: (id: string) => boolean,
  target: { vaultId: string; entityId: string },
  prepare: (
    live: VaultEntity,
  ) =>
    | { ok: true; next: LocalEntity; patch: Partial<LocalEntity> }
    | { ok: false; reason: string },
  afterSave: (
    entity: LocalEntity,
    notify: (message: string, type: "success" | "info" | "error") => void,
  ) => boolean,
  options?: {
    notify?: (message: string, type: "success" | "info" | "error") => void;
  },
): Promise<boolean> {
  const notify =
    options?.notify ??
    ((message, type) => notificationStore.notify(message, type));
  const res = await runUndoCommit(notes, editing, target, prepare, notify);
  if (!res.ok) return false;
  return afterSave(res.entity, notify);
}

/**
 * Soft-detaches a recently added image from live `entity.images` without deleting
 * OPFS bytes, refusing cleanly if the vault changed or the entry is being edited.
 */
export async function undoAddedEntityImage(
  notes: UndoEntityImageTarget,
  editing: (id: string) => boolean,
  undo: AddedEntityImageUndoInfo,
  options?: {
    notify?: (message: string, type: "success" | "info" | "error") => void;
  },
): Promise<boolean> {
  return executeUndoWithNotify(
    notes,
    editing,
    undo,
    (live) => buildUndoEntityUpdate(live, editing, undo),
    (entity, notify) => {
      const stillAttached = (notes.entities[undo.entityId]?.images ?? []).some(
        (item) => item.id === undo.addedImageId,
      );
      if (stillAttached) {
        notify("Could not undo image attachment.", "error");
        return false;
      }
      notify(`Removed added image from ${entity.title}.`, "info");
      return true;
    },
    options,
  );
}

/**
 * Restores a previously updated or byte-replaced attachment snapshot non-destructively,
 * keeping replacement OPFS files intact and refusing if superseded or editing.
 */
export async function undoUpdatedEntityImage(
  notes: UndoEntityImageTarget,
  editing: (id: string) => boolean,
  undo: UpdatedEntityImageUndoInfo,
  options?: {
    notify?: (message: string, type: "success" | "info" | "error") => void;
  },
): Promise<boolean> {
  return executeUndoWithNotify(
    notes,
    editing,
    undo,
    (live) => buildUndoUpdatedImagePatch(live, editing, undo),
    (entity, notify) => {
      notify(`Restored previous image on ${entity.title}.`, "info");
      return true;
    },
    options,
  );
}

/**
 * Re-links a soft-detached attachment snapshot at its original index and restores
 * primary cover fields if detach cleared them and no new primary was chosen.
 */
export async function undoDetachedEntityImage(
  notes: UndoEntityImageTarget,
  editing: (id: string) => boolean,
  undo: DetachedEntityImageUndoInfo,
  options?: {
    notify?: (message: string, type: "success" | "info" | "error") => void;
  },
): Promise<boolean> {
  return executeUndoWithNotify(
    notes,
    editing,
    undo,
    (live) => buildUndoDetachedImagePatch(live, editing, undo),
    (entity, notify) => {
      notify(`Restored ${undo.role} image link on ${entity.title}.`, "info");
      return true;
    },
    options,
  );
}
