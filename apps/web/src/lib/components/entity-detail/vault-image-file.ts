import { assetIOAdapter } from "#lib/stores/vault/adapters.svelte.js";
import { debugStore } from "#lib/stores/debug.svelte.js";
import { systemIdGenerator } from "#lib/utils/runtime-deps.js";

interface SavedImagePaths {
  image: string;
  thumbnail?: string;
}

export type DeleteVaultFile = (
  path: string,
  vaultHandle: FileSystemDirectoryHandle,
) => Promise<void>;

export const deleteVaultFile: DeleteVaultFile = async (path, vaultHandle) => {
  await assetIOAdapter.deleteFile?.(
    path.split("/"),
    vaultHandle,
    vaultHandle.name,
  );
};

interface Leftover {
  path: string;
  vaultHandle: FileSystemDirectoryHandle;
  deleteFile: DeleteVaultFile;
  attempts: number;
}

const MAX_DELETE_ATTEMPTS = 3;
/** Unused files that could not be removed yet, for as long as the app is open. */
let leftovers: Leftover[] = [];

async function removeLeftovers(): Promise<void> {
  // Taken out first, so that two runs do not work on the same file.
  const batch = leftovers;
  leftovers = [];
  for (const item of batch) {
    try {
      await item.deleteFile(item.path, item.vaultHandle);
    } catch (err) {
      debugStore.error(
        "[vault-image-file] Failed to remove unused image:",
        err,
      );
      const attempts = item.attempts + 1;
      if (attempts < MAX_DELETE_ATTEMPTS) leftovers.push({ ...item, attempts });
    }
  }
}

/**
 * Removes a new upload that nothing links to. Failing to is not an error: it
 * is tried again with the next upload. That is safe later too, because the
 * name of an upload is never used again.
 */
export async function discardSavedImage(
  saved: SavedImagePaths,
  vaultHandle: FileSystemDirectoryHandle | undefined,
  deleteFile: DeleteVaultFile = deleteVaultFile,
): Promise<void> {
  if (!vaultHandle) return;
  for (const path of [saved.thumbnail, saved.image]) {
    if (path) leftovers.push({ path, vaultHandle, deleteFile, attempts: 0 });
  }
  await removeLeftovers();
}

/** The part of the vault store that saving a picture needs. */
export interface ImageVault {
  getActiveVaultHandle: () => Promise<FileSystemDirectoryHandle | undefined>;
  saveImageToVault: (
    file: File,
    ownerId: string,
    originalName: string,
    options: {
      uniqueSuffix: string;
      vaultHandle?: FileSystemDirectoryHandle;
    },
  ) => Promise<SavedImagePaths>;
}

export interface SavedUpload {
  image: string;
  /** Removes the files again. Only for a picture that nothing links to. */
  discard: () => Promise<void>;
}

/**
 * Saves an upload, or returns undefined and leaves no files when it is no
 * longer wanted. The file name is always new: a name taken from the upload
 * alone would replace, and `discard` would remove, another picture with it.
 */
export async function saveUploadedImage(
  file: File,
  ownerId: string,
  isStale: () => boolean,
  vault: ImageVault,
): Promise<SavedUpload | undefined> {
  void removeLeftovers();
  const vaultHandle = await vault.getActiveVaultHandle();
  if (isStale()) return undefined;
  const saved = await vault.saveImageToVault(file, ownerId, file.name, {
    uniqueSuffix: systemIdGenerator.uuid(),
    vaultHandle,
  });
  const discard = () => discardSavedImage(saved, vaultHandle);
  if (isStale()) {
    await discard();
    return undefined;
  }
  return { image: saved.image, discard };
}
