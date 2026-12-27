# Perf: Use `$state.raw` with Immutable Replacement for Entity Index Arrays (#6506) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In [entity-index-maintainer.svelte.ts](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/stores/vault/entity-index-maintainer.svelte.ts#L45-L52), `allEntities`, `allActiveEntities`, `graphEntities`, and `titleAndAliasIndex` are declared as deep `$state` proxies rather than `$state.raw`. On large vaults, Svelte 5 wraps each array (and any plain objects placed in it, including every `TitleAndAliasIndexEntry`) in a reactive `Proxy`, adding proxy-trap overhead across `flushPendingPatches` `.map()` passes, `incrementalAdd`/`incrementalUpdate` `.push()` and `.sort()` mutations, and every reader iteration. Switching these four arrays to `$state.raw` with immutable replacement removes the array-level proxy overhead and guarantees consistent reference-identity semantics on every index mutation.

### Scope & Boundaries

- **In Scope**:
  - Change `allEntities`, `allActiveEntities`, `graphEntities`, and `titleAndAliasIndex` in `EntityIndexMaintainer` from `$state` to `$state.raw`.
  - Replace all remaining in-place array mutations inside `EntityIndexMaintainer` (`incrementalAdd` and `incrementalUpdate`) with immutable array replacements.
  - Extract duplicated pure array and title/alias index helpers into a sibling module (`entity-index-helpers.ts`) so `entity-index-maintainer.svelte.ts` shrinks back below the 500-line Constitution XIV review trigger (currently 576 lines).
  - Avoid reassigning `allActiveEntities` during `flushPendingPatches` when a batch only patches draft entities (no active entity reference changes).
  - Update the existing unit test that explicitly asserts in-place mutation (`expect(index.allEntities).toBe(listBefore)`), and add Svelte 5 reactivity, edge, and failure-path tests plus a manual before/after micro-benchmark recipe.
- **Out of Scope**:
  - Changing `VaultRepository.entities` (`packages/vault-engine/src/repository.svelte.ts:44`) from `$state` to `$state.raw` — individual entity objects read from `repository.entities` remain deep proxies at source (see audit note in Section 2).
  - Changing `parentToChildren`, `labelIndex`, or `labelCounts` in `EntityIndexMaintainer` — not part of issue #6506 and not audited for `$state.raw` here.
  - Tightening the public TypeScript types from `LocalEntity[]` / `TitleAndAliasIndexEntry[]` to `readonly` arrays — deferred to avoid a wide consumer signature churn across 60+ reader files.
  - Removing `hostEntitySnapshot` / `sameEntityList` from `VaultViews` (`apps/web/src/lib/stores/vault/vault-views.ts:51-104`) — kept as harmless defence-in-depth for mock/external callers tested in `vault-views.test.ts:138-158`.
  - Changing lazy prose loading (`EntityContentLoader.applyLoadedContent`), `EntityStore` public getters, persistence (OPFS/IndexedDB), or any UI components.

### Acceptance Criteria

- [ ] `allEntities`, `allActiveEntities`, `graphEntities`, and `titleAndAliasIndex` are declared with `$state.raw` in `EntityIndexMaintainer`.
- [ ] Zero in-place mutations (`.push()`, `.sort()`, indexed writes `arr[i] = ...`) remain on those four class fields inside `EntityIndexMaintainer`; every mutation assigns a fresh array reference once per operation (and once for `titleAndAliasIndex` per entity add/update rather than `.filter()` assign + `.push()` + `.sort()`).
- [ ] `allEntities` and `graphEntities` remain independent array instances after `rebuildIndexes` and `incrementalAdd`.
- [ ] Content-only edits leave `graphEntities` and `graphStructureVersion` unchanged; draft-only content edits also leave `allActiveEntities` unchanged.
- [ ] Small batches (`<= REBUILD_ABOVE_CHANGES`) stay incremental (preserving list order, untouched entity object identities, and dirty-ID delta tracking without emitting a reset), while returning a new array reference for the modified index list.
- [ ] A real Svelte 5 reactive test (`$effect.root` + `flushSync`) confirms subscribers re-run on `rebuildIndexes`, `incrementalAdd`, `incrementalDelete`, `incrementalUpdate`, and `flushPendingPatches`, and do not re-run on accidental direct `.push()` mutation (confirming `$state.raw` semantics).
- [ ] A batch that throws part-way does not leak `pendingIndexReplacements` or `pendingGraphPatches` into the subsequent batch.
- [ ] `entity-index-maintainer.svelte.ts` is reduced below 500 lines via pure helper extraction (`entity-index-helpers.ts`).
- [ ] Reproducible Bun micro-benchmark numbers (N = 1,600 and N = 5,000 entities) comparing before/after wall-clock time are recorded in the PR description (no flaky wall-clock assertions in Vitest).
- [ ] All impacted tests and verification gates in Section 4 pass with zero errors.

---

## 2. Technical Plan (How & Where)

### Consumer Mutation Audit (All 4 Arrays)

A repository-wide audit was run using:

```bash
rg -n "\.(allEntities|allActiveEntities|graphEntities|titleAndAliasIndex)\b" apps/web/src --glob "!*.test.*"
```

Plus supplementary scans for destructuring, Svelte `bind:` directives, mutating array methods (`.push`/`.pop`/`.shift`/`.unshift`/`.splice`/`.sort`/`.reverse`), and `packages/*` consumers.

**Verdict: `$state.raw` with immutable replacement is safe for all four arrays (`allEntities`, `allActiveEntities`, `graphEntities`, and `titleAndAliasIndex`). Zero production consumers must be modified before switching.**

#### Key Evidence

1. **Production consumers scanned**: 66 files matched the regex in `apps/web/src`; after excluding the 2 unrelated namesakes in `apps/web/src` below, **64 files** in `apps/web/src` (4 store/maintainer files — `entity-index-maintainer.svelte.ts`, `entity-store.svelte.ts`, `vault-views.ts`, `vault.svelte.ts` — plus **60 consumer files**) and **2 files** in `packages/ai-engine` read these getters:
   - Unrelated namesakes excluded:
     - `apps/web/src/lib/services/cache.svelte.ts` (Dexie table `entityDb.graphEntities`)
     - `apps/web/src/lib/services/generators/generator-culture-naming.ts` (local `opts.allEntities` record)
     - `apps/web/src/lib/utils/entity-db.ts`, `packages/vault-engine/src/services/WorldService.ts`, `ActivityService.ts`, `packages/search-orchestrator/src/search-index-pipeline.svelte.ts` (Dexie table `graphEntities`)
     - `packages/adventure-engine/src/adventure-json/conversion-score.ts`, `packages/importer/src/oracle/analyzer.ts` (local `allEntities` variables)
2. **In-place array mutations outside `EntityIndexMaintainer`**: **None found.** All helper functions and components that reorder or filter copy first:
   - `sortEntities` (`apps/web/src/lib/components/table/entityTableSort.ts:76`): uses `[...entities].sort(...)`.
   - `SpeciesSelectionPanel.svelte:23-25`, `front-page-controller.ts:255-260`: `.filter(...).sort(...)` sorts the new array returned by `.filter()`.
   - `filterEntities` / `countEntityTypes` (`entityListFiltering.ts`), `buildEntityTree` (`entityTree.ts`), `buildParentCandidates` (`parent-picker-candidates.ts`), `computeVaultDistribution` (`vaultDistribution.ts`), `buildEntityTimeline` (`packages/chronology-engine/src/entity-timeline.ts`), `hasDegenerateSavedCoordinates` (`saved-coordinate-health.ts`), `GuestExporter.export` (`packages/vault-engine/src/services/GuestExporter.ts`), `buildVaultPromotionCandidates` (`adventure-vault-promotion.ts`), `ItemTableToolbar.svelte`, `PinLinker.svelte`, `GuestChatPanel.svelte`, `DetailStatusTab.svelte`, `EntityGmNotes.svelte`, `ZenContent.svelte`, `packages/ai-engine/src/context-retrieval-records.ts`, and `packages/ai-engine/src/context-retrieval-subject.ts` only iterate or build new arrays.
   - `web-vault-writer.ts:69`, `world-briefing-tools.ts:216`, `generator-vault-tools.ts:36`, `proposer.svelte.ts:405`, `context-manager.svelte.ts:221`, `world.svelte.ts:36`, and `guest-chat-tools.ts:56-57` either read or copy/`$state.snapshot()` the array.
3. **In-place entity object mutations by consumers**: **None found.**
   - No `bind:value={entity.*}` or property assignments on elements retrieved from `allEntities`, `allActiveEntities`, or `graphEntities`.
   - The only entity property writes found in `rg` are constructing/normalising brand-new objects (`adapters.svelte.ts:126-128`, `entities.ts:29,70,74`) or updating the separate cache preload map (`cache.svelte.ts:422`).
   - `EntityList.svelte:260-262` passes `newEntity` to `onSelect` (`EntityExplorer.svelte:16-25`), which only reads `entity.id`.
4. **Honest Svelte 5 proxy caveat (`VaultRepository.entities`)**:
   - `VaultRepository.entities` (`packages/vault-engine/src/repository.svelte.ts:44`) is still `$state<Record<string, LocalEntity>>({})`.
   - Therefore, `$state.raw` on the four index arrays removes the **array-level proxy** on all four lists and prevents Svelte from proxying plain `TitleAndAliasIndexEntry` objects (and plain entities in non-proxied/test inputs), **but does not strip existing proxies** from `LocalEntity` instances that were read out of `repository.entities` (nor `entry.labels`, which references `entity.labels`).
   - Making individual entity objects non-proxied requires auditing `VaultRepository.entities` and direct `vault.entities[id]` consumers (including `EntityContentLoader` lines 242 and 369) and is intentionally a separate future issue.
5. **Existing tests and subtle caller interactions (blast-radius check)**:
   - `apps/web/src/lib/stores/vault/entity-index-maintainer.test.ts:246-259`: **Will fail after this change and must be updated.** The test `"keeps a small batch incremental (negative: the list is not rebuilt)"` asserts `expect(index.allEntities).toBe(listBefore)` after a 2-entity title edit — relying on the old in-place assignment `this.allEntities[idx] = newEntity`.
   - `apps/web/src/lib/stores/vault/vault-views.test.ts:138-158`: Tests in-place `host.allEntities.push(...)` and `host.allEntities[idx] = ...` against a plain mock `host` object. Still passes because `VaultViews` retains `hostEntitySnapshot` + `sameEntityList`.
   - `apps/web/src/lib/services/guest-chat-tools.ts:54-73`: Captures `requestEntitiesRef = vault.allEntities ?? vault.entities` and throws `AbortError` if the reference changes mid-turn. Immutable replacement on `incrementalAdd` and `incrementalUpdate` closes a subtle gap where a small add or title edit previously mutated `allEntities` in place without invalidating `requestEntitiesRef`.
   - `apps/web/src/lib/stores/vault/entity-store.test.ts`: Assertions at lines 384-385, 405, 416, 457, and 1624-1625 already expect reference replacement on edits and reference stability on content-only/lazy-load no-ops — compatible as-is.
   - `packages/ai-engine/src/context-retrieval-records.ts` and `context-retrieval-subject.ts`: Only iterate `titleAndAliasIndex` read-only via `VaultMinimal`; zero contract change.

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `apps/web/src/lib/stores/vault/entity-index-helpers.ts` _(new)_: Pure helpers extracted from `EntityIndexMaintainer`:
    - `replaceOrAppendById<T extends { id: string }>(list: T[], item: T): T[]`
    - `appendTitleAndAliasEntries(target: TitleAndAliasIndexEntry[], entity: LocalEntity): boolean`
    - `sortTitleAndAliasIndex(entries: TitleAndAliasIndexEntry[]): TitleAndAliasIndexEntry[]`
    - `insertTitleAndAliasEntries(index: TitleAndAliasIndexEntry[], entity: LocalEntity): TitleAndAliasIndexEntry[]`
    - `replaceTitleAndAliasEntries(index: TitleAndAliasIndexEntry[], entityId: string, entity: LocalEntity): TitleAndAliasIndexEntry[]`
    - `collectUniqueLabels(entities: LocalEntity[]): string[]`
    - `indexFieldsChanged(oldEnt: LocalEntity, newEnt: LocalEntity): boolean` (moved from `entity-index-maintainer.svelte.ts`)
  - `apps/web/src/lib/stores/vault/entity-index-maintainer.svelte.ts` _(modified, 576 lines → ~450 lines)_:
    - Switch lines 45–47 and 52 to `$state.raw<LocalEntity[]>([])` and `$state.raw<TitleAndAliasIndexEntry[]>([])`.
    - Replace in-place mutations in `incrementalAdd`, `incrementalUpdate`, and `rebuildIndexes` with immutable replacement using `entity-index-helpers.ts`.
    - Guard `this.allActiveEntities` assignment in `flushPendingPatches` with a `let activeChanged = false` check so draft-only prose edits do not allocate or notify `allActiveEntities` subscribers.
  - `apps/web/src/lib/stores/vault/entity-index-maintainer.test.ts` _(modified)_:
    - Update the small-batch incremental test (lines 246–259) to verify reference replacement **and** incremental semantics (order preserved, untouched entity object identities preserved, `getMutationDeltaSince` reports dirty IDs without `reset: true`).
    - Add draft-only `allActiveEntities` stability test, single-entity add/update `titleAndAliasIndex` sorting and reference-replacement tests, and partial-batch throw recovery test.
  - `apps/web/src/lib/stores/vault/entity-index-maintainer.svelte.test.ts` _(new)_:
    - Real Svelte 5 reactivity tests using `$effect.root` + `flushSync` covering `allEntities`, `allActiveEntities`, `graphEntities`, and `titleAndAliasIndex` across `rebuildIndexes`, `incrementalAdd`, `incrementalDelete`, `incrementalUpdate`, and `flushPendingPatches`, plus negative check proving direct `.push()` does not fire `$state.raw` subscribers.
- **Impacted Cross-File Consumer Tests (run explicitly in Section 4)**:
  - `apps/web/src/lib/stores/vault/entity-store.test.ts`
  - `apps/web/src/lib/stores/vault/vault-views.test.ts`
  - `apps/web/src/lib/services/guest-chat-tools.test.ts`
- **Data Contracts & State Flow**:
  - Svelte 5 Runes: `allEntities`, `allActiveEntities`, `graphEntities`, and `titleAndAliasIndex` become `$state.raw`. `graphStructureVersion`, `parentToChildren`, `labelIndex`, and `labelCounts` remain `$state`.
  - Store facade: `EntityStore` (`entity-store.svelte.ts`) and `VaultViews` (`vault-views.ts`) expose getters returning the raw arrays directly — no API change.
  - Persistence: Purely transient in-memory secondary index. No IndexedDB, OPFS, `localStorage`, or schema migration changes.
- **UI Conventions**: Not applicable (no UI components modified).

### Immutable Replacement Patterns

- **`rebuildIndexes(entities)`**: Build fresh local `all`, `active`, `graph`, and `titleAndAlias` arrays via `appendTitleAndAliasEntries`, sort local `titleAndAlias` before assignment, then assign each `$state.raw` field once.
- **`incrementalAdd(entity)`**:
  - `this.allEntities = [...this.allEntities, entity];`
  - `this.graphEntities = [...this.graphEntities, entity];` (separate copy to keep `graphEntities !== allEntities`)
  - `if (entity.status !== "draft") this.allActiveEntities = [...this.allActiveEntities, entity];`
  - `this.titleAndAliasIndex = insertTitleAndAliasEntries(this.titleAndAliasIndex, entity);` (one copy, append title/aliases, sort only if added, single assignment)
- **`incrementalDelete(entity)`**: Already immutable (`.filter()` reassignment on all four arrays); no change to array replacement logic.
- **`incrementalUpdate(oldEntity, newEntity)`**:
  - `this.allEntities = replaceOrAppendById(this.allEntities, newEntity);`
  - `this.patchGraphEntity(newEntity);` (coalesced and flushed once in `flushPendingPatches`)
  - `allActiveEntities`:
    - `wasActive && !isActive`: `this.allActiveEntities = this.allActiveEntities.filter((e) => e.id !== id);`
    - `!wasActive && isActive`: `this.allActiveEntities = [...this.allActiveEntities, newEntity];`
    - `isActive`: `this.allActiveEntities = replaceOrAppendById(this.allActiveEntities, newEntity);`
    - `!wasActive && !isActive`: untouched (reference preserved).
  - `this.titleAndAliasIndex = replaceTitleAndAliasEntries(this.titleAndAliasIndex, id, newEntity);` (filters out old entries into a fresh local array, appends new title/aliases, sorts only if entries were added, assigns once).
- **`flushPendingPatches()`**:
  - `allEntities`: single `.map()` replacement when `pendingIndexReplacements.size > 0`.
  - `allActiveEntities`: build `nextActive` via `.map()` tracking `let activeChanged = false`; only assign `this.allActiveEntities = nextActive` if `activeChanged` is `true` (so draft-only prose edits avoid needless reassignment and subscriber notifications).
  - `graphEntities`: single `.map()` + append any unplaced entries to the fresh local `next` array, then assign `this.graphEntities = next` and call `bumpGraphStructureVersion()`.

### Key Technical Decisions & Tradeoffs

- **All 4 arrays at once vs. subset**: The consumer audit found zero external array or entity-object mutations across all 60 external `apps/web` consumers and 2 `packages/ai-engine` consumers, so converting all four together is safe and keeps `EntityIndexMaintainer` consistent (no half-raw, half-deep-proxied arrays).
- **Keep `LocalEntity[]` types (not `readonly`)**: Avoids a 60+ file mechanical type ripple across prop and helper signatures while delivering the full runtime benefit. Runtime `$state.raw` safety is proven by the audit and the `.svelte.test.ts` contract test.
- **Extract `entity-index-helpers.ts` now**: `entity-index-maintainer.svelte.ts` is 576 lines (already above the Constitution XIV 500-line review trigger). Removing the three duplicated title/alias construction loops and pure array helpers keeps the PR small (4–5 files total) while bringing the maintainer below 500 lines.
- **No flaky wall-clock test in Vitest**: CI timing varies too much for reliable millisecond assertions. Performance is verified via a reproducible Bun micro-benchmark run before and after the change (N = 1,600 and N = 5,000 entities) and recorded in the PR description.
- **PR Slice Budget**: Total non-mechanical files = 4–5 files (`entity-index-helpers.ts`, `entity-index-maintainer.svelte.ts`, `entity-index-maintainer.test.ts`, `entity-index-maintainer.svelte.test.ts`, plus optionally `entity-index-helpers.test.ts`). Single layer, zero UI/persistence changes — **1 single PR**.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - `rebuildIndexes`, `incrementalAdd`, `incrementalDelete`, `incrementalUpdate`, and `flushPendingPatches` each produce a fresh array reference for every modified index, preserve entity ordering and untouched entity object references, and trigger Svelte 5 `$effect` / `$derived` subscribers once per assignment.
- **Negative / Error Path**:
  - If `handleEntitiesUpdate` throws mid-batch (e.g. a malformed entity entry throws inside `incrementalUpdate`), the next `handleEntitiesUpdate` call clears `pendingIndexReplacements` and `pendingGraphPatches` at entry (lines 209–210) and must not leak stale replacements or patches from the failed batch.
  - Accidental in-place mutation (`index.allEntities.push(...)`) does **not** notify `$state.raw` subscribers — explicitly tested so future regressions cannot silently assume deep-proxy reactivity.
  - Calling `incrementalUpdate` for an `id` missing from `allEntities` or `allActiveEntities` appends it cleanly via `replaceOrAppendById` without mutating the previous array.
- **Cancellation / Edge Case**:
  - Content-only edits leave `graphEntities` and `graphStructureVersion` untouched.
  - Draft-only content or title edits leave `allActiveEntities` untouched (reference preserved).
  - Deleting an entity with empty/undefined `title`, `aliases`, or `labels`, or updating an entity from titled to empty title/aliases, produces a clean `titleAndAliasIndex` without sorting an empty addition unnecessarily.
  - Empty `oldMap` or `newMap` falls back to `rebuildIndexes(newMap)`.
  - Mid-turn vault edits during `guest-chat-tools` invalidate `requestEntitiesRef` and abort cleanly with `AbortError`.

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (4–5 files, well within the `<= 15–20` file budget):

- [ ] **Task 1: Baseline micro-benchmark** — Run a one-off Bun micro-benchmark on the unedited `EntityIndexMaintainer` at N = 1,600 and N = 5,000 entities covering (a) `rebuildIndexes`, (b) `flushPendingPatches` with 50 content-only edits, and (c) 3-entity `incrementalAdd` / `incrementalUpdate` batches with an active `$effect.root` reader. Record the baseline numbers for the PR description.
- [ ] **Task 2: Tests first (failing)** —
  - Update `apps/web/src/lib/stores/vault/entity-index-maintainer.test.ts` line 246–259 (`keeps a small batch incremental`) to assert a new `allEntities` reference while verifying order, untouched entity identities, and non-reset dirty-ID delta.
  - Add edge/negative tests in `entity-index-maintainer.test.ts`: draft-only prose edit preserves `allActiveEntities` reference; draft-to-draft title edit preserves `allActiveEntities` reference; `incrementalAdd`/`incrementalUpdate` keep `titleAndAliasIndex` sorted by descending length and replace its reference once; `replaceOrAppendById` fallback when entity ID is absent; failed mid-batch update does not leak pending patches into the next batch.
  - Create `apps/web/src/lib/stores/vault/entity-index-maintainer.svelte.test.ts` testing real Svelte 5 reactivity (`$effect.root` + `flushSync`) on all four arrays, including the negative check that direct `.push()` does not notify `$state.raw` subscribers.
- [ ] **Task 3: Pure helper extraction** — Create `apps/web/src/lib/stores/vault/entity-index-helpers.ts` containing `indexFieldsChanged`, `replaceOrAppendById`, `appendTitleAndAliasEntries`, `insertTitleAndAliasEntries`, `replaceTitleAndAliasEntries`, and `collectUniqueLabels` (keeping functions small and pure).
- [ ] **Task 4: Switch to `$state.raw` + immutable replacement** — Update `apps/web/src/lib/stores/vault/entity-index-maintainer.svelte.ts` to declare all four arrays with `$state.raw`, adopt the extracted helpers in `rebuildIndexes`, `incrementalAdd`, `incrementalDelete`, and `incrementalUpdate`, and skip `allActiveEntities` reassignment in `flushPendingPatches` when no active entity changed. Confirm file length is below 500 lines.
- [ ] **Task 5: Re-run micro-benchmark** — Re-run the Task 1 Bun micro-benchmark and record the before/after comparison (plus note the `VaultRepository.entities` proxy caveat) for the PR description.
- [ ] **Task 6: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 7: Verification gate** — Run every command in Section 4.

---

## 4. Verification Gate

```bash
bun run test:changed
# Explicitly run impacted consumer tests (not guaranteed to be auto-selected by test:changed):
bunx vitest run \
  src/lib/stores/vault/entity-index-maintainer.test.ts \
  src/lib/stores/vault/entity-index-maintainer.svelte.test.ts \
  src/lib/stores/vault/entity-store.test.ts \
  src/lib/stores/vault/vault-views.test.ts \
  src/lib/services/guest-chat-tools.test.ts # inside apps/web
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # inside apps/web
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
