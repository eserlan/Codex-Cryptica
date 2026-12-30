import {
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  resolveEntityImages,
  SCOPED_REVISION_PREFIX,
  type UpdateEntityImageInput,
  type UpdateEntityImageOutput,
} from "schema";
import type {
  EntityImageSnapshot,
  StagedTransferPayload,
  UpdateEntityImage,
} from "chat-bridge-engine";
import type { SavedVaultImageResult } from "@codex/vault-engine";
import { assetIOAdapter } from "./vault/adapters.svelte";
import type {
  VaultImageWriteTarget,
  VaultEntityImageWriterOptions,
  PreparedUpdateCommit,
} from "./chat-bridge-images-types";
import { cloneAttachment } from "./chat-bridge-images-state";
import {
  verifyVaultStorageAccess,
  saveAndVerifyReplacementMedia,
} from "./chat-bridge-images-storage";
import {
  buildUpdateSuccessOutput,
  UNKNOWN_UPDATE_RESULT,
} from "./chat-bridge-images-outcomes";
import {
  executeConditionalCommit,
  mapNonSavedCommitOutcome,
  computePersistedRevisionIfCurrent,
} from "./chat-bridge-images-transactions";
import { prepareUpdateCommit } from "./chat-bridge-images-update-preparation";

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
    command.expectedImageRevision.startsWith(SCOPED_REVISION_PREFIX),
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
    command.expectedVaultId,
  );
  if (!access.ok) return access.reply;
  const { startingVaultId, vaultHandle } = access;
  const deleteFile =
    options?.deleteFile ??
    ((path, root, vaultId) => assetIOAdapter.deleteFile!(path, root, vaultId));

  const media = await prepareReplacementMedia(params, access, deleteFile);
  if (!media.ok) return media.reply;
  const saved = media.saved;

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
      onNoChange: (meta) => buildNoChangeOutput(snapshot.id, command, meta),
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

async function prepareReplacementMedia(
  params: Parameters<typeof commitEntityUpdate>[0],
  access: { vaultHandle: FileSystemDirectoryHandle; startingVaultId: string },
  deleteFile: NonNullable<VaultEntityImageWriterOptions["deleteFile"]>,
): Promise<
  | { ok: true; saved?: SavedVaultImageResult }
  | { ok: false; reply: UpdateEntityImageOutput }
> {
  if (!params.staged) return { ok: true };
  return saveAndVerifyReplacementMedia({
    notes: params.notes,
    entityId: params.snapshot.id,
    imageId: params.command.imageId,
    staged: params.staged,
    ...access,
    deleteFile,
    options: params.options,
  });
}

function buildNoChangeOutput(
  entityId: string,
  command: UpdateEntityImageInput,
  meta: PreparedUpdateCommit,
): UpdateEntityImageOutput {
  return buildUpdateSuccessOutput(
    entityId,
    meta.noChangeRevision ?? command.expectedImageRevision.toLowerCase(),
    meta.attachment,
    {
      outcome: "no_change",
      replacedBytes: false,
      provenanceReset: false,
      isPrimary: meta.noChangeIsPrimary ?? false,
    },
  );
}
