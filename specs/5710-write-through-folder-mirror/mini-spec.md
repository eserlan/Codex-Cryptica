# Opt-In Write-Through Folder Mirroring (#5710) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Codex Cryptica stores the user's working vault in the browser's Origin Private File System (OPFS) and supports linking an ordinary local folder via the File System Access (FSA) API for external backups and editing (e.g. Obsidian or VS Code). Today, keeping that linked folder current requires remembering to click **Save to Folder** repeatedly, while previous attempts at automatic bidirectional sync introduced unacceptable merge and watcher complexity. Users need an **opt-in, per-vault, one-way write-through mirror** (`OPFS -> linked FSA folder`) that safely writes committed Codex changes to disk without full-vault scans, file watchers, or ever overwriting unexpected external changes.

### Scope & Boundaries

- **In Scope**:
  - Opt-in, per-vault `autoMirrorToFolder` setting (default `false`) gated by a linked local folder handle and a verified `SyncRegistry` baseline established via explicit **Save to Folder** or **Load from Folder** reconciliation.
  - Persistent path-level pending queue (`mirror_pending`) in IndexedDB (`DB_VERSION` 27 -> 28) keyed by `[vaultId, filePath]` with a `by-vault` index, burst debouncing, and version-stamped clearing.
  - Path-level OPFS mutation hook (`onOpfsMutation` / `emitOpfsMutation`) in `apps/web/src/lib/utils/opfs.ts` (backed by `@codex/events`) plus patching all 5 direct-OPFS bypasses, while leaving `OpfsBackend.ts` unhooked so inbound manual pulls never echo back.
  - Non-blocking OPFS saves: OPFS mutations never block on or fail if IndexedDB enqueueing or FSA mirroring fails.
  - `WriteThroughMirrorService` in `@codex/sync-engine` reusing `SyncRegistry`, `hashBlob`, and single-path FSA verification before every write or delete (no unattended last-modified-wins).
  - Replacing the unchecked direct FSA delete in `apps/web/src/lib/stores/vault/entity-local-deletion.ts` (and its callers in `apps/web/src/lib/stores/vault/entity-deletion-mutations.ts`) with baseline-verified deletion via write-through.
  - Per-vault Web Lock (`codex-folder-mirror:<vaultId>`, with in-process promise-queue fallback when `navigator.locks` is unavailable) shared across background drains, `SyncCoordinator.push`/`pull`/`cleanupConflictFiles`, and folder relinking/unlinking.
  - Lightweight 5-state UI (`saved_in_browser`, `pending`, `up_to_date`, `permission_required`, `conflict_or_error` with one-click jump to manual Load/Save) and a Settings panel in **Settings -> Vault** (`LocalFolderMirrorSettings.svelte`) adhering to `docs/STYLE_GUIDE.md`.
  - Documentation updates in `docs/SYNC_ARCHITECTURE.md` (including the TOCTOU residual risk) and `apps/web/src/lib/content/help/offline-sync.md` (Constitution VII).
- **Out of Scope**:
  - Replacing OPFS as the canonical working store or changing any vault file format.
  - Automatic bidirectional sync, inbound file watchers, periodic full-folder scans, or automatic conflict merging.
  - Prompting for filesystem permissions (`requestPermission`) from background timers, startup, or visibility handlers.
  - Unattended last-modified-wins overwrites.
  - Polyfilling live folder access on unsupported browsers (Firefox, Safari, or Brave without the FSA flag).

### Acceptance Criteria

- [ ] `autoMirrorToFolder` defaults to `false` per vault and cannot be enabled unless the vault has both a linked folder handle (`folderHandle_<vaultId>`) and a verified baseline (`folderBaseline_<vaultId>`) from explicit reconciliation.
- [ ] When enabled and `queryPermission({ mode: "readwrite" }) === "granted"`, committed OPFS mutations (`writeOpfsFile`, `deleteOpfsEntry`, and the 5 audited direct-OPFS callers) enqueue coalesced `[vaultId, filePath]` jobs and mirror incrementally without full-folder scans.
- [ ] OPFS mutations stay durable and fast when mirroring is off, unsupported, unauthorized, failing, or throwing IDB errors.
- [ ] Inbound manual **Load from Folder** (`OpfsBackend`) does not emit OPFS mutation events and does not echo writes back to the folder.
- [ ] Before overwriting or deleting any target file on disk, `WriteThroughMirrorService` verifies the on-disk target matches `SyncRegistry` (`(size, mtime ±1000ms)` fast path with SHA-256 fallback against `lastSyncedOpfsHash`); external edits, unexpected existing files, and external removals suspend the affected path as `conflict` without overwriting or resurrecting.
- [ ] Protected paths (`images/` and `.cache/`) are never deleted by write-through mirroring; `.conflict-` files and `snapshots/` are never mirrored.
- [ ] Unchecked `removeLocalEntityFile` bypasses in `entity-deletion-mutations.ts` are removed so entity deletions obey baseline verification and opt-in rules.
- [ ] Pending work survives crashes/reloads in `mirror_pending`, drains conservatively on resume once access is granted, and recovers safely if a crash happened between disk write and registry update.
- [ ] `WriteThroughMirrorService`, `SyncCoordinator.push`/`pull`/`cleanupConflictFiles`, and relink/unlink operations serialize per vault via `codex-folder-mirror:<vaultId>`, isolating vaults and tabs.
- [ ] UI distinguishes all 5 states (`saved_in_browser`, `pending`, `up_to_date`, `permission_required`, `conflict_or_error`), offers one-click recovery to **Grant access** or manual **Load from Folder / Save to Folder**, and documents residual TOCTOU risk in plain English without internal jargon ("OPFS").

---

## 2. Technical Plan (How & Where)

### 2.1 Data Model & IndexedDB Migration

#### A. IndexedDB Schema Bump (`DB_VERSION`: `27` -> `28`)

1. **`packages/sync-engine/src/types.ts`**:
   Add mirror queue types and extend `SyncDB`:

   ```ts
   export type MirrorPendingOp = "put" | "delete";
   export type MirrorPendingStatus = "pending" | "conflict" | "error";
   export type MirrorConflictReason =
     | "external_edit"
     | "external_delete"
     | "external_create";

   export interface MirrorPendingEntry {
     vaultId: string;
     filePath: string;
     op: MirrorPendingOp;
     status: MirrorPendingStatus;
     /** Unique token per enqueue; prevents clearing an entry overwritten mid-flight. */
     version: string;
     enqueuedAt: number;
     updatedAt: number;
     attempts: number;
     conflictReason?: MirrorConflictReason;
     lastError?: string;
   }

   export interface FolderBaselineRecord {
     verifiedAt: number;
     direction: SyncDirection;
   }
   ```

   Extend `SyncDB`:

   ```ts
   mirror_pending: {
     key: [string, string]; // [vaultId, filePath]
     value: MirrorPendingEntry;
     indexes: {
       "by-vault": string;
     };
   };
   ```

2. **`apps/web/src/lib/utils/idb.ts`**:
   - Import `type MirrorPendingEntry` from `@codex/sync-engine`.
   - Add `mirror_pending` to `CodexDB` with `key: [string, string]`, `value: MirrorPendingEntry`, `indexes: { "by-vault": string }`.
   - Bump `export const DB_VERSION = 28;` (with comment: `// Bumped to 28 to add mirror_pending store (#5710).`).
   - Inside `upgrade(db, ...)`:

     ```ts
     if (!db.objectStoreNames.contains("mirror_pending")) {
       const store = db.createObjectStore("mirror_pending", {
         keyPath: ["vaultId", "filePath"],
       });
       store.createIndex("by-vault", "vaultId");
     }
     ```

3. **`packages/sync-engine/src/SyncRegistry.ts`**:
   Add `mirror_pending` CRUD methods alongside `opfs_file_state`:
   - `getMirrorPending(vaultId: string, filePath: string): Promise<MirrorPendingEntry | undefined>`
   - `putMirrorPending(entry: MirrorPendingEntry): Promise<void>`
   - `deleteMirrorPending(vaultId: string, filePath: string): Promise<void>`
   - `deleteMirrorPendingIfVersion(vaultId: string, filePath: string, expectedVersion: string): Promise<boolean>`: opens a single `"readwrite"` transaction on `"mirror_pending"`, reads `[vaultId, filePath]`, deletes and returns `true` **only** if `current?.version === expectedVersion`; otherwise returns `false`.
   - `getMirrorPendingByVault(vaultId: string): Promise<MirrorPendingEntry[]>` (via `"by-vault"` index).
   - `clearMirrorPendingByVault(vaultId: string): Promise<void>` (single `"readwrite"` transaction deleting all entries for `vaultId`).

#### B. Per-Vault Settings & Verified Baseline Gate

Stored in the existing `CodexDB` `"settings"` object store (matching `folderHandle_${vaultId}`, `theme_${vaultId}`, `calendar_${vaultId}`):

- **`autoMirrorToFolder_${vaultId}`**: `boolean` (default `false` when absent).
- **`folderBaseline_${vaultId}`**: `FolderBaselineRecord | undefined` (`{ verifiedAt: number; direction: "push" | "pull" }`).

**Verified Baseline Rule**:

- `canEnableAutoMirror(vaultId)` is `true` iff:
  1. `isFileSystemAccessSupported()` is `true` (browser supports `showDirectoryPicker`).
  2. `db.get("settings", "folderHandle_${vaultId}")` exists.
  3. `db.get("settings", "folderBaseline_${vaultId}")` exists (written **only** when an explicit `SyncCoordinator.syncWithLocalFolder` completes with `result.error === undefined` and `(result.failed?.length ?? 0) === 0`, including `importFromFolder` / `setupSync` which invoke `loadFiles` -> `pullBeforeLoad` -> `syncWithLocalFolder`).
- **Enabling**: `setAutoMirrorToFolder(vaultId, true)` verifies `hasFolderHandle && hasVerifiedBaseline`, throwing/returning `false` if either prerequisite is missing. Also runs `queryPermission({ mode: "readwrite" })` (and if called from user UI toggle click, may call `requestPermission({ mode: "readwrite" })` inside the user gesture).
- **Disabling**: `setAutoMirrorToFolder(vaultId, false)` stores `false`, cancels any pending debounce timer for `vaultId`, and clears `"pending"` rows in `mirror_pending` for `vaultId` (`clearMirrorPendingByVault(vaultId)` or keeps/clears conflicts — clearing all `mirror_pending` for `vaultId` ensures turning mirroring off leaves no stale background writes queued!).

---

### 2.2 Complete Baseline & Conflict Decision Matrix

All unattended single-path decisions live in `WriteThroughMirrorService` (`packages/sync-engine/src/WriteThroughMirrorService.ts`).

#### Path Filtering (`isMirrorExcludedPath(filePath: string): boolean`)

Before enqueueing or processing:

- Normalize slashes and trim leading `./` or `/`. Reject empty, `.`, or `..` segments.
- **Always excluded (never enqueued/mirrored)**:
  - `filePath.includes(".conflict-")` (matches `SyncCoordinator` line 395).
  - `filePath.startsWith("snapshots/")` (migration rollback snapshots).
- **Note on `.cache/`**:
  - `.cache/` writes (`external_images`, `local_thumbnails`) happen lazily on read; `isMirrorExcludedPath` may also exclude `.cache/` on `put` OR mirror it if present. **Decision**: Exclude `.cache/` from unattended write-through (`filePath.startsWith(".cache/")`) for `delete` unconditionally (`protected_path`, matching `DiffAlgorithm.ts` line 219), and ALSO skip `.cache/` on `put` in `isMirrorExcludedPath` so viewing external images/thumbnails in the Graph never triggers background disk I/O bursts! Explicit **Save to Folder** continues to handle `.cache/` per `DiffAlgorithm.ts`. (Keep the explicit `protected_path` delete check inside `WriteThroughMirrorService` for both `images/` and `.cache/` so `WriteThroughMirrorService.processEntry` itself enforces protected-path rules even when called directly in unit tests!)

#### Baseline Matching Helper (`verifyDiskMatchesBaseline`)

Given `baseline: SyncEntry | undefined` and `fsMeta: MirrorTargetStat` (`{ exists: true, file, size, lastModified }` | `{ exists: false }`):

1. If `baseline && baseline.status !== "SYNCED"`: return `{ matched: false, reason: "prior_conflict" }` (never auto-overwrite an unresolved conflict).
2. If `baseline && fsMeta.exists`:
   - **Size mismatch** (`baseline.lastSyncedFsSize === undefined || fsMeta.size !== baseline.lastSyncedFsSize`): return `{ matched: false, reason: "size_mismatch" }`.
   - **Fast path** (`baseline.lastSyncedFsModified !== undefined && Math.abs(fsMeta.lastModified - baseline.lastSyncedFsModified) <= 1000`): return `{ matched: true, via: "metadata" }` (matches `DiffAlgorithm.ts` line 61).
   - **SHA-256 fallback** (size matches, mtime differs by `> 1000ms`):
     - If `!baseline.lastSyncedOpfsHash`: return `{ matched: false, reason: "missing_baseline_hash" }`.
     - Compute `const fsHash = await hashBlob(fsMeta.file)`.
     - If `fsHash === baseline.lastSyncedOpfsHash`: return `{ matched: true, via: "sha256", fsHash }` (mtime jitter only — safe to proceed).
     - Else: return `{ matched: false, reason: "hash_mismatch", fsHash }`.

#### Decision Table (Every `put` and `delete` Case)

| #   | `op`     | Path / OPFS State                             | `SyncRegistry` Baseline         | FSA Disk State (`statFile`)                                                                                                                                           | Action & Persistence Outcome                                                                                                                                                                                                                                                                                                    |
| :-- | :------- | :-------------------------------------------- | :------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `put`    | OPFS file exists (`opfsBlob`, `opfsHash`)     | Exists (`SYNCED`)               | Exists, matches baseline (metadata fast path OR SHA-256 fallback)                                                                                                     | Write `opfsBlob` to FSA (`writeFile`). Update `SyncRegistry` (`SYNCED`, new FS `size`/`lastModified`, `opfsHash`). Clear `mirror_pending` if `version` matches.                                                                                                                                                                 |
| 2   | `put`    | OPFS file exists (`opfsBlob`, `opfsHash`)     | Exists (`SYNCED`)               | Exists, mismatches baseline, **AND** `fsSize === opfsBlob.size && hashBlob(fsFile) === opfsHash` (crash-recovery: disk write succeeded before `SyncRegistry` updated) | Skip FSA write (bytes already identical). Update `SyncRegistry` (`SYNCED`, current FS `size`/`lastModified`, `opfsHash`). Clear `mirror_pending` if `version` matches.                                                                                                                                                          |
| 3   | `put`    | OPFS file exists (`opfsBlob`, `opfsHash`)     | Exists (or `CONFLICT`)          | Exists, mismatches baseline **and** differs from `opfsHash`                                                                                                           | **Do NOT overwrite.** Mark `mirror_pending` row `status: "conflict"`, `conflictReason: "external_edit"`. Mark `SyncRegistry` `status: "CONFLICT"` (preserve `lastSynced*` baseline fields).                                                                                                                                     |
| 4   | `put`    | OPFS file exists (`opfsBlob`, `opfsHash`)     | Exists                          | Missing (`!fsMeta.exists`) — external removal                                                                                                                         | **Do NOT resurrect.** Mark `mirror_pending` row `status: "conflict"`, `conflictReason: "external_delete"`. Mark `SyncRegistry` `status: "CONFLICT"`.                                                                                                                                                                            |
| 5   | `put`    | OPFS file exists (`opfsBlob`, `opfsHash`)     | Absent (`undefined`)            | Missing (`!fsMeta.exists`) — create new                                                                                                                               | Write `opfsBlob` to FSA (`writeFile`, creating parent dirs). Insert `SyncRegistry` (`SYNCED`). Clear `mirror_pending` if `version` matches.                                                                                                                                                                                     |
| 6   | `put`    | OPFS file exists (`opfsBlob`, `opfsHash`)     | Absent (`undefined`)            | Exists (`fsMeta.exists`) — external file already exists                                                                                                               | Check byte equality (`fsSize === opfsSize && hashBlob(fsFile) === opfsHash`). If equal -> record `SyncRegistry` (`SYNCED`) and clear `mirror_pending` without writing. If different -> **Do NOT overwrite.** Mark `mirror_pending` row `status: "conflict"`, `conflictReason: "external_create"` (leave `SyncRegistry` absent). |
| 7   | `put`    | OPFS file missing (`readFile` returns `null`) | Any                             | Any                                                                                                                                                                   | Stale `put` before deletion; do NOT touch disk. Clear `mirror_pending` if `version` matches.                                                                                                                                                                                                                                    |
| 8   | `delete` | Path starts with `images/` or `.cache/`       | Any                             | Any                                                                                                                                                                   | **Protected path guardrail.** Never delete from FSA. Leave `SyncRegistry` untouched. Clear `mirror_pending` if `version` matches.                                                                                                                                                                                               |
| 9   | `delete` | Any non-protected path                        | Exists (`SYNCED`)               | Exists, matches baseline (metadata fast path OR SHA-256 fallback)                                                                                                     | Delete file from FSA (non-recursive `removeEntry`). Delete `SyncRegistry` entry. Clear `mirror_pending` if `version` matches.                                                                                                                                                                                                   |
| 10  | `delete` | Any non-protected path                        | Exists (`SYNCED` or `CONFLICT`) | Exists, mismatches baseline                                                                                                                                           | **Do NOT delete.** Mark `mirror_pending` row `status: "conflict"`, `conflictReason: "external_edit"`. Mark `SyncRegistry` `status: "CONFLICT"`.                                                                                                                                                                                 |
| 11  | `delete` | Any non-protected path                        | Absent (`undefined`)            | Exists (`fsMeta.exists`) — untracked external file                                                                                                                    | **Do NOT delete.** Mark `mirror_pending` row `status: "conflict"`, `conflictReason: "external_create"` (leave `SyncRegistry` absent).                                                                                                                                                                                           |
| 12  | `delete` | Any non-protected path                        | Exists or Absent                | Missing (`!fsMeta.exists`) — already missing / post-delete crash recovery                                                                                             | No disk action. Delete `SyncRegistry` entry if present. Clear `mirror_pending` if `version` matches.                                                                                                                                                                                                                            |

> **Important FSA Permission Check Rule (`statFile` / `writeFile` / `deleteFile`)**:
> Unlike `FileSystemBackend.resolveFileHandle()` (which catches permission revocation and rethrows `NotFoundError` — making a revoked handle look like a missing file!), `FsaMirrorTarget` **must** check `await localHandle.queryPermission({ mode: "readwrite" })` explicitly and throw `MirrorPermissionError` (never `NotFoundError`) whenever permission is `"prompt"` or `"denied"`, and rethrow `NotFoundError` **only** for actual missing child entries.

#### Replacing Unchecked `removeLocalEntityFile`

- Verified callers of `removeLocalEntityFile` (grep across `apps/web/src` and `packages/`): **only** `apps/web/src/lib/stores/vault/entity-deletion-mutations.ts` (`deleteFromVault` line 75 and `publishBulkDeletion` line 289).
- In `vaultEntities.deleteEntity` / `deleteEntityFiles` (`apps/web/src/lib/stores/vault/entities.ts`), `deleteOpfsEntry(vaultDir, path, vaultDir.name)` already runs for the `.md` file (plus `entity.image` and `entity.thumbnail` under `images/`).
- **Changes**:
  1. Remove `removeLocalEntityFile` calls from `entity-deletion-mutations.ts` (`deleteFromVault` and `publishBulkDeletion`, plus unused `localHandle` capture in `deleteFromVault` and `captureBulkDeleteVault` / `publishBulkDeletion`).
  2. Replace `apps/web/src/lib/stores/vault/entity-local-deletion.ts` implementation (or remove it and `entity-local-deletion.test.ts` if unused; wait — keeping no dead exports avoids Fallow `unused-export` findings! Delete `entity-local-deletion.ts` and `entity-local-deletion.test.ts` cleanly, and update `apps/web/src/lib/stores/vault/entity-deletion-mutations.test.ts` to assert `deleteEntity` does **not** directly call `localHandle.removeEntry` without baseline verification).

#### TOCTOU Residual Risk (Documented in `docs/SYNC_ARCHITECTURE.md` & UI)

- Browser File System Access API lacks atomic compare-and-swap (`If-Match` / generation preconditions) and OS-level advisory file locks (`flock`) against external applications (e.g. Obsidian, VS Code, or desktop sync clients).
- Chromium writes via `.crswap` temporary files and renames on `writable.close()`, preventing torn/partial files, **but** a ~5–30ms Time-Of-Check-to-Time-Of-Use (TOCTOU) window exists between `statFile()` (`getFile()`) and `writable.close()` / `removeEntry()`. An external save landing inside that millisecond window cannot be detected by the browser API and will be overwritten.
- Both `docs/SYNC_ARCHITECTURE.md`, `apps/web/src/lib/content/help/offline-sync.md`, and `LocalFolderMirrorSettings.svelte` copy must state this residual risk clearly and recommend pausing automatic mirroring or using manual Load/Save while actively editing the same files in external tools.

---

### 2.3 Complete OPFS Mutation-Path Hook Design

#### A. Event Channel (`packages/events/src/opfs-mutation.ts` + `apps/web/src/lib/utils/opfs.ts`)

Because `packages/vault-engine` and `packages/importer` cannot import from `apps/web`, host the lightweight listener set in `@codex/events` (separate from `AppEventBus` so `vaultEventBus.reset()` never drops it!) and re-export from `apps/web/src/lib/utils/opfs.ts`:

- **`packages/events/src/opfs-mutation.ts`** (re-exported by `packages/events/src/index.ts` and `apps/web/src/lib/utils/opfs.ts`):

  ```ts
  export interface OpfsMutationEvent {
    type: "put" | "delete";
    vaultId: string;
    filePath: string;
  }

  export type OpfsMutationListener = (event: OpfsMutationEvent) => void;

  export function onOpfsMutation(listener: OpfsMutationListener): () => void;
  export function emitOpfsMutation(event: OpfsMutationEvent): void;
  ```

  - `emitOpfsMutation` wraps each listener call in `try { listener(event); } catch (err) { console.warn("[OPFS] Mutation listener failed", err); }` and never rejects or blocks the caller.

- **`apps/web/src/lib/utils/opfs.ts`**:
  - Re-export `onOpfsMutation`, `emitOpfsMutation`, and `type OpfsMutationEvent` from `@codex/events`.
  - Add path normalizer `toVaultRelativePath(vaultId: string, path: string[]): string`:
    - If `path[0] === VAULTS_DIR && path[1] === vaultId`, strip those two segments (`path.slice(2).join("/")`) so callers like `apps/web/src/lib/utils/vault-archive.ts` (`[VAULTS_DIR, vaultId, ...rest]`) emit vault-relative paths (e.g. `"hero.md"`), matching `OpfsBackend` and `SyncRegistry` without breaking `vault-archive.test.ts`!
    - Otherwise return `path.join("/")`.
  - In `writeOpfsFile`: after `await writable.close();` (and `persistOpfsState` best-effort block), if `normalizedVaultId` and `relativePath` are non-empty, call `emitOpfsMutation({ type: "put", vaultId: normalizedVaultId, filePath: relativePath })`.
  - In `deleteOpfsEntry`: after `await dirHandle.removeEntry(entryName, { recursive: true });` succeeds (not on `NotFoundError` early return), if `normalizedVaultId` and `relativePath` are non-empty, call `emitOpfsMutation({ type: "delete", vaultId: normalizedVaultId, filePath: relativePath })`.

#### B. Exact Edits for All 5 OPFS Mutation Bypasses

1. **`apps/web/src/lib/services/adventure/adventure-package-storage.ts`**:
   - Import `emitOpfsMutation` from `#lib/utils/opfs.js`.
   - In `createIO(vaultId).write(path, content)` (after `await writable.close()` in `try/finally` completes without throwing): call `emitOpfsMutation({ type: "put", vaultId, filePath: path })`.
   - In `createIO(vaultId).remove(path)` (right after `await dir.removeEntry(fileName)` succeeds): call `emitOpfsMutation({ type: "delete", vaultId, filePath: path })`.
2. **`apps/web/src/lib/services/adventure/adventure-session-repository.ts`**:
   - Import `emitOpfsMutation` from `#lib/utils/opfs.js`.
   - In `save(...)` (right after `await writable.close()` succeeds inside the `try` block, before `await this.notifyChange(session.vaultId)`): call `emitOpfsMutation({ type: "put", vaultId: session.vaultId, filePath: `.codex/adventures/${session.id}.json` })`.
   - In `removeSessionFile(vaultId, sessionId)` (right after `await directory.removeEntry(`${sessionId}.json`)` succeeds): call `emitOpfsMutation({ type: "delete", vaultId, filePath: `.codex/adventures/${sessionId}.json` })`.
3. **`apps/web/src/lib/stores/vault/transcripts.ts`**:
   - Import `emitOpfsMutation` from `../../utils/opfs`.
   - Keep `getDirectoryHandle` / `removeEntry` call sequence intact so existing mocks in `transcripts.test.ts` continue to pass.
   - In `deleteTranscript(guestId, characterId)` right after `await transcriptsDir.removeEntry(`${guestId}_${characterId}.json`)`: emit `emitOpfsMutation({ type: "delete", vaultId: this.vault.activeVaultId ?? vaultHandle.name, filePath: `.codex/transcripts/${guestId}_${characterId}.json` })` (guarded so `vaultId` is non-empty).
   - (`saveTranscript` already routes via `saveTranscriptToDisk` -> `writeOpfsFile`.)
4. **`packages/importer/src/persistence.ts`** (+ `packages/importer/package.json`):
   - Add `"@codex/events": "workspace:*"` to `packages/importer/package.json` dependencies.
   - Extend `saveAssetToOpfs` parameter shape backward-compatibly:
     ```ts
     export async function saveAssetToOpfs(asset: {
       id: string;
       blob: Blob;
       originalName: string;
       vaultId?: string;
       vaultDir?: FileSystemDirectoryHandle;
       onOpfsMutation?: (event: OpfsMutationEvent) => void;
     }): Promise<string>;
     ```
   - Write to `asset.vaultDir ?? (await navigator.storage.getDirectory())`. After `await writable.close()`, if `asset.vaultId` is non-empty, call `(asset.onOpfsMutation ?? emitOpfsMutation)({ type: "put", vaultId: asset.vaultId, filePath: asset.originalName })`.
5. **`packages/vault-engine/src/migrations/runner.ts`** (+ `apps/web/src/lib/stores/vault/migration.ts`):
   - `runMigration` already sits in `@codex/vault-engine` (which depends on `@codex/events`).
   - Add optional trailing parameter `options?: { vaultId?: string; onOpfsMutation?: (event: OpfsMutationEvent) => void }` to `runMigration`.
   - `createMigrationSnapshot` writes exclusively to `snapshots/<snapshotName>/...`, which is **always excluded** from folder mirroring; document this explicitly in `runner.ts`. If `options?.vaultId` is passed for any vault-scoped migration step writing directly, expose `options.onOpfsMutation ?? emitOpfsMutation` for caller hooks.
   - In `apps/web/src/lib/stores/vault/migration.ts`, pass `"default"` as `vaultId` to `writeOpfsFile` in `migrateStructure` (lines 52 & 67: `writeOpfsFile(["images", ...img.path], blob, defaultVaultDir, "default")`).

#### C. Echo-Loop Prevention

- `packages/sync-engine/src/OpfsBackend.ts` (`upload` and `delete`) writes directly to `this.handle` and **must NOT** call `emitOpfsMutation` or `opfs.ts`. Inbound **Load from Folder** therefore never triggers outbound write-through mirroring.

---

### 2.4 Concurrency, Lifecycle & Multi-Tab Safety

#### A. Shared Per-Vault Lock (`packages/runtime/src/index.ts`)

Add a shared cross-tab / fallback lock utility to `@codex/runtime`:

```ts
export const VAULT_MIRROR_LOCK_PREFIX = "codex-folder-mirror:";

export type VaultLockFn = <T>(
  vaultId: string,
  operation: () => Promise<T>,
) => Promise<T>;

export function vaultMirrorLockName(vaultId: string): string {
  return `${VAULT_MIRROR_LOCK_PREFIX}${vaultId}`;
}

export async function withVaultMirrorLock<T>(
  vaultId: string,
  operation: () => Promise<T>,
): Promise<T>;
```

- When `typeof navigator !== "undefined" && typeof navigator.locks?.request === "function"`, delegates to `navigator.locks.request(vaultMirrorLockName(vaultId), () => operation())` (cross-tab mutual exclusion!).
- Otherwise (Vitest/Node/Bun tests or environments without Web Locks), serializes via a per-vault in-process Promise tail `Map<string, Promise<void>>` so concurrent operations in the same runtime still cannot interleave.

#### B. Serialization & Coordination Across Operations

1. **Enqueue (`WriteThroughMirrorService.enqueueMutation`)**:
   - **Never** acquires `withVaultMirrorLock` (so OPFS writes never wait on disk I/O or a running manual sync!).
   - Checks `isMirrorExcludedPath(event.filePath)`.
   - Chains onto a per-`vaultId` in-memory `enqueueChains` Promise tail so rapid `put` -> `delete` on the same path always lands in IDB in emission order.
   - Inside the serialized enqueue step:
     - Checks `await configStore.isAutoMirrorEnabled(vaultId)` -> if `false`, returns immediately without writing to `mirror_pending`.
     - Upserts `[vaultId, filePath]` in `mirror_pending` with `status: "pending"`, a new `version: idGenerator.uuid()`, `enqueuedAt` (preserving earliest if existing row was pending), `updatedAt: clock.now()`, `attempts: 0`, clearing `conflictReason` and `lastError`.
     - Arms the per-vault debounce timer (`DEFAULT_MIRROR_DEBOUNCE_MS = 800`, coalescing bursts per vault).
     - All errors inside enqueue are caught and logged as warnings (`console.warn`) — never thrown to callers.

2. **Drain (`WriteThroughMirrorService.drainVault(vaultId, { signal, includeErrors })`)**:
   - Clears any armed debounce timer for `vaultId` **immediately on entry** before acquiring the lock (never at exit — that way any edit landing _while_ a drain is in flight arms a fresh debounce timer cleanly).
   - Acquires `withVaultMirrorLock(vaultId, async () => { ... })`.
   - Re-reads `autoMirrorToFolder` and `hasVerifiedBaseline` from IDB inside the lock (stale UI state cannot write after disable/relink in another tab).
   - Queries pending rows: `const allRows = await registry.getMirrorPendingByVault(vaultId)`.
   - Filters `rowsToProcess`: always includes `r.status === "pending"`; includes `r.status === "error"` only when `includeErrors !== false` (explicit retry / resume) OR `(r.attempts ?? 0) < MAX_AUTO_ERROR_ATTEMPTS` (`3`), preventing infinite background retry loops while capping transient disk lock recovery. Never auto-retries `"conflict"` rows until reconciled or re-edited in Codex.
   - If `rowsToProcess.length === 0`, returns summary `{ status: derivedStatus, processed: 0, ... }`.
   - Checks `const perm = await targetFs.checkPermission(vaultId)`:
     - If `perm === "prompt"` or `"denied"`: **do not** call `requestPermission`; leave all `mirror_pending` rows intact and return `{ status: "permission_required", ... }`.
     - If `perm === "missing"`: handle disconnected/removed handle safely without deleting `mirror_pending` (report `"error"` / `"permission_required"`).
   - Processes each pending row sequentially (sequential per vault inside the lock keeps FSA I/O predictable and avoids `.crswap` storms):
     - Checks `signal?.aborted` before each item (aborted items remain `"pending"` for next drain).
     - Applies the exact Decision Matrix (§2.2).
     - Uses `registry.deleteMirrorPendingIfVersion(vaultId, row.filePath, row.version)` after a successful mirror or skip, so any concurrent OPFS edit landing while FSA write was in flight (`newVersion !== row.version`) is preserved and keeps its armed follow-up timer!
     - On `MirrorPermissionError`: aborts remaining items in the batch immediately, preserving remaining `"pending"` rows untouched, and returns `"permission_required"`.
     - On root handle disconnect (`MirrorRootDisconnectedError`): aborts remaining items, preserving `"pending"` rows, and returns `"conflict_or_error"`.
     - On single-file I/O error (`QuotaExceededError`, OS lock `NoModificationAllowedError`, etc.): marks **that** row `status: "error"`, increments `attempts`, records `lastError`, leaves `SyncRegistry` untouched for that file, and continues remaining independent files.
   - Updates `VaultRecord.lastSavedToFolder` via callback (`onMirrorSynced(vaultId)`) **only** when the drain finishes with `remainingPending === 0 && remainingConflicts === 0 && remainingErrors === 0`.

3. **Manual Sync Coordination (`packages/vault-engine/src/sync-coordinator.ts`)**:
   - `sync-coordinator.ts` is currently **479 lines** (close to the 500-line Constitution XIV review trigger). Extract the directory conflict-squashing helper into `packages/vault-engine/src/conflict-cleanup.ts` so `sync-coordinator.ts` stays well below 500 lines (`~420 lines`).
   - Add optional `withVaultLock?: VaultLockFn` (default `withVaultMirrorLock` from `@codex/runtime`) and optional `hooks?: SyncCoordinatorHooks` (`onBeforeSync`, `onAfterSync`) as trailing optional parameters on `SyncCoordinator`'s constructor (preserving backward compatibility with all existing 3-arg callers).
   - `SyncCoordinator.syncWithLocalFolder`:
     1. Performs interactive handle validation & `showDirectoryPicker()` **outside** the lock.
     2. Calls `waitForSaves()`.
     3. Acquires `withVaultLock(activeVaultId, async () => { ... })`:
        - Runs `hooks?.onBeforeSync?.(activeVaultId, direction)` (snapshots current `mirror_pending` `[filePath -> version]` map for `activeVaultId`).
        - Runs `this.syncEngine.sync(...)`.
        - Runs `hooks?.onAfterSync?.(activeVaultId, direction, result, snapshot)`:
          - When `!result.error && (result.failed?.length ?? 0) === 0`, records `folderBaseline_${activeVaultId} = { verifiedAt: clock.now(), direction }`.
          - Clears pre-sync `mirror_pending` rows using `deleteMirrorPendingIfVersion` for every path in `snapshot` that was resolved (`created`/`updated`/`deleted`, or verified `SYNCED` in `SyncRegistry` without failure) and not listed in `result.failed` or `result.conflicts` (preserving any `conflict` row or mid-sync new edit!).
   - `SyncCoordinator.cleanupConflictFiles`:
     - Acquires `withVaultLock(activeVaultId, async () => { ... })` around the OPFS + local folder squash loop so it never races with a background mirror drain.
     - **Important bug-avoidance fix in `squash(root)`**: pass `const targetVaultId = root === opfsHandle ? activeVaultId : undefined;` to `this.ioAdapter.writeOpfsFile(..., root, targetVaultId)` and `this.ioAdapter.deleteOpfsEntry(root, ..., targetVaultId)`. Previously both `squash(opfsHandle)` and `squash(localHandle)` passed `activeVaultId`, which would cause `squash(localHandle)` to emit bogus OPFS mutation events and pollute `opfs_file_state` with FSA file hashes! (When both OPFS and `localHandle` squash the same `.conflict-` file cleanly, Row 2's byte-equality check in `WriteThroughMirrorService` adopts the matching disk copy into `SyncRegistry` if a `"put"` had been queued during `squash(opfsHandle)`.)

4. **Folder Linking, Relinking & Unlinking (`adapters.svelte.ts`, `lifecycle.ts`, `FolderMirrorStore`)**:
   - Inside `withVaultMirrorLock(vaultId)`:
     - When unlinking (`deleteLocalHandle(vaultId)`):
       - Delete `folderHandle_${vaultId}`, `syncHandle_${vaultId}`, `folderBaseline_${vaultId}`.
       - Set `autoMirrorToFolder_${vaultId}` to `false`.
       - Call `syncRegistry.clearMirrorPendingByVault(vaultId)` and `syncRegistry.clearVault(vaultId)`.
     - When setting a folder handle (`setLocalHandle(vaultId, nextHandle)` / `setupSync`):
       - Read `prevHandle` first. Check `let sameFolder = false; try { sameFolder = !!prevHandle && await prevHandle.isSameEntry(nextHandle); } catch { sameFolder = false; }`.
       - If `!sameFolder` (new or different folder):
         - Clear `mirror_pending` (`clearMirrorPendingByVault(vaultId)`), clear `sync_registry` (`clearVault(vaultId)`), delete `folderBaseline_${vaultId}`, and set `autoMirrorToFolder_${vaultId} = false` **before** storing `nextHandle` (so pending writes from Folder A can never drain to Folder B!).
       - If `sameFolder === true`: keep existing baseline, `autoMirrorToFolder`, and pending queue.
       - Note in `VaultLifecycleManager.setupSync(handle)`: route the `folderHandle_${activeId}` write through `syncIOAdapter.setLocalHandle(activeId, handle)` (rather than raw `db.put`), so re-linking an existing vault clears prior baseline/queue safely before `importFromFolder(handle)`.
   - When deleting a vault (`VaultLifecycleManager.deleteVault(id)`):
     - Inside `withVaultMirrorLock(id)`, also clear `mirror_pending`, `sync_registry`, `folderHandle_${id}`, `syncHandle_${id}`, `folderBaseline_${id}`, and `autoMirrorToFolder_${id}`.

5. **Lifecycle Triggers & Startup Pull Guard (`folder-mirror-lifecycle.ts`, `sync-folder.ts`, `sync-types.ts`, `composition.ts`)**:
   - `apps/web/src/lib/app/init/folder-mirror-lifecycle.ts` (loaded dynamically in `app-init.ts` alongside `cloud-backup-lifecycle.ts` to keep `/` gzip budget small):
     - Subscribes to `onOpfsMutation` (enqueueing into `folderMirrorStore.enqueueMutation` / `WriteThroughMirrorService`).
     - Listens to `visibilitychange` (`hidden`), `pagehide`, `online`, `focus`, and `vault-switched`:
       - On `visibilitychange === "hidden"` / `pagehide`: cancels debounce timer and triggers best-effort `drainVault(activeVaultId, { includeErrors: false })` for pending rows.
       - On `vault-switched`: flushes outgoing vault's timer/drain without blocking switch, then hydrates `FolderMirrorStore` for incoming `activeVaultId` and drains any persisted `mirror_pending` rows (`includeErrors: true`).
       - On `focus` or `CrossTabBroadcaster` / `BroadcastChannel` (`codex-folder-mirror-sync`) message: re-hydrates `FolderMirrorStore` for `activeVaultId` so toggling `autoMirrorToFolder` or resolving a conflict in Tab A refreshes Tab B's reactive status.
   - **Startup Pull Guard (`sync-folder.ts` & `sync-types.ts`)**:
     - `apps/web/src/lib/stores/vault/sync-folder.ts` is already **465 lines** (close to the 500-line Constitution XIV trigger). Keep additions under ~15 lines by adding two optional callbacks on `SyncStoreDependencies` (`hasUnresolvedMirrorWork?: (vaultId: string) => Promise<boolean>` and `drainMirrorBeforeSync?: (vaultId: string, signal: AbortSignal) => Promise<boolean>`), wired cleanly in `composition.ts`.
     - Before running `pullBeforeLoad` or `runDeferred`:
       1. If `deps.drainMirrorBeforeSync` is configured, attempt authorized mirror drain first (`drainVault(vaultId, { signal, includeErrors: true })`).
       2. Check `await deps.hasUnresolvedMirrorWork?.(vaultId)`: if `true` (e.g. unresolved `pending`, `conflict`, or `error` rows remain, or permission was missing), **skip** `runDeferred` / `pullBeforeLoad` so stale disk files never overwrite pending OPFS changes or erase conflict state!

---

### 2.5 Lightweight UI & Status States

#### A. Reactive State Machine (`apps/web/src/lib/stores/vault/folder-mirror.svelte.ts`)

Expose `FolderMirrorStore` (also surfaced cleanly on `VaultStore` / `SyncStore` via optional/safe getters so existing unit mocks without the field default cleanly to `"saved_in_browser"`):

```ts
export type FolderMirrorState =
  | "saved_in_browser"
  | "pending"
  | "up_to_date"
  | "permission_required"
  | "conflict_or_error";
```

State derivation order (for a given `vaultId`):

1. If `!isFileSystemAccessSupported()` OR `!hasFolderHandle` OR `!autoMirrorEnabled`: `"saved_in_browser"`.
2. Else if any row in `mirror_pending` for `vaultId` has `status === "conflict" || status === "error"` (or root handle disconnected): `"conflict_or_error"`.
3. Else if `permission !== "granted"` (from background `queryPermission`): `"permission_required"`.
4. Else if `pendingCount > 0 || isDraining`: `"pending"`.
5. Else: `"up_to_date"`.

Store exposes:

- `state: FolderMirrorState` (`$derived`)
- `supported: boolean`
- `hasFolderHandle: boolean`
- `folderName: string | null`
- `autoMirrorEnabled: boolean`
- `baselineVerified: boolean`
- `baselineVerifiedAt: number | null`
- `pendingCount: number`
- `conflicts: MirrorPendingEntry[]`
- `errors: MirrorPendingEntry[]`
- `lastMirroredAt: number | null`
- Methods: `hydrate(vaultId)`, `setAutoMirror(vaultId, enabled)`, `grantAccess(vaultId)`, `linkFolder(vaultId)`, `unlinkFolder(vaultId)`, `drainNow(vaultId)`, `destroy()`.

#### B. Vault Settings Panel (`apps/web/src/lib/components/settings/LocalFolderMirrorSettings.svelte`)

Mounted inside `apps/web/src/lib/components/settings/VaultSettings.svelte` (when `!sessionModeStore.isDemoMode && !vault.isGuest`, between **Active Archive** and **CloudDestinationSettings** — keeping `VaultSettings.svelte` under the 500-line Constitution XIV trigger):

- **Anchor id**: `id="local-folder-mirror"` so one-click conflict jump can open Settings -> Vault and scroll/focus directly to it.
- **Design tokens**: Uses `VaultSettings.svelte` semantic tokens (`bg-theme-bg/50`, `border-theme-border`, `text-theme-text`, `text-theme-muted`, `bg-theme-primary`, `text-theme-on-primary`, `text-theme-danger`, `border-amber-500/30 bg-amber-500/5`).
- **Icons**: Iconify classes ONLY (`icon-[lucide--folder-sync]`, `icon-[lucide--folder-check]`, `icon-[lucide--lock]`, `icon-[lucide--alert-triangle]`, `icon-[lucide--loader-2]`), every `<span>` icon carrying `aria-hidden="true"` (passes `settings-icons-a11y.test.ts`!).
- **Copy rules (`docs/STYLE_GUIDE.md`)**: Plain English; **zero** mention of `"OPFS"` (passes `VaultSettings.test.ts` style guard).
- **Sections**:
  1. **Header + Live Status Pill**:
     - `saved_in_browser` -> `"Saved in browser"`
     - `pending` -> `"Pending disk writes (${pendingCount})"`
     - `up_to_date` -> `"Disk up to date"`
     - `permission_required` -> `"Permission required"`
     - `conflict_or_error` -> `"Mirror paused — conflict or error"`
  2. **Unsupported Browser Fallback** (`!supported`):
     - Shows `getFileSystemAccessUnsupportedMessage()` and explains browser storage + Portable Backup below still work everywhere.
  3. **Linked Folder & Reconciliation Actions** (when `supported`):
     - Shows linked folder name (or `"No folder linked yet"`).
     - Buttons: **Link folder** / **Change folder**, **Save to folder**, **Load from folder**, **Grant access** (when `permission_required`), **Unlink folder** (when linked, with confirmation).
  4. **Opt-In Auto-Mirror Toggle**:
     - Checkbox/switch (`id="auto-mirror-toggle"`, `aria-describedby="auto-mirror-help"`): **"Mirror edits to linked folder automatically"**.
     - Disabled when `!hasFolderHandle || !baselineVerified` with inline guidance: _"Link a folder and run Save to folder or Load from folder once first so Codex Cryptica has a verified copy to compare against."_
     - Inline plain-language safety & residual risk note: _"Only changes saved in Codex Cryptica are written to your folder. Files modified, added, or deleted outside the app are paused instead of overwritten. Browser folder access cannot lock files against another editor saving at the exact same instant, so pause automatic mirroring before editing the same notes elsewhere."_
  5. **Conflicts & Errors Banner** (when `conflicts.length > 0 || errors.length > 0`):
     - Lists affected paths with plain reasons (`"Modified outside Codex"`, `"Deleted outside Codex"`, `"Already exists in folder"`, or error message).
     - Provides one-click **Load from folder** and **Save to folder** buttons (plus **Retry pending** for transient write errors).

#### C. Top-Bar Lightweight Indicator (`apps/web/src/lib/components/VaultControls.svelte`)

- Uses `chrome-*` tokens ONLY (`border-chrome-border`, `bg-chrome-surface`, `text-chrome-text`, `text-chrome-accent`, `bg-chrome-danger/15`).
- Respects `packages/help-engine/tests/navigation-article.test.ts`: any new static `title` <= 30 chars starting with uppercase is either dynamic (`title={...}`) or documented in `finding-your-way-around.md`. Prefer dynamic `title={...}` expressions on new mirror status controls so navigation-article checks remain unaffected.
- Also extend `ModalUIStore.openSettings(tab: SettingsTab = "vault", sectionId?: string)` (`apps/web/src/lib/stores/ui/modal-ui.svelte.ts`) with optional `requestedSettingsSection: string | null = $state(null)` (cleared on `closeSettings()` and after `LocalFolderMirrorSettings.svelte` scrolls `#local-folder-mirror` into view on mount/$effect), making the one-click jump land directly on the conflict actions.
- Behaviour inside Full Toolbox mode (`apps/web/src/lib/components/VaultControls.svelte` lines 433–506):
  - Safely read `const mirrorState = vault.folderMirror?.state ?? "saved_in_browser"` so existing `VaultControls.test.ts` mocks without `folderMirror` remain backward-compatible.
  - When `mirrorState === "permission_required"` or `(vault.status as string) === "needs-permission"`: **GRANT ACCESS** button -> if `vault.folderMirror?.autoMirrorEnabled`, calls `vault.folderMirror.grantAccess(vault.activeVaultId!)`, else `vault.saveToFolder()`.
  - When `mirrorState === "conflict_or_error"`: compact **MIRROR PAUSED** warning button (`data-testid="mirror-conflict-button"`, dynamic `title` explaining conflict/error count) -> one-click calls `modalUIStore.openSettings("vault", "local-folder-mirror")` where **Load from folder** and **Save to folder** sit side by side.
  - When `mirrorState === "pending"`: shows **MIRRORING…** (`icon-[lucide--loader-2] w-3.5 h-3.5 animate-spin`, `data-testid="mirror-pending-indicator"`), dynamic `title` showing `${vault.folderMirror?.pendingCount ?? 0} pending disk writes`.
  - When `mirrorState === "up_to_date"`: shows **UP TO DATE** (`icon-[lucide--folder-check] w-3.5 h-3.5`, `data-testid="mirror-up-to-date-indicator"`), dynamic `title` linking to local folder mirror status (clicking opens `modalUIStore.openSettings("vault", "local-folder-mirror")` or keeps accessible tooltip).
  - When `mirrorState === "saved_in_browser"` (`!autoMirrorEnabled`): preserves the exact existing **SAVE** / **SAVING…** / **SAVED** behaviour unchanged so existing tests pass cleanly.

---

### 2.6 Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Opt-in enabled after baseline verified -> entity/map/canvas/asset/adventure mutation persists to OPFS -> `emitOpfsMutation` -> `enqueueMutation` writes/coalesces `[vaultId, filePath]` in `mirror_pending` -> 800ms debounce timer fires -> acquires `codex-folder-mirror:<vaultId>` -> `queryPermission === "granted"` -> verifies target matches `SyncRegistry` -> writes/deletes on FSA -> updates `SyncRegistry` (`SYNCED` or removed) -> version-checked deletes from `mirror_pending` -> updates `lastSavedToFolder` -> state returns `"up_to_date"`.
- **Negative / Error Paths**:
  - _IDB failure during `enqueueMutation`_: logged via `console.warn`, never rejects or fails the OPFS mutation.
  - _FSA permission revoked (`"prompt"` or `"denied"`)_: background drain exits immediately as `"permission_required"` without calling `requestPermission`, leaving all `"pending"` rows in `mirror_pending`.
  - _External edit / external delete / untracked file on disk_: path is suspended as `status: "conflict"` in `mirror_pending` + `status: "CONFLICT"` in `SyncRegistry` (when baseline existed); other independent paths in the batch keep draining; UI surfaces `conflict_or_error` with one-click jump to **Load from Folder / Save to Folder**.
  - _Single-file disk error (`QuotaExceededError` / file locked)_: that path becomes `status: "error"` with `attempts++` and `lastError`; other independent paths keep draining (capped at `MAX_AUTO_ERROR_ATTEMPTS = 3` for unattended debounce retries).
  - _Root folder missing / moved / disconnected_: stops batch immediately without deleting `mirror_pending` and surfaces `conflict_or_error`.
  - _Unsupported browser (Firefox/Safari)_: `autoMirrorToFolder` stays `false`, UI shows unsupported copy + Portable Backup guidance, OPFS works normally.
- **Cancellation / Edge Cases**:
  - _Mid-flight edit during drain_: `mirror_pending` receives a new `version`; `deleteMirrorPendingIfVersion` sees mismatch and retains the newer edit, leaving the newly armed timer to trigger a follow-up drain.
  - _Vault switch during drain / debounce_: outgoing timer flushes best-effort; `drainVault(vaultId)` binds exclusively to explicit `vaultId`, never reading `activeVaultId`.
  - _Folder relinked to different folder or unlinked_: clears `mirror_pending` and `sync_registry`, deletes `folderBaseline_<vaultId>`, resets `autoMirrorToFolder` to `false`.
  - _Crash between FSA write and `SyncRegistry` update_: on next drain, `fsHash === opfsHash` detects disk already holds target bytes, updates `SyncRegistry` without rewriting, and clears `mirror_pending`.
  - _AbortSignal_: cleanly stops before next queued file; completed files stay acknowledged and unstarted files remain `"pending"`.

---

### 2.7 Exact Public Contracts & Complete File Inventory

#### A. Key Interfaces & Type Signatures

```ts
// packages/sync-engine/src/FsaMirrorTarget.ts
export class MirrorPermissionError extends Error {
  constructor(message = "Local folder permission not granted") {
    super(message);
    this.name = "MirrorPermissionError";
  }
}

export class MirrorRootDisconnectedError extends Error {
  constructor(message = "Linked local folder is no longer accessible") {
    super(message);
    this.name = "MirrorRootDisconnectedError";
  }
}

export type MirrorTargetStat =
  | { exists: true; file: File; size: number; lastModified: number }
  | { exists: false };

export interface MirrorTargetFs {
  checkPermission(vaultId: string): Promise<PermissionState | "missing">;
  statFile(vaultId: string, filePath: string): Promise<MirrorTargetStat>;
  writeFile(
    vaultId: string,
    filePath: string,
    blob: Blob,
  ): Promise<{ size: number; lastModified: number }>;
  deleteFile(vaultId: string, filePath: string): Promise<void>;
}

export class FsaMirrorTarget implements MirrorTargetFs {
  constructor(
    private readonly getLocalHandle: (
      vaultId: string,
    ) => Promise<FileSystemDirectoryHandle | null>,
  ) {}
  // Must check queryPermission({ mode: "readwrite" }) first, then probe root handle
  // with `for await (const _ of root) break;` so missing root throws
  // MirrorRootDisconnectedError instead of masking disconnects as { exists: false }.
}
```

```ts
// packages/sync-engine/src/WriteThroughMirrorService.ts
export const DEFAULT_MIRROR_DEBOUNCE_MS = 800;
export const MAX_AUTO_ERROR_ATTEMPTS = 3;

export interface MirrorOpfsReader {
  readFile(
    vaultId: string,
    filePath: string,
  ): Promise<{ blob: Blob; size: number; lastModified: number } | null>;
}

export interface MirrorConfigStore {
  isAutoMirrorEnabled(vaultId: string): Promise<boolean>;
  hasVerifiedBaseline(vaultId: string): Promise<boolean>;
}

export interface MirrorDrainSummary {
  vaultId: string;
  status:
    | "disabled"
    | "up_to_date"
    | "permission_required"
    | "conflict_or_error"
    | "aborted";
  processed: number;
  written: number;
  deleted: number;
  skipped: number;
  conflicts: number;
  errors: number;
  remainingPending: number;
}

export interface WriteThroughMirrorServiceDependencies {
  registry: SyncRegistry;
  opfsReader: MirrorOpfsReader;
  targetFs: MirrorTargetFs;
  configStore: MirrorConfigStore;
  withVaultLock?: VaultLockFn; // default: withVaultMirrorLock
  clock?: Clock; // default: systemClock
  idGenerator?: IdGenerator; // default: systemIdGenerator
  debounceMs?: number; // default: DEFAULT_MIRROR_DEBOUNCE_MS
  onMirrorSynced?: (vaultId: string, timestamp: number) => Promise<void> | void;
  onStatusChanged?: (vaultId: string) => Promise<void> | void;
}

export function isMirrorExcludedPath(filePath: string): boolean;

export class WriteThroughMirrorService {
  constructor(deps: WriteThroughMirrorServiceDependencies) {}
  enqueueMutation(event: OpfsMutationEvent): Promise<void>;
  drainVault(
    vaultId: string,
    options?: { signal?: AbortSignal; includeErrors?: boolean },
  ): Promise<MirrorDrainSummary>;
  flushAll(options?: { signal?: AbortSignal }): Promise<void>;
  cancelVault(vaultId: string): void;
  dispose(): void;
}
```

```ts
// packages/vault-engine/src/sync-coordinator.ts
export interface SyncCoordinatorHooks {
  onBeforeSync?: (
    vaultId: string,
    direction: SyncDirection,
  ) => Promise<unknown>;
  onAfterSync?: (
    vaultId: string,
    direction: SyncDirection,
    result: {
      error?: string;
      failed?: { path: string; error: string }[];
      conflicts?: string[];
      created: any[];
      updated: any[];
      deleted: any[];
    },
    beforeSnapshot: unknown,
  ) => Promise<void>;
}

// Trailing constructor arguments remain optional so all existing 3-arg callers stay untouched:
// constructor(ioAdapter, syncEngine, notifier, withVaultLock = withVaultMirrorLock, hooks?: SyncCoordinatorHooks)
```

#### B. Complete File Inventory

- **Created**:
  - `packages/events/src/opfs-mutation.ts`
  - `packages/events/tests/opfs-mutation.test.ts`
  - `packages/runtime/tests/vault-lock.test.ts`
  - `packages/sync-engine/src/FsaMirrorTarget.ts`
  - `packages/sync-engine/src/WriteThroughMirrorService.ts`
  - `packages/sync-engine/tests/unit/WriteThroughMirrorService.test.ts`
  - `packages/sync-engine/tests/integration/write-through-contract.test.ts`
  - `packages/vault-engine/src/conflict-cleanup.ts` (keeps `sync-coordinator.ts` under 500 lines)
  - `apps/web/src/lib/stores/vault/folder-mirror.svelte.ts`
  - `apps/web/src/lib/stores/vault/folder-mirror.contract.test.ts`
  - `apps/web/src/lib/app/init/folder-mirror-lifecycle.ts`
  - `apps/web/src/lib/components/settings/LocalFolderMirrorSettings.svelte`
  - `apps/web/src/lib/components/settings/LocalFolderMirrorSettings.test.ts`
- **Modified**:
  - `packages/runtime/src/index.ts` (`VAULT_MIRROR_LOCK_PREFIX`, `vaultMirrorLockName`, `withVaultMirrorLock`, `VaultLockFn`)
  - `packages/events/src/index.ts` (re-export `./opfs-mutation`)
  - `packages/sync-engine/src/types.ts` (`MirrorPending*`, `FolderBaselineRecord`, `SyncDB.mirror_pending`)
  - `packages/sync-engine/src/SyncRegistry.ts` + `packages/sync-engine/src/SyncRegistry.test.ts`
  - `packages/sync-engine/src/index.ts` (export `FsaMirrorTarget` & `WriteThroughMirrorService` APIs)
  - `packages/importer/package.json` + `packages/importer/src/persistence.ts` (+ test coverage)
  - `packages/vault-engine/src/migrations/runner.ts` + `packages/vault-engine/tests/migrations.test.ts`
  - `packages/vault-engine/src/sync-coordinator.ts` + `packages/vault-engine/src/sync-coordinator.test.ts`
  - `apps/web/src/lib/utils/idb.ts` (`DB_VERSION = 28`, `mirror_pending` object store & `"by-vault"` index)
  - `apps/web/src/lib/utils/opfs.ts` + `apps/web/src/lib/utils/opfs.test.ts`
  - `apps/web/src/lib/services/adventure/adventure-package-storage.ts` (+ `adventure-package-storage.test.ts`)
  - `apps/web/src/lib/services/adventure/adventure-session-repository.ts` (+ session repository tests)
  - `apps/web/src/lib/stores/vault/transcripts.ts` (+ `transcripts.test.ts`)
  - `apps/web/src/lib/stores/vault/migration.ts`
  - `apps/web/src/lib/stores/vault/entity-deletion-mutations.ts` + `apps/web/src/lib/stores/vault/entity-deletion-mutations.test.ts`
  - `apps/web/src/lib/stores/vault/adapters.svelte.ts`
  - `apps/web/src/lib/stores/vault/lifecycle.ts`
  - `apps/web/src/lib/stores/vault/sync-types.ts`, `sync-folder.ts`, `composition.ts`, `apps/web/src/lib/stores/vault.svelte.ts`
  - `apps/web/src/lib/app/init/app-init.ts` + `apps/web/src/lib/app/init/app-init-composition.test.ts`
  - `apps/web/src/lib/stores/ui/modal-ui.svelte.ts` (`requestedSettingsSection`)
  - `apps/web/src/lib/components/settings/VaultSettings.svelte` + `VaultSettings.test.ts` + `settings-icons-a11y.test.ts`
  - `apps/web/src/lib/components/VaultControls.svelte` + `VaultControls.test.ts`
  - `docs/SYNC_ARCHITECTURE.md` + `apps/web/src/lib/content/help/offline-sync.md`
- **Deleted**:
  - `apps/web/src/lib/stores/vault/entity-local-deletion.ts`
  - `apps/web/src/lib/stores/vault/entity-local-deletion.test.ts`

---

## 3. Tasks & Execution Sequence (When)

Execute in strict TDD order (write failing tests first for each layer, then implement):

- [ ] **Task 1: Shared Lock & OPFS Mutation Bus (`@codex/runtime`, `@codex/events`)**
  - Write tests first in `packages/runtime/tests/vault-lock.test.ts` (`withVaultMirrorLock` cross-vault parallelism, per-vault serialization via fallback Promise queue, and `navigator.locks` delegation) and `packages/events/tests/opfs-mutation.test.ts` (`onOpfsMutation`, unsubscribe, listener error isolation).
  - Add `VAULT_MIRROR_LOCK_PREFIX`, `vaultMirrorLockName(vaultId)`, `withVaultMirrorLock(vaultId, fn)` and `type VaultLockFn` to `packages/runtime/src/index.ts`.
  - Add `packages/events/src/opfs-mutation.ts` and export from `packages/events/src/index.ts`.

- [ ] **Task 2: IndexedDB Migration & `SyncRegistry` Queue (`packages/sync-engine`, `apps/web/src/lib/utils/idb.ts`)**
  - Add `MirrorPendingOp`, `MirrorPendingStatus`, `MirrorConflictReason`, `MirrorPendingEntry`, `FolderBaselineRecord`, and `mirror_pending` table to `SyncDB` in `packages/sync-engine/src/types.ts`.
  - Bump `DB_VERSION = 28` and create `mirror_pending` store (`keyPath: ["vaultId", "filePath"]`, index `"by-vault"`) in `apps/web/src/lib/utils/idb.ts`.
  - Write tests in `packages/sync-engine/src/SyncRegistry.test.ts` first, then implement `getMirrorPending`, `putMirrorPending`, `deleteMirrorPending`, `deleteMirrorPendingIfVersion`, `getMirrorPendingByVault`, `clearMirrorPendingByVault` in `packages/sync-engine/src/SyncRegistry.ts`.

- [ ] **Task 3: `WriteThroughMirrorService` & FSA/OPFS Targets (`packages/sync-engine`)**
  - Write comprehensive unit tests first in `packages/sync-engine/tests/unit/WriteThroughMirrorService.test.ts` covering all 12 Decision Matrix rows, protected paths (`images/`, `.cache/`), `.conflict-` & `snapshots/` exclusions, SHA-256 fallback, crash recovery (`fsHash === opfsHash`), burst coalescing, `version` stamp retention on mid-flight edits, `MirrorPermissionError` fail-fast, `MirrorRootDisconnectedError`, partial batch failure with `MAX_AUTO_ERROR_ATTEMPTS = 3`, and `AbortSignal`.
  - Implement `packages/sync-engine/src/FsaMirrorTarget.ts` and `packages/sync-engine/src/WriteThroughMirrorService.ts`, exported via `packages/sync-engine/src/index.ts`.
  - Verify `cd packages/sync-engine && bun test` passes cleanly.

- [ ] **Task 4: Cross-Layer Contract Tests (`packages/sync-engine`)**
  - Write real cross-layer contract tests in `packages/sync-engine/tests/integration/write-through-contract.test.ts` using real `fake-indexeddb` + simulated `FileSystemDirectoryHandle` (`OPFS` + `FSA` with `queryPermission`, `isSameEntry`, `lastModified`, `size`, `createWritable`, `removeEntry`) + real `SyncRegistry` + `FsaMirrorTarget` + `WriteThroughMirrorService` + `LocalSyncService` / `SyncCoordinator` covering:
    1. Permission loss (`queryPermission` -> `"prompt"` preserves `mirror_pending`, explicit re-grant drains)
    2. External edit (`put` and `delete` suspend as `conflict`, never overwritten/deleted)
    3. External delete (`put` suspends as `conflict`, never resurrected)
    4. External create (`put` with differing bytes suspends as `conflict`; identical bytes match cleanly)
    5. Crash / restart pending drain (fresh `SyncRegistry` + `WriteThroughMirrorService` on reopened DB drains persisted queue; crash post-disk-write recovers cleanly)
    6. Multi-tab / concurrent manual sync lock (`SyncCoordinator.push`/`pull` + `drainVault` serialize via `withVaultMirrorLock`, preserving mid-sync edits)
    7. Vault switch isolation (Vault A never leaks to Vault B)
    8. Unsupported browser / disabled state (no FSA handle / `autoMirror = false` leaves disk untouched and OPFS durable)

- [ ] **Task 5: OPFS Mutation Hook & All 5 Bypasses + Unchecked Delete Removal**
  - Update `apps/web/src/lib/utils/opfs.ts` to re-export `onOpfsMutation`/`emitOpfsMutation`, normalize `[VAULTS_DIR, vaultId, ...rest]`, and emit post-commit events in `writeOpfsFile` and `deleteOpfsEntry` (with tests in `apps/web/src/lib/utils/opfs.test.ts`, verifying `vault-archive.test.ts` stays untouched).
  - Patch all 5 bypasses (+ add unit tests verifying emission & error non-propagation):
    1. `apps/web/src/lib/services/adventure/adventure-package-storage.ts`
    2. `apps/web/src/lib/services/adventure/adventure-session-repository.ts`
    3. `apps/web/src/lib/stores/vault/transcripts.ts`
    4. `packages/importer/src/persistence.ts` (+ `packages/importer/package.json`)
    5. `packages/vault-engine/src/migrations/runner.ts` (+ `apps/web/src/lib/stores/vault/migration.ts` passing `"default"`)
  - Verify `packages/sync-engine/src/OpfsBackend.ts` remains completely unhooked (zero echo loop).
  - Remove `removeLocalEntityFile` imports/calls and unused `localHandle` plumbing from `apps/web/src/lib/stores/vault/entity-deletion-mutations.ts`, delete `apps/web/src/lib/stores/vault/entity-local-deletion.ts` and `entity-local-deletion.test.ts`, and update `apps/web/src/lib/stores/vault/entity-deletion-mutations.test.ts` to assert direct `localHandle.removeEntry` is never invoked bypassing baseline verification.

- [ ] **Task 6: `SyncCoordinator` & Vault Lifecycle Integration (`packages/vault-engine`, `apps/web`)**
  - Extract `packages/vault-engine/src/conflict-cleanup.ts` and update `packages/vault-engine/src/sync-coordinator.ts` (and `sync-coordinator.test.ts`) to serialize `syncWithLocalFolder` and `cleanupConflictFiles` via `withVaultLock` (`withVaultMirrorLock` default), pass `root === opfsHandle ? activeVaultId : undefined` inside `squash`, and invoke `hooks?.onBeforeSync` / `hooks?.onAfterSync`.
  - Create `apps/web/src/lib/stores/vault/folder-mirror.svelte.ts` (`FolderMirrorStore`).
  - Update `apps/web/src/lib/stores/vault/adapters.svelte.ts` (`setLocalHandle` `isSameEntry` relink guard + `deleteLocalHandle` cleanup), `apps/web/src/lib/stores/vault/lifecycle.ts` (`setupSync` via `syncIOAdapter.setLocalHandle`, `deleteVault` cleanup, `switchVault` best-effort flush), `apps/web/src/lib/stores/vault/sync-types.ts` + `sync-folder.ts` (line-budget-safe startup pull guard via optional callbacks), `composition.ts`, `apps/web/src/lib/stores/vault.svelte.ts`, `apps/web/src/lib/app/init/folder-mirror-lifecycle.ts`, and `app-init.ts` (+ `app-init-composition.test.ts`).
  - Add cross-layer web contract test `apps/web/src/lib/stores/vault/folder-mirror.contract.test.ts` verifying `opfs.ts` -> `FolderMirrorStore` -> `SyncRegistry` -> `SyncCoordinator` -> relink/unlink/vault-switch/unsupported-browser flows.

- [ ] **Task 7: UI Integration & Help / Architecture Docs**
  - Add `requestedSettingsSection` support to `apps/web/src/lib/stores/ui/modal-ui.svelte.ts` (+ `modal-ui.test.ts`).
  - Create `apps/web/src/lib/components/settings/LocalFolderMirrorSettings.svelte` + unit tests `LocalFolderMirrorSettings.test.ts`.
  - Mount `<LocalFolderMirrorSettings />` in `apps/web/src/lib/components/settings/VaultSettings.svelte` (stub in `VaultSettings.test.ts`, register `LocalFolderMirrorSettings.svelte` in `settings-icons-a11y.test.ts`).
  - Update `apps/web/src/lib/components/VaultControls.svelte` + `VaultControls.test.ts`.
  - Update `docs/SYNC_ARCHITECTURE.md` (write-through section + TOCTOU residual risk) and `apps/web/src/lib/content/help/offline-sync.md`.

- [ ] **Task 8: Local Review (`codex-review`) & Verification Gate**
  - Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
  - Run all impacted validation gates below.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bun run typecheck:changed
cd apps/web && bun run build # verifies check-entry-graph.mjs, discovery-audit.mjs & static route budgets
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
