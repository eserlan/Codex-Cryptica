# Icon-only entity toolbar with responsive contextual actions Mini-Spec

Issue: [#5794](https://github.com/eserlan/Codex-Cryptica/issues/5794) · Base: `staging`

## 1. Specification (What & Why)

### Problem Statement

The entity detail toolbar shows text labels beside its icons, which uses up horizontal space. On phones, the compact mode keeps only Edit and Copy link on the bar, so Expand in Zen, Find in graph and everyday play actions (play sound bite, open the battlemap, show the image to guests, chat) sit in More. We want an icon-only bar that fills the width it actually has, choosing actions by a fixed priority order, and moves whatever does not fit into More, without squeezing the title.

### Scope & Boundaries

- **In Scope**:
  - `EntityActionBar` / `EntityActionMenu` render model: the bar shows icons only at every width, and More keeps icon and text.
  - A priority on each action in the `entity-actions.svelte.ts` registry, plus a pure fitting function that splits the actions between bar and More using the container's measured width.
  - Separating "play" variants from "create" variants that currently share one builder: Play sound bite vs Generate sound bite, and Open map vs Build map.
  - Promoting Show image to guests, Chat with character, Play sound bite, Open battlemap/delve map and Send to Shelf to the bar when they are eligible and there is room.
  - `DetailHeader` layout: one toolbar instance, not the two it has today. On narrow panels the toolbar gets its own row.
  - `ZenHeader` picks up the same bar: icon-only, width-aware, and still without an Expand action.
- **Out of Scope**:
  - Entity metadata, Set parent, navigation tabs, unrelated app menus.
  - New action implementations, new handlers or permission rules, and a user-customisable toolbar.
  - Changing action labels or copy, apart from what the play/create split requires.
  - `seo/EntityDetailModal.svelte` (it does not use the shared bar).

### Acceptance Criteria

- [ ] The top toolbar shows no visible text labels at any width. Every bar button keeps `aria-label`, a `title` tooltip, focus-visible styling and a target of at least 44×44 CSS px. Every item in More keeps its icon and text.
- [ ] Expand in Zen is on the standard detail bar at 360 px panel width, with Back, More and a readable title.
- [ ] Bar priority order: **1** Expand, Edit → **2** Find in graph, guest Copy link → **3** contextual play actions (Play sound bite, Open map, Show image to guests, Chat with character) → **4** Send to Shelf. As width shrinks, the lowest-priority actions move to More first.
- [ ] Eligibility does not change. Edit needs an owner, or a guest with `canGuestEdit`. Find in graph appears only on the graph route. Copy link is for guests with a `publishId`. Shelf is owner-only. Play sound bite needs an existing `soundBite`. Open map needs an existing canvas. Show image to guests needs a host who is hosting and an image. Chat is for a guest, a character, and chat that is enabled and has instructions.
- [ ] Generate sound bite, Build map, AI revise, Change image, Choose silhouette, MonsterLabs and Delete always stay in More. Delete is last and in the danger tone.
- [ ] Each eligible action renders exactly once, on the bar or in More, and never in both. More is always reachable when it has items. Order on the bar and in More follows registry order and is the same each time at a given width.
- [ ] The bar never clips or scrolls horizontally, and never squeezes the title below its minimum width. On narrow panels it moves to its own row below the title row.
- [ ] Splitting uses the measured container width (ResizeObserver), so a narrow desktop split pane behaves like a phone.
- [ ] The Zen header uses the same policy, has no Expand action, and keeps its Zen test IDs and the Zen-only menu items (Copy content, Open in new tab).
- [ ] Regression tests are updated for the registry, the fitting function, `EntityActionBar`, `DetailHeader` and the Zen header.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files** (all under `apps/web/src/lib/components/`):
  - `entity-detail/entity-actions.svelte.ts`: replace `placement: "primary" | "menu"` with `barPriority?: 1 | 2 | 3 | 4`; leaving it unset means menu-only. Changes by action:
    - `edit` and `expand` → 1.
    - `find-in-graph` and `copy-link` → 2.
    - `soundBiteAction`: Play when `entity.soundBite` exists, priority 3. Generate, priority unset.
    - `delveMapAction`: Open when `existingCanvas` exists, priority 3. Build, priority unset.
    - `show-image-to-guests` and `chat` → 3.
    - `shelf` → 4.
    - All other actions are unchanged and menu-only.

    The builder order (the registry order) stays the single display order. Optionally move `expand` next to `edit` so the core group reads Edit, Expand, Find in graph.

  - `entity-detail/entity-action-layout.ts` (new, pure, no Svelte): `fitEntityActions(actions, availablePx, { slotPx = 44, gapPx = 4 })` returns `{ bar, menu }`.
    1. Compute the slots: `floor((availablePx + gap) / (slot + gap))`.
    2. Reserve one slot for More if any action would end up in More.
    3. Pick bar actions by ascending `barPriority`. Break ties by registry index, and never skip a higher-priority action to fit a lower one.
    4. Return both lists in registry order.
  - `entity-detail/EntityActionBar.svelte`:
    - Drop the `compact` prop and the visible label spans. The `aria-label` and `title` stay.
    - The root becomes `flex-1 min-w-0 overflow-hidden justify-end` with `bind:this`.
    - A `$effect` connects a `ResizeObserver` that writes `availablePx` to `$state`. Reading `clientWidth` with flex-basis 0 means the measured width is not driven by the bar's own content, so there is no feedback loop.
    - An optional `availableWidth` prop overrides the measurement for tests and SSR. With no measurement yet, the fallback shows priority 1 only.
  - `entity-detail/EntityActionMenu.svelte`: drop `compact` and the visible "More" text, so the trigger is icon-only with `aria-label="More"`. Menu items stay unchanged.
  - `entity-detail/DetailHeader.svelte`:
    - Render `EntityActionBar` once. Today two instances are in the DOM at once (`md:hidden` and `hidden md:flex`), which duplicates test IDs.
    - Use the existing `@container`. Below about `@max-[28rem]` the bar wraps to its own full-width row under back, thumbnail and title. Above that it shares the row, with the title at `flex: 1 1 14rem` and a minimum of about 10rem.
    - The desktop Close button stays outside the bar.
  - `zen/ZenHeader.svelte`: the existing `zenActions` keeps filtering out `expand` and keeps its test-ID remap. The bar wrapper gets `flex-1 min-w-0` so it can measure. The draft, approve and report buttons stay outside the bar.
- **Data Contracts & State Flow**:
  - `EntityAction` changes: `placement` → `barPriority?`. Call sites that read `placement`: `EntityActionBar`, the tests, and the Zen-only actions in `ZenHeader`, which become menu-only by omitting the priority.
  - Width is transient component `$state` from the ResizeObserver. Nothing is persisted and there is no store or migration change.
- **UI & Design Tokens**:
  - Keep the existing classes: `touch-target`, `text-theme-text`, `hover:bg-theme-primary/10`, `focus-visible:outline-theme-primary`, and `text-theme-danger` for Delete.
  - Set an explicit minimum size on bar buttons (`min-h-11 min-w-11` on touch, or `touch-target` plus padding) so desktop also meets the 44 px target the fitting maths assumes.
  - Icons stay as Iconify classes. No new dependency.

### Key Technical Decisions & Tradeoffs

- **Priority in the registry, fitting in a pure function.** The policy stays in one place, shared by the detail panel and Zen, and can be unit-tested without layout. It replaces the hardcoded `edit`/`copy-link` compact list.
- **Measure, don't use breakpoints.** A ResizeObserver on the bar's own flex-basis-0 slot reflects split panes and Zen widths. Fixed 44 px slots make the maths deterministic and avoid measuring each button.
- **Show nothing extra until measured.** Before the first measurement (SSR or jsdom), the bar shows priority 1 only, so the first paint never overflows.
- **Split shared builders into play and create variants** instead of adding new ids. The ids `sound-bite` and `delve-map` and their test IDs are kept, so help targets and E2E selectors keep working. Only the priority depends on whether the sound bite or canvas already exists.
- **Own row on narrow panels.** Letting the title wrap under a full toolbar beats shrinking the title to a few characters, and the issue allows it.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: At an owner desktop width, the bar shows Edit, Expand, Find in graph, Play sound bite and Shelf, followed by More with AI revise … Delete.
- **Negative / Error Path**:
  - Actions still go through `guarded()`, so a failure shows a notification and nothing is thrown.
  - If ResizeObserver is missing, as in jsdom or old browsers, the fallback shows priority 1 only and never overflows.
  - If the width is too small even for priority 1 plus More, keep More and put everything else in it, so More is always reachable.
- **Cancellation / Edge Case**:
  - With no menu-only actions and everything fitting on the bar, there is no More button, which is the existing behaviour.
  - A busy or done state (Shelf tick, MonsterLabs spinner) keeps the same slot. The icon swaps but the width stays the same, so the bar does not reflow.
  - A help highlight on an action that moved to More still works through the existing `codex:help-reveal` handler.
  - While editing, the bar is hidden, which is unchanged.
  - Long titles wrap and are never truncated by the bar.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)**
  - `entity-action-layout.test.ts` (new): the tier order as width shrinks; play actions move to More after Shelf does; each action appears exactly once; More is reserved only when needed; registry order holds inside bar and menu; zero or negative width gives only More.
  - `entity-actions.test.ts`: priorities per action; Play vs Generate sound bite; Open vs Build map; guest Chat and Show image to guests get priority 3; menu-only set; Delete stays last; existing eligibility tests updated from `placement` to `barPriority`.
- [ ] **Task 2: Core logic**
  - Add `barPriority` and remove `placement` in `entity-actions.svelte.ts`.
  - Split the sound bite and delve map priorities.
  - Implement `fitEntityActions`.
- [ ] **Task 3: UI integration**
  - `EntityActionBar`: icon-only, ResizeObserver, `availableWidth` prop, no `compact`.
  - `EntityActionMenu`: icon-only trigger.
  - Rewrite `EntityActionBar.test.ts`: no visible labels; `aria-label` and `title` kept; width override drives the split; no More when it has nothing.
- [ ] **Task 4: Header layouts**
  - `DetailHeader`: single bar instance, container-query own row on narrow panels, title minimum width.
  - `ZenHeader`: measuring wrapper.
  - Update `DetailHeader.actions.test.ts`, `help-targets.test.ts` and the `ZenHeader.*.test.ts` suites (shelf, monsterlabs and delete now find items on the bar or in More, through the test ID).
- [ ] **Task 5: Manual checks**
  - In the dev server, check a standard entity, an existing battlemap, an NPC with audio, a hosted image, guest chat and a long title.
  - Widths: 360 px phone, a narrow desktop split pane, and full desktop.
  - Check Tab and arrow-key navigation through the bar and More, and at least two themes.
- [ ] **Task 6: Verification gate** (below), then `codex-review` and its stamp.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bunx fallow audit --format json --quiet --explain --gate-marker agent
```

Decision: tooltips stay as is. Bar buttons keep the browser's `title` tooltip, which shows on hover only, and keyboard and screen-reader users get the name through `aria-label`. No tooltip component is added here.
