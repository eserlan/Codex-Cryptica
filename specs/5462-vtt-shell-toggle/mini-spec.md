# Hide and Restore the Shell on a Live VTT Map Mini-Spec (#5462)

Part of #5453 (WS2 of #5424). Map: `docs/ia/navigation-baseline.md` §4.

## 1. Specification (What & Why)

### Problem Statement

Turning VTT on hides the header, navigation and footer at once, and nothing brings them back except turning VTT off. The
Maximize button is not shown while VTT is on. The agreed map says the shell is visible by default, the GM can hide it, and
one tap restores it.

### Scope & Boundaries

- **In Scope**:
  - The GM sees the shell on `/map` when a VTT session starts.
  - A hide control during the session, and a restore control that is always visible while hidden.
  - The VTT map fitting with the shell shown, at 360, 768 and 1440px.
  - A VTT map fixture and its two screens in the WS1 capture.
- **Out of Scope**:
  - Live-session players and other guests: their map stays full screen, with Search and Leave (#5461).
  - The `/map/initiative` pop-out window, which stays without the shell.
  - Maximize outside a session, and the browser auto-fullscreen setting.
  - The saved-adventure fixture.

### The behaviour

| Who and where              | Shell                            | Control                        |
| -------------------------- | -------------------------------- | ------------------------------ |
| GM, `/map`, VTT on         | shown until hidden               | "Hide interface" corner button |
| GM, `/map`, VTT on, hidden | hidden                           | "Show interface", same corner  |
| GM, `/map`, VTT off        | as today                         | Maximize in the map controls   |
| Guest, `/map`, VTT on      | hidden, as today                 | none                           |
| `/map/initiative`          | hidden while VTT is on, as today | none                           |

Leaving the map or reloading shows the shell again. Turning VTT off while hidden leaves the map maximized, and the map
controls' Minimize restores it.

### Acceptance Criteria

- [x] A GM turning VTT on keeps the header and navigation.
- [x] Hide and restore work by mouse, touch and keyboard. The button keeps focus, has a name and a tooltip, and no visible
      text.
- [x] While hidden, restore is visible and not covered, at 360, 768 and 1440px, with each VTT sidebar open and collapsed.
- [x] With the shell shown, the VTT panels and map controls stay inside the window and do not cover the shell, at the same
      widths.
- [x] Leaving the map and returning, or reloading with VTT on, shows the shell.
- [x] Guests and the initiative pop-out look as before (tests).
- [x] The VTT fixture exists and both states are in the WS1 capture.

---

## 2. Technical Plan (How & Where)

All paths are under `apps/web/src/` unless noted.

- `lib/components/layout/shell-nav.ts`: a pure `isMapFullscreen({ pathname, vttEnabled, maximized, isGuest })`.
- `routes/(app)/+layout.svelte`: use it.
- `lib/components/map/ShellToggle.svelte` (new): the corner button. Shown to a GM on `/map` with VTT on. Toggles
  `mapControlsUIStore.maximized`, which already resets on leaving the map.
- `routes/(app)/map/+page.svelte`: mount it outside the phone map controls panel, so it needs no extra tap.
- VTT panel and map control positioning: adjust only where the browser test shows overlap or overflow.
- `lib/content/help/vtt-session.md`, the `help-engine` entry if it mentions this, `docs/ia/navigation-baseline.md`.
- `apps/web/scripts/screenshots/matrix.ts` and `apps/web/tests/screenshots/`: a `setup` step that creates a blank map
  and turns VTT on, with screens `map-session` and `map-session-hidden`.

**State**: no new state. Nothing is persisted. No schema change.

### Key Technical Decisions & Tradeoffs

- **Reuse `maximized`.** One meaning of "shell hidden" for both Maximize and the session button.
- **Less map on a phone by default.** The agreed map accepts this; one tap gives the space back.

### Failure, Edge & Cancellation Paths

- **Positive**: VTT on, hide, restore.
- **Negative**: a guest gets no button, and their map behaves as today.
- **Cancellation**: turning VTT off removes the corner button; no state is stranded without a restore control.
- **Edge**: Guided Mode keeps the desktop rail hidden either way. An open entry panel or dialog must not trap the user
  in the hidden state.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Tests (TDD)**: `shell-nav.test.ts` (GM, guest, pop-out, VTT on and off), `ShellToggle.test.ts`.
- [x] **Task 2: Shell logic and button**.
- [x] **Task 3: Browser test**: `tests/vtt-shell-toggle.spec.ts` (mouse, touch, keyboard, widths, sidebars, reload); fix
      layout; re-run `tests/live-player-exit.spec.ts` and `tests/map.spec.ts`.
- [x] **Task 4: Fixture, help and map**.
- [x] **Task 5: Verification Gate**.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)
(cd apps/web && bunx playwright test tests/vtt-shell-toggle.spec.ts tests/live-player-exit.spec.ts tests/map.spec.ts --workers 1)
bunx fallow audit --format json --quiet --explain --gate-marker agent
```

Then the `codex-review` specialist review, and a capture of the two new screens (screenshots stay out of git).

---

## Found while building

The #5461 Search and Leave icons covered the collapse button of an open chat panel on phones. Its browser test measured
while the panel was still sliding. The chat header now leaves room for the corner buttons on narrow screens, and the test
waits for the panel.

## 5. Owner decisions (2026-12-04, as recommended)

1. **Visible shell.** The GM only; players keep the full-screen map.
2. **Control.** One icon button in the map's top corner, the same place for hide and restore.
3. **Memory.** None; leaving the map or reloading shows the shell.
