# Utilities List Mini-Spec (#5459)

Part of #5453 (WS2 of #5424). Map: `docs/ia/navigation-baseline.md` §4, decision 6.

## 1. Specification (What & Why)

### Problem Statement

Utilities are spread over the phone drawer, the header, Settings and the Activity Bar, so there is no one place to look. Cif
disappears without explanation when AI is disabled. WS2 needs one Utilities list now, which #5458 then uses as the Utilities
activity.

### What the code does today

- Cif is a button at the end of the Activity Bar, shown only when `isHelpAssistantAvailable()` is true: the help assistant flag
  is on **and** AI is not disabled.
- The flag is on for staging, for production builds (`apps/web/.env.production` sets `VITE_HELP_ASSISTANT=true`), and for
  development with a local switch. It is off in other development and self-made builds.
- Published-world visitors and live-session players both run with `sessionModeStore.isGuestMode`. A published world also has
  `guestVault.publishId`. Both see Cif today when it is available.
- On a phone, guests get Settings, Help, Explore and the vault controls from the drawer.

### Scope & Boundaries

- **In Scope**:
  - A Utilities list: a labelled panel opened over the current view. No new route (WS2 "done when").
  - A temporary phone entry point: a Utilities button in the Activity Bar below `md`, in the place of the Cif button.
  - Cif's available and AI-disabled states in the list.
  - The guest variants in the table below.
- **Out of Scope**:
  - The four-activity bottom bar and trimming the drawer (#5458).
  - The desktop rail (#5460). Desktop keeps its current Cif button and header controls.
  - Search and Leave session for live-session players (#5461).
  - Any change to Cif, Settings, Import, Share or the vault switcher themselves.

### Contents

Order and groups, top to bottom. "GM" means not in guest mode.

| Group | Row            | Action (existing)                       | GM  | Published visitor | Live player |
| ----- | -------------- | --------------------------------------- | --- | ----------------- | ----------- |
| Help  | Cif            | `toggleCif()`                           | yes | yes               | yes         |
| Help  | Help           | `modalUIStore.openSettings("help")`     | yes | yes               | yes         |
| Help  | Chat           | the `guest-chat` item from `navItems()` | AI  | yes               | yes         |
| Tools | Notes          | the `quicknote` item from `navItems()`  | yes | no                | no          |
| Tools | Shelf          | the `shelf` item from `navItems()`      | yes | no                | no          |
| World | Switch vault   | `modalUIStore.openVaultSwitcher()`      | yes | no                | no          |
| World | Import         | `openImportWindow()`                    | yes | no                | no          |
| World | Share          | `soloPlayGuard.requestShare()`          | yes | no                | no          |
| App   | Settings       | `modalUIStore.openSettings("vault")`    | yes | yes               | yes         |
| App   | Explore worlds | link to `/worlds`                       | yes | yes               | **no**      |
| App   | Front page     | the header brand's behaviour            | yes | yes               | **no**      |
| App   | Changelog      | `onboardingStore.showChangelog = true`  | yes | yes               | yes         |
| App   | Privacy, Terms | links, new tab                          | yes | yes               | yes         |

- "AI": shown to a GM only when AI is enabled, as `navItems()` already does.
- Switch vault and Share need an initialised vault; otherwise the row is left out.
- Explore worlds and Front page are left out for a live player (decision 1). Both move the player off the session page.
  Only the Exit button and closing the tab call `leaveSession()`; what happens to the connection and the way back after
  navigating away is not tested.

### Cif states

| Help assistant flag | AI disabled | Row                                                                                       |
| ------------------- | ----------- | ----------------------------------------------------------------------------------------- |
| on                  | no          | "Cif", opens Cif                                                                          |
| on                  | yes         | "Cif", not actionable, with visible text: "Off because AI is disabled. Help still works." |
| off                 | either      | no row                                                                                    |

### Acceptance Criteria

- [ ] At 360px, Utilities opens a list holding every row in the table for the current mode.
- [ ] T7 (ask Cif) and T9 (Settings) each take 2 taps on a phone, recorded in `walkthrough.ts`. Desktop steps are unchanged.
- [ ] With AI disabled and the flag on, T7 ends on the visible reason. Help is in the same list.
- [ ] Choosing a row closes the list, then runs the action. Escape, the close button and the backdrop close it and return focus
      to the Utilities button.
- [ ] Closing Cif returns focus to the Utilities button on a phone.
- [ ] Rows are at least 44px high and carry visible text labels. The list scrolls if it is taller than the screen.
- [ ] The Activity Bar does not scroll sideways at 360px for a GM, with Cif on or off.
- [ ] Desktop (`md` and up) looks and behaves as before.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

All paths are under `apps/web/src/`.

- `lib/components/layout/utility-items.ts` (new): returns the grouped rows for the current mode. Shelf, Notes and Chat come from
  `navItems()`, so there is still one navigation list.
- `lib/components/layout/UtilitiesList.svelte` and `UtilityListRow.svelte` (new): the dialog and one row. Renders rows, closes, runs the action.
- `lib/stores/ui/modal-ui.svelte.ts`: `showUtilities` with open and close, included in the open-dialog getter so the background
  goes inert. Bump the cached store version. The file is already 569 lines, so add nothing else there.
- `lib/components/modals/GlobalModalProvider.svelte`: lazy-load the list.
- `lib/components/layout/ActivityBar.svelte`: a Utilities button (`activity-bar-utilities`, `md:hidden`); the Cif block becomes
  `hidden md:flex`.
- `lib/components/help-assistant/HelpAssistantHost.svelte`: add the Utilities button to the focus-return selector.
- `lib/content/help/finding-your-way-around.md`: say where Utilities is on a phone.
- `apps/web/scripts/screenshots/walkthrough.ts`: new phone steps for T7 and T9.

**State**: one boolean in memory. Nothing is persisted. No schema change.

**UI**: Svelte 5 runes, the existing `focusTrap` action, `chrome-*` tokens (it is application chrome), Iconify Lucide icons.

### Key Technical Decisions & Tradeoffs

- **Panel, not route**: keeps the current view and context, and meets "no new route".
- **Replace the phone Cif button**: Cif goes from 1 tap to 2 on a phone, as the paper test already accepted (T7).
- **Bar width**: seven 44px items and their divider take about 313px. A Utilities button with a second divider would reach about
  362px, so the divider before it is dropped below `md`, giving about 357px. The browser test measures this.
- **Drawer unchanged**: some rows appear in both places until #5458 trims it. Removing them now would leave a gap if #5458 slips.
- **Utilities does not depend on Cif**: the button is shown whether or not Cif is.

### Failure, Edge & Cancellation Paths

- **Positive**: tap Utilities, tap a row, the matching panel or dialog opens.
- **Negative**: Share while shared play is blocked shows the guard's existing reason. Import with a blocked pop-up behaves as
  the current Import button does.
- **Cancellation**: Escape or backdrop closes with no action. AI disabled while the list is open turns the Cif row off in place.
- **Edge**: no initialised vault, guided mode and a maximised map. The Activity Bar is hidden in the last two, so Utilities is
  too, which matches Cif today (the map keeps its own Cif button). The drawer still works in guided mode.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)**: `utility-items.test.ts`: every row for GM, published visitor and live player; the three Cif
      states; negative cases (no Notes, Shelf, Import or Share for guests; no row that leaves the session for a live player).
- [ ] **Task 2: Items**: `utility-items.ts` and the store flag.
- [ ] **Task 3: UI**: `UtilitiesList.svelte` with component tests (close paths, focus return, disabled Cif row does nothing),
      then the Activity Bar button and Cif focus selector.
- [ ] **Task 4: Browser test and docs**: `tests/utilities-list.spec.ts` at 360px (T7, T9, AI off, no sideways scroll, themes
      Fantasy, Workspace and Sci-Fi); walkthrough steps; help article.
- [ ] **Task 5: Verification Gate**.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)
(cd apps/web && bunx playwright test tests/utilities-list.spec.ts --workers 1)
bunx fallow audit --format json --quiet --explain --gate-marker agent
```

Then the `codex-review` specialist review, and the WS1 reachability probe and walkthrough for before and after evidence
(screenshots stay out of git).

---

## 5. Owner decisions

1. **Decided (owner, 2026-12-03): live players get no Explore worlds or Front page in this list.** The header brand and the
   drawer's Explore link still offer both, so this only avoids adding another way out. #5461 gives players a deliberate Leave.
2. **Decided (owner, 2026-12-03): the phone entry point before #5458 is the Utilities button in the Cif slot.** Cif goes from
   one tap to two as soon as this ships, ahead of the new bar. The drawer keeps its overlapping rows until #5458.
