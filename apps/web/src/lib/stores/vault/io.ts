import {
  writeOpfsFile,
  getDirHandle,
  isNotFoundError,
  deleteOpfsEntry,
} from "../../utils/opfs";
import { pickDirectory } from "../../utils/fs";
import { CanvasSchema } from "@codex/canvas-engine";
import { debugStore } from "../debug.svelte";
import { stringifyEntity } from "../../utils/markdown";
import type { LocalEntity } from "./types";

import type { Map, GuestChatTranscript, PublishRegistry } from "schema";

// Clock skew tolerance for comparing timestamps across different filesystems
const SKEW_MS = 2000;

export async function saveVisibilityJournalToDisk(
  vaultHandle: FileSystemDirectoryHandle,
  activeVaultId: string,
  entries: unknown[],
) {
  if (!vaultHandle) return;
  if (entries.length === 0) {
    try {
      await deleteOpfsEntry(
        vaultHandle,
        [".codex", "connection-visibility-journal.json"],
        activeVaultId,
      );
    } catch (err: any) {
      if (!isNotFoundError(err)) throw err;
    }
    return;
  }
  await writeOpfsFile(
    [".codex", "connection-visibility-journal.json"],
    JSON.stringify({ version: 2, entries }),
    vaultHandle,
    activeVaultId,
  );
}

export async function loadVisibilityJournalFromDisk(
  vaultHandle: FileSystemDirectoryHandle,
): Promise<unknown> {
  if (!vaultHandle) return [];
  try {
    const codexDir = await vaultHandle.getDirectoryHandle(".codex", {
      create: false,
    });
    const fileHandle = await codexDir.getFileHandle(
      "connection-visibility-journal.json",
    );
    const file = await fileHandle.getFile();
    return JSON.parse(await file.text()) as unknown;
  } catch (err: any) {
    if (isNotFoundError(err)) return [];
    throw err;
  }
}

export async function savePublishRegistryToDisk(
  vaultHandle: FileSystemDirectoryHandle,
  registry: PublishRegistry,
) {
  if (!vaultHandle) return;
  await writeOpfsFile(
    [".codex", "publish-registry.json"],
    JSON.stringify(registry, null, 2),
    vaultHandle,
    vaultHandle.name,
  );
}

export async function loadPublishRegistryFromDisk(
  vaultHandle: FileSystemDirectoryHandle,
): Promise<PublishRegistry | null> {
  if (!vaultHandle) return null;
  try {
    const codexDir = await vaultHandle.getDirectoryHandle(".codex", {
      create: false,
    });
    const fileHandle = await codexDir.getFileHandle("publish-registry.json");
    const file = await fileHandle.getFile();
    return JSON.parse(await file.text()) as PublishRegistry;
  } catch {
    return null;
  }
}

export async function deletePublishRegistryFromDisk(
  vaultHandle: FileSystemDirectoryHandle,
) {
  if (!vaultHandle) return;
  try {
    await deleteOpfsEntry(
      vaultHandle,
      [".codex", "publish-registry.json"],
      vaultHandle.name,
    );
  } catch (err: any) {
    if (err.name !== "NotFoundError") {
      console.warn("[VaultIO] Failed to delete publish-registry.json", err);
    }
  }
}

export async function saveMapsToDisk(
  vaultHandle: FileSystemDirectoryHandle,
  maps: Record<string, Map>,
) {
  if (!vaultHandle) return;
  const content = JSON.stringify(maps, null, 2);
  await writeOpfsFile(
    [".codex", "maps.json"],
    content,
    vaultHandle,
    vaultHandle.name,
  );
}

export async function saveCanvasToDisk(
  vaultHandle: FileSystemDirectoryHandle,
  id: string,
  data: any,
) {
  if (!vaultHandle) return;
  const content = JSON.stringify(data, null, 2);
  await writeOpfsFile(
    [".codex", "canvases", `${id}.canvas`],
    content,
    vaultHandle,
    vaultHandle.name,
  );
}

export async function deleteCanvasFromDisk(
  vaultHandle: FileSystemDirectoryHandle,
  id: string,
) {
  if (!vaultHandle) return;
  try {
    await deleteOpfsEntry(
      vaultHandle,
      [".codex", "canvases", `${id}.canvas`],
      vaultHandle.name,
    );
  } catch (err: any) {
    if (err.name !== "NotFoundError") {
      console.warn(`Failed to delete canvas file ${id}.canvas`, err);
    }
  }
}

export async function loadMapsFromDisk(
  vaultHandle: FileSystemDirectoryHandle,
): Promise<Record<string, Map>> {
  if (!vaultHandle) return {};
  try {
    const codexDir = await vaultHandle.getDirectoryHandle(".codex", {
      create: true,
    });
    const fileHandle = await codexDir.getFileHandle("maps.json");
    const file = await fileHandle.getFile();
    const text = await file.text();
    return JSON.parse(text);
  } catch {
    return {};
  }
}

export async function loadCanvasesFromDisk(
  vaultHandle: FileSystemDirectoryHandle,
): Promise<Record<string, any>> {
  if (!vaultHandle) return {};
  try {
    const codexDir = await vaultHandle.getDirectoryHandle(".codex", {
      create: true,
    });
    const canvasesDir = await codexDir.getDirectoryHandle("canvases", {
      create: true,
    });

    const canvases: Record<string, any> = {};
    for await (const [name, handle] of canvasesDir.entries()) {
      if (handle.kind === "file" && name.endsWith(".canvas")) {
        try {
          const id = name.replace(".canvas", "");
          const file = await (handle as FileSystemFileHandle).getFile();
          const text = await file.text();
          const raw = JSON.parse(text);
          const parsed = CanvasSchema.parse(raw);

          // Ensure basic metadata is canonical based on file content first, then filename
          canvases[id] = {
            ...parsed,
            id, // Always use filename as canonical ID
            name: parsed.name || id,
            slug: parsed.slug || id,
            lastModified: parsed.lastModified || file.lastModified,
          };
        } catch (itemErr) {
          console.error(`[VaultIO] Failed to load canvas ${name}`, itemErr);
        }
      }
    }
    return canvases;
  } catch (err) {
    console.warn("[VaultIO] Failed to load individual canvases", err);
    return {};
  }
}

export async function importFromFolder(
  activeVaultId: string,
  vaultHandle: FileSystemDirectoryHandle,
  handle?: FileSystemDirectoryHandle,
): Promise<{ success: boolean; error?: string; count?: number }> {
  if (!vaultHandle) return { success: false, error: "Vault not open" };

  let localHandle: FileSystemDirectoryHandle;
  if (handle) {
    localHandle = handle;
  } else {
    try {
      localHandle = await pickDirectory({ mode: "read" });
    } catch (err) {
      if (err instanceof Error && err.name === "NotSupportedError") {
        return { success: false, error: err.message };
      }
      return { success: false }; // User cancelled
    }
  }

  try {
    const allFiles = await walkAllFiles(localHandle);
    debugStore.log(`Importing ${allFiles.length} files from local folder...`);

    let successCount = 0;
    let errorCount = 0;
    const dirCache = new Map<string, FileSystemDirectoryHandle>();

    for (const { path, handle } of allFiles) {
      try {
        const localFile = await handle.getFile();

        let shouldWrite = true;
        try {
          // Check if file already exists in OPFS and is up to date
          const fileName = path[path.length - 1];
          const dirPath = path.slice(0, -1);
          const dirPathStr = dirPath.join("/");

          let dirHandle =
            dirPath.length > 0 ? dirCache.get(dirPathStr) : vaultHandle;

          if (!dirHandle && dirPath.length > 0) {
            try {
              dirHandle = await getDirHandle(vaultHandle, dirPath, false);
              dirCache.set(dirPathStr, dirHandle);
            } catch (e: any) {
              if (!isNotFoundError(e)) {
                throw e;
              }
            }
          }

          if (dirHandle) {
            const opfsFileHandle = await dirHandle.getFileHandle(fileName);
            const opfsFile = await opfsFileHandle.getFile();

            if (
              opfsFile.size === localFile.size &&
              opfsFile.lastModified >= localFile.lastModified - SKEW_MS
            ) {
              shouldWrite = false;
            }
          }
        } catch (e: any) {
          if (e.name !== "NotFoundError") {
            debugStore.warn(
              `Pre-import check failed for ${path.join("/")}: ${e.message}`,
            );
          }
        }

        if (shouldWrite) {
          const name = path[path.length - 1].toLowerCase();
          if (name.endsWith(".md") || name.endsWith(".markdown")) {
            const content = await localFile.text();
            await writeOpfsFile(path, content, vaultHandle, activeVaultId);
          } else {
            await writeOpfsFile(path, localFile, vaultHandle, activeVaultId);
          }
          successCount++;
        }
      } catch (fileErr) {
        console.error(`Failed to import ${path.join("/")}:`, fileErr);
        errorCount++;
      }
    }

    if (errorCount > 0 && successCount === 0) {
      throw new Error("No files were successfully imported.");
    }

    return { success: true, count: successCount };
  } catch (e: unknown) {
    console.error("Import failed", e);
    const msg = `Import failed: ${e instanceof Error ? e.message : String(e)}`;
    return { success: false, error: msg };
  }
}

async function walkAllFiles(
  dirHandle: FileSystemDirectoryHandle,
  path: string[] = [],
): Promise<{ path: string[]; handle: FileSystemFileHandle }[]> {
  const results: { path: string[]; handle: FileSystemFileHandle }[] = [];

  for await (const [name, handle] of dirHandle.entries()) {
    const currentPath = [...path, name];
    if (handle.kind === "file") {
      results.push({
        path: currentPath,
        handle: handle as FileSystemFileHandle,
      });
    } else if (handle.kind === "directory") {
      const subResults = await walkAllFiles(
        handle as FileSystemDirectoryHandle,
        currentPath,
      );
      results.push(...subResults);
    }
  }

  return results;
}

export async function saveEntityToDisk(
  vaultHandle: FileSystemDirectoryHandle,
  activeVaultId: string,
  entity: LocalEntity,
  isGuest: boolean,
) {
  if (isGuest) return;

  if (!vaultHandle) {
    console.warn("OPFS not available, skipping save.");
    return;
  }

  const path = entity._path || [`${entity.id}.md`];
  const content = stringifyEntity(entity);
  await writeOpfsFile(path, content, vaultHandle, activeVaultId);
}

export async function saveTranscriptToDisk(
  vaultHandle: FileSystemDirectoryHandle,
  activeVaultId: string,
  transcript: GuestChatTranscript,
) {
  if (!vaultHandle) return;
  const content = JSON.stringify(transcript, null, 2);
  await writeOpfsFile(
    [
      ".codex",
      "transcripts",
      `${transcript.guestId}_${transcript.characterId}.json`,
    ],
    content,
    vaultHandle,
    activeVaultId,
  );
}

export async function loadTranscriptsForCharacterFromDisk(
  vaultHandle: FileSystemDirectoryHandle,
  characterId: string,
): Promise<GuestChatTranscript[]> {
  if (!vaultHandle) return [];
  try {
    const codexDir = await vaultHandle.getDirectoryHandle(".codex", {
      create: true,
    });
    const transcriptsDir = await codexDir.getDirectoryHandle("transcripts", {
      create: true,
    });

    // Match both roles a saved character can hold in a transcript: the
    // AI-voiced character (encoded in the filename) and the human's speaker
    // character (only known once the file is parsed) — so a shared
    // conversation cross-lists under both participants' chat history (#2302).
    const transcripts: GuestChatTranscript[] = [];
    for await (const [name, handle] of transcriptsDir.entries()) {
      if (handle.kind !== "file" || !name.endsWith(".json")) continue;
      try {
        const file = await (handle as FileSystemFileHandle).getFile();
        const text = await file.text();
        const parsed = JSON.parse(text) as GuestChatTranscript;
        if (
          parsed.characterId === characterId ||
          parsed.speakerCharacterId === characterId
        ) {
          transcripts.push(parsed);
        }
      } catch (itemErr) {
        console.error(`[VaultIO] Failed to load transcript ${name}`, itemErr);
      }
    }
    transcripts.sort((a, b) => b.lastUpdated - a.lastUpdated);
    return transcripts;
  } catch (err) {
    console.warn("[VaultIO] Failed to load transcripts", err);
    return [];
  }
}
