# Activity-Based Phone Bottom Bar and Prepare Hub Mini-Spec (#5458)

Part of #5453 (WS2 of #5424). Map: `docs/ia/navigation-baseline.md` §4, decision 2. Builds on #5456 (PR #5484).

## 1. Specification (What & Why)

### Problem Statement

The phone bottom bar is a row of unlabelled view icons, while Play, generators, tables and the journal are hidden in the
menu drawer. Navigation should be four activities: World, Prepare, Play and Utilities.

### What the code does today

- Below `md`, the Activity Bar holds Graph, Map, Canvas, Timeline, Table, Entities, Oracle and Utilities. The first
  seven are also in the World switcher (#5457), which shows on World views only.
- The drawer (`MobileMenu.svelte`) lists every navigation item, the Guided Mode toggle, the vault controls, Settings,
  Patreon, Explore, Help, Privacy and Terms.
- In Guided Mode, which is on by default, the Activity Bar and switcher are hidden. A phone user then navigates only
  through the drawer.
- Desktop uses the same component as a vertical rail.

### Scope & Boundaries

- **In Scope** (below `md` only):
  - A bar with four icon-only slots, with the current activity marked and announced (`aria-current`).
  - A Prepare hub: Generators, Random tables and decks, Templates, Lore Oracle.
  - Session Journal added to the Play screen.
  - A trimmed drawer.
  - The new bar and the World switcher on phones in Guided Mode too.
  - Removing the header dice button for GMs on phones (moved here from #5456 by the owner).
  - Keeping that button for live-session players, in Guided Mode too.
- **Out of Scope**:
  - The desktop rail (#5460). Desktop looks and behaves as before.
  - Live-session Search and Leave session (#5461).
  - Any change to the World switcher, the Utilities list contents, generators, tables or templates themselves.

### Slots

| Slot      | Tap                      | Marked current on                    |
| --------- | ------------------------ | ------------------------------------ |
| World     | goes to Graph            | Graph, Map, Canvas, Timeline, Table  |
| Prepare   | opens the Prepare hub    | `/tables`, `/decks`, or the hub open |
| Play      | goes to `/play`          | `/play`, `/adventure`, `/dice`       |
| Utilities | opens the Utilities list | the list open                        |

### Slots by mode

| Mode                    | Slots                           | Header dice button           |
| ----------------------- | ------------------------------- | ---------------------------- |
| GM                      | World, Prepare, Play, Utilities | none                         |
| Published-world visitor | World, Play, Utilities          | as today (not in Guided)     |
| Live-session player     | World, Utilities                | always, Guided Mode included |

A live player is identified by `sessionModeStore.guestUsername`. Guided Mode changes no slots. On desktop, Guided Mode
still hides the rail (#5460 settles that).

### Prepare hub

| Row                     | Action (existing)                           | Notes                                             |
| ----------------------- | ------------------------------------------- | ------------------------------------------------- |
| Generators              | `modalUIStore.openGeneratorWorkflow()`      | needs a ready vault; otherwise left out           |
| Random tables and decks | link to `/tables`                           |                                                   |
| Templates               | `modalUIStore.openSettings("templates")`    | your own templates; community ones stay reachable |
| Lore Oracle             | `layoutUIStore.toggleSidebarTool("oracle")` | with AI off, labelled as the World switcher does  |

### Where every phone item goes

| Item                                    | Phone entry point                      |
| --------------------------------------- | -------------------------------------- |
| Graph, Map, Canvas, Timeline, Table     | World, then the switcher               |
| Entities                                | World, then the switcher               |
| Oracle                                  | World switcher; Prepare hub            |
| Generators, Rolls & Decks               | Prepare hub                            |
| Play, Session Journal                   | Play                                   |
| Shelf, Notes, Chat, Settings, Help, Cif | Utilities                              |
| Guided Mode toggle, vault controls      | drawer                                 |
| Front page, Patreon, Privacy, Terms     | drawer (legal links also in Utilities) |

Guests have no Prepare, so on a phone they have no entry to the Random Tables page itself. They can still draw tables and
decks in the dice window, from Play (published visitors) or the header dice button (live players).

The drawer loses its Views, Tools, Settings, Explore and Help entries. Vault controls stay because Export backup and
Save are not in Utilities.

### Acceptance Criteria

- [x] At 360px the bar shows icon-only slots with accessible names, each at least 44px, with no sideways scroll, in Fantasy, Workspace and
      Sci-Fi.
- [x] The current slot is marked visibly and with `aria-current`; panel slots expose `aria-expanded`.
- [x] Every item `navItems()` can return, in every mode, has a phone entry point (test over `nav-items.ts`).
- [x] Reachability probe at 360px: Graph, Search and Create on every standard view.
- [x] Walkthrough on phone, AI on and off: every task completes, with tap counts recorded against §6 of the map.
- [x] Closing the Prepare hub (Escape, close button, backdrop) returns focus to the Prepare slot.
- [x] The header dice button is gone for GMs at every width and follows the table above for guests.
- [x] In Guided Mode at 360px the bar and World switcher show, so every World view is reachable.
- [x] A live player in Guided Mode has the header dice button and no Play slot.
- [x] Desktop is unchanged, Guided Mode included.

---

## 2. Technical Plan (How & Where)

All paths are under `apps/web/src/` unless noted.

- `lib/components/layout/PhoneActivityBar.svelte` (new, `md:hidden`): the four slots. `ActivityBar.svelte` becomes
  desktop only. The Utilities slot keeps the `activity-bar-utilities` test id, which Cif's tips and focus return use.
- `lib/components/layout/activity-slots.ts` (new): which slots a mode gets and which is current, from `activity` and
  `navItems()`.
- `lib/components/layout/PrepareHub.svelte` and `prepare-items.ts` (new): the same sheet pattern as Utilities.
- `lib/stores/ui/modal-ui.svelte.ts`: `showPrepare`, in the open-dialog getter; bump the cached store version.
- `lib/components/modals/GlobalModalProvider.svelte`: lazy-load the hub.
- `lib/components/layout/MobileMenu.svelte`: remove the entries listed above.
- `routes/(app)/+layout.svelte`: Guided Mode keeps hiding the desktop rail and panels, but not the phone bar or switcher.
- `lib/components/solo/PlayPage.svelte`: a Session Journal card for GMs.
- `lib/components/layout/AppHeader.svelte`: dice button for guests only, shown to live players in Guided Mode.
- `lib/config/help-coach-marks.ts`, help articles and the `help-engine` `app-navigation` and `dice-roller` entries.
- `apps/web/scripts/screenshots/walkthrough.ts`: new phone steps for T3a, T3b, T4, T5, T6, T8 and T10.
- Browser tests that use phone bar or drawer test ids.

**State**: one boolean in memory. Nothing is persisted. No schema change.

**UI**: Svelte 5 runes, `chrome-*` tokens, Iconify Lucide icons. The current slot is drawn in full-strength ink with an
indicator, not accent colour alone (the accent is under 3:1 on light chrome). The slots are icons only, like the World
switcher, each with an `aria-label`. Rows in
the Prepare hub and Utilities list keep their text.

### Failure, Edge & Cancellation Paths

- **Negative**: no ready vault leaves Generators out of the hub; the hub still opens.
- **Cancellation**: closing the hub changes nothing.
- **Edge**: a maximised map and VTT hide the bar and header, as today.

### Expected taps from the Table (phone)

| Task          | Today | After |
| ------------- | ----- | ----- |
| T3a Generator | 2     | 2     |
| T3b Table     | 3     | 3     |
| T4 Map        | 1     | 1     |
| T5 Solo play  | 2     | 1     |
| T6 AI GM      | 3     | 2     |
| T8 Oracle     | 1     | 1     |
| T10 Roll dice | 1     | 2     |

Entities and the Oracle go from one tap to two on non-World views.

---

## 3. Tasks

- [x] **Task 1: Tests (TDD)**: slots per mode and current slot; hub rows per mode; every nav item has a phone entry;
      drawer contents; dice button.
- [x] **Task 2**: slot and hub data, store flag.
- [x] **Task 3**: bar, hub, drawer, Play card, header.
- [x] **Task 4**: browser test at 360px, walkthrough, help.
- [x] **Task 5: Verification Gate**.

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)
(cd apps/web && bunx playwright test tests/activity-bar-phone.spec.ts tests/utilities-list.spec.ts tests/play-dice.spec.ts tests/cif-tips.spec.ts --workers 1)
bunx fallow audit --format json --quiet --explain --gate-marker agent
```

Then the `codex-review` review, and the walkthrough and reachability probe: filtered runs on a dev server while working,
and one production run for the recorded results (`apps/web/tests/screenshots/README.md`).

## 5. Owner decisions

1. **Decided (owner, 2026-12-03): the Prepare hub is a sheet** over the current view, like Utilities. No new route.
2. **Decided (owner, 2026-12-03): Guided Mode on a phone shows the bar and the World switcher.** Without the switcher,
   Map, Canvas, Timeline, Table and Entities would have no phone entry once the drawer is trimmed.
3. **Decided (owner, 2026-12-03): published visitors get World, Play and Utilities; live players get World and Utilities**
   and keep the header dice button, so rolling never takes them off the session view.
4. **Decided (owner, 2026-12-03): no visible labels on any bar**, this one included.
