import type {
  InactiveVaultErrorCode,
  InactiveVaultResult,
} from "./chat-bridge-vault-access";
import type { IDBPDatabase } from "idb";
import { VaultGraphAnalysisLimitError, type RequestEnvelope } from "schema";
import { type StoredChange } from "chat-bridge-engine";
import { isReservedVaultPath, RESERVED_VAULT_DIRS } from "@codex/vault-engine";
import { CHAT_BRIDGE_CHANGES_PREFIX } from "#lib/config/chat-bridge.js";
import { entityDb, type EntityDb } from "#lib/utils/entity-db.js";
import { getDB } from "#lib/utils/idb.js";
import {
  getDirHandle,
  isNotFoundError,
  VAULTS_DIR,
  type FileEntry,
} from "#lib/utils/opfs.js";
import { type InactiveVaultAccessDeps } from "./chat-bridge-vault-types";

const CONFIG_PATH = [".codex", "config.json"];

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

export async function* iterateOpfsFiles(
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

export async function getOpfsFileHandle(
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

export async function readPendingChanges(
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

export function resolveDb(deps: InactiveVaultAccessDeps): EntityDb {
  return deps.db ?? entityDb;
}

export async function resolveCodexDb(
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

export async function verifyReadAccess(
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

/** Walks only entity files, sharing directory pruning and scan limits across reads and lists. */
export async function* iterateBoundedEntityFiles(
  vaultDir: FileSystemDirectoryHandle,
  maxExamined?: number,
): AsyncGenerator<FileEntry> {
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
    yield entry;
  }
}
