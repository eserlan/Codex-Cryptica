import { validatePreCommitState } from "./chat-bridge-images-preparation";
import {
  computeImageRevision,
  computeScopedImageRevision,
  isPlayerSafeEntity,
  MAX_ENTITY_IMAGES,
  normalizeEntityImagesForWrite,
  SCOPED_REVISION_PREFIX,
  type AddEntityImageErrorCode,
  type AddEntityImageInput,
  type EntityImageAttachment,
  type EntityImageMutationErrorCode,
  type EntityImageVisibility,
} from "schema";
import type {
  CommitEntityImage,
  EntityImageSnapshot,
  EntityImageMutationResult,
  StagedTransferPayload,
} from "chat-bridge-engine";
import type { SavedVaultImageResult } from "@codex/vault-engine";
import { assetIOAdapter } from "./vault/adapters.svelte";
import type { LocalEntity } from "./vault/types";
import type {
  VaultImageWriteTarget,
  VaultEntity,
  AddedEntityImageUndoInfo,
  VaultEntityImageWriterOptions,
} from "./chat-bridge-images-types";
import {
  applyEntityPatch,
  isVaultEntityReady,
} from "./chat-bridge-images-state";
import {
  buildAttachment,
  buildAddPatch,
} from "./chat-bridge-images-attachments";
import {
  defaultCreateImageId,
  saveStagedBlobToVault,
  cleanupSavedFiles,
  checkStoredSizeCap,
} from "./chat-bridge-images-storage";
import {
  resolveAbortMapping,
  UNKNOWN_SAVE_RESULT,
} from "./chat-bridge-images-outcomes";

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
  if (
    params.command.expectedVaultId !== undefined &&
    params.notes.activeVaultId !== params.command.expectedVaultId
  ) {
    return { ok: false, reason: "unavailable" };
  }
  const useScoped = params.command.expectedImageRevision.startsWith(
    SCOPED_REVISION_PREFIX,
  );
  const liveRevision = useScoped
    ? params.notes.activeVaultId
      ? await computeScopedImageRevision(params.notes.activeVaultId, live)
      : ""
    : await computeImageRevision(live);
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
    imageRevision = params.command.expectedImageRevision.startsWith(
      SCOPED_REVISION_PREFIX,
    )
      ? await computeScopedImageRevision(
          params.startingVaultId,
          persistedEntity,
        )
      : await computeImageRevision(persistedEntity);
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

export async function persistAttachmentAfterSave(params: {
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

/** Compose the add handler around a captured vault and its injectable IO policy. */
export function createEntityImageAdder(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  options?: VaultEntityImageWriterOptions,
): CommitEntityImage["commitAdd"] {
  const now = options?.now ?? (() => Date.now());
  const createImageId = options?.createImageId ?? defaultCreateImageId;
  return async function commitAdd(
    snapshot: EntityImageSnapshot,
    command: AddEntityImageInput,
    staged: StagedTransferPayload,
    current: () => boolean,
  ): Promise<EntityImageMutationResult> {
    if (
      command.expectedVaultId !== undefined &&
      notes.activeVaultId !== command.expectedVaultId
    ) {
      return {
        outcome: "unavailable",
        code: "persistence_failed",
        message: "Nothing was changed because the target vault is not active.",
      };
    }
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
  };
}
