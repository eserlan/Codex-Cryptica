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

/** Removes a new upload that nothing links to. Failing to is not an error. */
export async function discardSavedImage(
  saved: SavedImagePaths,
  vaultHandle: FileSystemDirectoryHandle | undefined,
  deleteFile: DeleteVaultFile = deleteVaultFile,
): Promise<void> {
  if (!vaultHandle) return;
  for (const path of [saved.thumbnail, saved.image]) {
    if (!path) continue;
    await deleteFile(path, vaultHandle).catch((err) =>
      debugStore.error(
        "[vault-image-file] Failed to remove unused image:",
        err,
      ),
    );
  }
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
