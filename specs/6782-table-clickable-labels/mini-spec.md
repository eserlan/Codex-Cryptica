# Table View: Click-to-Filter Labels and Graph Filter Parity (#6782) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Issue #6781 unified read-only clickable entity labels across Explorer rows, `DetailHeader`, and `ZenSidebar` around `LabelBadge.svelte`, `label-filter-action.ts`, and `explorerUIStore.toggleLabelFilter` (which also backs `graph.activeLabels`). Table View (`/table`) was left out because `TableFilters.labelFilters` remained a separate table-local `$state<Set<string>>`, `EntityTableRow.svelte` rendered custom inline `<button>` pills instead of `LabelBadge.svelte`, and `canFilterLabelsInCurrentView` explicitly disabled label filtering on `/table`. As a result:

1. Table row label chips lack #6781's shared accessible name, `aria-pressed`, `Ctrl`/`Cmd` multi-label toggle, direct `stopPropagation` on `click`/`mousedown`, and contrast-safe active styling (`text-theme-on-primary`, `hover:underline`, `focus-visible:ring-theme-on-primary`).
2. Label filters do not carry over between Graph/Explorer and Table View within the same vault (despite a stale comment in `page.route.test.ts:102` stating they do).
3. Opening `ZenModeModal` or `DetailHeader` on `/table` disables clickable labels even though Table View supports label filtering.
4. Neither `explorerUIStore` nor `TableFilters` clears label filters on vault switch unless `GraphStore.init()` has already run, risking stale filters leaking across vaults.

### Current `#label` Search & Autocomplete Audit (#2354)

Verified in `apps/web/src/lib/components/table/EntityTableSearch.svelte` and `EntityTableSearch.test.ts`:

- `#` and `@` prefixes trigger case-insensitively deduplicated suggestions from `vault.allEntities` (with legacy `tags` fallback), capped at 10 items.
- ArrowUp / ArrowDown / Enter / Tab / Escape navigation, click selection, and free-text query preservation already work.
- Complete `#label` / `@label` tokens typed into the input are automatically extracted into `labelFilters` (additive multi-label AND) and stripped from `searchQuery`.
- **Gap**: `TableControls.svelte` binds `bind:labelFilters={filters.labelFilters}`, which writes to the disconnected table-local set rather than `explorerUIStore.labelFilters`. Re-backing `TableFilters.labelFilters` onto `explorerUIStore.labelFilters` closes this gap with zero changes to `EntityTableSearch.svelte`.
- **Gap**: `TableFilterBar.svelte` remove (`×`) buttons currently call `filters.toggleLabel(label)`. Switching `toggleLabel` to #6781 single-click replace semantics would turn removing one chip from a multi-label set into replacing the set with that chip; `TableFilterBar.svelte` must call a dedicated `filters.removeLabel(label)` method instead.

### Scope & Boundaries

- **In Scope**:
  - Re-back `TableFilters.labelFilters` onto the existing `explorerUIStore.labelFilters` singleton (mirroring `GraphStore.activeLabels`), with constructor DI defaulting to `explorerUIStore`.
  - Replace inline label chip buttons in `EntityTableRow.svelte` with `LabelBadge.svelte` and helpers from `label-filter-action.ts` (O(1) per chip, zero entity scans/fetches).
  - Delegate `TableFilters.toggleLabel(label, isMulti)` to `explorerUIStore.toggleLabelFilter(label, isMulti)` and add `TableFilters.removeLabel(label)` for `TableFilterBar.svelte` `×` pills.
  - Enable `canFilterLabelsInCurrentView` for `/table` and `/table/*` so `DetailHeader` and non-popout `ZenModeModal` / `ZenSidebar` opened from `/table` work against the same `explorerUIStore.labelFilters` state.
  - Ensure vault-switch isolation globally (`layout-bootstrap.svelte.ts` clears `explorerUIStore.labelFilters` on `VAULT_SWITCHED`) and locally (`/table/+page.svelte` calls `filters.resetForVaultChange()` when `vault.activeVaultId` switches).
  - Preserve existing sorting, pagination, bulk selection, `#label` search/autocomplete, `searchQuery`, `typeFilters` (still table-local), `showIncompleteOnly`, and `columnFilters`.
  - Regression tests for filtering, Graph↔Table parity, click/mousedown isolation, keyboard/a11y contract, multi-label removal, and vault-switch cleanup.
- **Out of Scope**:
  - Parallel filter stores, URL query-param routing, or navigating away from `/table` on label click.
  - Sharing `typeFilters` with `graph.activeCategories` (remains isolated, as asserted by `page.route.test.ts`).
  - Timeline View label filtering parity (`timelineStore.labelFilters` stays separate; `canFilterLabelsInCurrentView` still returns `false` for `/timeline`).
  - Unifying `AND` (`filterEntities`) vs `OR`/`AND` (`graph.labelFilterMode`) or case-sensitivity differences between `entityListFiltering.ts` and `useGraphSync.ts` (parked below).
  - Adding inline label chips to the mobile (`< md`) table card layout (labels remain accessible via Zen Mode when tapping a row).
  - Editing `LabelBadge.svelte`, `EntityTableSearch.svelte`, or `VaultDistributionChart.svelte` unless a Svelte 5 getter/setter binding quirk appears during implementation.

### Acceptance Criteria

- [ ] Desktop label chips in `EntityTableRow.svelte` render via `LabelBadge.svelte` with exact-label filtering, `aria-pressed`, accessible label (`Filter by label #x` / `Clear filter for label #x`), `hover:underline`, and contrast-safe `focus-visible:ring-theme-on-primary` on active chips.
- [ ] Clicking a row label chip stays in `/table`, updates `explorerUIStore.labelFilters` (and therefore `graph.activeLabels`), and keeps `searchQuery`, `typeFilters`, `showIncompleteOnly`, `columnFilters`, sorting, and pagination working correctly (pagination resets to page 1 on filter change, matching existing `EntityTable` behaviour).
- [ ] Normal click replaces the label selection (or clears when sole active label); `Ctrl+Click` / `Cmd+Click` toggles multi-label selection, matching #6781. Existing `#label` search/autocomplete stays additive (multi-label).
- [ ] Active label filters appear in `TableFilterBar.svelte`; clicking `×` removes only that label (`removeLabel`), leaving other active labels, free-text search, and type filters intact; `Clear all filters` clears both table-local filters and `explorerUIStore.labelFilters`.
- [ ] Switching between Graph (`/`) and Table (`/table`) within the same vault preserves active label filters in both directions.
- [ ] Switching vaults clears `explorerUIStore.labelFilters` (even if `GraphStore.init()` never ran) and resets table-local filters (`searchQuery`, `typeFilters`, `showIncompleteOnly`, `columnFilters`, `activeAuditPresetId`) while preserving persisted sort order — zero stale filters leak across vaults.
- [ ] Clicking or pressing mouse down on a label chip stops propagation (`click` and `mousedown`) and never selects the row, opens Zen Mode, navigates, or enters label editing; mouse, touch, and keyboard (`Enter`/`Space`) all activate filtering.
- [ ] Per-chip rendering is strictly O(1) (`Set.has`, `Set.size`, string interpolation) with zero per-chip entity scans or fetches.
- [ ] `DetailHeader` and non-popout `ZenModeModal` / `ZenSidebar` opened on `/table` render interactive `LabelBadge` chips bound to `explorerUIStore.labelFilters`; standalone popouts and `/timeline` stay read-only.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

**Single PR Slice** — **7 production files + 6 test files = 13 files total** (~280–400 added lines), strictly 1 architectural layer (`apps/web` UI + existing `explorerUIStore`). Within the `<= 15–20` non-mechanical files / `<= ~1,200` added lines budget.

#### Production Files (7)

1. `apps/web/src/lib/components/labels/label-filter-action.ts` _(78 lines → ~74 lines)_:
   - Remove `pathname === "/table" || pathname.startsWith("/table/")` from the early-return `false` guard in `canFilterLabelsInCurrentView`.
   - Add `pathname === "/table" || pathname.startsWith("/table/")` to the supported routes returning `true` (alongside `/`, `""`, `/guest/*`).
   - Keep `isPopout === true` and `/timeline` / `/timeline/*` returning `false`.
2. `apps/web/src/routes/(app)/table/table-filters.svelte.ts` _(287 lines → ~315 lines)_:
   - Inject optional `explorerUI: Pick<ExplorerUIStore, "labelFilters" | "toggleLabelFilter" | "removeLabelFilter" | "clearLabelFilters"> = explorerUIStore` as the 3rd constructor parameter (keeps existing `new TableFilters(measure, persistence)` call sites valid).
   - Replace `labelFilters = $state<Set<string>>(new Set());` with a reactive proxy matching `GraphStore.activeLabels`:
     ```ts
     get labelFilters(): Set<string> {
       return this.explorerUI.labelFilters;
     }
     set labelFilters(value: Set<string>) {
       this.explorerUI.labelFilters = value;
     }
     ```
   - Update `toggleLabel = (label: string, eventOrMulti?: MouseEvent | boolean) => { ... }` (or `toggleLabel = (label: string, isMulti = false)` with `EntityTableRow` passing `Boolean(event.ctrlKey || event.metaKey)` — prefer the explicit boolean signature so `TableFilters` stays DOM-event-free and clean!). Calls `this.explorerUI.toggleLabelFilter(label, isMulti)` inside `this.measure("table_filter", ...)`.
   - Add `removeLabel = (label: string) => { this.measure("table_filter", () => { this.explorerUI.removeLabelFilter(label); }); };`.
   - Add `resetForVaultChange = () => { this.resetFilterValues(); };` (clears table-local filters + `this.explorerUI.clearLabelFilters()` without removing persisted `TABLE_SORT`).
   - Keep `resetFilterValues()` setting `this.labelFilters = new Set()` (which delegates to `explorerUI.labelFilters = new Set()`).
   - Keep `typeFilters`, `searchQuery`, `showIncompleteOnly`, `columnFilters`, `activeAuditPresetId`, `sort` unchanged.
3. `apps/web/src/routes/(app)/table/+page.svelte` _(269 lines → ~285 lines)_:
   - Track `let previousVaultId: string | null = null;` (non-reactive plain variable, initialised outside `$effect`).
   - Add `$effect`: when `vaultId` changes from a non-null `previousVaultId` to a different `vaultId`, call `filters.resetForVaultChange()`. Update `previousVaultId = vaultId`. (On initial load where `previousVaultId === null`, do **not** clear `explorerUIStore.labelFilters`, preserving filters carried in from Graph/Explorer!)
   - Update `onFilterLabel` passed to `<EntityTable>` to `(label: string, event?: MouseEvent) => filters.toggleLabel(label, Boolean(event?.ctrlKey || event?.metaKey))`.
4. `apps/web/src/routes/(app)/table/TableFilterBar.svelte` _(132 lines → ~132 lines)_:
   - In `{#snippet labelChips()}`, change `onclick={() => filters.toggleLabel(label)}` to `onclick={() => filters.removeLabel(label)}`.
   - Keep existing `data-testid="entity-table-label-filter"`, `aria-label="Remove {label} filter"`, and `focus-visible:ring-2` styling untouched.
5. `apps/web/src/lib/components/table/EntityTable.svelte` _(419 lines → ~421 lines, under 500-line trigger)_:
   - Widen prop type `onFilterLabel?: (label: string, event?: MouseEvent) => void;`.
   - Keep `activeLabels?: Set<string>` (or widen to `ReadonlySet<string>`) and forward `{onFilterLabel}` and `{activeLabels}` to `EntityTableRow`.
6. `apps/web/src/lib/components/table/EntityTableRow.svelte` _(343 lines → ~345 lines)_:
   - Import `LabelBadge` from `#lib/components/labels/LabelBadge.svelte` and `isLabelFilterActive` from `#lib/components/labels/label-filter-action.js`.
   - Widen prop type `onFilterLabel?: (label: string, event?: MouseEvent) => void;` and `activeLabels?: ReadonlySet<string>`.
   - Compute `const entityLabels = $derived(getEntityLabels(entity));` once (reused for both `chips` and `extraChips` instead of calling `getEntityLabels` twice).
   - Render each chip with:
     ```svelte
     <LabelBadge
       label={chip}
       active={isLabelFilterActive(activeLabels, chip)}
       activeCount={activeLabels?.size ?? 0}
       onFilter={onFilterLabel
         ? (label, event) => onFilterLabel(label, event)
         : undefined}
     />
     ```
   - Keep `+{extraChips}` overflow counter as a non-interactive `<span>`.
   - Remove the custom inline chip `<button>` / `<span>` markup and obsolete `chatty` colour branch.
7. `apps/web/src/routes/(app)/layout-bootstrap.svelte.ts` _(372 lines → ~375 lines)_:
   - Inside the existing `vaultEventBus.subscribe` `if (event.type === "VAULT_SWITCHED")` branch (line 97, where `explorerUIStore` is already imported), call `explorerUIStore.clearLabelFilters();`.
   - Guarantees cross-vault cleanup even if `GraphStore.init()` has never executed (e.g., landing directly on `/table`, `/map`, or `/timeline` and switching vaults).

_(No changes required to `LabelBadge.svelte`, `TableControls.svelte`, `EntityTableSearch.svelte`, `DetailHeader.svelte`, `ZenSidebar.svelte`, `ZenView.svelte`, `ZenModeModal.svelte`, or `GraphStore` — all already consume `LabelBadge` / `canFilterLabelsInCurrentView` / `explorerUIStore.labelFilters` directly.)_

#### Test Files (6)

1. `apps/web/src/lib/components/labels/label-filter-action.test.ts` — update `/table` and `/table/view` expectations from `false` to `true`; confirm `/timeline`, `/timeline/era-1`, and `isPopout: true` stay `false`.
2. `apps/web/src/lib/components/entity-detail/DetailHeader.labels.test.ts` — add `/table` test verifying interactive `LabelBadge` buttons render and update `explorerUIStore.labelFilters` while keeping `/timeline` read-only.
3. `apps/web/src/routes/(app)/table/table-filters.svelte.test.ts` — cover DI `ExplorerUIStore` proxy parity, single-click replace / sole toggle-off / `isMulti` toggle, `removeLabel` removing only one chip, `clearFilters` clearing shared labels, and `resetForVaultChange` clearing filters while keeping persisted sort.
4. `apps/web/src/routes/(app)/table/TableFilterBar.test.ts` — cover removing one label pill from a multi-label set (`{"hero", "noble"}`) without dropping the other label or `searchQuery`/`typeFilters`.
5. `apps/web/src/lib/components/table/__tests__/EntityTable.test.ts` — update filter-chip test for `LabelBadge` (`data-testid="label-badge-filter"`), `(label, event)` callback signature, `click` + `mousedown` `stopPropagation` isolating from row selection and `openEntity`, keyboard `Enter`/`Space` activation, active `aria-pressed` / `aria-label` (singular vs multi), `hover:underline` + `focus-visible:ring-theme-on-primary` classes, and read-only fallback when `onFilterLabel` is omitted.
6. `apps/web/src/routes/(app)/table/page.route.test.ts` — add tests for:
   - Graph↔Table label parity via `explorerUIStore.labelFilters` / `graph.activeLabels` (both directions on mount and click), while keeping `typeFilters` isolated from `graph.activeCategories`.
   - Clicking a table row label chip keeps the user in `/table`, updates `TableFilterBar`, preserves `searchQuery` and `typeFilters`, supports `Ctrl+Click` multi-label, and resets pagination to page 1.
   - `#label` search token / autocomplete writes through `filters.labelFilters` to `explorerUIStore.labelFilters` and is removable via `TableFilterBar` `×`.
   - Switching `vault.activeVaultId` resets `filters` and clears `explorerUIStore.labelFilters` so no stale labels leak across vaults (without losing persisted sort).

### Blast-Radius Caller & Test Check

- **Callers of `canFilterLabelsInCurrentView`**: `DetailHeader.svelte` and `ZenModeModal.svelte` — both automatically gain clickable labels on `/table`, where `explorerUIStore.labelFilters` now drives the visible table rows. `/timeline` and standalone popouts stay `false`.
- **Callers of `EntityTableRow.svelte`**: only `EntityTable.svelte`.
- **Callers of `EntityTable.svelte`**: only `routes/(app)/table/+page.svelte` and `EntityTable.test.ts`.
- **Callers of `TableFilters`**: `routes/(app)/table/+page.svelte`, `TableControls.svelte`, `TableFilterBar.svelte`, and their test files. Note `TableControls.svelte` passes `bind:labelFilters={filters.labelFilters}` — verify Svelte 5 getter/setter binding works cleanly in `page.route.test.ts` (fallback: pass `onLabelFilterChange={(next) => (filters.labelFilters = next)}` explicitly if needed).
- **Existing tests relying on old testid / single-arg spy**: `rg -n "entity-table-row-label-filter" apps/web/src/` returned only `EntityTableRow.svelte` (zero external consumers or tests). `EntityTable.test.ts:145` currently asserts `expect(onFilterLabel).toHaveBeenCalledWith("hero")`; update to match `(label, expect.any(MouseEvent))`.
- **No cross-package, worker, proxy, persisted schema, or GM-only secrecy boundary changes**: `explorerUIStore.labelFilters` is transient in-memory UI state; guest mode displays only labels already visible on entities.

### Data Contracts & State Flow

- **Shared reactive state**: `explorerUIStore.labelFilters` (`$state<Set<string>>`, transient session state — zero IndexedDB / OPFS / `localStorage` change, zero migration).
- **Graph parity**: `graph.activeLabels` (getter/setter on `explorerUIStore.labelFilters`).
- **Explorer parity**: `EntityList` derives `labelFilters = $derived(explorerUIStore.labelFilters)`.
- **Table parity**: `TableFilters.labelFilters` (getter/setter on `explorerUIStore.labelFilters`).
- **Table-local state**: `searchQuery`, `typeFilters`, `showIncompleteOnly`, `columnFilters`, `activeAuditPresetId` remain on `TableFilters`. `sort` continues persisting under `UI_STORAGE_KEYS.TABLE_SORT`.
- **Vault switch lifecycle**:
  1. `vaultEventBus` emits `VAULT_SWITCHED` → `layout-bootstrap.svelte.ts` calls `explorerUIStore.clearLabelFilters()`.
  2. In `/table/+page.svelte`, `$effect` detects `previousVaultId !== null && previousVaultId !== vaultId` → calls `filters.resetForVaultChange()`.
  3. On `Graph`, existing DOM `"vault-switched"` listener continues clearing labels/categories when initialised.

### UI & Accessibility Conventions

- Reuse `LabelBadge.svelte` verbatim: native `<button type="button">`, Svelte 5 Runes (`$props`, `$derived`), Tailwind 4 semantic tokens (`border-theme-primary`, `bg-theme-primary`, `text-theme-on-primary`, `border-theme-accent/30`, `bg-theme-accent/10`, `text-theme-text`), Iconify only (zero `lucide-svelte`).
- Contrast-safe active state already built into `LabelBadge.svelte`: `hover:underline`, `focus-visible:ring-2`, `focus-visible:ring-theme-on-primary focus-visible:ring-offset-1 focus-visible:ring-offset-theme-primary`.
- Event isolation already built into `LabelBadge.svelte`: `e.stopPropagation()` on both `onclick` and `onmousedown`.
- Accessible naming & state: `aria-label` (`Filter by label #x` / `Clear filter for label #x`), `aria-pressed={active}`, `title={filterAriaLabel}`.
- Unchanged table header/filter-bar wording in plain British English.

### Key Technical Decisions & Tradeoffs

- **Getter/setter proxy on `TableFilters` rather than two-way `$effect` syncing**: Mirrors `GraphStore.activeLabels`, guarantees a single source of truth with zero effect loops, stale frames, or drift between Graph, Explorer, and Table.
- **Keep `typeFilters` isolated from `graph.activeCategories`**: #6782 targets label filter parity; `page.route.test.ts` explicitly guards `typeFilters` isolation.
- **Reuse `LabelBadge.svelte` directly (dropping the custom `chatty` chip colour)**: Eliminates duplicate chip markup, inherits #6781's audited contrast/a11y/propagation contract automatically, and keeps Table rows visually consistent with `DetailHeader` and `ZenSidebar`.
- **Two-layer vault-switch cleanup (`layout-bootstrap` + `/table` `$effect`)**: `layout-bootstrap` prevents stale `explorerUIStore.labelFilters` even when `GraphStore` was never initialised; `/table`'s `$effect` also resets table-local filters and protects route-level tests that mount `/table` without layout bootstrap.
- **Do not clear `explorerUIStore.labelFilters` on initial `/table` mount (`previousVaultId === null`)**: Essential so navigating from Graph (`/`) with an active label filter to Table (`/table`) preserves that filter.

### Failure, Edge & Cancellation Paths

- **Positive path**: Clicking or pressing `Enter`/`Space` on `#merchant` in an `EntityTableRow` sets `explorerUIStore.labelFilters = Set(["merchant"])`, updates `graph.activeLabels`, renders `#merchant` active in `TableFilterBar` and matching rows, keeps the user on `/table`, and resets pagination to page 1.
- **Replace / toggle-off / multi-label paths**:
  - Active `{"noble"}`, normal click `#merchant` → `{"merchant"}` (replaces).
  - Active `{"merchant"}`, normal click `#merchant` → `{}` (clears).
  - Active `{"noble"}`, `Ctrl+Click` / `Cmd+Click` `#merchant` → `{"noble", "merchant"}` (multi-label).
  - Active `{"noble", "merchant"}`, clicking `×` on `#noble` in `TableFilterBar` → `{"merchant"}` (preserves `#merchant`).
  - Active `{"noble"}`, typing `#merchant` in `EntityTableSearch` → `{"noble", "merchant"}` (additive, strips `#merchant`, preserves free-text).
- **Click / event isolation paths**:
  - Clicking or `mousedown` on a `LabelBadge` inside `EntityTableRow` stops propagation; does not toggle row checkbox/selection (`onToggleSelect`), does not open Zen Mode (`openEntity`), does not navigate, and does not open label editing.
  - Clicking `+{extraChips}` does nothing (plain non-interactive `<span>`).
- **Vault-switch negative path**:
  - Active `{"merchant"}` and `typeFilters = {"character"}` on vault `v1`, then switch to `v2` (even without visiting Graph) → `explorerUIStore.labelFilters` is empty, `filters.typeFilters` / `searchQuery` / `columnFilters` are cleared, and persisted sort order stays intact.
- **Unsupported surface / omitted callback path**:
  - `EntityTable` rendered without `onFilterLabel` → `LabelBadge` falls back to inert `<span>` with no filter `<button>`.
  - `DetailHeader` / `ZenModeModal` on `/timeline` or standalone Zen popout → stays read-only.
- **Empty-result recovery**:
  - Combining a label filter with incompatible free-text or type filter shows the existing `EmptyState` with `Clear filters` CTA, which clears both local filters and `explorerUIStore.labelFilters`.

### Open Design Choices (for confirmation)

1. **Row chip click semantics**: Plan delegates normal clicks to `explorerUIStore.toggleLabelFilter(label, isMulti)` (replaces on plain click, multi-toggles on `Ctrl`/`Cmd`) to match #6781 and Graph/Explorer exactly, while keeping `#label` search additive and `TableFilterBar` `×` calling `removeLabel`. Alternative: keep plain row clicks additive (diverges from #6781 and Graph).
2. **`chatty` label colour override**: Switching `EntityTableRow` to `LabelBadge.svelte` drops the special `theme-secondary` pill styling for the literal label `"chatty"` so all chips share one semantic style. Confirm no product requirement mandates keeping it distinct.
3. **Mobile (`< md`) table rows**: Plan keeps the Labels column `hidden md:table-cell` as today; mobile users access clickable `LabelBadge` chips inside `ZenModeModal` (now enabled on `/table`). Confirm whether inline mobile label chips are out of scope.

---

## 3. Tasks & Execution Sequence (When)

**Single PR Slice** — **13 files** (7 production + 6 test), **~280–400 added lines**, 1 architectural layer (`apps/web` UI + existing `explorerUIStore`).

- [ ] **Task 1: Tests first — route guard, `TableFilters`, and `TableFilterBar`** — Update `label-filter-action.test.ts` (`/table` returns `true`, `/timeline` & popout stay `false`), extend `table-filters.svelte.test.ts` (`explorerUIStore` proxy, DI, `isMulti`, `removeLabel`, `resetForVaultChange`), and extend `TableFilterBar.test.ts` (multi-label single removal).
- [ ] **Task 2: Update guard, `TableFilters`, `TableFilterBar`, and `layout-bootstrap`** — Edit `label-filter-action.ts`, `table-filters.svelte.ts`, `TableFilterBar.svelte`, and `layout-bootstrap.svelte.ts`.
- [ ] **Task 3: Tests first — `EntityTableRow`, `DetailHeader` on `/table`, and `/table` route integration** — Update `EntityTable.test.ts` (`LabelBadge`, `(label, event)`, `stopPropagation` on `click`/`mousedown`, `Enter`/`Space`, active contrast/a11y, read-only fallback), extend `DetailHeader.labels.test.ts` (`/table` interactive vs `/timeline` read-only), and extend `page.route.test.ts` (Graph↔Table parity, `#label` search parity, pagination reset, vault-switch reset, `typeFilters` isolation).
- [ ] **Task 4: Wire `EntityTable`, `EntityTableRow`, and `/table/+page.svelte`** — Replace inline chips in `EntityTableRow.svelte` with `LabelBadge.svelte`, widen `onFilterLabel` signature in `EntityTable.svelte`, and wire `resetForVaultChange` + `event` modifier forwarding in `apps/web/src/routes/(app)/table/+page.svelte`. Check `EntityTable.svelte` stays under 500 lines and verify Svelte 5 `bind:labelFilters` works cleanly.
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run the impacted-only checks in Section 4.

---

## 4. Verification Gate

```bash
# Pre-PR size check (target: <= 15-20 non-mechanical files, <= ~1,200 added lines, 1 layer):
git diff --shortstat origin/staging...HEAD

# Impacted-only tests (plus consumer tests for shared helpers/components)
bun run test:changed
bunx vitest run \
  apps/web/src/lib/components/labels/label-filter-action.test.ts \
  apps/web/src/lib/components/labels/LabelBadge.test.ts \
  apps/web/src/lib/components/entity-detail/DetailHeader.labels.test.ts \
  apps/web/src/lib/components/table/__tests__/EntityTable.test.ts \
  apps/web/src/lib/components/table/__tests__/EntityTableSearch.test.ts \
  apps/web/src/routes/\(app\)/table/table-filters.svelte.test.ts \
  apps/web/src/routes/\(app\)/table/TableFilterBar.test.ts \
  apps/web/src/routes/\(app\)/table/TableControls.test.ts \
  apps/web/src/routes/\(app\)/table/page.route.test.ts \
  apps/web/src/lib/stores/graph.test.ts \
  apps/web/src/lib/stores/ui/explorer-ui.test.ts

# Lint & scoped type-check
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error

# Fallow audit & codex-review stamp
bun run fallow:audit
# Run codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```

---

### Follow-Up Notes (Parked Tangents)

- `entityListFiltering.ts` matches `labelFilters` case-sensitively (`effectiveLabels.includes(f)`) and with `AND`, whereas `useGraphSync.ts` matches case-insensitively and defaults `graph.labelFilterMode` to `OR` — consider unifying in a separate issue.
- `vault/bootstrap.ts` emits DOM `"vault-switched"` while `vault/lifecycle.ts` emits `vaultEventBus` `VAULT_SWITCHED`; consolidating vault-switch listeners onto one bus would reduce future drift.
- `EntityTable.svelte` is 419 lines (approaching the 500-line Constitution XIV review trigger); keep this PR's delta minimal.
