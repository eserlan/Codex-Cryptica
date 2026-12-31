# Fix Mobile Graph Label Filter Scrolling & Unreachable Clear All (#6796) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

On mobile viewports (Android Chrome portrait, short/landscape screens, and when the soft keyboard is open), expanding **Filters → Labels** in Graph view opens `LabelFilter.svelte` as an `absolute top-full max-h-80` dropdown trapped inside `GraphHUD`'s `z-20` stacking context and `GraphView`'s `overflow-hidden` container. As a result, the overlay extends under the `PhoneActivityBar` (`z-[80]`), gets painted over by sibling floating controls (`GraphToolbar` FAB/menu, `GraphReportAction`, `OrbitControls`, `SelectionConnector`), fails to scroll reliably to later labels on touch, and clips **Clear All** out of reach. The adjacent inline `CategoryFilter` also lacks wrapping/width bounds on narrow mobile widths.

### Root Causes Found in Source

1. **Unbounded height and blind downward placement** (`apps/web/src/lib/components/labels/LabelFilter.svelte:55`): `absolute top-full left-0 mt-2 w-56 max-h-80` ignores the visible viewport height, `PhoneActivityBar` (`min-h-13`, `pb-[env(safe-area-inset-bottom,0px)]`), `window.visualViewport` (soft keyboard), and `GraphView.svelte:205` / `LayoutWorkspace.svelte:24` (`overflow-hidden`). When stacked below the mobile `Filters` button and `CategoryFilter`, the 320 px panel clips past the bottom edge and hides later labels and **Clear All**.
2. **Trapped stacking context** (`apps/web/src/lib/components/graph/GraphHUD.svelte:90` + `LabelFilter.svelte:52,55`): `GraphHUD` establishes a stacking context at `z-20`. Both `LabelFilter`'s backdrop (`fixed inset-0 z-10`) and menu (`z-20`) are trapped inside it, so later DOM siblings in `GraphView.svelte` — `GraphToolbar.svelte:353` (`z-20`, with its FAB at `z-30` and `GraphViewPresets` at `z-30`), `GraphReportAction.svelte:28` (`z-20`), `SelectionConnector.svelte:130,135` (`z-30`/`z-40`), `GraphTooltip.svelte:50` (`z-50`), `OrbitControls.svelte:53` (`z-index: 100`), and `ContextMenu.svelte` (`z-50`/`z-[100]`) — paint above the open filter and intercept taps intended to dismiss it.
3. **Scroll flex-shrinking and touch isolation gaps** (`LabelFilter.svelte:55,59,113`):
   - The panel root lacks `overflow-hidden` and `min-h-0`.
   - The search header (`LabelFilter.svelte:59`) lacks `shrink-0`, allowing flexbox to compress it instead of pinning it.
   - The label list (`LabelFilter.svelte:113`) has `overflow-y-auto custom-scrollbar flex-1` without `min-h-0`, `overscroll-contain`, or `touch-pan-y`, allowing flex overflow/scroll chaining and interfering with reliable vertical touch scrolling on Android Chrome.
   - Events inside the panel (`pointerdown`, `touchstart`, `touchmove`, `wheel`) are not stopped from bubbling to ancestors.
4. **Missing keyboard, accessibility, and mobile tap-target semantics** (`LabelFilter.svelte:35-47`): The trigger lacks `type="button"`, `aria-expanded`, `aria-haspopup`, and `aria-controls`; there is no `Escape` handler returning focus to the trigger; and taps that fall through to Cytoscape on mobile immediately open Zen Mode (`graph-view-interactions.ts:81-84`).
5. **Adjacent `CategoryFilter` horizontal clipping** (`apps/web/src/lib/components/labels/CategoryFilter.svelte:28` and `GraphHUD.svelte:158`): The category legend/filter bar renders a single non-wrapping flex row without `max-w-full`/`flex-wrap`, clipping category icons past the right edge of narrow viewports (320–390 px) in both `GraphHUD` and `CanvasHUD.svelte:472`.

### Scope & Boundaries

- **In Scope**:
  - Viewport-bounded positioning and height clamping for `LabelFilter.svelte` using `@floating-ui/dom` (`strategy: "fixed"`, `autoUpdate`, `offset`, `flip`, `shift`, `size`) with `visualViewport` and `PhoneActivityBar` bottom clearance (including `env(safe-area-inset-bottom)`).
  - Escaping `GraphHUD`'s `z-20` stacking context and `GraphView`'s `overflow-hidden` by portaling the open backdrop and panel to `document.body` via the existing `bodyPortal` action.
  - Pinned search input, AND/OR toggle, and **Clear All** footer (`shrink-0`), with an independently scrollable label list (`min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y`).
  - Reliable outside-dismissal (capture-phase `pointerdown` + transparent backdrop blocking fall-through taps to Cytoscape) and `Escape` dismissal with focus restoration.
  - Mobile-friendly tap targets on trigger/label rows/Clear All while preserving compact desktop styling.
  - Wrapping/width constraint fix for `CategoryFilter.svelte` and its `GraphHUD.svelte` wrapper so expanded category filters never clip horizontally on narrow mobile screens.
  - Component unit tests (happy path + negative/edge paths) and a focused Playwright mobile viewport regression test.
- **Out of Scope**:
  - Converting `LabelFilter` into a full-screen modal or dedicated bottom-sheet-only component (see Tradeoffs below).
  - Redesigning `GraphHUD` mobile chrome, `GraphToolbar`, or `PhoneActivityBar`.
  - Changing label filter store logic, `AND`/`OR` semantics, search matching, or Cytoscape filtering behaviour.
  - Changes to `CanvasHUD.svelte` layout beyond verifying its `CategoryFilter` consumer test still passes.

### Acceptance Criteria

- [ ] Opening **Filters → Labels** on mobile portrait (e.g. 360×740, 390×844) and short/landscape (e.g. 667×375, 844×390) keeps the entire dropdown inside the visible viewport above `PhoneActivityBar` and safe-area insets.
- [ ] When `window.visualViewport` shrinks (soft keyboard on search focus) or vertical space is tighter below than above, the dropdown flips/clamps its height and width cleanly so it never clips off-screen.
- [ ] Search input, **Logic Mode** (AND/OR) toggle, and **Clear All** remain visible and reachable without scrolling the outer overlay; only the label list scrolls (`min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y`).
- [ ] Touch scrolling the label list scrolls to the last label reliably without panning/zooming the Cytoscape canvas or dismissing the dropdown.
- [ ] Floating graph controls (`GraphToolbar` FAB/menu, `GraphReportAction`, `SelectionConnector`, `GraphTooltip`) never overlap the open `LabelFilter` panel, while `PhoneActivityBar` (`z-[80]`), coach marks (`z-[85]`/`z-[90]`), and global modals remain above it.
- [ ] Tapping outside (including on the graph canvas or `PhoneActivityBar`) closes the dropdown without triggering a Cytoscape node tap / Zen Mode navigation; pressing `Escape` closes the dropdown and returns focus to the trigger.
- [ ] Label selection, search filtering, counts, AND/OR toggling, and desktop appearance/behaviour are preserved unchanged.
- [ ] Expanded `CategoryFilter` wraps within the viewport on 320–390 px screens without clipping past the right edge of `GraphHUD` (or breaking `CanvasHUD`).
- [ ] All impacted unit tests, `GraphHUD.test.ts`, `CategoryFilter.test.ts`, `CanvasHUD.test.ts`, and mobile Playwright regression checks pass.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files** (`apps/web` only — single UI layer, 1 small PR slice, ~7 files, ~450–600 added lines):
  - `apps/web/src/lib/components/labels/label-filter-placement.ts` _(new, ~50 lines)_: Pure helper calculating viewport-safe Floating UI padding (`{ top, right, bottom, left }`) from `window.innerHeight`, `window.visualViewport` (height/offsetTop/offsetLeft/width), and the bounding rect of any visible `[data-testid="phone-activity-bar"]`, plus capping panel height at `MAX_LABEL_FILTER_HEIGHT = 320`. Mirrors `apps/web/src/lib/components/onboarding/chip-placement.ts` so viewport math is cleanly unit-tested without browser layout.
  - `apps/web/src/lib/components/labels/LabelFilter.svelte` _(~164 → ~250 lines)_:
    - Add `type="button"`, `aria-expanded={isOpen}`, `aria-haspopup="listbox"`, `aria-controls={panelId}` on the trigger (`bind:this={triggerEl}`), plus `min-h-11 md:min-h-0`.
    - Portal the open backdrop (`z-[70]`, transparent, `aria-hidden="true"`) and panel (`z-[75]`) to `document.body` using existing `bodyPortal` from `#lib/components/oracle/adventure/adventure-phone-surface.js`.
    - Position panel with `@floating-ui/dom` (`computePosition`, `autoUpdate`, `offset(8)`, `flip({ padding, fallbackStrategy: "bestFit" })`, `shift({ padding })`, `size({ padding, apply })`) using `strategy: "fixed"`.
    - Re-run positioning on `window.visualViewport` `resize`/`scroll` while open, and clean up `autoUpdate` + listeners on close/destroy.
    - Panel flex structure: `fixed left-0 top-0 z-[75] flex w-56 max-w-[calc(100vw-1rem)] max-h-80 min-h-0 flex-col overflow-hidden rounded border border-theme-border bg-theme-surface shadow-2xl`.
    - Add `shrink-0` to the search wrapper; keep `shrink-0` on Logic Mode and **Clear All** footer.
    - Change label list container to `min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain touch-pan-y custom-scrollbar p-2` with `role="listbox"` / `aria-multiselectable="true"` and `role="option"` + `aria-selected` on rows (plus `min-h-11 md:min-h-0` for touch ergonomics, keeping text left-aligned).
    - Add capture-phase `document.addEventListener("pointerdown", ..., true)` outside-click dismissal (matching `EntityActionMenu.svelte:148`) and `Escape` key handler calling `event.stopPropagation()` and restoring focus to `triggerEl`.
    - Stop propagation of `pointerdown`, `touchstart`, `touchmove`, and `wheel` on the panel root **without** calling `preventDefault()` so native vertical touch scrolling works while preventing ancestor drag/zoom handlers from reacting.
    - Keep `data-testid` hooks (`label-filter-trigger`, `label-filter-panel`, `label-filter-list`, `label-filter-clear`) for deterministic tests.
  - `apps/web/src/lib/components/labels/CategoryFilter.svelte` _(97 → ~100 lines)_: Add `max-w-full flex-wrap` to the root flex container (`data-testid="category-filter"`) so expanded category buttons wrap cleanly on narrow mobile screens instead of clipping horizontally.
  - `apps/web/src/lib/components/graph/GraphHUD.svelte` _(348 → ~352 lines)_: Add `max-w-full` on the mobile-expanded filter wrapper and `max-w-full flex-wrap` on the `CategoryFilter` + "add filtered to workspace" row (`GraphHUD.svelte:158`).
  - `apps/web/src/lib/components/labels/label-filter-placement.test.ts` _(new)_: Unit tests for portrait phone, gesture-bar safe area (`PhoneActivityBar` rect higher than viewport bottom), landscape phone, soft keyboard shrinking `visualViewport`, desktop (hidden activity bar), and invalid/zero viewport edge cases.
  - `apps/web/src/lib/components/labels/LabelFilter.test.ts` _(new)_: Component tests covering open/close, portaling to `document.body`, pinned chrome + scrollable list classes (`min-h-0`, `flex-1`, `overflow-y-auto`, `overscroll-contain`, `touch-pan-y`), search/counts/AND-OR toggle/`Clear All`, outside `pointerdown` dismissal, `Escape` closing with focus restore and `stopPropagation`, and inside-panel `pointerdown`/`touchmove` not closing or preventing default scroll.
  - `apps/web/src/lib/components/graph/GraphHUD.test.ts` _(extend)_: Assert expanded mobile filters apply wrapping/width bounds and `LabelFilter` trigger renders inside `GraphHUD` while the opened panel escapes `GraphHUD`'s `z-20` stacking context.
  - `apps/web/src/lib/components/labels/CategoryFilter.test.ts` _(extend)_: Assert `max-w-full` and `flex-wrap` remain present so category buttons wrap on narrow screens.
  - `apps/web/tests/mobile-graph-label-filter.spec.ts` _(new Playwright regression test)_: Seeds ~25 labels, tests Android-like portrait (`360×740` + `hasTouch: true`), short landscape (`667×375` + `hasTouch: true`), verifies the panel fits above `[data-testid="phone-activity-bar"]`, verifies `GraphToolbar` FAB is not overlapping the panel or **Clear All** (hit-test via `elementFromPoint`), scrolls the label list to the last label without changing Cytoscape `pan()`/`zoom()`, clicks **Clear All**, verifies dismissing via canvas tap does not open Zen Mode, and verifies `CategoryFilter` does not horizontally overflow.

- **Blast-Radius Caller Check**:
  - `LabelFilter.svelte` callers: **only** `apps/web/src/lib/components/graph/GraphHUD.svelte` (`copy-cleanup.test.ts` mocks graph store methods only).
  - `CategoryFilter.svelte` callers: `apps/web/src/lib/components/graph/GraphHUD.svelte` and `apps/web/src/lib/components/canvas/CanvasHUD.svelte` (tested by `apps/web/src/lib/components/canvas/CanvasHUD.test.ts` — explicitly run in the verification gate).
  - `bodyPortal` reused as-is from `apps/web/src/lib/components/oracle/adventure/adventure-phone-surface.ts` (zero changes to that module).

- **Data Contracts & State Flow**:
  - No schema, store, persistence, or migration changes.
  - `LabelFilter` keeps props `activeLabels`, `onToggle`, `onClear`, `filterMode`, `onToggleMode` identical.
  - Transient component state (`$state`): `isOpen`, `labelQuery`, `triggerEl`, `panelEl`, `floatingX`, `floatingY`.

- **UI Conventions**:
  - Svelte 5 Runes (`$state`, `$derived`, `$effect`, `$props`).
  - World-canvas surface: keep Tailwind 4 semantic `theme-*` tokens (`bg-theme-surface`, `text-theme-primary`, `text-theme-muted`, `border-theme-border`, `bg-theme-bg`), **not** `chrome-*` tokens.
  - `data-world-theme` is applied on `document.documentElement` (`<html>`), so portaling to `document.body` preserves all active world-theme CSS variables.
  - Icons strictly Iconify classes (`icon-[lucide--tag]`, `icon-[lucide--chevron-down]`, `icon-[lucide--search]`, `icon-[lucide--x]`, `icon-[heroicons--check]`). Never import `lucide-svelte`.
  - Plain wording preserved (`Labels`, `Search labels...`, `Logic Mode`, `Clear All`).
  - Bounded files: every modified/added file remains well under 500 lines (`GraphHUD.svelte` ~352 lines, `LabelFilter.svelte` ~250 lines).

### Key Technical Decisions & Tradeoffs

- **Floating UI + `bodyPortal` vs. dedicated mobile bottom sheet**:
  - _Chosen_: `@floating-ui/dom` (`strategy: "fixed"`, `flip` with `bestFit`, `shift`, `size`) + `bodyPortal` to `document.body`.
  - _Why_: `@floating-ui/dom` `^1.8.0` and `bodyPortal` are already in the repo (`EntityActionMenu.svelte`, `CifTipChip.svelte`, `AdventurePlayShell.svelte`). One code path works cleanly on portrait phone, short landscape (where a bottom sheet covers the graph and fights the keyboard), tablet, and desktop, with zero dependency on `layoutUIStore` inside `LabelFilter`.
- **Measuring `[data-testid="phone-activity-bar"]` directly vs. hardcoding `--mobile-nav-height`**:
  - _Chosen_: Measure the rendered `PhoneActivityBar`'s `getBoundingClientRect().top` dynamically when visible, intersecting with `window.visualViewport` bottom.
  - _Why_: There is no `--mobile-nav-height` CSS var today (`PhoneActivityBar.svelte:28` uses `min-h-13 pt-1 pb-[env(safe-area-inset-bottom,0px)]`). Measuring the real rect stays exact across safe-area insets, dynamic font scaling, keyboard shifts, and desktop (`height === 0` when hidden).
- **Z-index layering (`z-[70]` backdrop, `z-[75]` panel)**:
  - Strictly above `GraphHUD` (`z-20`), `GraphToolbar` (`z-20`/`z-30`), `GraphReportAction` (`z-20`), `SelectionConnector` (`z-30`/`z-40`), `LayoutHeader` (`z-50`), and `GraphTooltip` (`z-50`).
  - Strictly below `PhoneActivityBar` (`z-[80]`), `GraphMobileCoachMarks` (`z-[85]`/`z-[90]`), `EntityActionMenu` (`z-[90]`), and `MobileCreateEntitySheet` (`z-[90]`/`z-[91]`) / global modals.
  - Paired with capture-phase `document` `pointerdown` outside-click dismissal so taps even on higher-z chrome (`PhoneActivityBar` `z-[80]` or `OrbitControls` `z-100`) cleanly close the dropdown.
- **Note on `apps/web/src/app.html` viewport meta**: Already sets `viewport-fit=cover, interactive-widget=resizes-content`; combining that with `window.visualViewport` handles both Chrome's `resizes-content` and `resizes-visual` behaviours cleanly.
- **Note on `inert` wrapper (`(app)/+layout.svelte:203`)**: Because the portaled panel sits on `document.body` outside the `inert` container, keeping its z-index at `z-[75]` (below modals) ensures it cannot sit over an open modal; closing on `blur`/outside `pointerdown` keeps state tidy without coupling `LabelFilter` to `modalUIStore`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: User taps **Filters → Labels** on mobile, panel opens anchored to the trigger (flipping upward if more room exists above), fits between the top safe edge and `PhoneActivityBar` (or keyboard), pins search / AND-OR / **Clear All**, scrolls smoothly to the final label, toggles labels, and clears all selections.
- **Negative / Error Path**:
  - `window.visualViewport` unavailable (older browser / jsdom): helper falls back to `window.innerHeight` and `window.innerWidth` without throwing.
  - Very short viewport where `availableHeight` is minimal (e.g. landscape + soft keyboard): `size` middleware clamps `maxHeight` to `Math.max(0, Math.floor(availableHeight))` rather than negative CSS values; `shrink-0` headers/footer keep **Clear All** visible while the list collapses cleanly and scrolls.
  - Empty label index or search with zero matches: displays `"No labels indexed"` / `"No matching labels"` inside the scrollable container without collapsing the panel awkwardly.
- **Cancellation / Edge Case**:
  - Tapping the transparent backdrop over the graph closes the filter without firing Cytoscape's single-tap Zen Mode handler.
  - Tapping `PhoneActivityBar` closes the filter via capture-phase `pointerdown` listener.
  - Pressing `Escape` closes the filter, calls `stopPropagation()` so parent modals/selection handlers do not fire, and restores focus to the trigger button.
  - Unmounting while open (route navigation, collapsing mobile **Filters**) runs `bodyPortal.destroy()` and cleans up `autoUpdate`, `visualViewport`, and `document` listeners with no leaked DOM nodes.

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (UI-only, 1 surface, 8–9 small files including tests, well within the `<= 15–20` files / `<= ~1,200` added lines budget).

- [ ] **Task 1: Tests first** — Add `label-filter-placement.test.ts` (portrait, `PhoneActivityBar` + safe area, landscape, `visualViewport` keyboard shrink, desktop hidden bar, missing `visualViewport` fallback) and `LabelFilter.test.ts` (portaling, scroll/flex classes, pinned search/logic/Clear All, outside `pointerdown`, `Escape` focus restore + `stopPropagation`, inside `touchmove`/`pointerdown` retention). Extend `GraphHUD.test.ts` and `CategoryFilter.test.ts` for mobile wrapping/width bounds.
- [ ] **Task 2: Placement helper** — Implement `apps/web/src/lib/components/labels/label-filter-placement.ts` with pure viewport padding and max-height clamping logic.
- [ ] **Task 3: `LabelFilter.svelte` & adjacent `CategoryFilter` / `GraphHUD` fixes** — Wire `bodyPortal`, `@floating-ui/dom` (`autoUpdate`, `offset`, `flip`, `shift`, `size`), `visualViewport` listeners, `shrink-0` chrome, `min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y` list, capture-phase outside `pointerdown`, `Escape` handler, ARIA attributes, and mobile `max-w-full flex-wrap` on `CategoryFilter.svelte` and `GraphHUD.svelte`.
- [ ] **Task 4: Playwright mobile regression test** — Add `apps/web/tests/mobile-graph-label-filter.spec.ts` covering portrait (`360×740`, `hasTouch: true`), short landscape (`667×375`, `hasTouch: true`), hit-testing (`elementFromPoint`) against `GraphToolbar` FAB and `PhoneActivityBar`, scrolling to the last label without moving Cytoscape `pan()`/`zoom()`, **Clear All**, canvas dismiss without Zen Mode, and `CategoryFilter` non-overflow.
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and record stamp via `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run the impacted-only commands in Section 4 (including `CanvasHUD.test.ts` blast-radius check).

---

## 4. Verification Gate

```bash
# Pre-PR size check (target: ~8-9 files, ~450-600 added lines, 1 UI layer):
git diff --shortstat origin/staging...HEAD

# Impacted unit/component tests:
bun run test:changed

# Blast-radius consumer test for CategoryFilter (run explicitly if not auto-selected by test:changed):
cd apps/web && bunx vitest run src/lib/components/canvas/CanvasHUD.test.ts src/lib/components/labels/CategoryFilter.test.ts src/lib/components/labels/LabelFilter.test.ts src/lib/components/labels/label-filter-placement.test.ts src/lib/components/graph/GraphHUD.test.ts

# Focused mobile Playwright regression test (from apps/web):
cd apps/web && bunx playwright test tests/mobile-graph-label-filter.spec.ts

# Changed-file lint, scoped typecheck, and Fallow audit:
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error
bun run fallow:audit

# Pre-PR review & stamp:
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
