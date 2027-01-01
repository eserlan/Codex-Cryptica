import { VaultGraphAnalysisLimitError, type RequestEnvelope } from "schema";
import { type ReadNoteOptions, type StoredChange } from "chat-bridge-engine";
import { withChanges } from "chat-bridge-engine/src/changes";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { type EntityDb, type GraphEntityRecord } from "#lib/utils/entity-db.js";
import { toCachedGraphEntity } from "./cache-mapping";
import {
  type InactiveVaultAccessDeps,
  type InactiveVaultResult,
} from "./chat-bridge-vault-types";
import {
  parseVaultEntityMarkdown,
  toVaultEntry,
  toLocalEntityFromView,
} from "./chat-bridge-vault-entity";
import {
  PRUNED_ENTITY_SCAN_ROOT_DIRS,
  type IterateOpfsFilesOptions,
  isMarkdownPath,
  iterateOpfsFiles,
  getOpfsFileHandle,
  readPendingChanges,
  resolveDb,
  verifyReadAccess,
} from "./chat-bridge-vault-storage";
import {
  SKEW_MS,
  measureUtf8Bytes,
  recordScanBytes,
  consumeDiagnosticOpfsBytes,
} from "./chat-bridge-vault-budgets";

export async function readEntityFromOpfsFile(
  fileHandle: FileSystemFileHandle,
  segments: string[],
  vaultId: string,
  db: EntityDb,
  graphRecord?: GraphEntityRecord,
  preloadedFile?: File,
  options?: ReadNoteOptions,
): Promise<LocalEntity | null> {
  const file = preloadedFile ?? (await fileHandle.getFile());
  if (options?.maxBytes !== undefined && file.size > options.maxBytes) {
    throw new VaultGraphAnalysisLimitError(
      "entities",
      file.size,
      options.maxBytes,
    );
  }
  const lastModified = Math.floor(file.lastModified);
  try {
    const raw = await file.text();
    const parsed = parseVaultEntityMarkdown(raw, segments);
    if (parsed) return parsed;
  } catch {
    // Only fall back to entityContent when lastModified matches OPFS.
  }

  if (
    options?.maxBytes === undefined &&
    graphRecord &&
    Math.abs(graphRecord.lastModified - lastModified) <= SKEW_MS
  ) {
    const contentRow = await db.entityContent.get([vaultId, graphRecord.id]);
    if (contentRow) {
      const { entity } = toCachedGraphEntity(graphRecord);
      return {
        ...entity,
        content: contentRow.content,
        lore: contentRow.lore,
        contentLoaded: true,
      };
    }
  }

  return null;
}

export interface LocateEntityOptions extends ReadNoteOptions {
  maxExamined?: number;
  byteBudget?: { used: number };
}

async function readEntityHandleWithBudget(
  handle: FileSystemFileHandle,
  segments: string[],
  vaultId: string,
  db: EntityDb,
  graphRecord: GraphEntityRecord | undefined,
  options: LocateEntityOptions | undefined,
  preloadedFile?: File,
): Promise<LocalEntity | null> {
  const file =
    preloadedFile ?? (options?.byteBudget ? await handle.getFile() : undefined);
  if (file && options?.byteBudget) {
    consumeDiagnosticOpfsBytes(file, options.byteBudget);
  }
  return await readEntityFromOpfsFile(
    handle,
    segments,
    vaultId,
    db,
    graphRecord,
    file,
    options,
  );
}

async function tryReadEntityAtPath(
  vaultDir: FileSystemDirectoryHandle,
  segments: string[],
  vaultId: string,
  entityId: string,
  db: EntityDb,
  graphRecord?: GraphEntityRecord,
  options?: LocateEntityOptions,
): Promise<LocalEntity | null> {
  const handle = await getOpfsFileHandle(vaultDir, segments);
  if (!handle) return null;
  const parsed = await readEntityHandleWithBudget(
    handle,
    segments,
    vaultId,
    db,
    graphRecord,
    options,
  );
  return parsed?.id === entityId ? parsed : null;
}

async function scanOpfsForEntity(
  vaultDir: FileSystemDirectoryHandle,
  vaultId: string,
  entityId: string,
  db: EntityDb,
  options?: LocateEntityOptions,
): Promise<LocalEntity | null> {
  const maxExamined = options?.maxExamined;
  const iterateOpts: IterateOpfsFilesOptions = {
    pruneDirs: PRUNED_ENTITY_SCAN_ROOT_DIRS,
    ...(maxExamined !== undefined
      ? { maxVisitedEntries: Math.max(0, maxExamined * 4) }
      : {}),
  };
  let examined = 0;
  let scannedBytes = 0;
  for await (const entry of iterateOpfsFiles(vaultDir, [], iterateOpts)) {
    if (!isMarkdownPath(entry.path)) continue;
    examined++;
    if (maxExamined !== undefined && examined > maxExamined) {
      throw new VaultGraphAnalysisLimitError("entities", examined, maxExamined);
    }
    let preloadedFile: File | undefined;
    if (options?.maxBytes !== undefined) {
      preloadedFile = await entry.handle.getFile();
      scannedBytes = recordScanBytes(
        preloadedFile,
        scannedBytes,
        options.maxBytes,
      );
    }
    const parsed = await readEntityHandleWithBudget(
      entry.handle,
      entry.path,
      vaultId,
      db,
      undefined,
      options,
      preloadedFile,
    );
    if (parsed?.id === entityId) return parsed;
  }
  return null;
}

export async function locateAndReadOpfsEntity(
  vaultDir: FileSystemDirectoryHandle,
  vaultId: string,
  entityId: string,
  db: EntityDb,
  options?: LocateEntityOptions,
): Promise<LocalEntity | null> {
  const graphRecord = await db.graphEntities.get([vaultId, entityId]);
  if (graphRecord?.filePath) {
    const segments = graphRecord.filePath.split("/").filter(Boolean);
    const fromRecord = await tryReadEntityAtPath(
      vaultDir,
      segments,
      vaultId,
      entityId,
      db,
      graphRecord,
      options,
    );
    if (fromRecord) return fromRecord;
  }

  const fromDefault = await tryReadEntityAtPath(
    vaultDir,
    [`${entityId}.md`],
    vaultId,
    entityId,
    db,
    undefined,
    options,
  );
  if (fromDefault) return fromDefault;

  if (options?.maxBytes !== undefined && options?.maxExamined === undefined) {
    return null;
  }

  return await scanOpfsForEntity(vaultDir, vaultId, entityId, db, options);
}

function applyChangesToSingleEntity(
  entity: LocalEntity | null,
  entityId: string,
  changes: StoredChange[],
): LocalEntity | null {
  if (changes.length === 0) return entity;
  const entries = entity ? [toVaultEntry(entity)] : [];
  const texts = new Map<string, { content: string; lore: string }>();
  if (entity) {
    texts.set(entity.id, {
      content: entity.content ?? "",
      lore: entity.lore ?? "",
    });
  }
  const view = withChanges({ entries, texts, changes });
  const merged = view.byId.get(entityId);
  if (!merged) return null;
  return toLocalEntityFromView(
    merged,
    view.texts.get(entityId),
    entity ?? undefined,
  );
}

/**
 * Reads a single entity directly from vault B's OPFS directory (overlaying any
 * pending stored changes in `CHAT_BRIDGE_CHANGES_PREFIX + vaultId`), without
 * mutating `vault` singleton or `cacheService` preload state.
 */
export async function readInactiveVaultEntity(
  vaultId: string,
  entityId: string,
  deps: InactiveVaultAccessDeps,
  envelope?: RequestEnvelope,
  options?: ReadNoteOptions,
): Promise<InactiveVaultResult<LocalEntity | null>> {
  const access = await verifyReadAccess(vaultId, deps, envelope);
  if (!access.ok) return access;

  const db = resolveDb(deps);
  const onDisk = await locateAndReadOpfsEntity(
    access.value,
    vaultId,
    entityId,
    db,
    options,
  );
  const changes = await readPendingChanges(db, vaultId);
  const value = applyChangesToSingleEntity(onDisk, entityId, changes);
  if (value && options?.maxBytes !== undefined) {
    const contentBytes =
      measureUtf8Bytes(value.content) + measureUtf8Bytes(value.lore);
    if (contentBytes > options.maxBytes) {
      throw new VaultGraphAnalysisLimitError(
        "entities",
        contentBytes,
        options.maxBytes,
      );
    }
  }
  return {
    ok: true,
    value,
  };
}
