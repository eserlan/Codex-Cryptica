import type { IDBPDatabase } from "idb";
import type { Clock, IdGenerator, VaultLockFn } from "@codex/runtime";
import {
  FsaMirrorTarget,
  SyncRegistry,
  WriteThroughMirrorService,
  type FolderBaselineRecord,
  type MirrorConfigStore,
  type MirrorOpfsReader,
  type MirrorPendingEntry,
} from "@codex/sync-engine";
import type { SyncCoordinatorHooks, SyncDirection } from "@codex/vault-engine";
import { VAULTS_DIR, isNotFoundError } from "../../utils/opfs";

export type FolderMirrorState =
  | "saved_in_browser"
  | "pending"
  | "up_to_date"
  | "permission_required"
  | "conflict_or_error";

export function deriveMirrorState(input: {
  supported: boolean;
  hasFolderHandle: boolean;
  autoMirrorEnabled: boolean;
  hasIssues: boolean;
  permission: PermissionState | "missing";
  pendingCount: number;
  isDraining: boolean;
}): FolderMirrorState {
  if (!input.supported || !input.hasFolderHandle || !input.autoMirrorEnabled) {
    return "saved_in_browser";
  }
  if (input.hasIssues) return "conflict_or_error";
  if (input.permission !== "granted") return "permission_required";
  if (input.pendingCount > 0 || input.isDraining) return "pending";
  return "up_to_date";
}

async function queryHandlePermission(
  handle: FileSystemDirectoryHandle | null,
): Promise<{ permission: PermissionState | "missing"; disconnected: boolean }> {
  if (!handle) return { permission: "missing", disconnected: false };
  try {
    return {
      permission: await handle.queryPermission({ mode: "readwrite" }),
      disconnected: false,
    };
  } catch {
    return { permission: "missing", disconnected: true };
  }
}

export function partitionMirrorPendingRows(pendingRows: MirrorPendingEntry[]): {
  pendingCount: number;
  conflicts: MirrorPendingEntry[];
  errors: MirrorPendingEntry[];
} {
  const conflicts: MirrorPendingEntry[] = [];
  const errors: MirrorPendingEntry[] = [];
  let pendingCount = 0;
  for (const row of pendingRows) {
    if (row.status === "pending") pendingCount++;
    else if (row.status === "conflict") conflicts.push(row);
    else if (row.status === "error") errors.push(row);
  }
  return { pendingCount, conflicts, errors };
}

export interface MirrorHydrateSnapshot {
  handle: FileSystemDirectoryHandle | null;
  baseline: FolderBaselineRecord | undefined;
  autoMirror: boolean | undefined;
  vaultRecord: { lastSavedToFolder?: number } | undefined;
  pendingRows: MirrorPendingEntry[];
  permission: PermissionState | "missing";
  disconnected: boolean;
}

export async function fetchMirrorHydrateSnapshot(
  db: IDBPDatabase<any>,
  vaultId: string,
  resolveLocalHandle: (
    vaultId: string,
  ) => Promise<FileSystemDirectoryHandle | null>,
): Promise<MirrorHydrateSnapshot> {
  const pendingPromise = db.objectStoreNames.contains("mirror_pending")
    ? new SyncRegistry(db).getMirrorPendingByVault(vaultId)
    : Promise.resolve([] as MirrorPendingEntry[]);

  const [handle, baseline, autoMirror, vaultRecord, pendingRows] =
    await Promise.all([
      resolveLocalHandle(vaultId),
      db.get("settings", `folderBaseline_${vaultId}`) as Promise<
        FolderBaselineRecord | undefined
      >,
      db.get("settings", `autoMirrorToFolder_${vaultId}`) as Promise<
        boolean | undefined
      >,
      db.get("vaults", vaultId) as Promise<
        { lastSavedToFolder?: number } | undefined
      >,
      pendingPromise,
    ]);

  const { permission, disconnected } = await queryHandlePermission(handle);
  return {
    handle,
    baseline,
    autoMirror,
    vaultRecord,
    pendingRows,
    permission,
    disconnected,
  };
}

function createVaultOpfsReader(
  resolveRoot: () => Promise<FileSystemDirectoryHandle>,
): MirrorOpfsReader {
  return {
    async readFile(vaultId: string, filePath: string) {
      const parts = filePath.split("/").filter((p) => p.length > 0);
      const fileName = parts.pop();
      if (!fileName) return null;

      try {
        const root = await resolveRoot();
        let dir = await root.getDirectoryHandle(VAULTS_DIR, { create: false });
        dir = await dir.getDirectoryHandle(vaultId, { create: false });
        for (const segment of parts) {
          dir = await dir.getDirectoryHandle(segment, { create: false });
        }
        const fileHandle = await dir.getFileHandle(fileName, { create: false });
        const file = await fileHandle.getFile();
        return {
          blob: file,
          size: file.size,
          lastModified: file.lastModified,
        };
      } catch (err) {
        if (isNotFoundError(err)) return null;
        throw err;
      }
    },
  };
}

export function createMirrorServiceInstance(deps: {
  db: IDBPDatabase<any>;
  getDb: () => Promise<IDBPDatabase<any>>;
  resolveOpfsRoot: () => Promise<FileSystemDirectoryHandle>;
  resolveLocalHandle: (
    vaultId: string,
  ) => Promise<FileSystemDirectoryHandle | null>;
  withVaultLock: VaultLockFn;
  clock: Clock;
  idGenerator: IdGenerator;
  debounceMs?: number;
  onMirrorSynced: (vaultId: string, timestamp: number) => Promise<void>;
  onStatusChanged: (vaultId: string) => Promise<void>;
}): { registry: SyncRegistry; service: WriteThroughMirrorService } {
  const registry = new SyncRegistry(deps.db);
  const configStore: MirrorConfigStore = {
    isAutoMirrorEnabled: async (vaultId) => {
      const database = await deps.getDb();
      return (
        (await database.get("settings", `autoMirrorToFolder_${vaultId}`)) ===
        true
      );
    },
    hasVerifiedBaseline: async (vaultId) => {
      const database = await deps.getDb();
      return !!(await database.get("settings", `folderBaseline_${vaultId}`));
    },
  };
  const service = new WriteThroughMirrorService({
    registry,
    opfsReader: createVaultOpfsReader(deps.resolveOpfsRoot),
    targetFs: new FsaMirrorTarget(deps.resolveLocalHandle),
    configStore,
    withVaultLock: deps.withVaultLock,
    clock: deps.clock,
    idGenerator: deps.idGenerator,
    debounceMs: deps.debounceMs,
    onMirrorSynced: deps.onMirrorSynced,
    onStatusChanged: deps.onStatusChanged,
  });
  return { registry, service };
}

interface PreSyncPendingSnapshot {
  version: string;
  status: MirrorPendingEntry["status"];
  conflictReason?: MirrorPendingEntry["conflictReason"];
}

interface SyncResultSets {
  blocked: Set<string>;
  resolved: Set<string>;
  hasTopError: boolean;
}

function buildSyncResultSets(result: {
  error?: string;
  failed?: { path: string; error: string }[];
  conflicts?: string[];
  created: any[];
  updated: any[];
  deleted: any[];
  verified?: any[];
}): SyncResultSets {
  return {
    blocked: new Set([
      ...(result.failed ?? []).map((f) => f.path),
      ...(result.conflicts ?? []),
    ]),
    resolved: new Set([
      ...result.created.map(String),
      ...result.updated.map(String),
      ...result.deleted.map(String),
      ...(result.verified ?? []).map(String),
    ]),
    hasTopError: Boolean(result.error),
  };
}

const ASYMMETRIC_CONFLICT_REASONS: Partial<
  Record<SyncDirection, ReadonlySet<MirrorPendingEntry["conflictReason"]>>
> = {
  pull: new Set(["external_delete"]),
  push: new Set(["external_edit", "external_create"]),
};

function isAsymmetricDeleteConflict(
  direction: SyncDirection,
  snap: PreSyncPendingSnapshot,
  hasTopError: boolean,
): boolean {
  if (hasTopError || snap.status !== "conflict") return false;
  const reasons = ASYMMETRIC_CONFLICT_REASONS[direction];
  return reasons ? reasons.has(snap.conflictReason) : false;
}

async function clearConflictRegistryEntry(
  registry: SyncRegistry,
  vaultId: string,
  filePath: string,
  version: string,
): Promise<void> {
  const deleted = await registry.deleteMirrorPendingIfVersion(
    vaultId,
    filePath,
    version,
  );
  if (!deleted) return;
  const regEntry = await registry.getEntry(vaultId, filePath);
  if (regEntry?.status === "CONFLICT") {
    await registry.deleteEntry(vaultId, filePath);
  }
}

async function reconcilePendingSnapshot(
  registry: SyncRegistry,
  vaultId: string,
  direction: SyncDirection,
  sets: SyncResultSets,
  filePath: string,
  snap: PreSyncPendingSnapshot,
): Promise<void> {
  if (sets.blocked.has(filePath)) return;

  if (sets.resolved.has(filePath)) {
    await registry.deleteMirrorPendingIfVersion(
      vaultId,
      filePath,
      snap.version,
    );
    return;
  }

  if (!isAsymmetricDeleteConflict(direction, snap, sets.hasTopError)) return;

  await clearConflictRegistryEntry(registry, vaultId, filePath, snap.version);
}

async function clearResolvedMirrorPending(
  db: IDBPDatabase<any>,
  registry: SyncRegistry,
  vaultId: string,
  direction: SyncDirection,
  result: {
    error?: string;
    failed?: { path: string; error: string }[];
    conflicts?: string[];
    created: any[];
    updated: any[];
    deleted: any[];
    verified?: any[];
  },
  beforeSnapshot: unknown,
): Promise<void> {
  if (!(beforeSnapshot instanceof Map)) return;
  if (!db.objectStoreNames.contains("mirror_pending")) return;

  const sets = buildSyncResultSets(result);
  for (const [filePath, snap] of beforeSnapshot.entries() as Iterable<
    [string, PreSyncPendingSnapshot]
  >) {
    await reconcilePendingSnapshot(
      registry,
      vaultId,
      direction,
      sets,
      filePath,
      snap,
    );
  }
}

export function createFolderMirrorSyncHooks(deps: {
  getDb: () => Promise<IDBPDatabase<any>>;
  clock: Clock;
  onSyncCompleted: (vaultId: string) => Promise<void>;
}): SyncCoordinatorHooks {
  return {
    onBeforeSync: async (vaultId: string) => {
      const db = await deps.getDb();
      if (!db.objectStoreNames.contains("mirror_pending")) {
        return new Map<string, PreSyncPendingSnapshot>();
      }
      const rows = await new SyncRegistry(db).getMirrorPendingByVault(vaultId);
      return new Map(
        rows.map((r) => [
          r.filePath,
          {
            version: r.version,
            status: r.status,
            conflictReason: r.conflictReason,
          },
        ]),
      );
    },
    onAfterSync: async (
      vaultId: string,
      direction: SyncDirection,
      result,
      beforeSnapshot,
    ) => {
      const db = await deps.getDb();
      const registry = new SyncRegistry(db);

      if (!result.error && (result.failed?.length ?? 0) === 0) {
        const baseline: FolderBaselineRecord = {
          verifiedAt: deps.clock.now(),
          direction,
        };
        await db.put("settings", baseline, `folderBaseline_${vaultId}`);
      }

      await clearResolvedMirrorPending(
        db,
        registry,
        vaultId,
        direction,
        result,
        beforeSnapshot,
      );
      await deps.onSyncCompleted(vaultId);
    },
  };
}
