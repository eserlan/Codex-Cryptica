import type { DiscoveredEntity, ImportRegistry } from "./types";
import { openDB, type IDBPDatabase } from "idb";

const DB_NAME = "CodexImporterRegistry";
const STORE_NAME = "import_registry";
const MAX_REGISTRY_SIZE = 10;

export { type Clock, systemClock } from "@codex/runtime";
import { type Clock, systemClock } from "@codex/runtime";
import { emitOpfsMutation, type OpfsMutationEvent } from "@codex/events";

async function getDB(): Promise<IDBPDatabase<any>> {
  return openDB(DB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, {
          keyPath: "hash",
        });
        store.createIndex("by-last-used", "lastUsedAt");
      }
    },
  });
}

/**
 * Retrieves or creates a registry record for a file hash.
 */
export async function getRegistry(
  hash: string,
  fileName: string,
  totalChunks: number,
  clock: Clock = systemClock,
): Promise<ImportRegistry> {
  const db = await getDB();
  const tx = db.transaction(STORE_NAME, "readwrite");
  const store = tx.objectStore(STORE_NAME);

  let record = await store.get(hash);
  let isNew = false;

  if (!record) {
    isNew = true;
    const now = clock.now();
    record = {
      hash,
      fileName,
      totalChunks,
      completedIndices: [],
      createdAt: now,
      lastUsedAt: now,
    };
  } else {
    record.lastUsedAt = clock.now();
    record.totalChunks = totalChunks; // Update if chunking logic changed
  }

  await store.put(record);
  await tx.done;

  // Prune registry only after adding a NEW file to minimize transaction conflicts
  if (isNew) {
    await pruneRegistry();
  }

  return record;
}

/**
 * Marks a specific chunk index as completed for a file hash.
 */
export async function markChunkComplete(
  hash: string,
  index: number,
  clock: Clock = systemClock,
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(STORE_NAME, "readwrite");
  const store = tx.objectStore(STORE_NAME);

  const record = await store.get(hash);
  if (record) {
    if (!record.completedIndices.includes(index)) {
      record.completedIndices.push(index);
      record.lastUsedAt = clock.now();
      await store.put(record);
    }
  }
  await tx.done;
}

/**
 * Clears the registry entry for a specific hash (Manual Restart).
 */
export async function clearRegistryEntry(hash: string): Promise<void> {
  const db = await getDB();
  await db.delete(STORE_NAME, hash);
}

/**
 * Prunes the registry to keep only the 10 most recently used file signatures.
 */
export async function pruneRegistry(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(STORE_NAME, "readwrite");
  const store = tx.objectStore(STORE_NAME);
  const index = store.index("by-last-used");

  // Traversal from newest to oldest ("prev") to keep the 10 most recent
  const cursor = await index.openCursor(null, "prev");
  let count = 0;

  if (cursor) {
    let currentCursor: typeof cursor | null = cursor;
    while (currentCursor) {
      count++;
      if (count > MAX_REGISTRY_SIZE) {
        await currentCursor.delete();
      }
      currentCursor = await currentCursor.continue();
    }
  }

  await tx.done;
}

export function generateMarkdownFile(entity: DiscoveredEntity): string {
  const frontmatter: Record<string, any> = {
    title: entity.suggestedTitle,
    type: entity.suggestedType,
    ...entity.frontmatter,
  };

  // Include detected links in the frontmatter so they aren't lost
  if (entity.detectedLinks && entity.detectedLinks.length > 0) {
    frontmatter.detectedLinks = entity.detectedLinks;
  }

  const yamlLines = Object.entries(frontmatter).map(([key, value]) => {
    if (Array.isArray(value)) {
      const items = value.map((v) => {
        if (typeof v === "object" && v !== null) {
          // Simple key-value pairing for connection objects
          return `{ ${Object.entries(v)
            .map(([sk, sv]) => `${sk}: "${String(sv).replace(/"/g, '"')}"`)
            .join(", ")} }`;
        }
        return `"${v}"`;
      });
      return `${key}: [${items.join(", ")}]`;
    }
    if (
      typeof value === "string" &&
      (value.includes(":") || value.includes("\n"))
    ) {
      return `${key}: "${value.replace(/"/g, '"')}"`;
    }
    return `${key}: ${value}`;
  });

  return `---
${yamlLines.join("\n")}
---

${entity.content}`;
}

export async function saveAssetToOpfs(asset: {
  id: string;
  blob: Blob;
  originalName: string;
  vaultId?: string;
  vaultDir?: FileSystemDirectoryHandle;
  onOpfsMutation?: (event: OpfsMutationEvent) => void;
}): Promise<string> {
  const root = asset.vaultDir ?? (await navigator.storage.getDirectory());
  const fileHandle = await root.getFileHandle(asset.originalName, {
    create: true,
  });
  const writable = await fileHandle.createWritable();
  await writable.write(asset.blob);
  await writable.close();

  const vaultId = asset.vaultId?.trim();
  if (vaultId) {
    try {
      (asset.onOpfsMutation ?? emitOpfsMutation)({
        type: "put",
        vaultId,
        filePath: asset.originalName,
      });
    } catch (err) {
      console.warn("[Importer] Failed to emit OPFS mutation", err);
    }
  }
  return asset.originalName;
}
