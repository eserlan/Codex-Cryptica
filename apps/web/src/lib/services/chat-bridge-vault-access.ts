import type { IDBPDatabase } from "idb";
import {
  DEFAULT_ENTITY_TYPE,
  hasEntityDescription,
  MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
  normalizeEntityAliases,
  normalizeEntityLabels,
  sanitizeId,
  VaultGraphAnalysisLimitError,
  type Creation,
  type RequestEnvelope,
} from "schema";
import {
  applyAliasMutation,
  applyLabelMutation,
  hasLink,
  isSubdirectoryBacked,
  normalTitle,
  normalizeParentId,
  planTitleRenameAliases,
  revisionOf,
  toSharedNote,
  verifyScopedRevision,
  wouldCreateCycle,
  type CommitAliases,
  type CommitLabels,
  type CommitMove,
  type CommitNote,
  type CreateRecord,
  type ListNotesOptions,
  type MoveEditResult,
  type ReadNoteOptions,
  type StoredChange,
  type VaultEntry,
} from "chat-bridge-engine";
import { withChanges } from "chat-bridge-engine/src/changes";
import { isReservedVaultPath, RESERVED_VAULT_DIRS } from "@codex/vault-engine";
import { CHAT_BRIDGE_CHANGES_PREFIX } from "#lib/config/chat-bridge.js";
import { resolveVaultLocalImageSegments } from "#lib/stores/chat-bridge-outbound-images.js";
import {
  updateLastInternalChange,
  type DurableVaultChange,
} from "#lib/stores/vault/registry.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import {
  entityDb,
  type EntityDb,
  type GraphEntityRecord,
} from "#lib/utils/entity-db.js";
import { getDB, type VaultRecord } from "#lib/utils/idb.js";
import {
  deriveIdFromPath,
  parseMarkdown,
  stringifyEntity,
} from "#lib/utils/markdown.js";
import {
  getDirHandle,
  isNotFoundError,
  VAULTS_DIR,
  writeOpfsFile,
  type FileEntry,
} from "#lib/utils/opfs.js";
import {
  systemClock,
  systemIdGenerator,
  type IdGenerator,
} from "#lib/utils/runtime-deps.js";
import { toCachedGraphEntity, toCacheWriteBundle } from "./cache-mapping";
import {
  DEFAULT_VAULT_WRITE_LOCK_TIMEOUT_MS,
  isVaultWriteLockTimeoutError,
  withVaultWriteLock,
} from "./chat-bridge-vault-lock";

const SKEW_MS = 500;
const CONFIG_PATH = [".codex", "config.json"];
export const MAX_DIAGNOSTICS_OPFS_BYTES = 16 * 1024 * 1024;
const utf8Encoder = new TextEncoder();

function measureUtf8Bytes(text: string | undefined): number {
  return text ? utf8Encoder.encode(text).byteLength : 0;
}

export type InactiveVaultErrorCode =
  | "vault_deleted"
  | "vault_handle_unavailable"
  | "permission_required"
  | "storage_suspended"
  | "lock_timeout"
  | "ai_disabled"
  | "grant_revoked"
  | "stale_revision"
  | "editing"
  | "unavailable";

export interface InactiveVaultAccessDeps {
  getOpfsRoot: () => Promise<FileSystemDirectoryHandle>;
  getVaultRecord: (vaultId: string) => Promise<VaultRecord | undefined>;
  isAiDisabled: () => Promise<boolean>;
  isGrantValid: (envelope: RequestEnvelope) => Promise<boolean>;
  isEntityEditing?: (vaultId: string, entityId: string) => boolean;
  /** Optional BroadcastChannel notifier so an open tab holding vault B refreshes if needed. */
  notifyVaultUpdated?: (vaultId: string, entityIds: string[]) => void;
  lockTimeoutMs?: number; // default 5000 ms
  db?: EntityDb;
  getCodexDb?: () => Promise<IDBPDatabase<any>>;
  updateLastInternalChange?: (
    vaultId: string,
    change: DurableVaultChange,
  ) => Promise<void>;
  getDefaultVisibility?: (
    vaultId: string,
  ) => Promise<"visible" | "hidden" | undefined>;
  getFolderHandle?: (
    vaultId: string,
  ) => Promise<FileSystemDirectoryHandle | undefined>;
  isAutoMirrorEnabled?: (vaultId: string) => Promise<boolean>;
  locks?: Pick<LockManager, "request"> | null;
  now?: () => number;
  idGenerator?: IdGenerator;
}

export type InactiveVaultResult<T> =
  | { ok: true; value: T }
  | { ok: false; errorCode: InactiveVaultErrorCode; message: string };

export { resolveVaultLocalImageSegments };

function isPermissionError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return name === "NotAllowedError" || name === "SecurityError";
}

function classifyOpfsError(err: unknown): {
  errorCode: InactiveVaultErrorCode;
  message: string;
} {
  if (isPermissionError(err)) {
    return {
      errorCode: "permission_required",
      message: "Storage permission is required to access this vault.",
    };
  }
  if (isNotFoundError(err)) {
    return {
      errorCode: "vault_handle_unavailable",
      message: "The vault storage directory could not be found.",
    };
  }
  return {
    errorCode: "storage_suspended",
    message: "Browser storage is currently unavailable or suspended.",
  };
}

/**
 * Resolves `vaults/<vaultId>` strictly with `{ create: false }` so deleted
 * or missing vault directories are never silently recreated.
 */
export async function resolveInactiveVaultHandle(
  getOpfsRoot: () => Promise<FileSystemDirectoryHandle>,
  vaultId: string,
): Promise<InactiveVaultResult<FileSystemDirectoryHandle>> {
  let root: FileSystemDirectoryHandle;
  try {
    root = await getOpfsRoot();
  } catch (err) {
    const classified = classifyOpfsError(err);
    return { ok: false, ...classified };
  }

  try {
    const vaultsDir = await root.getDirectoryHandle(VAULTS_DIR, {
      create: false,
    });
    const vaultDir = await vaultsDir.getDirectoryHandle(vaultId, {
      create: false,
    });
    return { ok: true, value: vaultDir };
  } catch (err) {
    const classified = classifyOpfsError(err);
    return { ok: false, ...classified };
  }
}

function deriveParentId(
  metadataParent: string | undefined,
  path: string[],
  id: string,
): string | undefined {
  if (metadataParent) {
    const sanitized = sanitizeId(metadataParent);
    if (sanitized) return sanitized;
  }
  for (let i = path.length - 2; i >= 0; i--) {
    const dirId = sanitizeId(path[i]);
    if (dirId && dirId !== id) return dirId;
  }
  return undefined;
}

function extractEntityLabels(rawMeta: Record<string, unknown>): string[] {
  const parsedLabels = Array.isArray(rawMeta.labels)
    ? rawMeta.labels.filter((l): l is string => typeof l === "string")
    : [];
  if (parsedLabels.length > 0) return parsedLabels;
  return Array.isArray(rawMeta.tags)
    ? rawMeta.tags.filter((t): t is string => typeof t === "string")
    : [];
}

function syncPastLabel(
  labels: string[],
  endDate: LocalEntity["end_date"],
): string[] {
  const hasEndDate =
    Boolean(endDate) &&
    typeof endDate?.year === "number" &&
    Number.isFinite(endDate.year);
  const hasPastLabel = labels.includes("past");
  if (hasEndDate && !hasPastLabel) return [...labels, "past"];
  if (!hasEndDate && hasPastLabel) {
    return labels.filter((l: string) => l !== "past");
  }
  return labels;
}

function parseVaultEntityMarkdown(
  rawText: string,
  path: string[],
): LocalEntity | null {
  const parsed = parseMarkdown(rawText);
  const rawId = parsed.metadata.id || deriveIdFromPath(path);
  const id = sanitizeId(rawId);
  if (!id) return null;

  const fallbackTitle =
    path.length > 0
      ? path[path.length - 1].replace(/\.(md|markdown)$/i, "")
      : rawId;
  const labels = extractEntityLabels(
    parsed.metadata as Record<string, unknown>,
  );
  const title =
    typeof parsed.metadata.title === "string" && parsed.metadata.title.trim()
      ? parsed.metadata.title
      : fallbackTitle;
  const type =
    typeof parsed.metadata.type === "string" && parsed.metadata.type.trim()
      ? parsed.metadata.type
      : DEFAULT_ENTITY_TYPE;

  const entity: LocalEntity = {
    ...parsed.metadata,
    id,
    type,
    title,
    status: parsed.metadata.status || "active",
    labels,
    aliases: Array.isArray(parsed.metadata.aliases)
      ? parsed.metadata.aliases
      : [],
    connections: Array.isArray(parsed.metadata.connections)
      ? parsed.metadata.connections.filter(
          (conn): conn is NonNullable<LocalEntity["connections"]>[number] =>
            Boolean(conn) &&
            typeof conn === "object" &&
            typeof (conn as { target?: unknown }).target === "string" &&
            (conn as { target: string }).target.length > 0,
        )
      : [],
    content: parsed.content,
    lore: typeof parsed.metadata.lore === "string" ? parsed.metadata.lore : "",
    parent: deriveParentId(parsed.metadata.parent, path, id),
    _path: path,
    contentLoaded: true,
  };
  delete (entity as { tags?: unknown }).tags;
  entity.labels = syncPastLabel(entity.labels, entity.end_date);

  return entity;
}

function toVaultEntry(entity: LocalEntity): VaultEntry {
  const raw = entity as LocalEntity & { tags?: string[]; summary?: string };
  return {
    id: entity.id,
    title: entity.title,
    type: entity.type,
    status: entity.status,
    aliases: entity.aliases,
    labels: entity.labels,
    tags: raw.tags,
    summary: raw.summary,
    contentPreview: entity.contentPreview,
    parent: entity.parent,
    filePath: entity._path?.join("/"),
    _path: entity._path,
    visibility: entity.visibility,
    image: entity.image,
    thumbnail: entity.thumbnail,
    imageFocus: entity.imageFocus,
    imageArtDirection: entity.imageArtDirection,
    images: entity.images,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    connections: entity.connections,
  };
}

function resolveViewPath(
  entry: VaultEntry,
  existing?: LocalEntity,
): string[] | undefined {
  if (Array.isArray(entry._path)) return entry._path;
  if (typeof entry._path === "string") return entry._path.split("/");
  if (typeof entry.filePath === "string") return entry.filePath.split("/");
  return existing?._path;
}

function resolveViewVisibility(
  entry: VaultEntry,
  existing?: LocalEntity,
): LocalEntity["visibility"] {
  if (entry.visibility === "visible" || entry.visibility === "hidden") {
    return entry.visibility;
  }
  return existing?.visibility;
}

function optionalViewFields(entry: VaultEntry): Partial<LocalEntity> {
  return {
    ...(entry.status !== undefined
      ? { status: entry.status as LocalEntity["status"] }
      : {}),
    ...(entry.tags !== undefined ? { tags: entry.tags } : {}),
    ...(entry.summary !== undefined ? { summary: entry.summary } : {}),
    ...(entry.contentPreview !== undefined
      ? { contentPreview: entry.contentPreview }
      : {}),
  } as Partial<LocalEntity>;
}

function toLocalEntityFromView(
  entry: VaultEntry,
  text: { content: string; lore: string } | undefined,
  existing?: LocalEntity,
): LocalEntity {
  return {
    ...(existing ?? {}),
    ...optionalViewFields(entry),
    id: entry.id,
    title: entry.title,
    type: entry.type,
    aliases: entry.aliases ?? existing?.aliases ?? [],
    labels: entry.labels ?? [],
    parent: entry.parent ?? undefined,
    visibility: resolveViewVisibility(entry, existing),
    connections: (entry.connections ?? []) as LocalEntity["connections"],
    content: text?.content ?? existing?.content ?? "",
    lore: text?.lore ?? existing?.lore,
    _path: resolveViewPath(entry, existing),
    contentLoaded: text !== undefined || existing?.contentLoaded === true,
  } as LocalEntity;
}

const PRUNED_ENTITY_SCAN_ROOT_DIRS: ReadonlySet<string> = new Set([
  ...RESERVED_VAULT_DIRS,
  "images",
  "audio",
  ".codex",
  ".cache",
  ".cc",
  ".git",
]);

interface IterateOpfsFilesOptions {
  pruneDirs?: ReadonlySet<string>;
  maxVisitedEntries?: number;
}

function shouldPruneEntityScanDir(
  path: readonly string[],
  name: string,
  pruneDirs: ReadonlySet<string> | undefined,
): boolean {
  return path.length === 0 && Boolean(pruneDirs?.has(name));
}

function isMarkdownPath(segments: string[]): boolean {
  if (segments.length === 0 || isReservedVaultPath(segments)) return false;
  const name = segments[segments.length - 1].toLowerCase();
  return name.endsWith(".md") || name.endsWith(".markdown");
}

function recordVisitedOpfsEntry(
  visited: { count: number },
  maxVisitedEntries: number | undefined,
): void {
  visited.count++;
  if (maxVisitedEntries !== undefined && visited.count > maxVisitedEntries) {
    throw new VaultGraphAnalysisLimitError(
      "entities",
      visited.count,
      maxVisitedEntries,
    );
  }
}

function handleOpfsWalkError(
  error: unknown,
  label: string,
  rethrowOther: boolean,
): void {
  if (error instanceof VaultGraphAnalysisLimitError) throw error;
  if (isNotFoundError(error)) return;
  console.error(label, error);
  if (rethrowOther) throw error;
}

async function* iterateOpfsFiles(
  dirHandle: FileSystemDirectoryHandle,
  path: string[] = [],
  options: IterateOpfsFilesOptions = {},
  visited: { count: number } = { count: 0 },
): AsyncGenerator<FileEntry> {
  try {
    for await (const [name, handle] of dirHandle.entries()) {
      recordVisitedOpfsEntry(visited, options.maxVisitedEntries);
      const currentPath = [...path, name];
      try {
        if (handle.kind === "file") {
          yield {
            handle: handle as FileSystemFileHandle,
            path: currentPath,
          };
        } else if (
          handle.kind === "directory" &&
          !shouldPruneEntityScanDir(path, name, options.pruneDirs)
        ) {
          yield* iterateOpfsFiles(
            handle as FileSystemDirectoryHandle,
            currentPath,
            options,
            visited,
          );
        }
      } catch (error: unknown) {
        handleOpfsWalkError(
          error,
          `Error processing entry ${currentPath.join("/")}:`,
          false,
        );
      }
    }
  } catch (error: unknown) {
    handleOpfsWalkError(
      error,
      `Error walking directory ${path.join("/")}:`,
      true,
    );
  }
}

async function getOpfsFileHandle(
  vaultDir: FileSystemDirectoryHandle,
  segments: string[],
): Promise<FileSystemFileHandle | null> {
  if (segments.length === 0) return null;
  const fileName = segments[segments.length - 1];
  const dirParts = segments.slice(0, -1);
  try {
    const dirHandle =
      dirParts.length > 0
        ? await getDirHandle(vaultDir, dirParts, false)
        : vaultDir;
    return await dirHandle.getFileHandle(fileName, { create: false });
  } catch (err) {
    if (isNotFoundError(err)) return null;
    throw err;
  }
}

async function readPendingChanges(
  db: EntityDb,
  vaultId: string,
): Promise<StoredChange[]> {
  try {
    const row = await db.appSettings.get(CHAT_BRIDGE_CHANGES_PREFIX + vaultId);
    return Array.isArray(row?.value) ? (row.value as StoredChange[]) : [];
  } catch {
    return [];
  }
}

function resolveDb(deps: InactiveVaultAccessDeps): EntityDb {
  return deps.db ?? entityDb;
}

async function resolveCodexDb(
  deps: InactiveVaultAccessDeps,
): Promise<IDBPDatabase<any> | null> {
  try {
    return await (deps.getCodexDb ?? getDB)();
  } catch {
    return null;
  }
}

function isVisibilityPolicy(value: unknown): value is "visible" | "hidden" {
  return value === "visible" || value === "hidden";
}

async function readOpfsConfigVisibility(
  vaultDir: FileSystemDirectoryHandle,
): Promise<"visible" | "hidden" | undefined> {
  try {
    const cfgHandle = await getOpfsFileHandle(vaultDir, CONFIG_PATH);
    if (!cfgHandle) return undefined;
    const file = await cfgHandle.getFile();
    const parsed = JSON.parse(await file.text()) as {
      defaultVisibility?: unknown;
    };
    return isVisibilityPolicy(parsed?.defaultVisibility)
      ? parsed.defaultVisibility
      : undefined;
  } catch {
    return undefined;
  }
}

async function readCodexDbVisibility(
  deps: InactiveVaultAccessDeps,
  vaultId: string,
): Promise<"visible" | "hidden" | undefined> {
  const codexDb = await resolveCodexDb(deps);
  if (!codexDb) return undefined;
  try {
    const perVault = await codexDb.get(
      "settings",
      `defaultVisibility_${vaultId}`,
    );
    return isVisibilityPolicy(perVault) ? perVault : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Resolves the vault's own player visibility policy, failing closed to `"hidden"`
 * whenever metadata is absent or unreadable.
 */
export async function resolveInactiveVaultVisibility(
  vaultId: string,
  vaultDir: FileSystemDirectoryHandle | undefined,
  deps: InactiveVaultAccessDeps,
): Promise<"visible" | "hidden"> {
  if (deps.getDefaultVisibility) {
    try {
      const explicit = await deps.getDefaultVisibility(vaultId);
      if (isVisibilityPolicy(explicit)) return explicit;
    } catch {
      return "hidden";
    }
  }

  if (vaultDir) {
    const fromConfig = await readOpfsConfigVisibility(vaultDir);
    if (fromConfig) return fromConfig;
  }

  return (await readCodexDbVisibility(deps, vaultId)) ?? "hidden";
}

async function readEntityFromOpfsFile(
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

interface LocateEntityOptions extends ReadNoteOptions {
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

function recordScanBytes(
  file: File,
  scannedBytes: number,
  maxBytes: number,
): number {
  const fileSize = Number.isFinite(file.size) ? Math.max(0, file.size) : 0;
  const nextTotal = scannedBytes + fileSize;
  if (nextTotal > maxBytes) {
    throw new VaultGraphAnalysisLimitError("entities", nextTotal, maxBytes);
  }
  return nextTotal;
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

async function locateAndReadOpfsEntity(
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

async function verifyReadAccess(
  vaultId: string,
  deps: InactiveVaultAccessDeps,
  envelope?: RequestEnvelope,
): Promise<InactiveVaultResult<FileSystemDirectoryHandle>> {
  if (await deps.isAiDisabled()) {
    return {
      ok: false,
      errorCode: "ai_disabled",
      message: "AI features are disabled on this device.",
    };
  }
  if (envelope && !(await deps.isGrantValid(envelope))) {
    return {
      ok: false,
      errorCode: "grant_revoked",
      message: "The vault grant is missing, expired, or revoked.",
    };
  }
  const record = await deps.getVaultRecord(vaultId);
  if (!record) {
    return {
      ok: false,
      errorCode: "vault_deleted",
      message: "The vault has been deleted.",
    };
  }
  return await resolveInactiveVaultHandle(deps.getOpfsRoot, vaultId);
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

type LocalEntityWithDescription = LocalEntity & { hasDescription?: boolean };

function stripEntityBody(entity: LocalEntity): LocalEntityWithDescription {
  const hasDescription = hasEntityDescription({
    summary: (entity as { summary?: string }).summary,
    content: entity.content,
    lore: entity.lore,
  });
  const stripped: LocalEntityWithDescription = {
    ...entity,
    hasDescription,
  };
  delete (stripped as { content?: string }).content;
  delete (stripped as { lore?: string }).lore;
  return stripped;
}

function needsBodyHydration(
  existing: LocalEntityWithDescription | undefined,
): boolean {
  if (!existing) return false;
  return !(
    existing.contentLoaded === true &&
    (existing.content !== undefined || existing.lore !== undefined)
  );
}

async function hydrateTextEditedEntities(
  vaultDir: FileSystemDirectoryHandle,
  vaultId: string,
  db: EntityDb,
  result: Map<string, LocalEntityWithDescription>,
  changes: readonly StoredChange[],
  options: LocateEntityOptions,
): Promise<boolean> {
  const targetIds = collectPendingTextEditStates(changes).keys();
  let hydratedAny = false;
  for (const id of targetIds) {
    if (!needsBodyHydration(result.get(id))) continue;
    const hydrated = await locateAndReadOpfsEntity(
      vaultDir,
      vaultId,
      id,
      db,
      options,
    );
    if (hydrated) {
      result.set(id, hydrated);
      hydratedAny = true;
    }
  }
  return hydratedAny;
}

async function collectBoundedOpfsEntityEntries(
  vaultDir: FileSystemDirectoryHandle,
  maxExamined: number | undefined,
): Promise<FileEntry[]> {
  const entries: FileEntry[] = [];
  let examined = 0;

  for await (const entry of iterateOpfsFiles(vaultDir, [], {
    pruneDirs: PRUNED_ENTITY_SCAN_ROOT_DIRS,
    ...(maxExamined !== undefined
      ? { maxVisitedEntries: Math.max(0, maxExamined * 4) }
      : {}),
  })) {
    if (!isMarkdownPath(entry.path)) continue;
    examined++;
    if (maxExamined !== undefined && examined > maxExamined) {
      throw new VaultGraphAnalysisLimitError("entities", examined, maxExamined);
    }
    entries.push(entry);
  }

  return entries;
}

async function loadBoundedGraphRecords(
  db: EntityDb,
  vaultId: string,
  maxExamined: number | undefined,
): Promise<GraphEntityRecord[]> {
  const graphQuery = db.graphEntities.where("vaultId").equals(vaultId);
  if (maxExamined === undefined) {
    return await graphQuery.toArray();
  }
  const graphRecords = await graphQuery
    .limit(Math.max(0, maxExamined + 1))
    .toArray();
  if (graphRecords.length > maxExamined) {
    // Stale cache rows exceed maxExamined while actual OPFS files are within cap;
    // ignore the partial cache and read the <= maxExamined OPFS files directly.
    return [];
  }
  return graphRecords;
}

function consumeDiagnosticOpfsBytes(
  file: File,
  budget: { used: number },
): void {
  const fileSize = Number.isFinite(file.size) ? Math.max(0, file.size) : 0;
  const nextTotal = budget.used + fileSize;
  if (nextTotal > MAX_DIAGNOSTICS_OPFS_BYTES) {
    throw new VaultGraphAnalysisLimitError(
      "entities",
      nextTotal,
      MAX_DIAGNOSTICS_OPFS_BYTES,
    );
  }
  budget.used = nextTotal;
}

function consumeDiagnosticEdgeBudget(
  connections: unknown,
  budget: { used: number },
): void {
  const count = Array.isArray(connections) ? connections.length : 0;
  const nextTotal = budget.used + count;
  if (nextTotal > MAX_GRAPH_ANALYSIS_EXAMINED_EDGES) {
    throw new VaultGraphAnalysisLimitError(
      "edges",
      nextTotal,
      MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
    );
  }
  budget.used = nextTotal;
}

async function lookupCachedGraphRecord(
  db: EntityDb,
  vaultId: string,
  filePath: string,
): Promise<GraphEntityRecord | undefined> {
  return await db.graphEntities
    .where("[vaultId+filePath]")
    .equals([vaultId, filePath])
    .first();
}

interface PendingTextEditState {
  content?: "non-empty" | "cleared";
  lore?: "non-empty" | "cleared";
}

function collectPendingTextEditStates(
  changes: readonly StoredChange[],
): Map<string, PendingTextEditState> {
  const states = new Map<string, PendingTextEditState>();
  for (const change of changes) {
    if (change.problem || change.kind !== "edit") continue;
    if (change.edit.field !== "content" && change.edit.field !== "gmOnlyLore") {
      continue;
    }
    const state = states.get(change.edit.id) ?? {};
    const status = change.edit.body.trim().length > 0 ? "non-empty" : "cleared";
    if (change.edit.field === "content") state.content = status;
    else state.lore = status;
    states.set(change.edit.id, state);
  }
  return states;
}

function deleteBodyFields(
  entity: LocalEntityWithDescription,
): LocalEntityWithDescription {
  delete (entity as { content?: string }).content;
  delete (entity as { lore?: string }).lore;
  return entity;
}

function applyPendingTextEditState(
  merged: LocalEntityWithDescription,
  pendingTextState: PendingTextEditState,
): LocalEntityWithDescription {
  deleteBodyFields(merged);
  if (
    pendingTextState.content === "non-empty" ||
    pendingTextState.lore === "non-empty"
  ) {
    merged.hasDescription = true;
    return merged;
  }
  delete merged.hasDescription;
  merged.contentLoaded = false;
  return merged;
}

function toBodylessMergedEntity(
  merged: LocalEntityWithDescription,
  existing: LocalEntityWithDescription | undefined,
  hasViewText: boolean,
  pendingTextState: PendingTextEditState | undefined,
): LocalEntityWithDescription {
  if (hasViewText) return stripEntityBody(merged);
  if (pendingTextState) {
    return applyPendingTextEditState(merged, pendingTextState);
  }
  if (
    existing !== undefined &&
    existing.content === undefined &&
    existing.lore === undefined &&
    existing.hasDescription !== undefined
  ) {
    merged.hasDescription = existing.hasDescription;
    return deleteBodyFields(merged);
  }
  return merged.contentLoaded === true
    ? stripEntityBody(merged)
    : deleteBodyFields(merged);
}

interface DiagnosticBudgets {
  bytes: { used: number };
  edges: { used: number };
}

async function readSingleOpfsEntityEntry(
  entry: FileEntry,
  vaultId: string,
  db: EntityDb,
  byFilePath: ReadonlyMap<string, GraphEntityRecord> | null,
  budgets: DiagnosticBudgets | null,
): Promise<LocalEntityWithDescription | null> {
  const filePath = entry.path.join("/");
  const file = await entry.handle.getFile();
  if (budgets) consumeDiagnosticOpfsBytes(file, budgets.bytes);

  const cached = byFilePath
    ? byFilePath.get(filePath)
    : await lookupCachedGraphRecord(db, vaultId, filePath);
  const lastModified = Math.floor(file.lastModified);

  if (cached && Math.abs(cached.lastModified - lastModified) <= SKEW_MS) {
    if (budgets) consumeDiagnosticEdgeBudget(cached.connections, budgets.edges);
    return toCachedGraphEntity(cached).entity;
  }

  const parsed = await readEntityFromOpfsFile(
    entry.handle,
    entry.path,
    vaultId,
    db,
    cached,
    file,
  );
  if (!parsed) return null;
  if (!budgets) return parsed;
  consumeDiagnosticEdgeBudget(parsed.connections, budgets.edges);
  return stripEntityBody(parsed);
}

async function readOpfsEntityEntries(
  entries: readonly FileEntry[],
  vaultId: string,
  db: EntityDb,
  byFilePath: ReadonlyMap<string, GraphEntityRecord> | null,
  includeBodies = true,
): Promise<Map<string, LocalEntityWithDescription>> {
  const result = new Map<string, LocalEntityWithDescription>();
  const budgets: DiagnosticBudgets | null = includeBodies
    ? null
    : { bytes: { used: 0 }, edges: { used: 0 } };

  for (const entry of entries) {
    const entity = await readSingleOpfsEntityEntry(
      entry,
      vaultId,
      db,
      byFilePath,
      budgets,
    );
    if (entity) result.set(entity.id, entity);
  }

  return result;
}

function buildPendingChangeView(
  result: Map<string, LocalEntityWithDescription>,
  changes: StoredChange[],
) {
  const baseEntries = [...result.values()].map(toVaultEntry);
  const baseTexts = new Map(
    [...result.values()]
      .filter(
        (e) =>
          e.contentLoaded === true &&
          (e.content !== undefined || e.lore !== undefined),
      )
      .map((e) => [e.id, { content: e.content ?? "", lore: e.lore ?? "" }]),
  );
  return withChanges({
    entries: baseEntries,
    texts: baseTexts,
    changes,
  });
}

async function applyPendingChangesBounded(
  vaultDir: FileSystemDirectoryHandle,
  vaultId: string,
  db: EntityDb,
  result: Map<string, LocalEntityWithDescription>,
  changes: StoredChange[],
  maxExamined: number | undefined,
  includeBodies = true,
): Promise<Map<string, LocalEntityWithDescription>> {
  let view = buildPendingChangeView(result, changes);
  let mergedExamined = 0;
  for (const _id of view.byId.keys()) {
    mergedExamined++;
    if (maxExamined !== undefined && mergedExamined > maxExamined) {
      throw new VaultGraphAnalysisLimitError(
        "entities",
        mergedExamined,
        maxExamined,
      );
    }
  }

  if (includeBodies) {
    const hydratedAny = await hydrateTextEditedEntities(
      vaultDir,
      vaultId,
      db,
      result,
      changes,
      {
        maxExamined,
        maxBytes: MAX_DIAGNOSTICS_OPFS_BYTES,
        byteBudget: { used: 0 },
      },
    );
    if (hydratedAny) {
      view = buildPendingChangeView(result, changes);
    }
  }

  const pendingTextStates = includeBodies
    ? null
    : collectPendingTextEditStates(changes);
  const mergedMap = new Map<string, LocalEntityWithDescription>();
  for (const [id, entry] of view.byId) {
    const existing = result.get(id);
    const viewText = view.texts.get(id);
    const merged: LocalEntityWithDescription = toLocalEntityFromView(
      entry,
      viewText,
      existing,
    );
    mergedMap.set(
      id,
      includeBodies
        ? merged
        : toBodylessMergedEntity(
            merged,
            existing,
            viewText !== undefined,
            pendingTextStates?.get(id),
          ),
    );
  }
  return mergedMap;
}

/**
 * Lists all entities in vault B from OPFS + `CodexEntityDb.graphEntities`
 * (verifying `lastModified` fingerprints and overlaying pending changes),
 * strictly scoped to `vaultId`.
 */
export async function listInactiveVaultEntities(
  vaultId: string,
  deps: InactiveVaultAccessDeps,
  envelope?: RequestEnvelope,
  options?: ListNotesOptions,
): Promise<InactiveVaultResult<Map<string, LocalEntityWithDescription>>> {
  const access = await verifyReadAccess(vaultId, deps, envelope);
  if (!access.ok) return access;

  const db = resolveDb(deps);
  const vaultDir = access.value;
  const maxExamined = options?.maxExamined;
  const includeBodies = options?.includeBodies !== false;
  const opfsEntries = await collectBoundedOpfsEntityEntries(
    vaultDir,
    maxExamined,
  );
  const [graphRecords, changes] = await Promise.all([
    includeBodies
      ? loadBoundedGraphRecords(db, vaultId, maxExamined)
      : Promise.resolve(null),
    readPendingChanges(db, vaultId),
  ]);

  const byFilePath = graphRecords
    ? new Map(graphRecords.map((r) => [r.filePath, r]))
    : null;
  const result = await readOpfsEntityEntries(
    opfsEntries,
    vaultId,
    db,
    byFilePath,
    includeBodies,
  );

  if (changes.length > 0) {
    return {
      ok: true,
      value: await applyPendingChangesBounded(
        vaultDir,
        vaultId,
        db,
        result,
        changes,
        maxExamined,
        includeBodies,
      ),
    };
  }

  return { ok: true, value: result };
}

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
  const shouldEnqueue =
    permission !== "granted" ||
    !folderHandle ||
    typeof codexDb.put === "function";
  if (
    !shouldEnqueue ||
    !codexDb.objectStoreNames?.contains?.("mirror_pending")
  ) {
    return;
  }

  const existing = await codexDb
    .get("mirror_pending", [vaultId, filePath])
    .catch(() => undefined);
  const idGen = deps.idGenerator ?? systemIdGenerator;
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

async function persistInactiveEntityWrite(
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

async function runLockedVaultMutation<T>(
  vaultId: string,
  deps: InactiveVaultAccessDeps,
  envelope: RequestEnvelope,
  onError: (code: InactiveVaultErrorCode) => T,
  task: (vaultDir: FileSystemDirectoryHandle) => Promise<T>,
): Promise<T> {
  try {
    return await withVaultWriteLock(
      vaultId,
      async () => {
        if (await deps.isAiDisabled()) return onError("ai_disabled");
        if (!(await deps.isGrantValid(envelope)))
          return onError("grant_revoked");
        const record = await deps.getVaultRecord(vaultId);
        if (!record) return onError("vault_deleted");
        const handleResult = await resolveInactiveVaultHandle(
          deps.getOpfsRoot,
          vaultId,
        );
        if (!handleResult.ok) return onError(handleResult.errorCode);
        return await task(handleResult.value);
      },
      {
        timeoutMs: deps.lockTimeoutMs ?? DEFAULT_VAULT_WRITE_LOCK_TIMEOUT_MS,
        locks: deps.locks,
      },
    );
  } catch (err) {
    if (isVaultWriteLockTimeoutError(err)) return onError("lock_timeout");
    return onError("unavailable");
  }
}

async function verifyLiveRevision(
  vaultId: string,
  live: LocalEntity,
  presentedRevision: string,
): Promise<boolean> {
  const note = toSharedNote(
    toVaultEntry(live),
    { content: live.content ?? "", lore: live.lore ?? "" },
    false,
  );
  return verifyScopedRevision({
    presented: presentedRevision,
    vaultId,
    expectedContentSha256: await revisionOf(note),
    allowLegacyV1: false,
  });
}

export function createInactiveVaultCommitNote(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitNote {
  const vaultId = envelope.vaultId;
  return async (before, edit, current) => {
    if (!current()) return "unavailable";
    if (
      edit.expectedVaultId !== undefined &&
      edit.expectedVaultId !== vaultId
    ) {
      return "unavailable";
    }
    if (deps.isEntityEditing?.(vaultId, before.id)) return "editing";

    return await runLockedVaultMutation(
      vaultId,
      deps,
      envelope,
      () => "unavailable" as const,
      async (vaultDir) => {
        if (!current()) return "unavailable";
        if (deps.isEntityEditing?.(vaultId, before.id)) return "editing";

        const db = resolveDb(deps);
        const live = await locateAndReadOpfsEntity(
          vaultDir,
          vaultId,
          before.id,
          db,
        );
        if (!live) return "conflict";
        if (!(await verifyLiveRevision(vaultId, live, edit.revision))) {
          return "conflict";
        }

        let next: LocalEntity;
        if (edit.field === "title" && edit.preserveOldTitleAsAlias === true) {
          const planned = planTitleRenameAliases(live, edit.body, true);
          if (!planned.ok) return "invalid";
          next = { ...live, title: edit.body, aliases: planned.aliases };
        } else {
          next = {
            ...live,
            ...(edit.field === "content"
              ? { content: edit.body }
              : edit.field === "gmOnlyLore"
                ? { lore: edit.body }
                : { title: edit.body }),
          };
        }
        await persistInactiveEntityWrite(vaultDir, vaultId, next, deps);
        return "saved";
      },
    );
  };
}

export function createInactiveVaultCommitLabels(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitLabels {
  const vaultId = envelope.vaultId;
  return async (before, edit, current) => {
    if (!current()) return { status: "unavailable" };
    if (
      edit.expectedVaultId !== undefined &&
      edit.expectedVaultId !== vaultId
    ) {
      return { status: "unavailable" };
    }
    if (deps.isEntityEditing?.(vaultId, before.id))
      return { status: "editing" };

    return await runLockedVaultMutation(
      vaultId,
      deps,
      envelope,
      () => ({ status: "unavailable" as const }),
      async (vaultDir) => {
        if (!current()) return { status: "unavailable" };
        if (deps.isEntityEditing?.(vaultId, before.id)) {
          return { status: "editing" };
        }

        const db = resolveDb(deps);
        const live = await locateAndReadOpfsEntity(
          vaultDir,
          vaultId,
          before.id,
          db,
        );
        if (!live) return { status: "conflict" };
        if (!(await verifyLiveRevision(vaultId, live, edit.revision))) {
          return { status: "conflict" };
        }

        const currentLabels = normalizeEntityLabels(live.labels);
        const nextLabels = applyLabelMutation(currentLabels, edit);
        if (
          currentLabels.length === nextLabels.length &&
          currentLabels.every((l, i) => l === nextLabels[i])
        ) {
          return { status: "saved", id: live.id, labels: currentLabels };
        }

        const next: LocalEntity = {
          ...live,
          labels: nextLabels,
        };
        await persistInactiveEntityWrite(vaultDir, vaultId, next, deps);
        return { status: "saved", id: live.id, labels: nextLabels };
      },
    );
  };
}

const MAX_ENTITY_ALIASES = 16;

export function createInactiveVaultCommitAliases(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitAliases {
  const vaultId = envelope.vaultId;
  return async (before, edit, current) => {
    if (!current()) return { status: "unavailable" };
    if (
      edit.expectedVaultId !== undefined &&
      edit.expectedVaultId !== vaultId
    ) {
      return { status: "unavailable" };
    }
    if (deps.isEntityEditing?.(vaultId, before.id))
      return { status: "editing" };

    return await runLockedVaultMutation(
      vaultId,
      deps,
      envelope,
      () => ({ status: "unavailable" as const }),
      async (vaultDir) => {
        if (!current()) return { status: "unavailable" };
        if (deps.isEntityEditing?.(vaultId, before.id)) {
          return { status: "editing" };
        }

        const db = resolveDb(deps);
        const live = await locateAndReadOpfsEntity(
          vaultDir,
          vaultId,
          before.id,
          db,
        );
        if (!live) return { status: "conflict" };
        if (!(await verifyLiveRevision(vaultId, live, edit.revision))) {
          return { status: "conflict" };
        }

        const currentAliases = normalizeEntityAliases(live.aliases);
        const nextAliases = applyAliasMutation(currentAliases, edit);
        if (nextAliases.length > MAX_ENTITY_ALIASES) {
          return { status: "invalid" };
        }
        if (
          currentAliases.length === nextAliases.length &&
          currentAliases.every((a, i) => a === nextAliases[i])
        ) {
          return { status: "saved", id: live.id, aliases: currentAliases };
        }

        const next: LocalEntity = {
          ...live,
          aliases: nextAliases,
        };
        await persistInactiveEntityWrite(vaultDir, vaultId, next, deps);
        return { status: "saved", id: live.id, aliases: nextAliases };
      },
    );
  };
}

async function validateMoveTarget(
  vaultId: string,
  live: LocalEntity,
  newParentId: string | null,
  deps: InactiveVaultAccessDeps,
  envelope: RequestEnvelope,
): Promise<MoveEditResult | null> {
  if (newParentId === null) {
    return isSubdirectoryBacked(live)
      ? { status: "invalid", reason: "subdirectory_root" }
      : null;
  }
  if (sanitizeId(newParentId) !== newParentId) {
    return { status: "invalid", reason: "missing_parent" };
  }
  if (newParentId === sanitizeId(live.id)) {
    return { status: "invalid", reason: "self_parent" };
  }
  const listed = await listInactiveVaultEntities(vaultId, deps, envelope);
  if (!listed.ok) return { status: "unavailable" };
  const allEntries = listed.value;
  if (!allEntries.has(newParentId)) {
    return { status: "invalid", reason: "missing_parent" };
  }
  const parentMap = new Map(
    [...allEntries.entries()].map(([id, e]) => [
      id,
      { parent: e.parent ?? null },
    ]),
  );
  if (wouldCreateCycle(live.id, newParentId, parentMap)) {
    return { status: "invalid", reason: "cycle" };
  }
  return null;
}

export function createInactiveVaultCommitMove(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitMove {
  const vaultId = envelope.vaultId;
  return async (before, edit, current) => {
    if (!current()) return { status: "unavailable" };
    if (
      edit.expectedVaultId !== undefined &&
      edit.expectedVaultId !== vaultId
    ) {
      return { status: "unavailable" };
    }
    if (deps.isEntityEditing?.(vaultId, before.id))
      return { status: "editing" };

    return await runLockedVaultMutation(
      vaultId,
      deps,
      envelope,
      () => ({ status: "unavailable" as const }),
      async (vaultDir) => {
        if (!current()) return { status: "unavailable" };
        if (deps.isEntityEditing?.(vaultId, before.id)) {
          return { status: "editing" };
        }

        const db = resolveDb(deps);
        const live = await locateAndReadOpfsEntity(
          vaultDir,
          vaultId,
          before.id,
          db,
        );
        if (!live) {
          return { status: "invalid", reason: "missing_entity" };
        }
        if (!(await verifyLiveRevision(vaultId, live, edit.revision))) {
          return { status: "conflict", reason: "stale_revision" };
        }

        const validationError = await validateMoveTarget(
          vaultId,
          live,
          edit.newParentId,
          deps,
          envelope,
        );
        if (validationError) return validationError;

        const oldParentId = normalizeParentId(live.parent);
        if (oldParentId === edit.newParentId) {
          return {
            status: "saved",
            id: live.id,
            oldParentId,
            newParentId: edit.newParentId,
          };
        }

        const next: LocalEntity = {
          ...live,
          parent: edit.newParentId ?? undefined,
        };
        await persistInactiveEntityWrite(vaultDir, vaultId, next, deps);
        const result: MoveEditResult = {
          status: "saved",
          id: live.id,
          oldParentId,
          newParentId: edit.newParentId,
        };
        return result;
      },
    );
  };
}

function allocateUniqueEntityId(
  title: string,
  existing: ReadonlyMap<string, LocalEntity>,
): string {
  const base = sanitizeId(title) || "untitled";
  let id = base;
  let counter = 1;
  while (existing.has(id)) {
    id = `${base}-${counter}`;
    counter++;
  }
  return id;
}

function hasDuplicateTitle(
  existing: ReadonlyMap<string, LocalEntity>,
  title: string,
): boolean {
  const targetTitle = normalTitle(title);
  for (const entry of existing.values()) {
    if (normalTitle(entry.title) === targetTitle) return true;
  }
  return false;
}

async function executeCreateEntity(
  vaultDir: FileSystemDirectoryHandle,
  vaultId: string,
  command: Extract<Creation, { name: "create_entity" }>,
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): Promise<Awaited<ReturnType<CreateRecord>>> {
  const listed = await listInactiveVaultEntities(vaultId, deps, envelope);
  if (!listed.ok) return { status: "unavailable" };
  const existing = listed.value;

  if (
    command.parentId &&
    (sanitizeId(command.parentId) !== command.parentId ||
      !existing.has(command.parentId))
  ) {
    return { status: "invalid" };
  }
  if (hasDuplicateTitle(existing, command.title)) {
    return { status: "conflict" };
  }

  const id = allocateUniqueEntityId(command.title, existing);
  const now = (deps.now ?? systemClock.now)();
  const entity: LocalEntity = {
    id,
    title: command.title,
    type: command.type ?? "note",
    labels: normalizeEntityLabels(command.labels),
    aliases: normalizeEntityAliases(command.aliases),
    connections: [],
    content: command.content ?? "",
    lore: command.gmOnlyLore ?? "",
    metadata: {},
    status: "active",
    createdAt: now,
    updatedAt: now,
    modifiedAt: now,
    contentLoaded: true,
    _path: [`${id}.md`],
    ...(command.parentId ? { parent: command.parentId } : {}),
    ...(command.hidden === undefined
      ? {}
      : { visibility: command.hidden ? "hidden" : "visible" }),
  };

  await persistInactiveEntityWrite(vaultDir, vaultId, entity, deps);
  return { status: "saved", id };
}

async function executeCreateLink(
  vaultDir: FileSystemDirectoryHandle,
  vaultId: string,
  command: Exclude<Creation, { name: "create_entity" }>,
  db: EntityDb,
  deps: InactiveVaultAccessDeps,
): Promise<Awaited<ReturnType<CreateRecord>>> {
  const { sourceId, targetId, relation, label, hidden } = command;
  if (sourceId === targetId) return { status: "invalid" };
  if (deps.isEntityEditing?.(vaultId, sourceId)) {
    return { status: "editing" };
  }

  const [source, target] = await Promise.all([
    locateAndReadOpfsEntity(vaultDir, vaultId, sourceId, db),
    locateAndReadOpfsEntity(vaultDir, vaultId, targetId, db),
  ]);
  if (!source || !target) return { status: "invalid" };
  if (hasLink(source.connections, command)) return { status: "conflict" };

  const next: LocalEntity = {
    ...source,
    connections: [
      ...(source.connections ?? []),
      {
        target: targetId,
        type: relation,
        strength: 1,
        ...(label ? { label } : {}),
        ...(hidden !== undefined ? { hidden } : {}),
      },
    ],
  };
  await persistInactiveEntityWrite(vaultDir, vaultId, next, deps);
  return { status: "saved", id: source.id };
}

export function createInactiveVaultCreateRecord(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CreateRecord {
  const vaultId = envelope.vaultId;
  return async (command: Creation, current: () => boolean) => {
    if (!current()) return { status: "unavailable" };
    if (
      command.expectedVaultId !== undefined &&
      command.expectedVaultId !== vaultId
    ) {
      return { status: "unavailable" };
    }

    return await runLockedVaultMutation(
      vaultId,
      deps,
      envelope,
      () => ({ status: "unavailable" as const }),
      async (vaultDir) => {
        if (!current()) return { status: "unavailable" };
        if (command.name === "create_entity") {
          return await executeCreateEntity(
            vaultDir,
            vaultId,
            command,
            envelope,
            deps,
          );
        }
        return await executeCreateLink(
          vaultDir,
          vaultId,
          command,
          resolveDb(deps),
          deps,
        );
      },
    );
  };
}
