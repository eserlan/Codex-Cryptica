import type { IDBPDatabase } from "idb";
import { updateLastInternalChange } from "#lib/stores/vault/registry.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { stringifyEntity } from "#lib/utils/markdown.js";
import { writeOpfsFile } from "#lib/utils/opfs.js";
import { systemClock, systemIdGenerator } from "#lib/utils/runtime-deps.js";
import { toCacheWriteBundle } from "./cache-mapping";
import { type InactiveVaultAccessDeps } from "./chat-bridge-vault-types";
import {
  getOpfsFileHandle,
  resolveDb,
  resolveCodexDb,
} from "./chat-bridge-vault-storage";

async function checkAutoMirrorEnabled(
  codexDb: IDBPDatabase<any>,
  vaultId: string,
  deps: InactiveVaultAccessDeps,
): Promise<boolean> {
  if (deps.isAutoMirrorEnabled) {
    return await deps.isAutoMirrorEnabled(vaultId);
  }
  try {
    return Boolean(
      await codexDb.get("settings", `autoMirrorToFolder_${vaultId}`),
    );
  } catch {
    return false;
  }
}

async function resolveFolderHandleForMirror(
  codexDb: IDBPDatabase<any>,
  vaultId: string,
  deps: InactiveVaultAccessDeps,
): Promise<FileSystemDirectoryHandle | undefined> {
  const provided = deps.getFolderHandle
    ? await deps.getFolderHandle(vaultId)
    : undefined;
  if (provided) return provided;
  try {
    return (
      (await codexDb.get("settings", `folderHandle_${vaultId}`)) ??
      (await codexDb.get("settings", `syncHandle_${vaultId}`))
    );
  } catch {
    return undefined;
  }
}

async function queryMirrorFolderPermission(
  folderHandle: FileSystemDirectoryHandle | undefined,
): Promise<PermissionState | "missing"> {
  if (!folderHandle || typeof folderHandle.queryPermission !== "function") {
    return "missing";
  }
  try {
    return await folderHandle.queryPermission({ mode: "readwrite" });
  } catch {
    return "prompt";
  }
}

async function resolveFolderMirrorPending(
  vaultId: string,
  filePath: string,
  now: number,
  deps: InactiveVaultAccessDeps,
): Promise<void> {
  const codexDb = await resolveCodexDb(deps);
  if (!codexDb) return;
  if (!(await checkAutoMirrorEnabled(codexDb, vaultId, deps))) return;

  const folderHandle = await resolveFolderHandleForMirror(
    codexDb,
    vaultId,
    deps,
  );
  // Record mirror_pending whenever auto-mirror is active on an inactive vault
  // (or when folder permission is not granted) so the linked folder drains on reopen.
  const permission = await queryMirrorFolderPermission(folderHandle);
  if (!canEnqueueMirror(codexDb, folderHandle, permission)) return;
  await enqueueFolderMirror(
    codexDb,
    vaultId,
    filePath,
    now,
    deps.idGenerator ?? systemIdGenerator,
  );
}

function canEnqueueMirror(
  codexDb: IDBPDatabase<any>,
  folderHandle: FileSystemDirectoryHandle | undefined,
  permission: PermissionState | "missing",
): boolean {
  const shouldEnqueue =
    permission !== "granted" ||
    !folderHandle ||
    typeof codexDb.put === "function";
  return (
    shouldEnqueue &&
    Boolean(codexDb.objectStoreNames?.contains?.("mirror_pending"))
  );
}

async function enqueueFolderMirror(
  codexDb: IDBPDatabase<any>,
  vaultId: string,
  filePath: string,
  now: number,
  idGen: typeof systemIdGenerator,
): Promise<void> {
  const existing = await codexDb
    .get("mirror_pending", [vaultId, filePath])
    .catch(() => undefined);
  await codexDb.put("mirror_pending", {
    vaultId,
    filePath,
    op: "put",
    status: "pending",
    version: idGen.uuid(),
    enqueuedAt: existing?.status === "pending" ? existing.enqueuedAt : now,
    updatedAt: now,
    attempts: 0,
  });
}

export async function persistInactiveEntityWrite(
  vaultDir: FileSystemDirectoryHandle,
  vaultId: string,
  entity: LocalEntity,
  deps: InactiveVaultAccessDeps,
): Promise<void> {
  const pathSegments =
    entity._path && entity._path.length > 0
      ? entity._path
      : [`${entity.id}.md`];
  const filePath = pathSegments.join("/");
  const now = (deps.now ?? systemClock.now)();
  const normalized: LocalEntity = {
    ...entity,
    _path: pathSegments,
    updatedAt: now,
    modifiedAt: now,
    contentLoaded: true,
  };

  const serialized = stringifyEntity(normalized);
  await writeOpfsFile(pathSegments, serialized, vaultDir, vaultId);

  let lastModified = now;
  try {
    const fileHandle = await getOpfsFileHandle(vaultDir, pathSegments);
    if (fileHandle) {
      const file = await fileHandle.getFile();
      lastModified = Math.floor(file.lastModified);
    }
  } catch {
    // Fallback to `now` if handle readback fails.
  }

  const db = resolveDb(deps);
  const { graphRecord, contentRecord } = toCacheWriteBundle(
    `${vaultId}:${filePath}`,
    lastModified,
    normalized as Record<string, unknown>,
    now,
  );

  // Update Dexie cache rows inside the write lock without touching cacheService.preloaded.
  await db.transaction("rw", [db.graphEntities, db.entityContent], async () => {
    await db.graphEntities.put(graphRecord);
    await db.entityContent.put(contentRecord);
  });

  if (deps.updateLastInternalChange) {
    await deps.updateLastInternalChange(vaultId, {
      kind: "entity",
      ids: [normalized.id],
    });
  } else {
    await updateLastInternalChange(vaultId, {
      kind: "entity",
      ids: [normalized.id],
    }).catch(() => undefined);
  }

  await resolveFolderMirrorPending(vaultId, filePath, now, deps).catch(
    () => undefined,
  );

  deps.notifyVaultUpdated?.(vaultId, [normalized.id]);
}
