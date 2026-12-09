# Synchronization Architecture

This document describes the local-folder synchronization mechanism in Codex Cryptica. It covers how files are mirrored between the app's internal browser storage and a user-selected directory on the local filesystem.

The goal of this document is to describe the current behavior of the sync engine, not an idealized future design.

## High-Level Architecture

Codex Cryptica uses an **OPFS-first** storage model, as described in [ADR 001](./adr/001-fs-handle-storage.md):

1. **Origin Private File System (OPFS):** The primary working store for the vault. All in-app reads and writes target OPFS first.
2. **Local Filesystem (FSA):** A user-selected directory accessed through the File System Access API. This is a user-visible replica that supports backup, export, and external editing.
3. **Sync Registry:** A per-file manifest stored in **IndexedDB**. It records the last known synchronized fingerprints for each path and is the basis for change detection.

This is therefore not a symmetric peer-to-peer sync system. OPFS is the canonical working copy. The local folder is a synchronized external replica that the user may also modify between sync runs.

## Data Model

Sync is path-based. The registry tracks entries by `(vaultId, filePath)`.

For each synchronized path, the registry stores:

- The last synchronized FS modification time
- The last synchronized FS size
- The last synchronized OPFS content hash
- An optional backend-specific remote ID

Important consequences:

- **No stable file identity:** Renames and moves are treated as path changes, not as first-class rename operations.
- **No tombstones:** Deletions are inferred from absence during scanning and comparison with the registry.
- **Path semantics dominate:** A rename typically appears as a delete of the old path plus a create of the new path.

## Sync Workflow

Synchronization is a user-initiated process managed by `@codex/sync-engine`.

### Phase 1: Scan

The engine scans both the local folder and the OPFS vault, then loads all registry entries for the vault. Both scans are parallelized for performance.

- **Local (FSA):** Reports path, `lastModified`, and file size.
- **OPFS:** Reports path, file size, and a content hash.
  - **Optimization:** A persistent **OPFS Fingerprint Cache** in IndexedDB stores hashes keyed by `(vaultId, filePath, size, lastModified)`. This allows the scanner to skip expensive hashing for unchanged files, making subsequent scans near-instant.
- **Registry:** Reports the last synchronized fingerprints used to decide whether either side has changed.

### Phase 2: Change Detection

The diff step is intentionally asymmetric:

- **OPFS changed** means the current OPFS hash differs from `lastSyncedOpfsHash`.
- **FS changed** means the current FS `(size, lastModified)` fingerprint differs from `(lastSyncedFsSize, lastSyncedFsModified)`.

This means:

- OPFS change detection is content-based.
- Local-folder change detection is metadata-based.
- The engine does not currently hash every FS file during scan.
- If FS metadata is misleading or too coarse, the engine may classify a file conservatively and fall back to conflict handling.

### Phase 3: Action Selection

`DiffAlgorithm` compares the current FS state, current OPFS state, and the registry entry for each path. All paths are evaluated in parallel.

| Scenario                                                 | Action                                     |
| :------------------------------------------------------- | :----------------------------------------- |
| File exists only on FS and is not in the registry        | Import to OPFS                             |
| File exists only on OPFS and is not in the registry      | Export to FS                               |
| File exists on both, no registry entry, and sizes match  | Record as initially matched                |
| File exists on both, no registry entry, and sizes differ | Conflict resolution (Last version wins)    |
| Only FS changed since last sync                          | Import to OPFS                             |
| Only OPFS changed since last sync                        | Export to FS                               |
| Both changed since last sync                             | Conflict resolution (Last version wins)    |
| FS copy was deleted, OPFS copy unchanged                 | Recreate FS from OPFS                      |
| OPFS copy was deleted, FS copy unchanged                 | Delete FS copy                             |
| Both copies are gone                                     | Remove registry entry on full sync cleanup |

Two points matter here:

- **Delete propagation is asymmetric by design.** A local-folder delete is treated as removal of the replica and is undone if OPFS still has the file unchanged. An OPFS delete is treated as canonical and is propagated to the local folder.
- **Initial sync is conservative.** If the same path exists on both sides with no registry entry, the engine only auto-matches when sizes are equal. Otherwise it records a conflict rather than guessing.

## Conflict Handling

The engine implements a **"Last version wins"** strategy to resolve conflicts where both sides have changed.

Current behavior:

1. **Content Verification:** Before declaring a conflict, the engine performs a full content comparison (text-based for Markdown, byte-level for binary assets). If contents are identical, it silently updates the registry and marks the path as SYNCED.
2. **Deterministic Overwrite:** If contents differ, the engine compares the `lastModified` timestamps. The version with the later timestamp overwrites the older version.
3. **Manual Cleanup:** A "Squash History" utility is provided in Vault Settings to remove any legacy `.conflict-` files generated by previous versions of the engine.

The engine does not currently implement automatic merge, conflict tombstones, or a first-class conflict-resolution transaction.

## Execution Model

Sync actions are executed with a **concurrency of 5** to maximize throughput while remaining stable.

Per file, the engine follows this pattern:

1. Decide the action from current metadata plus registry state.
2. Transfer bytes if needed.
3. Update or delete the registry entry only after the file operation succeeds.

This provides a **per-file commit discipline**, not a globally atomic sync transaction. A browser close or permission failure can still leave a sync batch partially applied, but completed file operations should have registry state that matches the operation that finished.

## Performance Notes

### Content-Equality Fast Path

Import and export operations perform an extra content comparison (literal text for Markdown, `arrayBuffer` for binary) when file sizes match.

If the content is identical:

- The byte transfer is skipped.
- The registry is still updated to reflect the latest synchronized fingerprints (metadata update).

This optimization applies to all file types and prevents unnecessary disk I/O when files appear changed due to metadata jitter (e.g., millisecond differences in timestamps).

### Full Scan vs Delta Inputs

The local-folder sync flow performs a full FS scan. The shared sync service also supports delta-style remote inputs for backends that expose change tokens, but local-folder sync should be understood as a full comparison against the registry.

## Safety Guardrails

When propagating OPFS deletions to the local folder, the engine refuses to delete certain protected paths such as:

- `images/`
- `.cache/`

These checks are hardcoded guardrails, not a complete policy engine.

## Non-Goals and Limitations

The current manual sync design does not attempt to solve:

- Rename tracking as a first-class operation
- Cross-file or whole-sync atomicity
- Automatic conflict merging
- Guaranteed content hashing for every local-folder file during scan

## Opt-In Write-Through Folder Mirroring (#5710)

In addition to manual **Save to Folder** / **Load from Folder** transfers, each vault supports an **opt-in**, one-way write-through mirror (`OPFS -> linked FSA folder`) managed by `WriteThroughMirrorService` and `FsaMirrorTarget` (`@codex/sync-engine`):

1. **Gating & Verified Baseline:** `autoMirrorToFolder_<vaultId>` defaults to `false` and cannot be enabled until the vault has both a linked folder handle (`folderHandle_<vaultId>`) and a verified baseline (`folderBaseline_<vaultId>`) recorded by a clean explicit push or pull. Unlinking or relinking to a different folder (`isSameEntry === false`) resets the baseline, disables auto-mirroring, and clears `mirror_pending` and `sync_registry`.
2. **Post-Commit Mutation Queue:** Committed OPFS mutations (`writeOpfsFile`, `deleteOpfsEntry`, and direct-OPFS writers such as adventure storage and transcripts) emit path-level events on `@codex/events`'s OPFS mutation channel. `OpfsBackend` (used by inbound manual pulls) stays unhooked so **Load from Folder** never echoes back to disk. Enqueueing coalesces per `[vaultId, filePath]` in IndexedDB (`mirror_pending`, `DB_VERSION = 28`) with unique `version` stamps and never blocks or fails the OPFS write.
3. **Single-Path Baseline Verification (No Unattended Last-Modified-Wins):** Before overwriting or deleting any target on disk, `WriteThroughMirrorService` checks `queryPermission({ mode: "readwrite" })` without prompting and verifies the disk file against `SyncRegistry` (`(size, mtime ±1000ms)` fast path with SHA-256 fallback against `lastSyncedOpfsHash`). External edits, external deletions, and untracked disk files suspend that path as `status: "conflict"` without overwriting or resurrecting. Post-disk-write crashes recover cleanly by adopting matching disk bytes (`fsHash === opfsHash`) into `SyncRegistry`.
4. **Exclusions & Protected Paths:** `.conflict-` files, `snapshots/`, and `.cache/` writes are excluded from unattended write-through; `images/` and `.cache/` are never deleted by write-through mirroring.
5. **Per-Vault Mutual Exclusion:** Background drains, `SyncCoordinator.syncWithLocalFolder`, `SyncCoordinator.cleanupConflictFiles`, and relink/unlink operations serialize per vault using `withVaultMirrorLock` (`navigator.locks` `"codex-folder-mirror:<vaultId>"`, with an in-process promise-queue fallback). Startup/deferred pulls drain pending mirror work first and skip pulling if unresolved `pending`, `conflict`, or `error` rows remain.

### Residual TOCTOU Risk

The browser File System Access API does not provide atomic compare-and-swap preconditions (`If-Match` / generation checks) or OS-level advisory file locks (`flock`) against external applications such as Obsidian, VS Code, or desktop cloud sync clients. Although Chromium writes via `.crswap` temporary files and renames on `writable.close()` (preventing torn or partial files), a ~5–30ms Time-Of-Check-to-Time-Of-Use (TOCTOU) window exists between `statFile()` (`getFile()`) and `writable.close()` / `removeEntry()`. An external save landing inside that millisecond window cannot be detected by the browser API and will be overwritten. Users actively editing the same files in external tools should pause automatic mirroring or use explicit manual **Load from Folder** / **Save to Folder**.

## Implementation References

- **Engine Logic:** `packages/sync-engine/src/SyncService.ts`
- **Decision Logic:** `packages/sync-engine/src/DiffAlgorithm.ts`
- **Write-Through Mirror:** `packages/sync-engine/src/WriteThroughMirrorService.ts`, `packages/sync-engine/src/FsaMirrorTarget.ts`
- **Registry Store:** `packages/sync-engine/src/SyncRegistry.ts`
- **Fingerprint Cache:** `packages/sync-engine/src/OpfsBackend.ts`
