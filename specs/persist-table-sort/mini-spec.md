# Persist Entity Table Sort Order Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In the Entity Table (`/table`), sorting via the phone Sort menu, desktop column headers, or Saved views is held only in memory inside `TableFilters`. Reloading or refreshing the page resets the table back to the default `Name (A to Z)` order, forcing users to re-apply their preferred sort on every visit.

### Scope & Boundaries

- **In Scope**:
  - Persist the active Entity Table sort state (`key` and `direction`) in `localStorage` on this device via the existing `UIPersistence` / `StorageLike` abstraction.
  - Restore the persisted sort state synchronously when `TableFilters` is initialised on `/table` load/refresh.
  - Save immediately whenever the sort changes via desktop column headers (`handleSort`), the phone Sort menu (`chooseSort`), or applying a Saved view that specifies `tableSort` (`handleApplyPreset`).
  - Remove the persisted key when resetting via **Reset to default** in Saved views (`handleResetFilters`).
  - Strictly validate loaded values against the six known `SortKey` values and `"asc" | "desc"` directions, falling back cleanly to `{ key: "title", direction: "asc" }` on missing, corrupt, invalid, or unreadable storage.
  - Keep `clearFilters()` unchanged (filters clear without modifying or clearing the saved sort).
  - Add thorough unit and route-level tests covering load, save, default fallback, corrupt/invalid fallback, reset/invalidation, throwing storage, and the production `browserStorage` default.
- **Out of Scope**:
  - Persisting search query, type/label filters, `showIncompleteOnly`, column filters, or audit panel state.
  - Changing which sort keys appear in the phone Sort menu (`SORT_CHOICES` currently exposes `title`, `type`, `connections`, `modified`; `labels` and `created` remain desktop-only).
  - Adding a new "clear sort" UI control (the table is always sorted by one column).
  - Syncing the table sort preference via Cloud Backup or vault files (it remains device-local, matching Explorer sort).
  - Scoping sort per vault (see Key Technical Decisions below).
  - Refactoring `parseTableSort` in `apps/web/src/lib/stores/view-presets.ts` (left untouched to preserve its lenient legacy `direction` coercion and minimise blast radius).
  - Modifying random tables (`/tables`), which are unrelated to the Entity Table (`/table`).

### Acceptance Criteria

- [ ] Sorting via a desktop column header (`EntityTable`), the phone Sort menu (`TableControls`), or applying a Saved view with `tableSort` writes the new `{ key, direction }` JSON object to `localStorage` under `codex_table_sort` immediately.
- [ ] Reloading/remounting `/table` restores the saved sort order immediately on first render, matching row order, desktop header `aria-sort` / sort arrow, and phone Sort menu `aria-checked="true"` indicator and direction note.
- [ ] All six `SortKey` values (`title`, `type`, `connections`, `labels`, `created`, `modified`) in both `"asc"` and `"desc"` directions round-trip cleanly.
- [ ] When `codex_table_sort` is missing, unreadable (throwing storage), malformed JSON, a non-object, or contains an unknown/removed `key` or missing/invalid `direction`, `/table` falls back to `{ key: "title", direction: "asc" }` without throwing and without overwriting storage on read.
- [ ] Clicking **Clear filters** / **Clear all filters** (`clearFilters`) does not change or remove the persisted sort.
- [ ] Applying a Saved view that omits `tableSort` preserves the current and persisted sort.
- [ ] Clicking **Reset to default** in Saved views (`handleResetFilters`) resets `sort` to `{ key: "title", direction: "asc" }` and removes `codex_table_sort` from storage.
- [ ] Storage write/remove failures (e.g. Safari private browsing or quota errors) do not throw; sorting and resetting continue to work in memory.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files** (8 files total — single PR slice, single persistence/UI surface):
  - `apps/web/src/lib/stores/ui/persistence.ts`: Add `TABLE_SORT: "codex_table_sort"` to `UI_STORAGE_KEYS`.
  - `apps/web/src/lib/stores/ui/persistence.test.ts`: Update the locked `UI_STORAGE_KEYS` snapshot test to include `"codex_table_sort"` (required — this test fails if the key list changes without updating it).
  - `apps/web/src/lib/components/table/entityTableSort.ts`: Export `SORT_KEYS` (readonly tuple of the 6 valid `SortKey` values), `DEFAULT_SORT_STATE` (`{ key: "title", direction: "asc" }`), and pure `parseSortState(raw: unknown): SortState | undefined` with strict key and direction validation.
  - `apps/web/src/lib/components/table/__tests__/entityTableSort.test.ts`: Add unit tests for `DEFAULT_SORT_STATE` and `parseSortState` covering all valid key/direction pairs and invalid shapes.
  - `apps/web/src/routes/(app)/table/table-filters.svelte.ts`: Inject optional `persistence: UIPersistence = new DefaultPersistence()` as the second constructor parameter (backward-compatible with all existing `new TableFilters()` and `new TableFilters(measure)` callers). Initialise `this.sort` synchronously in the constructor via `loadSort()`; call `saveSort(this.sort)` in `handleSort`, `chooseSort`, and `handleApplyPreset` (only when `s.tableSort` is defined); call `this.persistence.remove(UI_STORAGE_KEYS.TABLE_SORT)` in `handleResetFilters`.
  - `apps/web/src/routes/(app)/table/table-filters.svelte.test.ts`: Add comprehensive persistence tests (see Assertion Completeness below), including one test using the default `UIPersistence` / `browserStorage` seam backed by `window.localStorage`.
  - `apps/web/src/routes/(app)/table/TableControls.test.ts`: Isolate `localStorage` in `beforeEach` (otherwise the phone-menu sort test at line 66 leaks `type/asc` into the Escape-dismissal test at line 97, which asserts default `title/asc`), and add a test confirming phone Sort menu selection persists and restores `aria-checked="true"` on remount.
  - `apps/web/src/routes/(app)/table/page.route.test.ts`: Clear `codex_table_sort` in `beforeEach` (the existing selection-retention test clicks `entity-table-sort-title` at line 581, which will now write to `window.localStorage`), and add a route-level test confirming desktop header sorting persists and restores row order and `aria-sort` across remount.
- **Optional Documentation Micro-Update** (not required by Constitution VII since there is no new UI control):
  - `apps/web/src/lib/content/help/entity-table.md`: Optionally add one sentence under `## Sorting` noting that the table remembers your sort order on this device across reloads (and that **Reset to default** in Saved views returns it to Name A to Z).
- **Unchanged Files** (verified during exploration — no edits needed):
  - `apps/web/src/routes/(app)/table/+page.svelte` (already constructs `new TableFilters(performance.measure)` and passes `filters.sort`, `filters.handleSort`, and `filters` to `EntityTable` and `TableControls`).
  - `apps/web/src/routes/(app)/table/+page.ts` (already sets `ssr = false; prerender = false;`).
  - `apps/web/src/routes/(app)/table/TableControls.svelte`, `TablePhoneMenu.svelte`, `EntityTable.svelte`, `TableViewPresets.svelte`.
  - `apps/web/src/lib/stores/view-presets.ts` (its private `parseTableSort` coerces invalid/missing `direction` to `"asc"` for legacy saved views; leave untouched to stay surgical).

### Blast-Radius Caller Check

All callers of `TableFilters`, `entityTableSort`, and `UI_STORAGE_KEYS` were grepped across `apps/` and `packages/`:

- `TableFilters` callers:
  - `apps/web/src/routes/(app)/table/+page.svelte` — passes `(performance.measure)`; compatible with optional 2nd parameter.
  - `apps/web/src/routes/(app)/table/TableControls.test.ts` — **impacted** (shared `localStorage` leakage between tests; update `beforeEach` and add phone-menu persistence test).
  - `apps/web/src/routes/(app)/table/TableFilterBar.test.ts` — calls `new TableFilters()`; unaffected by sort state, though clearing `localStorage` is unnecessary if tests never sort.
  - `apps/web/src/routes/(app)/table/table-filters.svelte.test.ts` — **impacted** (add persistence tests; clear `localStorage` if using default seam).
- `UI_STORAGE_KEYS` callers:
  - `apps/web/src/lib/stores/ui/persistence.test.ts` — **impacted** (hard-locked sorted array of all `UI_STORAGE_KEYS` values must add `"codex_table_sort"`).
- `entityTableSort` callers:
  - `EntityTable.svelte`, `EntityTableRow.svelte`, `TableViewPresets.svelte`, `TableControls.svelte`, `table-data.ts`, `view-presets.ts`, `entityTableSort.test.ts`, `EntityTable.test.ts` — additive exports only (`SORT_KEYS`, `DEFAULT_SORT_STATE`, `parseSortState`); no breaking changes.

### Data Contracts & State Flow

- **Storage key**: `UI_STORAGE_KEYS.TABLE_SORT = "codex_table_sort"` (device-wide `localStorage`, via `UIPersistence` defaulting to the lazy, SSR-safe `browserStorage` in `apps/web/src/lib/utils/runtime-deps.ts`).
- **Persisted JSON schema**:
  ```json
  { "key": "modified", "direction": "desc" }
  ```
  where `key` is strictly one of `SORT_KEYS = ["title", "type", "connections", "labels", "created", "modified"] as const` and `direction` is strictly `"asc" | "desc"`.
- **Reactivity**: `TableFilters.sort` remains a Svelte 5 `$state<SortState>` initialised synchronously in the constructor with `this.loadSort()`. All reads flow directly through existing `$derived` expressions in `+page.svelte`, `TableControls.svelte`, and `EntityTable.svelte`.
- **Migration**: None required. This is a single new additive `localStorage` key with zero IndexedDB, OPFS, or vault schema changes.
- **Read/Write flow**:
  - **Construct (`new TableFilters(...)`)**: `this.persistence.read(UI_STORAGE_KEYS.TABLE_SORT, parseStoredSort, { ...DEFAULT_SORT_STATE })`, where `parseStoredSort` runs `JSON.parse(raw)`, passes the value to `parseSortState`, and throws if `undefined` so `UIPersistence.read` logs a warning and returns the default copy. Always returns a fresh `{ key, direction }` object so `DEFAULT_SORT_STATE` is never mutated.
  - **Write (`handleSort`, `chooseSort`, `handleApplyPreset` with `s.tableSort`)**: Updates `this.sort` and calls `this.persistence.write(UI_STORAGE_KEYS.TABLE_SORT, this.sort)` immediately inside the `measure` update callback (for `handleApplyPreset`, immediately after `this.sort = { ...s.tableSort }`, persisting the freshly copied object).
  - **Reset (`handleResetFilters`)**: Calls `this.resetFilterValues()`, sets `this.sort = { ...DEFAULT_SORT_STATE }`, and calls `this.persistence.remove(UI_STORAGE_KEYS.TABLE_SORT)`.
  - **No-op on sort (`clearFilters`, `handleApplyPreset` without `s.tableSort`)**: Neither modifies `this.sort` nor touches storage.

### UI Conventions

- No new UI controls, styles, or icons are introduced. Existing Tailwind 4 semantic tokens, Iconify utility classes (`icon-[lucide--*]`), and Svelte 5 Runes remain unchanged.

### Key Technical Decisions & Tradeoffs

- **Reuse `UIPersistence` + `UI_STORAGE_KEYS` instead of ad-hoc `localStorage` calls**: `UIPersistence` already provides constructor-based `StorageLike` DI (defaulting to lazy, SSR-safe `browserStorage`), `try/catch` protection around `getItem`/`setItem`/`removeItem` and JSON parsing, and warning logs. Passing `persistence: UIPersistence = new DefaultPersistence()` mirrors `ExplorerUIStore` (`apps/web/src/lib/stores/ui/explorer-ui.svelte.ts`) and sibling UI stores.
- **Device-wide key rather than per-vault key**: Matches `ExplorerUIStore` (`codex_explorer_sort_key` / `codex_explorer_sort_direction`). The six sortable columns are identical across every vault (unlike `codex-solo-table-pins:${vaultId}`, which stores vault-specific entity IDs), and device-wide avoids boot-timing races because `TableFilters` is instantiated before `vault.activeVaultId` finishes initialising. Tradeoff: switching vaults keeps the same sort order, which is consistent with the Explorer sidebar.
- **Single JSON key (`codex_table_sort`) rather than two separate keys**: Keeps `key` and `direction` atomic (cannot pair a column from one write with a stale direction from another), validates both fields together, and adds only one entry to `UI_STORAGE_KEYS`.
- **No write-back on corrupted read**: `loadSort()` stays side-effect free on mount; corrupt entries warn and fall back to default until the user next sorts (overwrites with valid JSON) or resets (removes key).
- **`removeItem` on `handleResetFilters` vs `setItem` on explicit sort**: Resetting to default removes the key (clean invalidation and minimal storage footprint), whereas explicitly sorting/toggling back to `title/asc` writes `{ "key": "title", "direction": "asc" }` so it overwrites any previously stored sort. Both reload to `title/asc`.
- **Leave `view-presets.ts` `parseTableSort` untouched**: `view-presets.ts` intentionally coerces missing/unknown `direction` values to `"asc"` for backwards compatibility with saved presets, whereas `codex_table_sort` requires strict validation of both `key` and `direction`. Sharing code across both would risk altering saved-preset parsing or widening PR scope.
- **Constructor hydration instead of `$effect`**: Reading `localStorage` in the constructor ensures zero flash of unsorted/default order on reload and works in pure unit tests without flushing reactive effects. Safe because `/table` has `ssr = false` and `browserStorage` guards `typeof localStorage === "undefined"`.
- **PR slice budget**: 7–8 files total (including tests) within a single persistence/UI surface — well within the `<= 15–20` non-mechanical file budget, so one PR slice suffices.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - User sorts by `modified` descending via desktop header or phone Sort menu → `codex_table_sort` stores `{"key":"modified","direction":"desc"}` → page reloads → `TableFilters` hydrates `{ key: "modified", direction: "desc" }` synchronously → rows, `aria-sort`, header icon, and phone Sort menu reflect it immediately.
  - User clicks `modified` again to toggle ascending → `codex_table_sort` updates to `{"key":"modified","direction":"asc"}`.
  - User clicks a Saved view with `tableSort` → updates and persists that sort.
  - User clicks **Reset to default** in Saved views → resets to `{ key: "title", direction: "asc" }` and removes `codex_table_sort`.
  - User clicks **Clear filters** → clears filters while keeping the saved sort intact.
- **Negative / Error Path**:
  - Malformed JSON (e.g. `"{bad"`), non-object JSON (`"null"`, `"[]"`, `"42"`, `"\"title\""`), unknown or removed `key` (e.g. `{"key":"status","direction":"asc"}`), missing `direction` (`{"key":"modified"}`), invalid `direction` (`{"key":"modified","direction":"up"}`), or wrong field types (`{"key":123,"direction":"asc"}`) → `UIPersistence.read` catches, calls `console.warn`, and returns `{ key: "title", direction: "asc" }`.
  - `storage.getItem`, `storage.setItem`, or `storage.removeItem` throws (Safari private mode, blocked storage, `QuotaExceededError`) → caught by `UIPersistence` (and `browserStorage`); logs warning (for `UIPersistence`) without throwing, and in-memory sorting/resetting still works.
  - Guest mode (`/table` in a published world): works transparently and stores only generic column/direction tokens (`title`/`modified`/`asc`/`desc`) — zero entity names, vault IDs, or private data.
- **Cancellation / Edge Case**:
  - SSR / non-browser environment where `localStorage` is `undefined` → `browserStorage.getItem` returns `null`, `setItem`/`removeItem` no-op; `TableFilters` uses `{ key: "title", direction: "asc" }`.
  - Desktop-only sort (`labels` or `created`) persisted, then reloaded on a phone viewport → `EntityTable` still sorts by `labels` / `created`; the phone Sort menu safely shows none of its 4 options checked without crashing, and picking any phone option switches and persists cleanly.
  - Browser-back pagination (`EntityTable.svelte` `sessionStorage` key `codex.entity-table.page.${vaultId}`): because `filters.sort` is already hydrated before `rows` is first derived, pagination restores against the already-sorted row order.
  - Empty vault or missing vault: `TableFilters` still hydrates safely without writing anything.

### Constitution Check

- **II (TDD)**: Failing tests written first for helper, store, and route layers covering success and negative/error paths.
- **III (Simplicity & YAGNI)**: Reuses existing `UIPersistence`, `UI_STORAGE_KEYS`, `browserStorage`, and `StorageLike`; no new third-party dependencies or abstractions.
- **V (Privacy & Client-Side Processing)**: Device-local `localStorage` only; stores only a public column key and `"asc" | "desc"` direction; zero remote traffic or vault identifiers.
- **VII (User Documentation)**: Transparent persistence of an existing control — no new article or `FeatureHint` required; optional single-sentence note in `entity-table.md`.
- **VIII (Dependency Injection)**: Constructor-based optional `UIPersistence` parameter defaulting to `new DefaultPersistence()` (`browserStorage`).
- **XIII (Discovery Intent Governance)**: Not applicable (`/table` is an authenticated/app route, not a public discovery page).
- **XIV (Bounded Responsibility)**: All touched source files remain well below 500 lines (`entityTableSort.ts` ~145 lines, `table-filters.svelte.ts` ~275 lines, `persistence.ts` ~98 lines).

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (`<= 8` files, one persistence/UI surface):

- [ ] **Task 1: Tests first (`entityTableSort`, `persistence`, `TableFilters`)** — Add failing tests in:
  - `apps/web/src/lib/stores/ui/persistence.test.ts` (include `"codex_table_sort"` in the locked key list).
  - `apps/web/src/lib/components/table/__tests__/entityTableSort.test.ts` (`DEFAULT_SORT_STATE`, `SORT_KEYS`, and `parseSortState` with `it.each` over all 6 keys × 2 directions plus invalid shapes).
  - `apps/web/src/routes/(app)/table/table-filters.svelte.test.ts` (Assertion Completeness for `codex_table_sort`):
    - Loading all 6 keys × 2 directions (`it.each`).
    - Default fallback on missing key (`null`) with no write on mount.
    - Immediate save on `handleSort`, `chooseSort` (both descending-first and toggle branches), and `handleApplyPreset` with `tableSort`.
    - No write or removal on `clearFilters` or `handleApplyPreset` without `tableSort`.
    - `handleResetFilters` resets `sort` to default and calls `removeItem("codex_table_sort")`.
    - Corrupt JSON, non-object JSON, unknown/removed `key`, missing `direction`, invalid `direction`, and non-string field types all warn and fall back to default.
    - Throwing `getItem`, `setItem`, and `removeItem` do not throw and keep in-memory sorting/resetting working.
    - Default production seam test (no injected `UIPersistence`): seed `window.localStorage` directly with `codex_table_sort`, instantiate `new TableFilters()`, verify hydration, sort, and assert `window.localStorage.getItem("codex_table_sort")` updated (clear `window.localStorage` in `beforeEach`/`afterEach`).
- [ ] **Task 2: Storage key & sort parser** — Add `TABLE_SORT: "codex_table_sort"` to `UI_STORAGE_KEYS` in `apps/web/src/lib/stores/ui/persistence.ts`, and export `SORT_KEYS`, `DEFAULT_SORT_STATE`, and strict `parseSortState` from `apps/web/src/lib/components/table/entityTableSort.ts`.
- [ ] **Task 3: Wire persistence into `TableFilters`** — Update `apps/web/src/routes/(app)/table/table-filters.svelte.ts` with optional `persistence: UIPersistence = new DefaultPersistence()`, synchronous `loadSort()` in constructor, `saveSort()` on `handleSort`/`chooseSort`/`handleApplyPreset` (when `s.tableSort` is present), and `persistence.remove(UI_STORAGE_KEYS.TABLE_SORT)` in `handleResetFilters`.
- [ ] **Task 4: Route & control tests (and test isolation)** —
  - Update `apps/web/src/routes/(app)/table/TableControls.test.ts` to clear `window.localStorage` in `beforeEach` and verify selecting a sort from the phone Sort menu persists to `codex_table_sort` and renders `aria-checked="true"` after remounting.
  - Update `apps/web/src/routes/(app)/table/page.route.test.ts` to clear `codex_table_sort` in `beforeEach` and verify clicking a desktop column header persists to `codex_table_sort` and restores both row order and `aria-sort` after remounting.
- [ ] **Task 5: Optional Help note** — Optionally add one sentence under `## Sorting` in `apps/web/src/lib/content/help/entity-table.md` noting that the table remembers your sort order on this device across reloads (and that **Reset to default** in Saved views resets it).
- [ ] **Task 6: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 7: Verification gate** — Run the impacted-only commands in Section 4.

---

## 4. Verification Gate

```bash
bun run test:changed
# Explicitly confirm impacted callers run if not auto-selected by test:changed:
bunx vitest run src/lib/stores/ui/persistence.test.ts src/lib/components/table/__tests__/entityTableSort.test.ts src/routes/\(app\)/table/table-filters.svelte.test.ts src/routes/\(app\)/table/TableControls.test.ts src/routes/\(app\)/table/page.route.test.ts
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # inside apps/web
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
