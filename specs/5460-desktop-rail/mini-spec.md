# Desktop Rail Mini-Spec (#5460)

Part of #5453 (WS2 of #5424). Map: `docs/ia/navigation-baseline.md` §4.

## 1. Specification (What & Why)

### Problem Statement

The desktop rail lists views first and tools second, so items are arranged by how they behave, not by what the user is
doing. Phones are already grouped by activity (#5458).

The rail also does not fit common window heights. Measured at 1440px wide on a dev server, GM, AI on, Cif available
(15 buttons, 890px of content):

| Window height | Space for the rail | Buttons ending below it                  |
| ------------- | ------------------ | ---------------------------------------- |
| 720           | 606                | Shelf, Notes, Session Journal, Chat, Cif |
| 768           | 654                | Notes, Session Journal, Chat, Cif        |
| 900           | 786                | Chat, Cif                                |
| 1080          | 966                | none                                     |

And with AI disabled, Cif disappears from the rail without saying why (the one desktop step the walkthrough fails).

### Scope & Boundaries

- **In Scope**:
  - Rail grouped by `activity`, icons only, dividers between groups.
  - Accessible group names, tooltips, `aria-current` on the current view.
  - The rail fitting short windows.
  - Cif's AI-disabled state on desktop.
- **Out of Scope**:
  - Visible labels, group headings or a compact toggle (owner: no labels on any bar).
  - The World switcher on desktop (decision 2).
  - The header, footer and phone navigation.
  - The 768px header overflow (#5469).

### The rail

Top to bottom. Order inside a group is the order of `navItems()`.

| Group     | Items                                                 | Position      |
| --------- | ----------------------------------------------------- | ------------- |
| World     | Graph, Map, Canvas, Timeline, Table, Entities, Oracle | top           |
| Prepare   | Rolls & Decks, Generators                             | after World   |
| Play      | Play, Session Journal                                 | after Prepare |
| Utilities | Shelf, Notes, Chat, Cif                               | bottom        |

Who gets each item stays as `navItems()` decides today. A group with no items is left out, with its divider.

### Cif states on the rail

| Help assistant flag | AI disabled | Rail                                                                                                                                               |
| ------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| on                  | no          | Cif button, as today                                                                                                                               |
| on                  | yes         | Crossed-out Cif icon in the same place (same ink as the rest, to stay legible), named "Cif (off because AI is disabled)"; opens the Utilities list |
| off                 | either      | no button                                                                                                                                          |

The Utilities list already shows the reason and has Help beside it (#5459).

### Acceptance Criteria

- [x] Items appear in their activity group, in the order above, each with a tooltip and an accessible name (tests over
      every mode `navItems()` has).
- [x] Each group has an accessible name and no visible text.
- [x] The current view has `aria-current="page"`; panel tools expose `aria-pressed`.
- [x] Tab order follows the visual order.
- [x] At 1440×720, 768, 900 and 1080, every button for a GM with AI on is fully inside the window, in Fantasy,
      Workspace and Sci-Fi.
- [x] On a shorter window the rail scrolls, and every button can be reached.
- [x] With AI disabled, the Cif slot opens the list showing the reason; closing it returns focus to that slot.
- [x] Reachability probe at 1440px: Graph, Search and Create on every standard view.
- [x] Desktop walkthrough, AI on and off: no task takes more clicks than before this change, and T7 with AI off ends on
      the reason. Against the WS1 baseline the one known exception is T10 (1 click then, 2 since #5456, owner decision 3
      in the map).
- [x] Guided Mode still hides the desktop rail; phones are unchanged.

---

## 2. Technical Plan (How & Where)

All paths are under `apps/web/src/` unless noted.

- `lib/components/layout/rail-groups.ts` (new): groups `navItems()` by `activity`, dropping empty groups.
- `lib/components/layout/ActivityBar.svelte`: one loop over groups, each a `role="group"` with `aria-label`; one item
  snippet for links and buttons; Utilities pinned with `mt-auto`. Spacing tightened; buttons are 40px, 36px when the
  window is shorter than 800px; `overflow-y-auto` as the last resort.
- `lib/components/help-assistant/HelpAskButton.svelte`: an AI-off appearance and name. Same test id.
- `lib/components/layout/UtilitiesList.svelte` / `NavSheet.svelte`: return focus to the displayed opener, whether that
  is the phone slot or the rail button (`firstDisplayed`).
- `lib/content/help/finding-your-way-around.md` and the `help-engine` `app-navigation` entry.
- No walkthrough change: T7 keeps the `help-assistant-button` step, and its success already accepts the reason.
- `docs/ia/navigation-baseline.md`: record the rail order and Cif state.

**State**: none new. Nothing is persisted.

### Key Technical Decisions & Tradeoffs

- **Everything stays one click.** Moving Shelf, Notes and Chat into a list would solve the height more simply, but would
  add a click to each.
- **Size by window height, not a setting.** There is no compact toggle.
- **Badges and scrolling**: the Notes count sits outside its button; the scroll container needs padding so it is not cut.

### Failure, Edge & Cancellation Paths

- **Positive**: click any rail item; it opens as today.
- **Negative**: AI disabled; the Cif slot never opens the assistant.
- **Cancellation**: Escape or backdrop closes the list with no action.
- **Edge**: guests and live players get fewer items and no empty groups; no initialised vault drops Generators.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Tests (TDD)**: `rail-groups.test.ts` and `ActivityBar.test.ts` (groups, order, names, `aria-current`,
      guest variants, three Cif states).
- [x] **Task 2: Rail**: grouping, markup, sizing.
- [x] **Task 3: Cif off**: button state and focus return.
- [x] **Task 4: Browser test and docs**: `tests/desktop-rail.spec.ts` (heights, themes, scroll, AI off); help; map.
- [x] **Task 5: Verification Gate**.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)
(cd apps/web && bunx playwright test tests/desktop-rail.spec.ts tests/utilities-list.spec.ts tests/cif-tips.spec.ts --workers 1)
bunx fallow audit --format json --quiet --explain --gate-marker agent
```

Then the `codex-review` specialist review, and the WS1 reachability probe and walkthrough on a production build
(screenshots stay out of git).

---

## 5. Owner decisions (2026-12-03, as recommended)

1. **Utilities on the rail.** Keep Shelf, Notes, Chat and Cif as direct buttons, with no extra Utilities
   button; Settings, Help and the rest stay in the header and footer. With AI off, the Cif slot opens the Utilities list.
2. **World switcher on desktop.** No. The rail already shows all seven World items together.
3. **Short windows.** Smaller buttons below 800px height, scrolling only below what that fits.
