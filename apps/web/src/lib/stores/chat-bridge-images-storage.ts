import {
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  type UpdateEntityImageOutput,
} from "schema";
import type { StagedTransferPayload } from "chat-bridge-engine";
import type { SavedVaultImageResult } from "@codex/vault-engine";
import { assetIOAdapter } from "./vault/adapters.svelte";
import type {
  VaultImageWriteTarget,
  VaultEntityImageWriterOptions,
} from "./chat-bridge-images-types";
import { isVaultEntityReady } from "./chat-bridge-images-state";

export function defaultCreateImageId(): string {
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

export async function cleanupSavedFiles(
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

export async function checkStoredSizeCap(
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

export async function saveStagedBlobToVault(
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

export async function verifyVaultStorageAccess(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  entityId: string,
  current: () => boolean,
  expectedVaultId?: string,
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
  const pre = checkStorageBlocker(
    notes,
    editing,
    entityId,
    current,
    expectedVaultId,
  );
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
    expectedVaultId ?? startingVaultId,
  );
  if (post || notes.activeVaultId !== startingVaultId) {
    return {
      ok: false,
      reply: post ?? {
        outcome: "unavailable",
        code: "persistence_failed",
        message: "Nothing was changed because the vault is unavailable.",
      },
    };
  }
  return { ok: true, startingVaultId, vaultHandle };
}

export async function saveAndVerifyReplacementMedia(params: {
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
