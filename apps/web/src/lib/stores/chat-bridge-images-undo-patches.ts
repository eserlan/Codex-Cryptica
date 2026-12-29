import {
  MAX_ENTITY_IMAGES,
  normalizeEntityImagesForWrite,
  resolveEntityImages,
  type EntityImageAttachment,
} from "schema";
import type { LocalEntity } from "./vault/types";
import type {
  VaultEntity,
  PreviousPrimaryFields,
  AddedEntityImageUndoInfo,
  UpdatedEntityImageUndoInfo,
  DetachedEntityImageUndoInfo,
} from "./chat-bridge-images-types";
import {
  applyEntityPatch,
  cloneArtDirection,
  samePrimaryFields,
  cloneAttachment,
  sameAttachmentState,
} from "./chat-bridge-images-state";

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

export function buildUndoEntityUpdate(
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

export function buildUndoUpdatedImagePatch(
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

export function buildUndoDetachedImagePatch(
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
