import { MAX_ENTITY_IMAGES } from "schema";
import { notificationStore } from "./ui/notification.svelte";
import type { LocalEntity } from "./vault/types";
import type {
  VaultEntity,
  UndoEntityImageTarget,
  AddedEntityImageUndoInfo,
  UpdatedEntityImageUndoInfo,
  DetachedEntityImageUndoInfo,
} from "./chat-bridge-images-types";
import {
  buildUndoEntityUpdate,
  buildUndoUpdatedImagePatch,
  buildUndoDetachedImagePatch,
} from "./chat-bridge-images-undo-patches";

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
  const vaultHandle = await prepareUndoStorage(notes, editing, target, notify);
  if (!vaultHandle) return { ok: false };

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

function checkVerifiedUndoTarget(
  notes: UndoEntityImageTarget,
  editing: (id: string) => boolean,
  target: { vaultId: string; entityId: string },
  notify: (message: string, type: "success" | "info" | "error") => void,
): boolean {
  const failure = undoPrecheckFailure(notes, editing, target);
  if (failure || !notes.isContentVerified(target.entityId)) {
    notify(failure ?? "Cannot undo: the entry could not be verified.", "info");
    return false;
  }
  return true;
}

async function prepareUndoStorage(
  notes: UndoEntityImageTarget,
  editing: (id: string) => boolean,
  target: { vaultId: string; entityId: string },
  notify: (message: string, type: "success" | "info" | "error") => void,
): Promise<FileSystemDirectoryHandle | null> {
  const initialFailure = undoPrecheckFailure(notes, editing, target);
  if (initialFailure) {
    notify(initialFailure, "info");
    return null;
  }

  await notes.loadEntityContent(target.entityId);
  if (!checkVerifiedUndoTarget(notes, editing, target, notify)) return null;

  const vaultHandle = await notes.getActiveVaultHandle();
  if (!vaultHandle) {
    notify("Could not access vault storage to undo image change.", "error");
    return null;
  }
  if (!checkVerifiedUndoTarget(notes, editing, target, notify)) return null;

  return vaultHandle;
}
