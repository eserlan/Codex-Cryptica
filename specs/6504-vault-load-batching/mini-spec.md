# Perf: Bulk-Read Entity Cache and Publish Less Often During Vault Load Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

During `VaultRepository.loadFiles()` ([repository.svelte.ts](../../packages/vault-engine/src/repository.svelte.ts)), large vaults incur unnecessary IndexedDB read churn and quadratic object copying:

1. **Per-file cache reads on miss or cold/unpreloaded loads**: `IFileIOAdapter` only exposes per-file `getCachedEntity(vaultId, path)`, invoked up to 40 times concurrently per chunk inside `Promise.all(chunk.map(processFile))`. While `CacheService.preloadVault()` already bulk-loads `entityDb.graphEntities` for the active vault during `VaultFileLoader.loadFiles()`, `CacheService.get(path)` ([cache.svelte.ts](../../apps/web/src/lib/services/cache.svelte.ts)) falls through to an individual Dexie query (`where("[vaultId+filePath]").equals([vaultId, filePath]).first()`) whenever `this.preloaded.get(path)` misses — including every file on a cold load (empty `Map`), every newly added file on a partial warm load, and every file when `this.preloaded` is `null` (failed preload, post-write `invalidatePreload()`, or direct `repository.loadFiles()` callers). `CacheService.get(path)` also checks `if (this.preloaded)` without confirming `this._preloadedVaultId === vaultId`.
2. **Per-chunk `{ ...this.entities }` copies and reactive publishes**: Inside the `CHUNK_SIZE = 40` loop, `loadFiles()` allocates `const nextEntities = { ...this.entities }` on every single chunk (even when `changedInMemory === false` on a 100% cache-hit warm reconcile), assigns `this.entities = nextEntities` whenever a chunk changes memory (`ceil(N/40)` Svelte `$state` invalidations), and performs one further full spread copy + assignment for `_path`-based deletions at the end. For 10,000 files (250 chunks), that copies roughly 1.25 million key references (`O(N²/40)`) — or 2.5 million thrown away on a clean warm reconcile.

> **Premise correction from code inspection**: Issue #6504 states that each chunk's `this.entities = nextEntities` setter triggers `EntityStore.handleEntitiesUpdate` (full key diff) and mutates `titleAndAliasIndex` per chunk. Inspection of [entity-store.svelte.ts](../../apps/web/src/lib/stores/vault/entity-store.svelte.ts) and [entity-mutations.ts](../../apps/web/src/lib/stores/vault/entity-mutations.ts) shows that `VaultRepository.loadFiles()` writes directly to `repository.entities`, bypassing `EntityMutationService.set entities`. `EntityStore.handleEntitiesUpdate()` is **not** called per chunk during `loadFiles()` (it runs only from `EntityMutationService` writes and `EntityContentLoader.onMetadataRestored`). Likewise, `EntityStore` rebuilds `allEntities`, `graphEntities`, `inboundConnections`, and `titleAndAliasIndex` only on `CACHE_LOADED`, `SYNC_COMPLETE`, and `VAULT_SWITCHED` — not per chunk. Per-chunk `this.entities = nextEntities` assignments **do** still invalidate direct reactive readers of `vault.entities` (`$derived` views across Explorer, Map, Canvas, and Zen components) and drive the `O(N²/40)` object-spread cost. Mention-detector `O(L×E)` rebuilds are tracked separately under issue #6497 (`specs/6497-entity-mention-detector-perf/mini-spec.md`).

### Scope & Boundaries

- **In Scope**:
  - Add optional `getCachedEntitiesBulk?(vaultId: string): Promise<Map<string, { lastModified: number; entity: LocalEntity }>>` to `IFileIOAdapter` in [repository.svelte.ts](../../packages/vault-engine/src/repository.svelte.ts) (mirroring `setCachedEntitiesBulk?`), keyed by unprefixed relative file path (`fileEntry.path.join("/")`).
  - Implement `CacheService.getVaultEntries(vaultId)` in [cache.svelte.ts](../../apps/web/src/lib/services/cache.svelte.ts) and wire `fileIOAdapter.getCachedEntitiesBulk` in [adapters.svelte.ts](../../apps/web/src/lib/stores/vault/adapters.svelte.ts):
    - When `this.preloaded && this._preloadedVaultId === vaultId`, return unprefixed entries straight from memory (zero IDB reads and zero extra `preloadVault()` calls, keeping [vault-preload.spec.ts](../../apps/web/tests/performance/vault-preload.spec.ts) accurate).
    - Otherwise execute one bulk `entityDb.graphEntities.where("vaultId").equals(vaultId).toArray()` read and let errors reject so `VaultRepository.loadFiles()` falls back cleanly to OPFS.
  - Extract pure record/key mapping helpers (`parseKey`, `normalizePath`, `buildContentPreview`, `toCachedEntity`) out of `cache.svelte.ts` (currently 570 lines, above Constitution XIV's 500-line trigger) into sibling `apps/web/src/lib/services/cache-mapping.ts` so `cache.svelte.ts` shrinks rather than widening.
  - Fix `CacheService.get(path)` to check `this.preloaded && this._preloadedVaultId === vaultId` and return `this.preloaded.get(path) ?? null` without falling through to an individual Dexie lookup on a miss when that vault's snapshot is already loaded.
  - Update `VaultRepository.loadFiles()` to:
    - Read the bulk cache once before processing chunks (falling back to per-file `getCachedEntity` only when `getCachedEntitiesBulk` is not implemented on the adapter, and skipping cache reads to parse directly from OPFS if `getCachedEntitiesBulk` rejects).
    - Keep `EntitySchema.safeParse` on every cache hit (~50 ms per 10k entities — cheap and preserves corruption quarantine).
    - Stage chunk results in local `Map`/`Set` structures and publish updates + `_path` deletions together **at most once** at load completion via a single lazy `{ ...this.entities }` copy (0 copies and 0 setter writes when nothing changed or was deleted).
    - Keep `onProgress` firing per 40-file chunk (preserving progress stats, `SYNC_CHUNK_READY`, `EntityContentLoader` content tracking, `SearchIndexLifecycle` incremental indexing, and `cloud-backup-lifecycle`) and keep `setTimeout(resolve, 0)` yields between chunks.
  - Increment `this._currentLoadId++` inside `VaultRepository.clear()` so an in-flight load started before a vault switch cannot publish stale entities into the cleared repository before the next `loadFiles()` starts.
  - Add unit tests, a real cross-layer contract test (`VaultRepository` + `fileIOAdapter` + `CacheService` + `fake-indexeddb`), and extend [vault-preload.spec.ts](../../apps/web/tests/performance/vault-preload.spec.ts) to record per-file `cacheService.get` IDB fallback reads and `repository.entities` write count.
- **Out of Scope**:
  - Removing or weakening `EntitySchema.safeParse` on cache hits (explicitly kept).
  - Changing `setCachedEntitiesBulk` write batching (stays per 40-file chunk so cold loads still persist progress to cache if cancelled mid-load).
  - Modifying `EntityStore.handleEntitiesUpdate()`, `EntityIndexMaintainer`, or `entity-mention-detector.ts` (covered by #6497 and already uninvoked per chunk during `loadFiles()`).
  - Changing `VaultSyncCache.preload()` reuse policy or `WARM_RECONCILE_DELAY_MS`.
  - Any IndexedDB schema version change, OPFS layout change, migration, UI markup change, or public discovery-page change.
  - Introducing new third-party dependencies (`fake-indexeddb` is already installed in `apps/web` and `packages/vault-engine`).

### Acceptance Criteria

- [ ] On a cold load (0 cached rows), a partial warm load (new files absent from cache), and a direct `VaultRepository.loadFiles()` call with `fileIOAdapter`, zero per-file `entityDb.graphEntities.where("[vaultId+filePath]")` queries are issued; at most one bulk `where("vaultId").equals(vaultId).toArray()` read occurs (and zero extra IDB reads occur when `preloadVault(vaultId)` already populated `this.preloaded`).
- [ ] On a 200-file cold load via `VaultRepository.loadFiles()`, `repository.entities` setter runs **exactly once** (not 5 times) and includes all parsed entities.
- [ ] On a 200-file warm reconcile with zero changes and zero deletions, `repository.entities` keeps the exact same object reference with **zero** `{ ...this.entities }` copies and **zero** setter writes, while `onProgress` still fires once per 40-file chunk.
- [ ] Updates and `_path`-based deletions in the same load publish in **at most one** combined `this.entities` assignment; entities created in memory without `_path` and entities with a newer `updatedAt` edited mid-load are preserved.
- [ ] When `getCachedEntitiesBulk` rejects (IDB error/unavailable), `loadFiles()` logs one warning, does not call per-file `getCachedEntity`, parses all files from OPFS, and resolves with the complete entity map.
- [ ] When `getCachedEntitiesBulk` is absent (legacy adapter), `loadFiles()` falls back cleanly to per-file `getCachedEntity`.
- [ ] Corrupted cached records returned from the bulk cache fail `EntitySchema.safeParse`, emit the existing quarantine warning, and fall back to OPFS parse.
- [ ] Switching vaults (`clear()`) or starting a newer `loadFiles()` mid-load discards staged entities and skips deletion/cache cleanup without modifying `repository.entities`.
- [ ] `CacheService.get("v2:a.md")` still falls through to Dexie when `this.preloaded` holds `"v1"`, while `CacheService.get("v1:missing.md")` returns `null` directly from memory with no IDB query when `"v1"` is preloaded.
- [ ] `vault-preload.spec.ts` remains green and does not report a duplicate `preloadVault()` call from `getCachedEntitiesBulk`.
- [ ] Impacted-only verification gate passes (`test:changed`, listed cross-workspace consumer tests, `lint:changed`, scoped `svelte-check`, `fallow:audit`, and `codex-review` stamp).

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

**PR Size**: 1 single focused PR slice — 4 production files (including 1 small pure helper extraction to shrink `cache.svelte.ts`) + 5 test files (`9` files total, well within the `<= 15–20` file budget and a single vault-load/cache-read persistence surface).

- **Affected Packages / Files**:
  - [repository.svelte.ts](../../packages/vault-engine/src/repository.svelte.ts) (340 lines → ~365 lines; under Constitution XIV's 500-line trigger):
    - Extend `IFileIOAdapter` with optional `getCachedEntitiesBulk?(vaultId: string): Promise<Map<string, { lastModified: number; entity: LocalEntity }>>`.
    - In `loadFiles()`: perform one bulk cache lookup before chunk processing (with `try/catch` warning + `null` skip-cache fallback on rejection, and per-file `getCachedEntity` fallback only when the method is absent).
    - Replace per-chunk `nextEntities = { ...this.entities }` / `this.entities = nextEntities` with local `staged = new Map<string, { entity: LocalEntity; isHit: boolean }>()` and `foundIds = new Set<string>()`. If two files share an `entity.id` and the later one is a disk miss, overwrite the staged entry with `isHit: false`.
    - After the chunk loop (and checking `this._currentLoadId === loadId`), run a single `publishLoadResult()` pass against live `this.entities` that lazily allocates `nextEntities` on the first change or `_path` deletion, applies all three existing merge guards (identical cache hit, newer `updatedAt` in memory, empty content/lore preservation), assigns `this.entities = nextEntities` at most once, and removes deleted cache rows via `removeCachedEntity` best-effort.
    - In `clear()`: increment `this._currentLoadId++` before `this.entities = {}`.
  - `apps/web/src/lib/services/cache-mapping.ts` (**new**, ~65 lines):
    - Pure helpers extracted from `cache.svelte.ts`: `CONTENT_PREVIEW_VERSION`, `CONTENT_PREVIEW_LIMIT`, `buildContentPreview`, `parseKey`, `normalizePath`, `toCachedGraphEntity`, and `toUnprefixedVaultMap` (strips `${vaultId}:` safely via `startsWith` check).
  - [cache.svelte.ts](../../apps/web/src/lib/services/cache.svelte.ts) (570 lines → ~520 lines; **reduces** file size and maintains single responsibility as Dexie entity-cache gateway, justified under Constitution XIV):
    - Import pure helpers from `./cache-mapping`.
    - In `get(path)`: parse `vaultId` first; when `this.preloaded && this._preloadedVaultId === vaultId`, return `this.preloaded.get(path) ?? null` directly (no per-file Dexie miss query). Keep Dexie fallback when `this.preloaded` is `null` or belongs to another vault.
    - Add `getVaultEntries(vaultId: string)`: when `this.preloaded && this._preloadedVaultId === vaultId`, return `toUnprefixedVaultMap(vaultId, this.preloaded)`; otherwise execute a single `entityDb.graphEntities.where("vaultId").equals(vaultId).toArray()` read, map rows into an unprefixed `Map`, and **let errors reject** (do not mutate `this.preloaded` on this fallback path to avoid vault-switch races).
  - [adapters.svelte.ts](../../apps/web/src/lib/stores/vault/adapters.svelte.ts) (245 lines → ~250 lines; under 500 lines):
    - Add `getCachedEntitiesBulk: (vaultId) => cacheService.getVaultEntries(vaultId)` to `fileIOAdapter`.
  - [repository.test.ts](../../packages/vault-engine/src/repository.test.ts):
    - Add tests for bulk cache hit (0 `getCachedEntity` calls), cold/miss bulk cache (`getCachedEntitiesBulk` returns empty `Map`, 0 `getCachedEntity` calls), bulk cache rejection fallback to OPFS parse (0 `getCachedEntity` calls, 1 warning), single setter publish across >2 chunks, combined update + deletion in 1 assignment, zero spread copies on identical warm reconcile (spy on setter / check identity), concurrent edit (`updatedAt`) preservation at publish time, duplicate `id` miss overriding hit, and cancellation via `clear()` or overlapping `loadFiles()`.
  - [validation.test.ts](../../packages/vault-engine/tests/validation.test.ts):
    - Add bulk-cache corrupted-record quarantine test alongside the existing per-file test.
  - [cache.svelte.test.ts](../../apps/web/src/lib/services/cache.svelte.test.ts):
    - Add tests for `get()` short-circuiting misses to `null` (0 `entityDb.graphEntities.first` calls) when vault is preloaded, `get()` falling through to Dexie when a different vault is preloaded, `getVaultEntries()` reusing `this.preloaded` without calling `toArray()` or `preloadVault()`, `getVaultEntries()` stripping `${vaultId}:` cleanly (ignoring mismatched prefixes), `getVaultEntries()` issuing 1 `toArray()` read when not preloaded without mutating `this.preloaded`, and `getVaultEntries()` propagating Dexie errors.
  - [adapters.test.ts](../../apps/web/src/lib/stores/vault/adapters.test.ts):
    - Update `cacheService` mock with `getVaultEntries` and assert `fileIOAdapter.getCachedEntitiesBulk("v1")` delegates to `cacheService.getVaultEntries("v1")`.
  - `apps/web/src/lib/stores/vault/vault-load-cache.contract.test.ts` (**new** cross-layer contract test per overlay guardrail 10):
    - Wire real `VaultRepository(fileIOAdapter)` + real `CacheService` backed by `fake-indexeddb` via Dexie (reusing existing `fake-indexeddb` devDependency) to verify end-to-end key prefix/unprefix parity, cold-load 0 per-file lookups, warm-load hit reuse, corrupted cached record quarantine + OPFS fallback, and Dexie read failure fallback.
  - [vault-preload.spec.ts](../../apps/web/tests/performance/vault-preload.spec.ts):
    - Extend instrumentation to also track `cacheService.get` IDB slow-path hits (or `preloadVault` remains 1 call) during warm reload/reconcile and emit them alongside `VAULT_PRELOAD` output in `test-results/vault-preload.json`.

- **Blast-Radius Caller & Test Check** (all callers located via `rg`):
  - **Callers of `IFileIOAdapter`**:
    - `packages/vault-engine/src/repository.svelte.ts` (consumer)
    - `apps/web/src/lib/stores/vault/adapters.svelte.ts` (implementation — updated)
    - `packages/vault-engine/src/repository.test.ts` (mock — updated)
    - `packages/vault-engine/tests/validation.test.ts` (mock — updated)
  - **Callers of `VaultRepository.loadFiles()`**:
    - `apps/web/src/lib/stores/vault/sync-loader.ts:191` — consumes `onProgress(_chunk, current, total, newOrChanged)` (unchanged signature and per-chunk cadence). **Note**: `vault_sync_chunk` telemetry at `sync-loader.ts:234` reads `Object.keys(this.deps.repository.entities).length`, which during a cold load will report `0` until final publish; acceptable and noted (no change to `sync-loader.ts` needed unless desired later).
  - **Callers of `cacheService.get()`**:
    - `apps/web/src/lib/stores/vault/adapters.svelte.ts:48` (inside `fileIOAdapter.getCachedEntity`)
    - `apps/web/tests/cache-persistence.spec.ts:103,187` (reads a freshly written `e2e-vault-*` / `e2e-bulk-vault-*` vault ID that differs from the preloaded active vault — safe because `_preloadedVaultId !== vaultId` still falls through to Dexie).
  - **Impacted consumer tests not auto-selected by `test:changed`** (run explicitly in Section 4):
    - `apps/web/src/lib/stores/vault/sync-loader.test.ts`
    - `apps/web/src/lib/stores/vault/sync-cache.test.ts`
    - `apps/web/src/lib/stores/vault/sync-store.test.ts`
    - `apps/web/src/lib/stores/vault/lifecycle.test.ts`
    - `apps/web/src/lib/stores/vault.test.ts`
  - **Downstream consumers of `vault.entities` / `SYNC_CHUNK_READY`** (unaffected contracts):
    - `EntityContentLoader` (`entity-content-loader.svelte.ts:108`), `SearchIndexLifecycle` (`packages/search-orchestrator/src/search-index-lifecycle.ts:78`), `cloud-backup-lifecycle.ts:49` — all driven by `SYNC_CHUNK_READY` via `onProgress`, unchanged.
    - `EntityStore` (`entity-store.svelte.ts:227-236`) — rebuilds indexes on `CACHE_LOADED`, `SYNC_COMPLETE`, `VAULT_SWITCHED`, unchanged.

- **Data Contracts & State Flow**:
  - Svelte 5 `$state`: `VaultRepository.entities` remains `$state<Record<string, LocalEntity>>({})`, assigned at most once per `loadFiles()` call instead of once per 40-file chunk.
  - `CacheService`: owns `preloaded` and `_preloadedVaultId` (unchanged ownership; `getVaultEntries` does **not** mutate `this.preloaded` on its unpreloaded fallback path).
  - Persistence: IndexedDB (`CodexEntityDb.graphEntities`) and OPFS (authoritative markdown files). **No schema changes, no new stores, no migrations.**
  - Constructor DI: `VaultRepository(ioAdapter)` and `CacheService(measureClock)` retain existing constructor DI signatures.

- **UI Conventions**:
  - No UI markup, component, icon, or styling changes. (Progress bar continues updating from `syncStats` via `onProgress`.)

### Key Technical Decisions & Tradeoffs

- **Publish once at load completion vs coarser chunk cadence (e.g. every 500 entities)**: Publishing once eliminates `O(N²/K)` copying completely (exactly 1 copy when dirty, 0 when clean) and matches `EntityStore`, which already keeps `allEntities`, `graphEntities`, and `titleAndAliasIndex` unchanged until `SYNC_COMPLETE`. Coarser chunking would still do quadratic copying and mid-load reactivity invalidations for no user-visible benefit while `status === "loading"`.
- **Keep `onProgress` per 40-file chunk**: Preserves smooth progress reporting, `setTimeout(0)` main-thread yields, incremental `SYNC_CHUNK_READY` search/content tracking, and existing `repository.test.ts` expectations (`onProgress` called even when cache hits leave `repository.entities` identical).
- **Add `getVaultEntries(vaultId)` instead of calling `preloadVault(vaultId, { reuse: true })` from `adapters.svelte.ts`**: Calling `preloadVault` would record a second entry in `vault-preload.spec.ts` (which wraps `cacheService.preloadVault`), swallow Dexie errors into an empty `Map` (making failure indistinguishable from a cold empty vault), and risk mutating `this.preloaded` during fallback reads.
- **On bulk cache rejection, skip cache and parse OPFS (not per-file retry)**: If a single `where("vaultId").equals(vaultId).toArray()` fails, firing N individual `getCachedEntity` transactions (40 concurrent) produces an error storm against the same broken IndexedDB. OPFS is authoritative (Constitution V & #2619). Per-file `getCachedEntity` fallback is reserved strictly for legacy adapters that omit `getCachedEntitiesBulk`.
- **Do not mutate `this.preloaded` inside `getVaultEntries()` fallback**: Keeps `preloadVault` / `set` / `bulkSet` / `remove` / `clearVault` / `invalidatePreload` as the single lifecycle owner of `this.preloaded`, preventing a background fallback load for Vault A from overwriting Vault B's active preload snapshot.
- **Leave `EntitySchema.safeParse` unchanged**: Already benchmarked at ~50 ms per 10k entities and protects against corrupted IndexedDB records.
- **Extract pure helpers to `cache-mapping.ts` (Constitution XIV)**: `cache.svelte.ts` is already 570 lines; extracting pure key/row mapping helpers keeps the change strictly net-smaller and avoids duplicating row-shaping across `preloadVault`, `get`, and `getVaultEntries`.
- **Constitution check**: Compliant with Principles I (vault logic in `@codex/vault-engine`), II (TDD, success + failure paths), III (reuses existing Dexie index and `setCachedEntitiesBulk` convention; extracts shared mapper), V (OPFS remains authoritative, local-only), VIII (constructor DI preserved), X (coverage maintained/improved), XI (surgical, no unrelated refactors), XIV (`cache.svelte.ts` shrinks, `repository.svelte.ts` stays well under 500 lines).

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - _Warm open + reconcile_: `VaultFileLoader` calls `preloadVault(vaultId)` (1 bulk IDB read). Subsequent `loadFiles()` calls `getCachedEntitiesBulk(vaultId)` → reads from `this.preloaded` in memory (0 IDB reads), validates hits with `EntitySchema.safeParse`, finds 0 diffs and 0 deletions, allocates 0 copies, leaves `repository.entities` reference identical.
  - _Cold load_: `preloadVault(vaultId)` returns empty `Map` and sets `_preloadedVaultId = vaultId`. `getCachedEntitiesBulk(vaultId)` returns empty `Map` (0 per-file IDB queries). All files parse from OPFS, persist via `setCachedEntitiesBulk` per chunk, and publish to `repository.entities` in **one** assignment at completion.
- **Negative / Error Path**:
  - _Bulk cache read rejects_ (Dexie closed, quota/permission error, corrupt store): `loadFiles()` catches the rejection, logs one `console.warn`, sets `bulkCache = null` + `skipCacheForLoad = true`, skips per-file `getCachedEntity`, and parses directly from OPFS.
  - _Legacy adapter omits `getCachedEntitiesBulk`_: `loadFiles()` falls back cleanly to per-file `getCachedEntity(activeVaultId, filePath)`.
  - _Corrupted cached record_: `EntitySchema.safeParse` fails, logs the existing `[VaultRepository] Quarantined corrupted cached entity at <path>` warning, and falls through to OPFS read/parse.
  - _`removeCachedEntity` fails during cleanup_: existing `.catch(() => {})` continues suppressing cache deletion failure so load still succeeds.
  - _Cross-vault `cacheService.get`_: when `this.preloaded` belongs to `v1`, `get("v2:foo.md")` misses the `_preloadedVaultId === vaultId` guard and falls through to Dexie (preserving `cache-persistence.spec.ts`).
- **Cancellation / Edge Case**:
  - _New `loadFiles()` starts mid-load_: `_currentLoadId` increments; the superseded load returns `this.entities` without publishing staged entries or deleting cache rows.
  - _Vault switch (`clear()`) mid-load before next `loadFiles()` starts_: `clear()` increments `_currentLoadId++` and empties `this.entities`; the old load exits cleanly without re-populating Vault A's entities.
  - _Concurrent edit or in-memory creation during `setTimeout(0)` yields_: `publishLoadResult()` checks live `this.entities` at publish time, so newer `updatedAt` edits win and in-memory entities without `_path` survive deletion cleanup.
  - _Duplicate entity ID across two scanned files (hit then miss)_: later staged entry overwrites earlier one with `isHit: false`, so the fresh disk parse is published.
  - _Empty vault (0 markdown files)_: `bulkCache` is read once (or skipped), loop runs 0 times, existing `_path` entities are removed in a single assignment if present (otherwise 0 assignments), and `this.entities` is returned.
  - _Wrong-vault key prefix in `this.preloaded`_: `toUnprefixedVaultMap` only includes entries starting with `${vaultId}:`.

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (`<= 9` files, one persistence/cache-read surface):

- [ ] **Task 1: Tests first** — Add failing tests covering:
  - `packages/vault-engine/src/repository.test.ts`: bulk cache hit (0 `getCachedEntity` calls), empty bulk cache cold load (0 `getCachedEntity` calls), bulk cache rejection fallback to OPFS, single `entities` assignment across multiple chunks, combined update + delete in one copy, zero copies on identical warm reconcile, live `updatedAt` edit protection at publish time, duplicate ID miss overriding hit, and `clear()` cancelling an in-flight load.
  - `packages/vault-engine/tests/validation.test.ts`: corrupted record from `getCachedEntitiesBulk` quarantined and re-parsed from disk.
  - `apps/web/src/lib/services/cache.svelte.test.ts`: `get()` miss short-circuit for preloaded vault, `get()` Dexie fallthrough for non-preloaded vault, `getVaultEntries()` reuse vs single `toArray()` fallback without mutating `this.preloaded`, prefix stripping, and error propagation.
  - `apps/web/src/lib/stores/vault/adapters.test.ts`: `fileIOAdapter.getCachedEntitiesBulk` delegates to `cacheService.getVaultEntries`.
- [ ] **Task 2: Extract `cache-mapping.ts` & update `cache.svelte.ts` / `adapters.svelte.ts`** — Extract pure key/record helpers to `apps/web/src/lib/services/cache-mapping.ts`, add `getVaultEntries()`, guard `CacheService.get()` with `_preloadedVaultId === vaultId`, and expose `getCachedEntitiesBulk` on `fileIOAdapter`.
- [ ] **Task 3: Update `VaultRepository`** — Add `getCachedEntitiesBulk?` to `IFileIOAdapter`, perform a single bulk read with safe fallbacks, stage chunk entries and publish updates + deletions in one lazy assignment, and increment `_currentLoadId` in `clear()`. Keep `EntitySchema.safeParse`, `onProgress`, `setCachedEntitiesBulk`, and `setTimeout(0)` yields intact.
- [ ] **Task 4: Cross-layer contract test & perf spec instrumentation** — Add `apps/web/src/lib/stores/vault/vault-load-cache.contract.test.ts` (`VaultRepository` + `fileIOAdapter` + `CacheService` + `fake-indexeddb`) covering cold load, warm hit, corrupt quarantine, and IDB failure fallback. Extend `apps/web/tests/performance/vault-preload.spec.ts` to also record per-file IDB slow-path `get` calls (note: Playwright perf spec requires browser/preview build to execute).
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run the impacted-only commands in Section 4 (including the cross-workspace consumer tests listed in Section 2). Note explicitly whether the Playwright `vault-preload.spec.ts` run was executed or left to CI / manual preview.

---

## 4. Verification Gate

```bash
bun run test:changed
# Impacted cross-workspace consumer tests (not auto-selected by test:changed):
bun --cwd apps/web run test \
  src/lib/stores/vault/sync-loader.test.ts \
  src/lib/stores/vault/sync-cache.test.ts \
  src/lib/stores/vault/sync-store.test.ts \
  src/lib/stores/vault/lifecycle.test.ts \
  src/lib/stores/vault.test.ts
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # run in apps/web
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
# Optional (when preview build & Playwright browser are available):
# bun run --filter web test:performance -- vault-preload.spec.ts
```
