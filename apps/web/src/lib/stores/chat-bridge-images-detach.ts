import {
  normalizeEntityImagesForWrite,
  resolveEntityImages,
  SCOPED_REVISION_PREFIX,
  type DetachEntityImageInput,
  type DetachEntityImageOutput,
  type EntityImageAttachment,
} from "schema";
import type {
  DetachEntityImage,
  EntityImageSnapshot,
} from "chat-bridge-engine";
import type { LocalEntity } from "./vault/types";
import type {
  VaultImageWriteTarget,
  VaultEntity,
  PreviousPrimaryFields,
  VaultEntityImageWriterOptions,
} from "./chat-bridge-images-types";
import {
  applyEntityPatch,
  capturePrimaryFields,
  cloneAttachment,
  resolveEditableTarget,
} from "./chat-bridge-images-state";
import { verifyVaultStorageAccess } from "./chat-bridge-images-storage";
import { UNKNOWN_DETACH_RESULT } from "./chat-bridge-images-outcomes";
import {
  executeConditionalCommit,
  mapNonSavedCommitOutcome,
  computePersistedRevisionIfCurrent,
} from "./chat-bridge-images-transactions";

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
    vaultId: string;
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
  const found = await resolveEditableTarget(
    live,
    params.editing,
    params.entityId,
    params.command,
    params.vaultId,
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
    command.expectedVaultId,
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
        vaultId: startingVaultId,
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
    command.expectedImageRevision.startsWith(SCOPED_REVISION_PREFIX),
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
