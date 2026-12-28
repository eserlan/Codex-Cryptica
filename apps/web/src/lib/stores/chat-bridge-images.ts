import {
  computeImageRevision,
  isPlayerSafeEntity,
  MAX_ENTITY_IMAGES,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  normalizeEntityImagesForWrite,
  type AddEntityImageErrorCode,
  type AddEntityImageInput,
  type EntityImageAttachment,
  type EntityImageProvenance,
  type EntityImageVisibility,
} from "schema";
import type {
  CommitEntityImage,
  EntityImageMutationResult,
  EntityImageSnapshot,
  PrepareEntityImageResult,
  StagedTransferPayload,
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
  | "bulkUpdate"
  | "saveImageToVault"
  | "getActiveVaultHandle"
> & {
  entityStore?: {
    entities: Record<string, LocalEntity>;
    rebuildIndexes?: () => void;
  };
};

type VaultEntity = VaultImageWriteTarget["entities"][string];

export type UndoEntityImageTarget = Pick<
  VaultImageWriteTarget,
  | "activeVaultId"
  | "isGuest"
  | "isInitialized"
  | "entities"
  | "loadEntityContent"
  | "isContentVerified"
  | "bulkUpdate"
>;

export interface AddedEntityImageUndoInfo {
  vaultId: string;
  entityId: string;
  entityTitle: string;
  role: AddEntityImageInput["role"];
  addedImageId: string;
  addedImagePath: string;
  previousPrimary: {
    image?: string;
    thumbnail?: string;
    imageFocus?: VaultEntity["imageFocus"];
    imageArtDirection?: VaultEntity["imageArtDirection"];
  };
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
  onAdded?: (undo: AddedEntityImageUndoInfo) => void;
}

type CapturedImageFields = Pick<
  VaultEntity,
  | "image"
  | "thumbnail"
  | "imageFocus"
  | "imageArtDirection"
  | "images"
  | "updatedAt"
  | "modifiedAt"
>;

function defaultCreateImageId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return (
    "img_" +
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  );
}

function toPathSegments(path: string): string[] {
  return path
    .replace(/^(\.\/|\/)+/, "")
    .split("/")
    .filter((segment) => segment.length > 0 && segment !== ".");
}

function captureImageFields(entity: VaultEntity): CapturedImageFields {
  return {
    image: entity.image,
    thumbnail: entity.thumbnail,
    imageFocus: entity.imageFocus,
    imageArtDirection: entity.imageArtDirection,
    images: entity.images
      ? entity.images.map((item) => ({ ...item }))
      : undefined,
    updatedAt: entity.updatedAt,
    modifiedAt: entity.modifiedAt,
  };
}

function restoreImageFields(
  notes: VaultImageWriteTarget,
  entityId: string,
  before: CapturedImageFields,
): void {
  const current = notes.entities[entityId];
  if (!current) return;
  const restored = { ...current } as Record<string, unknown>;
  for (const key of [
    "image",
    "thumbnail",
    "imageFocus",
    "imageArtDirection",
    "images",
    "updatedAt",
    "modifiedAt",
  ] as const) {
    const val = before[key];
    if (val !== undefined) restored[key] = val;
    else delete restored[key];
  }
  if (notes.entityStore) {
    notes.entityStore.entities = {
      ...notes.entityStore.entities,
      [entityId]: restored as LocalEntity,
    };
    notes.entityStore.rebuildIndexes?.();
    return;
  }
  (notes.entities as Record<string, VaultEntity>)[entityId] =
    restored as VaultEntity;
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

async function verifyPostSaveGuards(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  entityId: string,
  startingVaultId: string,
  expectedImageRevision: string,
  current: () => boolean,
): Promise<
  | { ok: true; live: VaultEntity }
  | {
      ok: false;
      outcome: "unavailable" | "editing" | "conflict";
      code?: AddEntityImageErrorCode;
      message: string;
    }
> {
  if (
    !current() ||
    notes.activeVaultId !== startingVaultId ||
    !isVaultEntityReady(notes, entityId)
  ) {
    return {
      ok: false,
      outcome: "unavailable",
      code: "persistence_failed",
      message:
        "Active vault or share changed while saving the image. Newly written files were rolled back; stage a new transfer to retry.",
    };
  }
  if (editing(entityId)) {
    return {
      ok: false,
      outcome: "editing",
      message:
        "Entry was opened for editing while saving the image. Newly written files were rolled back; stage a new transfer when done.",
    };
  }
  const live = notes.entities[entityId];
  const liveRevision = await computeImageRevision(live);
  if (liveRevision !== expectedImageRevision.toLowerCase()) {
    return {
      ok: false,
      outcome: "conflict",
      message:
        "Entity images changed while saving the image. Newly written files were rolled back; read list_entity_images and stage a new transfer.",
    };
  }
  return { ok: true, live };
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

async function commitEntityPatch(
  notes: Pick<VaultImageWriteTarget, "bulkUpdate">,
  entityId: string,
  patch: Partial<LocalEntity>,
): Promise<boolean> {
  try {
    const result = await notes.bulkUpdate({ [entityId]: patch });
    return result.succeededIds.includes(entityId);
  } catch {
    return false;
  }
}

async function persistAttachmentAfterSave(params: {
  notes: VaultImageWriteTarget;
  editing: (id: string) => boolean;
  entityId: string;
  startingVaultId: string;
  previousFields: CapturedImageFields;
  vaultHandle: FileSystemDirectoryHandle;
  imageId: string;
  saved: SavedVaultImageResult;
  command: AddEntityImageInput;
  staged: StagedTransferPayload;
  current: () => boolean;
  options?: VaultEntityImageWriterOptions;
  timestamp: number;
}): Promise<EntityImageMutationResult> {
  const { notes, editing, entityId, startingVaultId, previousFields, saved } =
    params;
  const deleteFile =
    params.options?.deleteFile ??
    ((path, root, vaultId) => assetIOAdapter.deleteFile!(path, root, vaultId));

  const rollback = async (
    outcome: "unavailable" | "editing" | "conflict",
    message: string,
    code?: AddEntityImageErrorCode,
  ): Promise<EntityImageMutationResult> => {
    await cleanupSavedFiles(
      [saved.image, saved.thumbnail],
      params.vaultHandle,
      startingVaultId,
      deleteFile,
    );
    if (
      notes.activeVaultId === startingVaultId &&
      Object.hasOwn(notes.entities, entityId)
    ) {
      restoreImageFields(notes, entityId, previousFields);
    }
    return { outcome, ...(code ? { code } : {}), message };
  };

  const sizeCheck = await checkStoredSizeCap(
    saved.image,
    params.vaultHandle,
    params.options?.readStoredBlob,
  );
  if (!sizeCheck.ok) {
    return rollback("unavailable", sizeCheck.message, sizeCheck.code);
  }

  const postGuard = await verifyPostSaveGuards(
    notes,
    editing,
    entityId,
    startingVaultId,
    params.command.expectedImageRevision,
    params.current,
  );
  if (!postGuard.ok) {
    return rollback(postGuard.outcome, postGuard.message, postGuard.code);
  }

  const baseImages = tryMaterialiseImages(postGuard.live, params.timestamp);
  if (!baseImages) {
    return rollback(
      "conflict",
      `Entity already has the maximum of ${MAX_ENTITY_IMAGES} images.`,
      "capacity_exceeded",
    );
  }

  const isParentHidden = !isPlayerSafeEntity(
    postGuard.live,
    notes.defaultVisibility,
  );
  const visibility: EntityImageVisibility = isParentHidden
    ? "hidden"
    : (params.command.visibility ?? notes.defaultVisibility);
  const { attachment, mimeType, width, height, sha256 } = buildAttachment({
    imageId: params.imageId,
    saved,
    command: params.command,
    staged: params.staged,
    visibility,
    now: params.timestamp,
  });
  const setAsPrimary = params.command.setAsPrimary === true;
  const patch = buildAddPatch(
    postGuard.live,
    baseImages,
    attachment,
    setAsPrimary,
  );

  if (!(await commitEntityPatch(notes, entityId, patch))) {
    return rollback(
      "unavailable",
      "Could not save the image attachment to the entry. Newly written files were rolled back; stage a new transfer to retry.",
      "persistence_failed",
    );
  }

  const persistedEntity = notes.entities[entityId] ?? {
    ...postGuard.live,
    ...patch,
  };
  const imageRevision = await computeImageRevision(persistedEntity);

  params.options?.onAdded?.({
    vaultId: startingVaultId,
    entityId,
    entityTitle: postGuard.live.title,
    role: params.command.role,
    addedImageId: params.imageId,
    addedImagePath: attachment.image,
    previousPrimary: {
      image: previousFields.image,
      thumbnail: previousFields.thumbnail,
      imageFocus: previousFields.imageFocus,
      imageArtDirection: previousFields.imageArtDirection,
    },
  });

  return {
    outcome: "saved",
    entityId,
    imageId: params.imageId,
    imageRevision,
    isPrimary: setAsPrimary,
    role: params.command.role,
    visibility,
    mimeType,
    width,
    height,
    sourceSha256: params.staged.asset.sourceSha256,
    sha256,
  };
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

  return {
    async prepareEntity(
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
    },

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
      const previousFields = captureImageFields(notes.entities[snapshot.id]);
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
        previousFields,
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
  };
}

function undoPrecheckFailure(
  notes: UndoEntityImageTarget,
  editing: (id: string) => boolean,
  undo: AddedEntityImageUndoInfo,
): string | null {
  if (
    !notes.isInitialized ||
    notes.isGuest ||
    notes.activeVaultId !== undo.vaultId
  ) {
    return "Cannot undo: the active vault has changed.";
  }
  if (!Object.hasOwn(notes.entities, undo.entityId)) {
    return "Cannot undo: this entry no longer exists.";
  }
  if (editing(undo.entityId)) {
    return "Cannot undo while this entry is open for editing.";
  }
  return null;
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
  const notify =
    options?.notify ??
    ((message, type) => notificationStore.notify(message, type));

  const initialFailure = undoPrecheckFailure(notes, editing, undo);
  if (initialFailure) {
    notify(initialFailure, "info");
    return false;
  }

  await notes.loadEntityContent(undo.entityId);

  const postLoadFailure = undoPrecheckFailure(notes, editing, undo);
  if (postLoadFailure || !notes.isContentVerified(undo.entityId)) {
    notify(
      postLoadFailure ?? "Cannot undo: the entry could not be verified.",
      "info",
    );
    return false;
  }

  const live = notes.entities[undo.entityId];
  const existing = live.images ?? [];
  const nextImages = existing.filter((item) => item.id !== undo.addedImageId);
  if (nextImages.length === existing.length) {
    notify("That image attachment was already removed.", "info");
    return false;
  }

  const patch: Partial<LocalEntity> = {
    images: nextImages.length > 0 ? nextImages : undefined,
    content: live.content ?? "",
  };
  if (live.image === undo.addedImagePath) {
    patch.image = undo.previousPrimary.image;
    patch.thumbnail = undo.previousPrimary.thumbnail;
    patch.imageFocus = undo.previousPrimary.imageFocus;
    patch.imageArtDirection = undo.previousPrimary.imageArtDirection;
  }

  const ok = await commitEntityPatch(notes, undo.entityId, patch);
  if (!ok) {
    notify("Could not undo image attachment.", "error");
    return false;
  }
  notify(`Removed added image from ${live.title}.`, "info");
  return true;
}
