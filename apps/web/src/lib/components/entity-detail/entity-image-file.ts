import { vault } from "#lib/stores/vault.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { mapSession } from "#lib/stores/map-session.svelte.js";
import { debugStore } from "#lib/stores/debug.svelte.js";
import { getImageDimensions } from "#lib/utils/image-processing.js";
import {
  checkEntityImageLimits,
  type ReadImageDimensions,
} from "./entity-image-limits.js";

export interface EntityImageFileDeps {
  saveImageToVault: (
    file: Blob,
    entityId: string,
  ) => Promise<{ image: string; thumbnail?: string }>;
  updateEntity: (
    id: string,
    patch: { image: string; thumbnail?: string },
  ) => Promise<unknown>;
  readDimensions: ReadImageDimensions;
  getActiveVaultId: () => string | null;
  canUpdate?: () => boolean;
  notify: (message: string, type: "error") => void;
}

const defaultDeps: EntityImageFileDeps = {
  saveImageToVault: (file, id) => vault.saveImageToVault(file, id),
  updateEntity: (id, patch) => vault.updateEntity(id, patch),
  readDimensions: getImageDimensions,
  getActiveVaultId: () => vault.activeVaultId ?? null,
  notify: (message, type) => notificationStore.notify(message, type),
};

export type EntityImageFileResult =
  | { ok: true; image: string }
  | { ok: false; error: string };

/** Checks a picked or dropped file (type and size), saves it and sets it on the entity. */
export async function saveEntityImageFile(
  entityId: string,
  file: File,
  overrides: Partial<EntityImageFileDeps> = {},
): Promise<EntityImageFileResult> {
  const deps = { ...defaultDeps, ...overrides };
  if (!file.type.startsWith("image/")) {
    const error = "Choose an image file to upload.";
    deps.notify(error, "error");
    return { ok: false, error };
  }
  const startingVaultId = deps.getActiveVaultId();
  const assertSameVault = () => {
    if (
      deps.getActiveVaultId() !== startingVaultId ||
      (deps.canUpdate && !deps.canUpdate())
    ) {
      throw new Error("The active Vault changed while saving the image.");
    }
  };
  const tooLarge = await checkEntityImageLimits(file, deps.readDimensions);
  if (tooLarge) {
    deps.notify(tooLarge, "error");
    return { ok: false, error: tooLarge };
  }
  try {
    assertSameVault();
    const { image, thumbnail } = await deps.saveImageToVault(file, entityId);
    assertSameVault();
    const updated = await deps.updateEntity(entityId, { image, thumbnail });
    if (updated === false) throw new Error("The entity no longer exists.");
    return { ok: true, image };
  } catch (err) {
    debugStore.error("[entity-image-file] Failed to save image:", err);
    const error = "Failed to save image. Please try again.";
    deps.notify(error, "error");
    return { ok: false, error };
  }
}

/** Saves the image chosen in a file input, then clears it so the same file can be chosen again. */
export async function saveEntityImageFromInput(
  entityId: string,
  input: HTMLInputElement,
): Promise<EntityImageFileResult | null> {
  const file = input.files?.[0];
  try {
    return file ? await saveEntityImageFile(entityId, file) : null;
  } finally {
    input.value = "";
  }
}

/** Opens the file picker and saves the chosen image on the entity. */
export function pickEntityImage(entityId: string) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) void saveEntityImageFile(entityId, file);
  };
  input.click();
}

export function showEntityImageToGuests(entity: {
  id: string;
  title: string;
  image?: string;
}) {
  if (!entity.image) return;
  // Sharing also reveals the entity to guests (map session media manager).
  if (mapSession.showImageToPlayers(entity.title, entity.image, entity.id)) {
    notificationStore.notify("Shared image with guests", "success");
  }
}
