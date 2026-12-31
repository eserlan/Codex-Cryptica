# Vault: Apply Existing Label Filters by Clicking Entity Labels (#6781) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Entity labels displayed on read-only chips inside the vault currently behave inconsistently: Explorer list rows (`EntityListItem`) already toggle `explorerUIStore.labelFilters`, whereas entity detail headers (`DetailHeader`) and Zen Mode sidebars (`ZenSidebar`) render inert `LabelBadge` text. Users viewing an entity on Graph or Entity Explorer views should be able to click any displayed read-only entity label chip (for example `#merchant`) to apply the vault's existing label filter in place without routing away or introducing a second search mechanism.

### Scope & Boundaries

- **In Scope**:
  - Shared pure helper (`label-filter-action.ts`) wrapping the existing `explorerUIStore.toggleLabelFilter` contract, active-state lookup, accessible labelling, and route/surface availability guard.
  - Shared `LabelBadge.svelte` extension with optional `active` and `onFilter` props (native `<button type="button">` sibling to the existing remove button, falling back to plain read-only `<span>` when filtering is unavailable).
  - Wiring supported internal vault surfaces where `explorerUIStore.labelFilters` (and its `graph.activeLabels` proxy) is active:
    - `DetailHeader.svelte` (inside `EntityDetailPanel.svelte`, when on a Graph or Explorer-backed surface).
    - `ZenSidebar.svelte` (via `ZenView.svelte`, `ZenModeModal.svelte`, and `EmbeddedEntityView.svelte` — modal or Explorer workspace only, never standalone popouts).
    - `EntityListItem.svelte` (aligning its existing label pill buttons to the shared helper, accessible name, `aria-pressed`, and focus-visible styling).
  - Distinct visual hover/focus-visible/active states, mouse/touch/keyboard (`Enter`/`Space`) support, and event isolation (`stopPropagation` on both `click` and `mousedown`).
  - Regression tests covering shared activation, replacement/preservation semantics, click isolation, keyboard/a11y contract, and unsupported/negative views.
- **Out of Scope**:
  - Public-facing label navigation (`PublicLabelChip.svelte`, marketing/share/directory routes — #2762).
  - Table View row label click parity (`EntityTableRow.svelte` / `tableFilters.labelFilters` — follow-up to #2354).
  - Timeline View label filtering parity (`timelineStore.labelFilters` is separate from `explorerUIStore.labelFilters`; detail panel chips stay read-only on `/timeline`).
  - Front Page cards (`EntityCard.svelte`), Canvas nodes (`EntityNode.svelte`), hover tooltips (`GraphTooltip.svelte`), and the unused legacy `NodeReadModal.svelte`.
  - Editing/adding tag controls (`LabelInput.svelte`, `EntityLabelSuggestions.svelte`, `AliasInput.svelte`).
  - Changing label-matching case sensitivity between `entityListFiltering.ts` and `useGraphSync.ts` (documented below as a known follow-up; keep existing matching semantics unchanged).
  - Navigating to a separate search page or creating a parallel filter store.

### Acceptance Criteria

- [ ] Clicking a displayed read-only label chip on a supported Graph or Entity Explorer surface immediately sets that exact label on `explorerUIStore.labelFilters` (and therefore `graph.activeLabels`, which proxies to it), keeping the user in the current view.
- [ ] A normal click replaces any previous label selection with that exact label, or clears it when that label is already the sole active label filter; `Ctrl+Click` / `Cmd+Click` preserves multi-label toggle behaviour matching existing `EntityListItem` and `GraphStore.toggleLabelFilter` semantics.
- [ ] Compatible filters (`graph.activeCategories`, `graph.labelFilterMode`, Explorer `searchQuery`, Explorer `typeFilters`, `showDraftsOnly`, `allowedTypes`) remain intact when a label chip is clicked.
- [ ] Clicking a label chip to filter is strictly isolated from enclosing entity click/selection handlers and from the label's remove button (`stopPropagation` on click and pointer/mouse down; no nested `<button>` inside `<button>`).
- [ ] Every filterable label chip renders as a native `<button type="button">` supporting mouse, touch, and keyboard (`Enter`/`Space`), exposes `aria-pressed={active}` and an accessible label (`Filter by label #merchant` / `Clear filter for label #merchant`), and shows visible hover, focus-visible, and active states.
- [ ] On unsupported views (standalone Zen popout, `/timeline`, `/table`, `/map` without Explorer sidebar, Front Page cards, Canvas nodes, Graph tooltip), label chips remain non-interactive read-only text with no filter button, misleading hover affordance, or silent mutation of `explorerUIStore.labelFilters`.
- [ ] Clicking a label chip inside `ZenModeModal` (where the filtered Graph/Explorer sits behind the modal) keeps Zen Mode open, applies the filter, updates the chip's active state, and triggers a brief toast confirmation so the action ends visibly (Style Guide Principle 5).

---

## 2. Technical Plan (How & Where)

### Internal Vault Surface Inventory

| Surface / Component                                         | Current Label Rendering                              | Filter Store                                          | Decision in #6781                                                                                                                                                                                                     |
| ----------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `explorer/EntityListItem.svelte`                            | Inline `<button>` (top 2 labels, uppercase)          | `explorerUIStore.labelFilters`                        | **In scope**: reuse shared helper, add `aria-label`, `aria-pressed`, `focus-visible` ring; keep `{label.toUpperCase()}` text to avoid breaking existing tests.                                                        |
| `entity-detail/DetailHeader.svelte`                         | `LabelBadge.svelte` (read-only + optional remove)    | `explorerUIStore.labelFilters` / `graph.activeLabels` | **In scope**: pass `active` + `onFilter` when `canFilterLabelsInCurrentView(...)` is `true` (e.g. `/`, `/guest/[publishId]`, or any route while Explorer sidebar is open except separate-filter views).               |
| `zen/ZenSidebar.svelte` (via `ZenView.svelte`)              | `LabelBadge.svelte` (read-only + optional remove)    | `explorerUIStore.labelFilters` / `graph.activeLabels` | **In scope**: accept optional `activeLabels` + `onFilterLabel` props. Active in `EmbeddedEntityView` and non-popout `ZenModeModal` on supported routes; read-only when `isPopout` is `true` or on unsupported routes. |
| `labels/LabelBadge.svelte`                                  | `<span>` + optional sibling remove `<button>`        | Props only (DI)                                       | **In scope**: add optional `active?: boolean` and `onFilter?: (label: string, event: MouseEvent) => void` props; render sibling `<button type="button">` when `onFilter` is provided, plain `<span>` otherwise.       |
| `world/EntityCard.svelte` (`FrontPageEntities.svelte`)      | Inert `<span>` chips inside full-card overlay button | None (Front Page has no label filter UI)              | **Unsupported (keep read-only)**: avoids inventing a parallel filter or navigating away from Front Page.                                                                                                              |
| `graph/GraphTooltip.svelte`                                 | Inert `<span>` inside `pointer-events-none` tooltip  | N/A                                                   | **Non-interactive (keep read-only)**: hover tooltips cannot receive clicks or keyboard focus.                                                                                                                         |
| `canvas/EntityNode.svelte`                                  | Inert `<span>` chips on canvas nodes                 | None (Canvas has no label filter UI)                  | **Unsupported (keep read-only)**.                                                                                                                                                                                     |
| `table/EntityTableRow.svelte`                               | Read-only label chips                                | `tableFilters.labelFilters` (separate store)          | **Out of scope**: follow-up to #2354.                                                                                                                                                                                 |
| `timeline/` + `DetailHeader` on `/timeline`                 | `DetailHeader` `LabelBadge`                          | `timelineStore.labelFilters` (separate store)         | **Unsupported (keep read-only)**: do not silently mutate `explorerUIStore.labelFilters` while user is looking at `/timeline`.                                                                                         |
| `modals/NodeReadModal.svelte`                               | Inert `#label` `<span>` chips                        | N/A                                                   | **Out of scope**: legacy modal with no active UI call sites (only `window-globals.ts` / `modal-ui.svelte.ts`).                                                                                                        |
| `labels/LabelInput.svelte`, `EntityLabelSuggestions.svelte` | Editable input / add-suggestion buttons              | `vault.addLabel`                                      | **Out of scope**: editing controls, not read-only display chips.                                                                                                                                                      |

### Architecture & Touchpoints

- **Affected Packages / Files** (8 production files + 5 test files = **13 files total**, single architectural layer: `apps/web` UI + existing `explorerUIStore`):
  1. `apps/web/src/lib/components/labels/label-filter-action.ts` _(new, ~55 lines)_:
     - `isLabelFilterActive(activeLabels: ReadonlySet<string> | undefined, label: string): boolean` — returns `Boolean(activeLabels?.has(label))` (matching existing `EntityListItem.svelte` and `LabelFilter.svelte`).
     - `getLabelFilterAriaLabel(label: string, active: boolean, activeCount = 1): string` — returns `Clear filter for label #${label}` when `active && activeCount === 1`, else `Filter by label #${label}`.
     - `canFilterLabelsInCurrentView(opts: { pathname: string; isPopout?: boolean; isExplorerOpen?: boolean; isExplorerWorkspace?: boolean }): boolean`:
       - Returns `false` if `isPopout` is `true`.
       - Returns `false` if `pathname` is `/table` (or `/table/*`) or `/timeline` (or `/timeline/*`) — those views use separate filter stores.
       - Returns `true` if `isExplorerWorkspace` is `true`, or `isExplorerOpen` is `true` (Explorer sidebar visible), or `pathname` is Graph (`/` or `""` or `/guest/*`).
       - Returns `false` otherwise (e.g. `/map` without Explorer sidebar, `/vault/[id]` without Explorer sidebar, `/canvas`).
     - `applyEntityLabelFilter(label: string, event: Pick<MouseEvent, "ctrlKey" | "metaKey" | "stopPropagation"> | undefined, store?: Pick<ExplorerUIStore, "labelFilters" | "toggleLabelFilter">): { applied: boolean; active: boolean; label: string }` — calls `event?.stopPropagation()`, ignores empty/whitespace-only labels, determines `isMulti = Boolean(event?.ctrlKey || event?.metaKey)`, invokes `store.toggleLabelFilter(label, isMulti)` (defaulting `store` to `explorerUIStore`), and returns the resulting active state for optional feedback.
  2. `apps/web/src/lib/components/labels/LabelBadge.svelte` _(31 lines → ~65 lines)_:
     - Add optional props: `active = false` and `onFilter?: (label: string, event: MouseEvent) => void`.
     - Add optional prop: `activeCount = 1` (so the accessible name accurately says `Filter by label #x` instead of `Clear filter` when multiple labels are active and a normal click will replace the set with `#x`).
     - When `onFilter` is provided, render `<button type="button" data-testid="label-badge-filter" aria-label={getLabelFilterAriaLabel(label, active, activeCount)} aria-pressed={active} title={...} onclick={(e) => { e.stopPropagation(); onFilter(label, e); }} onmousedown={(e) => e.stopPropagation()}>` as a **sibling** of the optional remove `<button>` (never nested).
     - When `onFilter` is omitted, keep the exact plain `<span>` fallback.
     - Style active pill with `border-theme-primary bg-theme-primary text-theme-bg`, inactive interactive pill with hover/focus-visible ring (`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary`), and ensure the sibling remove button keeps readable contrast in both states.
  3. `apps/web/src/lib/components/entity-detail/DetailHeader.svelte` _(413 lines → ~435 lines)_:
     - Compute `canFilterLabels = $derived(canFilterLabelsInCurrentView({ pathname: page.url.pathname, isExplorerOpen: layoutUIStore.leftSidebarOpen && layoutUIStore.activeSidebarTool === "explorer", isExplorerWorkspace: layoutUIStore.isEntityExplorerWorkspace }))`.
     - Pass `active={canFilterLabels && isLabelFilterActive(explorerUIStore.labelFilters, label)}`, `activeCount={explorerUIStore.labelFilters.size}`, and `onFilter={canFilterLabels ? handleFilterLabel : undefined}` to `<LabelBadge>`.
     - Keep `removable={!vault.isGuest}` and `onRemove` untouched.
     - On `/guest/[publishId]` (`canFilterLabels === true`), filtering works identically against `explorerUIStore.labelFilters` (shared with `GraphView`).
  4. `apps/web/src/lib/components/zen/ZenSidebar.svelte` _(477 lines → ~492 lines — stays under 500-line Constitution XIV threshold)_:
     - Add optional DI props: `activeLabels?: ReadonlySet<string>` and `onFilterLabel?: (label: string, event: MouseEvent) => void`.
     - Pass `active={isLabelFilterActive(activeLabels, label)}`, `activeCount={activeLabels?.size ?? 0}`, and `onFilter={onFilterLabel}` to `<LabelBadge>`.
     - Keep **zero** new `$app/state`, `layoutUIStore`, or `notificationStore` imports in `ZenSidebar.svelte` so existing `ZenSidebar*.test.ts` mocks stay untouched.
  5. `apps/web/src/lib/components/zen/ZenView.svelte` _(792 lines → ~806 lines — existing oversized file; keep delta minimal)_:
     - Add optional prop `canFilterLabels = false`.
     - When `canFilterLabels && !isPopout`, pass `activeLabels={explorerUIStore.labelFilters}` and `onFilterLabel` (calling `applyEntityLabelFilter(label, event)` and, when `notifyOnFilterLabel` is `true`, calling `notificationStore.notify(...)` so modal users see immediate feedback).
  6. `apps/web/src/lib/components/modals/ZenModeModal.svelte` _(156 lines → ~172 lines)_:
     - Already imports `page` from `$app/state`. Compute `canFilterLabels = $derived(canFilterLabelsInCurrentView({ pathname: page.url.pathname, isPopout, isExplorerOpen: layoutUIStore.leftSidebarOpen && layoutUIStore.activeSidebarTool === "explorer", isExplorerWorkspace: layoutUIStore.isEntityExplorerWorkspace }))`.
     - Pass `{canFilterLabels}` and `notifyOnFilterLabel={true}` to `<ZenView>`.
  7. `apps/web/src/lib/components/entity/EmbeddedEntityView.svelte` _(67 lines → ~71 lines)_:
     - Pass `canFilterLabels={true}` to `<ZenView>` (mounted only inside `EntityExplorerWorkspace` or `AppWorkspace` on Graph routes, where Explorer/Graph sits visibly beside or behind it; no toast needed in workspace mode when Explorer is already open).
  8. `apps/web/src/lib/components/explorer/EntityListItem.svelte` _(322 lines → ~335 lines)_:
     - Replace inline click/active logic on the label pill buttons with `applyEntityLabelFilter(label, e)`, `isLabelFilterActive(labelFilters, label)`, and `getLabelFilterAriaLabel(label, isActive, labelFilters.size)`.
     - Add `aria-label`, `aria-pressed`, `title`, and `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary` while preserving `{label.toUpperCase()}` text and responsive container classes.

- **Test Files (5 files)**:
  1. `apps/web/src/lib/components/labels/label-filter-action.test.ts` _(new)_
  2. `apps/web/src/lib/components/labels/LabelBadge.test.ts` _(new)_
  3. `apps/web/src/lib/components/entity-detail/DetailHeader.labels.test.ts` _(new — uses real `LabelBadge`, not mocked)_
  4. `apps/web/src/lib/components/zen/ZenSidebar.label-filter.test.ts` _(new — uses real `LabelBadge`, not mocked)_
  5. `apps/web/src/lib/components/explorer/EntityListFilteringUI.test.ts` _(extend existing tests)_

- **Blast-Radius Caller & Test Check**:
  - `DetailHeader.test.ts` and `DetailHeader.actions.test.ts` mock `LabelBadge.svelte` via `vi.fn()` and mock `layoutUIStore` partially (`{ findInGraph: vi.fn() }`). Reading `layoutUIStore.leftSidebarOpen`, `layoutUIStore.activeSidebarTool`, and `layoutUIStore.isEntityExplorerWorkspace` safely yields `undefined` (falsy) — existing tests continue to pass without churn.
  - `ZenSidebar.labels.test.ts` and `ZenSidebar.image.test.ts` mock `LabelBadge.svelte` via `vi.fn()` and do **not** mock `$app/state`. Keeping route detection out of `ZenSidebar.svelte` (passed via optional props) avoids breaking any existing `ZenSidebar*.test.ts`.
  - `EntityListFilteringUI.test.ts` queries `screen.getAllByText("GUARD")[0]` (exact uppercase DOM text from `{label.toUpperCase()}`) and inspects `merchantPill.parentElement?.className` for mobile layout classes — keeping `{label.toUpperCase()}` and the container markup intact preserves both assertions.
  - `graph.svelte.ts` (`graph.activeLabels` getter/setter) already proxies directly to `explorerUIStore.labelFilters`, so Graph updates automatically without changing `GraphStore` or `useGraphSync.ts`.
  - No package boundaries, worker boundaries, persisted schemas, or GM-only secrecy rules are changed (guest visibility is unchanged; chips only display labels the user can already see).

- **Data Contracts & State Flow**:
  - Existing state: `explorerUIStore.labelFilters` (`$state<Set<string>>`, transient session state — no IndexedDB/OPFS/`localStorage` persistence change, no migration).
  - Existing Graph coupling: `graph.activeLabels` reads and writes `explorerUIStore.labelFilters`.
  - Existing Explorer coupling: `EntityList` derives `labelFilters = $derived(explorerUIStore.labelFilters)` and passes it into `filterEntities(...)` alongside local `searchQuery` and `typeFilters`.
  - Note on `active` matching vs `GraphSync`: `explorerUIStore.labelFilters` and `entityListFiltering.ts` use exact string matching (`Set.has` / `Array.includes`), whereas `useGraphSync.ts` lowercases both sides. This slice keeps exact existing matching semantics (Constitution III: YAGNI; follow-up tangent noted below).

- **UI Conventions**:
  - Svelte 5 Runes (`$props`, `$derived`) throughout; no `$state` initialised from props.
  - Tailwind 4 semantic tokens (`theme-accent`, `theme-primary`, `theme-bg`, `theme-secondary`).
  - Existing Iconify classes only (`icon-[heroicons--x-mark]`); zero `lucide-svelte` imports.
  - Plain accessible wording (`Filter by label #merchant`, `Clear filter for label #merchant`) — same text in every theme (Style Guide Usability Principle 1 & 4).
  - Respect Style Guide mobile horizontal scroll strip in `DetailHeader.svelte` (`max-md:[&>*]:shrink-0`).
  - `LabelBadge` button keeps `cursor-pointer`, smooth `transition-colors`, clear hover state, and `focus-visible:ring-2 focus-visible:ring-theme-primary` ring.

### Key Technical Decisions & Tradeoffs

- **Reuse `explorerUIStore.toggleLabelFilter` rather than adding a new filter store or action**: `GraphStore.activeLabels` is already a proxy onto `explorerUIStore.labelFilters`, and `EntityList`, `EntityListSearch`, `EntityListFilterBar`, `LabelFilter`, and `SearchModal` all read/write that same `Set<string>`. Single-click replacement and sole-label toggle-off already match the issue's exact semantics.
- **Route-gate via pure `canFilterLabelsInCurrentView` rather than unconditionally wiring `LabelBadge`**: Prevents silent cross-view side effects on `/timeline` (which has its own `timelineStore.labelFilters`), standalone Zen popouts (no view behind them), and `/table` (out of scope, separate `tableFilters.labelFilters`).
- **Keep `ZenSidebar` pure with optional DI props instead of importing `$app/state` or stores directly**: Keeps `ZenSidebar.svelte` under 500 lines (Constitution XIV), keeps existing `ZenSidebar*.test.ts` mocks valid, and makes negative/unsupported rendering trivially unit-testable.
- **Keep `EntityListItem` inline `<button>` markup with shared helper functions instead of forcing it onto `LabelBadge`**: Preserves compact `text-nano` uppercase styling (`{label.toUpperCase()}`) and existing DOM/test contracts while sharing 100% of filter execution, active detection, and accessibility logic.
- **Keep `ZenModeModal` open with a toast notification when a label is clicked**: Closing the modal unexpectedly would interrupt reading; applying the filter silently would violate Style Guide Principle 5. A concise toast (`Filtering by #merchant` / `Cleared #merchant filter`) keeps the current view and gives immediate visible feedback.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Clicking or pressing `Enter`/`Space` on `#merchant` in `DetailHeader`, `EntityListItem`, or non-popout `ZenSidebar` on `/` sets `explorerUIStore.labelFilters` to `Set(["merchant"])`, updates `graph.activeLabels`, marks matching chips `aria-pressed="true"`, and preserves `searchQuery`, `typeFilters`, `graph.activeCategories`, and `graph.labelFilterMode`.
- **Replace / Toggle-Off / Multi-Select Paths**:
  - Active `{"noble"}`, normal click `#merchant` → `{"merchant"}` (replaces).
  - Active `{"noble", "merchant"}`, normal click `#merchant` → `{"merchant"}` (replaces; button `aria-label` reads `Filter by label #merchant` since `activeCount > 1`).
  - Active `{"merchant"}`, normal click `#merchant` → `{}` (toggles off; button `aria-label` reads `Clear filter for label #merchant`).
  - Active `{"noble"}`, `Ctrl+Click` / `Cmd+Click` `#merchant` → `{"noble", "merchant"}` (adds to multi-select, matching existing behaviour).
- **Negative / Unsupported View Path**:
  - `DetailHeader` on `/timeline` or `/vault/[id]` (without Explorer open) or `/map` (without Explorer open) → renders plain `<span>` chips; clicking does not mutate `explorerUIStore.labelFilters`.
  - `ZenSidebar` with `isPopout = true` (no `onFilterLabel` passed) → renders plain `<span>` chips; no filter button present.
  - Blank / whitespace-only label passed to `applyEntityLabelFilter("   ", event)` → returns `{ applied: false, active: false, label: "" }` and leaves `explorerUIStore.labelFilters` untouched.
- **Isolation / Cancellation Edge Cases**:
  - Clicking the label-filter button inside `LabelBadge` or `EntityListItem` stops propagation (`click` and `mousedown`) and never triggers `onSelect` on the enclosing entity row or `onRemove` on the remove button.
  - Clicking the remove button (`X`) inside `LabelBadge` stops propagation and calls `onRemove` only — never triggers `onFilter`.
  - In `EntityList`, entities with `> 2` labels still show the `+N` count chip as non-interactive text.
  - Guest mode (`vault.isGuest === true`) keeps `removable={false}` while still allowing read-only label chips to filter on supported views (`/guest/[publishId]`, `/`).
  - Case mismatch note: if a vault contains both `"Merchant"` and `"merchant"`, Explorer matches exact case while Graph matches case-insensitively (pre-existing discrepancy outside this PR slice).

### Open Design Choices (for implementer/reviewer confirmation)

1. **Modal feedback in `ZenModeModal`**: Plan keeps Zen Mode open and emits a short toast (`Filtering by #merchant`) because the filtered Graph/Explorer sits behind the modal. Alternative: auto-close `ZenModeModal` on click (not recommended unless requested, as it leaves the user's reading context).
2. **`/map` with Explorer closed**: Plan keeps `DetailHeader` labels read-only on `/map` when Explorer sidebar is closed (since map pins do not filter by label). When Explorer sidebar IS open on `/map`, `DetailHeader` labels and `MapVTTSidebar`'s `EntityList` labels both filter the visible Explorer list.

---

## 3. Tasks & Execution Sequence (When)

**Single PR Slice** — estimated **13 files** (8 production + 5 test), **~380–520 added lines**, strictly 1 architectural layer (`apps/web` UI + existing `explorerUIStore`). Well within the `<= 15–20` non-mechanical files / `<= ~1,200` added lines budget.

- [ ] **Task 1: Tests first — shared helper & `LabelBadge`** — Add `label-filter-action.test.ts` (all route/popout/explorer combos, select/replace/toggle-off/multi-select, blank no-op, `stopPropagation`, `aria-label` singular vs multi, `ExplorerUIStore` ↔ `GraphStore.activeLabels` ↔ `filterEntities` integration) and `LabelBadge.test.ts` (read-only vs interactive, mouse + `Enter`/`Space`, sibling non-nested buttons, filter vs remove isolation, active styles & `aria-pressed`).
- [ ] **Task 2: Shared helper & `LabelBadge.svelte`** — Implement `apps/web/src/lib/components/labels/label-filter-action.ts` and extend `apps/web/src/lib/components/labels/LabelBadge.svelte` with optional `active`, `activeCount`, and `onFilter` props.
- [ ] **Task 3: Surface integration tests first** — Add `DetailHeader.labels.test.ts` (real `LabelBadge`, `/` vs `/timeline` negative path, preserves `graph.activeCategories`/`graph.labelFilterMode`), `ZenSidebar.label-filter.test.ts` (real `LabelBadge`, active vs `isPopout`/unsupported read-only, click isolation), and extend `EntityListFilteringUI.test.ts` (`aria-label`, `aria-pressed`, `Enter`/`Space`, click isolation from `onSelect`, preserving `searchQuery` & `typeFilters`).
- [ ] **Task 4: Wire surfaces** — Update `DetailHeader.svelte`, `ZenSidebar.svelte`, `ZenView.svelte`, `ZenModeModal.svelte`, `EmbeddedEntityView.svelte`, and `EntityListItem.svelte`. Verify `ZenSidebar.svelte` stays under 500 lines.
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run the impacted-only checks in Section 4 (including the explicitly listed existing consumer tests).

---

## 4. Verification Gate

```bash
# Pre-PR size check (target: <= 15-20 non-mechanical files, <= ~1,200 added lines, 1 layer):
git diff --shortstat origin/staging...HEAD

# Impacted-only tests (plus existing consumer tests for touched shared components)
bun run test:changed
bunx vitest run \
  apps/web/src/lib/components/labels/label-filter-action.test.ts \
  apps/web/src/lib/components/labels/LabelBadge.test.ts \
  apps/web/src/lib/components/entity-detail/DetailHeader.test.ts \
  apps/web/src/lib/components/entity-detail/DetailHeader.actions.test.ts \
  apps/web/src/lib/components/entity-detail/DetailHeader.labels.test.ts \
  apps/web/src/lib/components/zen/ZenSidebar.labels.test.ts \
  apps/web/src/lib/components/zen/ZenSidebar.image.test.ts \
  apps/web/src/lib/components/zen/ZenSidebar.label-filter.test.ts \
  apps/web/src/lib/components/zen/ZenView.labels.test.ts \
  apps/web/src/lib/components/explorer/EntityListFilteringUI.test.ts \
  apps/web/src/lib/components/explorer/EntityList.test.ts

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

- `entityListFiltering.ts` matches `labelFilters` case-sensitively (`effectiveLabels.includes(f)`) whereas `useGraphSync.ts` matches case-insensitively — consider unifying case handling in a separate issue.
- `ZenView.svelte` is already 792 lines (Constitution XIV critical review trigger); consider decomposing sidebar/tab wiring in a separate refactor.
- `NodeReadModal.svelte` appears unreferenced outside `modal-ui.svelte.ts` / `window-globals.ts`; confirm whether it can be retired.
