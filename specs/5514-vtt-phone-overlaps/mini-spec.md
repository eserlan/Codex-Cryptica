# VTT Controls Overlapping on Phones Mini-Spec (#5514, #5515)

Part of #5424.

## 1. Specification (What & Why)

### Problem Statement

On a phone, on a live VTT map:

- The Map Controls button covers Share Campaign at the foot of the open token list (#5514).
- The collapsed chat strip covers part of the map selector and the measurement tool (#5515).

### Scope & Boundaries

- **In Scope**: where those controls sit on the VTT map, up to 768px (the Map Controls button's range).
- **Out of Scope**: control sizes, sidebar widths, the map controls bar, layouts above 768px, and an open panel
  covering the two top-left controls.

### Acceptance Criteria

- [x] At 360 and 390px, Map Controls and Share Campaign are fully tappable with the token list open and closed, shell
      shown and hidden.
- [x] With both sidebars collapsed, Select Map and the measurement tool are fully tappable at 360 and 390px.
- [x] A long map name does not push the selector under the corner buttons (GM or live player).
- [x] Nothing regresses at 768 and 1440px.

---

## 2. Technical Plan (How & Where)

All paths are under `apps/web/src/lib/components/`.

- `vtt/MapVTTSidebar.svelte`: where the Map Controls button exists (`isMobile`), Share Campaign sits at the left of
  the footer.
- `map/MapHUD.svelte` and `map/MapVTTControlsHUD.svelte`: below 640px, start past the 3rem chat strip.
- `map/MapSwitcher.svelte` (new, split out of `MapHUD`): the back button and the map selector or name. Below 640px in
  VTT its width is capped so it stops short of the corner buttons. Its back button and selector take the same strong
  border as the corner buttons beside them, to meet the 3:1 control boundary check.
- `map/MapHUD.svelte`: below 640px in VTT, the actions behind Map Controls (Set World, Delete, Add Map) take their
  own rows below the measurement tool. Moving the corner right would otherwise have put Set World under the shell
  toggle.

**State**: none. No schema or storage change.

### Key Technical Decisions & Tradeoffs

- **Move Share, not Map Controls.** The button keeps the same corner on the graph and the map.
- **One offset whether the chat is open or not.** An open chat covers the corner controls, which is accepted. Pushing
  them past a 20rem panel would put them off a phone screen.

### Failure, Edge & Cancellation Paths

- **Positive**: tapping Share Campaign opens the share dialog; tapping the ruler turns measuring on.
- **Negative**: outside VTT there is no chat strip, so the corner controls keep their place.
- **Edge**: long map names; the live player's two corner buttons; map controls opened.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Tests (TDD)**: `apps/web/tests/vtt-phone-overlaps.spec.ts`, plus a live-player case in
      `apps/web/tests/live-player-exit.spec.ts`. Map setup shared in `apps/web/tests/vtt-helpers.ts`.
- [x] **Task 2: Layout changes**.
- [x] **Task 3: Screenshots reviewed** (not committed).
- [x] **Task 4: Verification Gate**.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)
(cd apps/web && E2E_PORT=5182 bunx playwright test tests/vtt-phone-overlaps.spec.ts tests/vtt-shell-toggle.spec.ts tests/live-player-exit.spec.ts --workers 1 --timeout 90000)
bunx fallow audit --format json --quiet --explain --gate-marker agent
```

Then the `codex-review` specialist review.
