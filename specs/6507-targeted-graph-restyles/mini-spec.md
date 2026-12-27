# Perf: Replace Full Graph Restyles with Targeted Style Updates Mini-Spec

Issue: [#6507](https://github.com/eserlan/Codex-Cryptica/issues/6507)

## 1. Specification (What & Why)

### Problem Statement

Two graph call sites invoke `cy.style().update()`, which in Cytoscape 3.35.0 runs `this.cy().mutableElements().updateStyle()` — marking every node and edge in the graph dirty and emitting `style` notifications across untouched elements, even though graph sync is otherwise incremental:

1. `packages/graph-engine/src/sync/ImageManager.ts:475` (`GraphImageManager.clearImages`): removes `resolvedImage`, `isSilhouette`, and `appliedSilhouetteKey` inside an unbatched `forEach`, then calls `this.cy.style().update()` unconditionally — even when zero nodes had `resolvedImage` set (for example when `perfStylingActive` is already active or `sync({ showImages: false })` runs twice).
2. `apps/web/src/lib/components/graph/graph-context-menu-controller.svelte.ts:484` (`GraphContextMenuController.handleSetImageFocus`): updates a single node's `imageFocus` via `node.data("imageFocus", focus)`, then calls `this.getCy().style().update()` unconditionally — even when `node.length === 0` or `cy` is destroyed.

All other `cy.style(...)` sites in `apps/web/src` and `packages/graph-engine/src` are full stylesheet replacements (`cy.style(nextStyle)`), not `.style().update()`, and legitimately refresh the stylesheet (see audit table in Section 2).

> **Corrections verified against Cytoscape 3.35.0 (`node_modules/cytoscape/dist/cytoscape.cjs.js`)**:
>
> - **Outdated comment in `handleSetImageFocus`**: Lines 475–481 claim that Cytoscape does not track dependencies for plain-function style mappers (`background-position-x`/`-y` in `packages/graph-engine/src/graph-image-styles.ts`). In Cytoscape 3.35.0, `define.data` sets `updateStyle: true` (lines 9054–9056, 10839), so `node.data("imageFocus", focus)` already invokes `self.updateStyle()` for that node alone (setting `styleDirty = true` and calling `emitAndNotify("style")`, which drives `BRp.notify` → `redrawHint("eles", true)` + `redraw()`). On evaluation, `styfn.applyContextStyle()` (lines 16390–16402) re-runs `types.fn` mappers and updates the property when `fnValue !== mapping.prevFnValue`. Verified in headless Cytoscape 3.35.0: after `a.data("imageFocus", "bottom")`, only `a` received a `style` event, `a.styleDirty` flipped to `true` while untouched `b.styleDirty` stayed `false`, and reading `a.style("background-position-y")` returned `"100%"` (from `"0%"`).
> - **`removeData()` does NOT call `updateStyle()`**: Unlike `define.data`, `define.removeData` (lines 9120–9178) only emits `data` and never calls `updateStyle()`. Removing `this.cy.style().update()` from `ImageManager.clearImages()` without calling `node.updateStyle()` on the cleared nodes would silently break selector clearing: verified in headless Cytoscape 3.35.0, `node.removeData("resolvedImage")` alone leaves `border-width` at `"7px"` and `styleDirty: false`, whereas wrapping removals in `cy.batch(...)` and calling `node.updateStyle()` emits `style` only for cleared nodes and drops `border-width` to `"0px"`.

### Scope & Boundaries

- **In Scope**:
  - Replace `this.cy.style().update()` in `GraphImageManager.clearImages()` (`packages/graph-engine/src/sync/ImageManager.ts`) with a `this.cy.batch(...)` pass that calls targeted `updateStyle()` on each cleared node only (zero style updates when zero nodes had `resolvedImage`), plus a defensive `this.cy.destroyed()` guard.
  - Remove `this.getCy().style().update()` from `GraphContextMenuController.handleSetImageFocus()` (`apps/web/src/lib/components/graph/graph-context-menu-controller.svelte.ts`), guard `!cy || cy.destroyed?.()` before querying `getElementById`, keep `node.data("imageFocus", focus)` as the single targeted update, and correct the outdated comment.
  - Update and expand unit tests in `packages/graph-engine/src/sync/ImageManager.test.ts` and `apps/web/src/lib/components/graph/graph-context-menu-controller.test.ts`, including real headless Cytoscape assertions covering success, untouched-node isolation, missing element, destroyed `cy`, and zero-affected-node paths.
  - Verify against impacted unit/consumer tests, lint, scoped type-checks, Fallow audit, `codex-review`, and the existing `graph-images` and `large-graph` Playwright specs.
- **Out of Scope**:
  - Changing legitimate full-stylesheet replacement sites (`graph-view-rendering.svelte.ts:60` and `DetailConnectionsTab.svelte:126`).
  - Replacing `node.data("imageFocus", focus)` with inline `node.style(...)` bypasses (explicitly unsafe; see Section 2).
  - Changing `packages/graph-engine/src/sync/useGraphSync.ts:305,308,318` (calls `node.removeData("resolvedImage")` without `cy.style().update()` or `node.updateStyle()` — noted as a separate follow-up observation because it is outside #6507's `cy.style().update()` scope).
  - Refactoring/decomposing `ImageManager.ts` (509 lines) or `graph-context-menu-controller.svelte.ts` (660 lines), both already above Constitution XIV's 500-line trigger; this fix keeps diffs surgical (net shrinkage in the controller, ~4 lines in `ImageManager.ts`).
  - Adding `cytoscape` module type augmentation globally or introducing any third-party dependency.
  - Any schema, storage (IndexedDB/OPFS/`localStorage`), UI markup, changelog, or public discovery-page change.

### Acceptance Criteria

- [ ] Zero `cy.style().update()` calls remain in `apps/web/src` and `packages/graph-engine/src`.
- [ ] `GraphImageManager.sync({ showImages: false, ... })` clears `resolvedImage`, `isSilhouette`, and `appliedSilhouetteKey` inside `this.cy.batch(...)`, triggers `updateStyle()` only on nodes that had `resolvedImage`, emits zero `style` events on untouched nodes (and zero calls when no nodes had `resolvedImage`), and returns safely if `this.cy.destroyed()` is `true`.
- [ ] `GraphContextMenuController.handleSetImageFocus(focus)` persists via `vault.updateEntity`, updates `node.data("imageFocus", focus)` only when `cy` is live and `node.length > 0`, never calls `cy.style().update()`, never writes inline `node.style(...)` bypasses, and leaves untouched nodes with `styleDirty === false`.
- [ ] Real headless Cytoscape tests verify both `clearImages()` selector fallback (`border-width`: `"7px"` → `"0px"`) and `handleSetImageFocus()` crop mapper update (`background-position-y`: `"0%"` → `"100%"`), plus negative paths (missing node, destroyed `cy`, zero-image clear, vault update rejection).
- [ ] Existing `graph-images` and `large-graph` performance specs pass without regression.

---

## 2. Technical Plan (How & Where)

### Full `cy.style()` & Sibling Call-Site Audit

Search run across `apps/web/src` and `packages/graph-engine/src` for `style().update()` (single-line and multi-line) and all `cy.style(...)` calls:

| Location                                                                        | Call                                 | Why it is called                                                                                                                                          | Decision                                                                                                           |
| ------------------------------------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `packages/graph-engine/src/sync/ImageManager.ts:475`                            | `this.cy.style().update()`           | Clearing `resolvedImage` / `isSilhouette` / `appliedSilhouetteKey` when `showImages` flips to `false` (`removeData` does not invoke `updateStyle`)        | **Replace** with `this.cy.batch(...)` + targeted `updateStyle()` on cleared nodes only                             |
| `apps/web/src/lib/components/graph/graph-context-menu-controller.svelte.ts:484` | `this.getCy().style().update()`      | Updating a single node's `imageFocus` crop after `node.data("imageFocus", focus)` (based on an outdated assumption about plain-function mappers)          | **Remove**; rely on `node.data("imageFocus", focus)` with `!cy \|\| cy.destroyed?.()` and `node.length > 0` guards |
| `apps/web/src/lib/components/graph/graph-view-rendering.svelte.ts:60`           | `controller.cy!.style(currentStyle)` | Full stylesheet swap when `JSON.stringify(getStyle())` changes (theme change, category palette edit, `perfStylingActive`, or `showImages` rule inclusion) | **Keep** — legitimate full stylesheet replacement; already deduplicated by `styleJson !== activeStyleJson`         |
| `apps/web/src/lib/components/entity-detail/DetailConnectionsTab.svelte:126`     | `cy.style(nextStyle as any)`         | Full element rebuild and theme stylesheet swap on a small 1-hop connections diagram                                                                       | **Keep** — legitimate full stylesheet replacement on entity/theme change                                           |

No other `style().update()` calls exist anywhere in `apps/web/src` or `packages/graph-engine/src`.

### Architecture & Touchpoints

- **Affected Packages / Files** (4 files total — well inside the `<= 15–20` PR slice budget, single PR):
  - `packages/graph-engine/src/sync/ImageManager.ts` (`GraphImageManager.clearImages`, lines 456–476):
    - Return early if `this.cy.destroyed()`.
    - Collect nodes matching `n.data("resolvedImage")`. If non-empty, wrap the release/`nodePathMap.delete`/`removeData` loop inside `this.cy.batch(() => { ... })` and invoke `(node as StylableNode).updateStyle?.()` on each cleared node. Inside `batch`, Cytoscape merges each node into `_private.batchStyleEles` (line 13708–13711) and calls `_p.batchStyleEles.updateStyle()` once on `endBatch()` (line 16035).
    - Define a minimal file-local interface `type StylableNode = { updateStyle?: () => void };` because `node_modules/cytoscape/index.d.ts` declares `Stylesheet.update(): void` (line 1345) but omits `NodeSingular.updateStyle()`.
    - Keep `this.cy.nodes().filter((n) => n.data("resolvedImage"))` so existing `mockCy` unit test stubs remain compatible.
  - `apps/web/src/lib/components/graph/graph-context-menu-controller.svelte.ts` (`GraphContextMenuController.handleSetImageFocus`, lines 465–492):
    - Keep `await this.deps.vault.updateEntity(nodesToUpdate[0], { imageFocus: focus })`.
    - Replace lines 475–484 with: check `const cy = this.getCy(); if (!cy || cy.destroyed?.()) return; const node = cy.getElementById(nodesToUpdate[0]); if (node.length) node.data("imageFocus", focus);`.
    - Update the inline comment to explain why `node.data("imageFocus", focus)` is sufficient in Cytoscape 3.35.0 (`define.data` has `updateStyle: true`, firing `style` for that node only and re-evaluating `getPortraitStyle()`'s function mappers) and why `node.style(...)` inline bypasses must not be used.
  - `packages/graph-engine/src/sync/ImageManager.test.ts`:
    - Update the real headless Cytoscape test (`updates real Cytoscape image selectors using only the node data batch`, lines 822–849) to include a second untouched node whose `style` has already been read (so `styleDirty === false`), assert `update` spy is not called after `showImages: false` as well as after initial image application, assert only `"portrait"` receives a `style` event on clear, and assert the untouched node stays `styleDirty === false`.
    - Add negative/edge tests: `showImages: false` with zero resolved-image nodes does not call `cy.batch` or `cy.style().update()`; `showImages: false` when `cy.destroyed()` is `true` returns without calling `nodes()`, `batch()`, or `style().update()`.
  - `apps/web/src/lib/components/graph/graph-context-menu-controller.test.ts`:
    - Update `should update entity image focus...` (lines 121–140) to assert `node.data("imageFocus", "bottom")` is called and `cy.style` / `styleUpdate` is **not** called.
    - Add a real headless Cytoscape contract test (two nodes using `getPortraitStyle()`-equivalent `background-position-x`/`-y` function mappers, pre-reading styles on both so `styleDirty === false`): verify `handleSetImageFocus("bottom")` updates only the target node's `background-position-y` from `"0%"` to `"100%"`, emits `style` only for that node, leaves the untouched node with `styleDirty === false`, never calls `cy.style().update()`, and survives a subsequent `node.removeStyle()` call (proving no inline bypass was written).
    - Add negative/edge tests: missing element (`getElementById` returns `{ length: 0 }`) does not call `data()` or `style()`; destroyed `cy` (`destroyed: () => true`) returns without calling `getElementById()` or `style()`; `vault.updateEntity` rejection notifies error and does not mutate the live node.
- **Data Contracts & State Flow**:
  - `GraphImageManager` writes/removes transient Cytoscape node data keys `resolvedImage`, `isSilhouette`, and `appliedSilhouetteKey` (unchanged).
  - `GraphContextMenuController.handleSetImageFocus` persists `imageFocus: ImageFocus` through existing `vault.updateEntity` (unchanged) and mirrors it to live Cytoscape node data `imageFocus`.
  - No Svelte store shape change, no schema change, no persistence change (IndexedDB/OPFS/`localStorage` untouched), and no migration required.
- **Blast-Radius Caller & Consumer Test Check** (guardrail 11):
  - `GraphImageManager` callers outside `packages/graph-engine`:
    - `apps/web/src/lib/components/graph/graph-view-controller.svelte.ts:217` → `apps/web/src/lib/components/graph/graph-view-controller.test.ts` (mocks `GraphImageManager`)
    - `apps/web/src/lib/components/graph/graph-image-sync.ts` → `apps/web/src/lib/components/graph/graph-image-sync.test.ts` (mocks `GraphImageManager`)
    - `apps/web/src/lib/components/entity-detail/DetailConnectionsTab.svelte:141` → `apps/web/src/lib/components/entity-detail/DetailConnectionsTab.test.ts` (mocks `GraphImageManager`)
    - `apps/web/src/lib/services/portraits/vault-portrait-contract.test.ts:207` (uses real `GraphImageManager` with a `mockCy` that already provides `batch: (fn) => fn()`; does not assert on `style().update()`)
  - `GraphContextMenuController` callers:
    - `apps/web/src/lib/components/graph/ContextMenu.svelte:21` → `apps/web/src/lib/components/graph/ContextMenu.test.ts`
    - `apps/web/src/lib/components/graph/graph-context-menu-controller.test.ts`
  - Because `bun run test:changed` only maps edited paths to co-located tests, Section 4 explicitly runs `vault-portrait-contract.test.ts` and `ContextMenu.test.ts` as cross-workspace/consumer regression checks.
- **UI Conventions**:
  - No `.svelte` template, styling token, or Iconify icon changes. `GraphContextMenuController` keeps Svelte 5 Runes (`$state`, `$derived.by`, `$state.snapshot`) and constructor-based DI unchanged.
- **Cross-Layer Contract Verification** (guardrail 10):
  - Both edits cross into real Cytoscape style evaluation (`packages/graph-engine` and `apps/web` → `cytoscape`). Both test files include real headless Cytoscape assertions rather than relying purely on mocked `cy.style()` spies.

### Key Technical Decisions & Tradeoffs

- **Do not use `node.style(...)` inline bypasses in `handleSetImageFocus`**: `NodeHighlight.pulse()` and `NodeHighlight.clear()` (`apps/web/src/lib/components/graph/node-highlight.ts:57,67`) call `node.removeStyle()` on every selection change, which wipes all inline bypass styles. Writing `node.data("imageFocus", focus)` keeps the stylesheet mapper (`getPortraitStyle()`) authoritative and survives selection pulses.
- **Do not use `node.data("resolvedImage", undefined)` or `null` to avoid `updateStyle()`**: In Cytoscape 3.35.0, `define.data` ignores `value === undefined` (line 9036), and setting `null` would break existing `toBeUndefined()` expectations (`ImageManager.test.ts:793`). Calling `removeData(...)` + targeted `updateStyle()` inside `cy.batch(...)` preserves exact `undefined` data semantics.
- **File-local `StylableNode` type instead of module augmentation**: `node_modules/cytoscape/index.d.ts` omits `NodeSingular.updateStyle()`. A local optional-method type avoids global type-declaration side effects and gracefully tolerates minimal test mocks without `updateStyle`.
- **No `cy.nodes("[resolvedImage]")` selector change**: Keeping `this.cy.nodes().filter((n) => n.data("resolvedImage"))` preserves compatibility with existing `mockCy` unit tests in `ImageManager.test.ts` and `vault-portrait-contract.test.ts`, and avoids extra selector-parsing churn.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - `clearImages()`: clears `resolvedImage`, `isSilhouette`, and `appliedSilhouetteKey` on matching nodes inside one `cy.batch(...)`, releases cached URLs, emits one batched `style` notification for only those nodes, and reverts selector-driven styles (e.g. `border-width` `"7px"` → `"0px"`).
  - `handleSetImageFocus(focus)`: persists `imageFocus` via `vault.updateEntity`, updates `node.data("imageFocus", focus)` on the live target node, triggers `style` for that node only, updates `background-position-x`/`-y` via `getPortraitStyle()`, and closes the picker/context menu.
- **Negative / Error Path**:
  - `vault.updateEntity` rejects in `handleSetImageFocus`: logs error, notifies the user via `notificationStore.notify(..., "error")`, and never touches Cytoscape node data or style.
  - Missing node (`cy.getElementById(id).length === 0`): `handleSetImageFocus` completes without calling `node.data()` or `cy.style().update()`.
- **Cancellation / Edge Case**:
  - Destroyed Cytoscape instance (`cy.destroyed() === true`): both `clearImages()` (via `sync({ showImages: false })`) and `handleSetImageFocus()` return safely without querying elements or updating styles.
  - Zero nodes with `resolvedImage` when `showImages: false` runs: `clearImages()` clears internal caches/maps, skips `cy.batch(...)` and `updateStyle()`, and emits zero `style` events.
  - Multi-node selection in `handleSetImageFocus`: returns early (unchanged existing guard).
  - Same `imageFocus` value re-selected: `define.data` calls `self.updateStyle()` unconditionally without error; `applyContextStyle` short-circuits via `fnValue === mapping.prevFnValue`.
  - `clearImages()` runs after images were cleared during an in-flight resolve: existing `generation++` and `shouldStop()` cancellation logic in `ImageManager.ts` remains unchanged.

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (4 files: 2 source + 2 test; well under `<= 15–20` non-mechanical files).

- [ ] **Task 1: Tests first** — In `packages/graph-engine/src/sync/ImageManager.test.ts` and `apps/web/src/lib/components/graph/graph-context-menu-controller.test.ts`, update the existing style-update assertions and add failing tests for:
  - `ImageManager.clearImages()` emitting `style` only for cleared nodes (headless Cytoscape, untouched node `styleDirty === false`), `cy.style().update()` not called after `showImages: false`, zero-resolved-node no-op, and destroyed `cy` no-op.
  - `GraphContextMenuController.handleSetImageFocus()` updating `background-position-y` on real headless Cytoscape without `cy.style().update()`, untouched node `styleDirty === false`, persistence across `node.removeStyle()`, missing element (`length: 0`), destroyed `cy`, and `vault.updateEntity` rejection.
- [ ] **Task 2: Replace `ImageManager.clearImages()` full restyle** — In `packages/graph-engine/src/sync/ImageManager.ts`, guard `this.cy.destroyed()`, collect nodes with `resolvedImage`, wrap cleanup in `this.cy.batch(...)` only when non-empty, and call `(node as StylableNode).updateStyle?.()` on each cleared node instead of `this.cy.style().update()`.
- [ ] **Task 3: Remove `handleSetImageFocus()` full restyle** — In `apps/web/src/lib/components/graph/graph-context-menu-controller.svelte.ts`, guard `!cy || cy.destroyed?.()`, patch `node.data("imageFocus", focus)` when `node.length > 0`, remove `this.getCy().style().update()`, and update the explanatory comment.
- [ ] **Task 4: Confirm zero remaining `style().update()` calls** — Re-run `rg -n -U "\.style\(\)\s*[\s\S]{0,80}\.update\(" apps/web/src packages/graph-engine/src` and verify no matches remain.
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run the impacted-only checks, explicit consumer tests, and Playwright perf specs listed in Section 4. Perform one quick manual browser check (toggle image focus crop on a portrait node in the graph, then select/deselect it to confirm Canvas repaint and pulse survival), noting in the PR what was and was not verified.

---

## 4. Verification Gate

```bash
# Impacted-only unit tests and lint
bun run test:changed
bun run lint:changed

# Explicit cross-workspace/consumer regression tests (not guaranteed to be selected by test:changed)
bun run --filter web test -- src/lib/services/portraits/vault-portrait-contract.test.ts src/lib/components/graph/ContextMenu.test.ts src/lib/components/graph/graph-view-controller.test.ts

# Scoped type-checks (affected workspaces: web and graph-engine)
bunx --cwd apps/web svelte-check --tsconfig ./tsconfig.json --threshold error
bunx tsc --noEmit -p packages/graph-engine/tsconfig.json

# Fallow audit (0 introduced findings)
bun run fallow:audit

# Existing performance specs
# graph-images.spec.ts is in playwright.performance.config.ts testMatch:
bun run --filter web test:performance -- graph-images.spec.ts
# large-graph.spec.ts is NOT in playwright.performance.config.ts; run it against playwright.config.ts from apps/web:
bunx --cwd apps/web playwright test --config=playwright.config.ts tests/performance/large-graph.spec.ts

# Confirm no remaining style().update() calls
rg -n -U "\.style\(\)\s*[\s\S]{0,80}\.update\(" apps/web/src packages/graph-engine/src

# Pre-PR review (after codex-review Sweeps 0–8 on git diff origin/staging...HEAD)
bun scripts/codex-review-stamp.mjs
```
