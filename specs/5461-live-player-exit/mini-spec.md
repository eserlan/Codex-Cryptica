# Live-Session Player Exit and Search Mini-Spec (#5461)

Part of #5453 (WS2 of #5424). Map: `docs/ia/navigation-baseline.md` §4.

## 1. Specification (What & Why)

### Problem Statement

A live-session player (P2P guest, `?shareId=`) is promised Search and a way to leave, each one tap away. Read in code
(not yet reproduced in a browser):

| Player view                 | Search     | Leave today                                                   |
| --------------------------- | ---------- | ------------------------------------------------------------- |
| Phone, standard view        | 1 tap      | 2 taps: menu, then "Exit Guest Mode"                          |
| Desktop, standard view      | 1 tap      | "Exit Guest Mode" in the header, which does not end a session |
| Map while the table is live | no control | no control (header, footer and bottom bar are all hidden)     |

The desktop header button clears the guest flag and goes to `/`, but never calls `p2pGuestService.leaveSession()` and
keeps `guestUsername`. The connection would stay open, with the host's data still arriving. The drawer button does call
it, but if sending the goodbye throws, nothing disconnects.

### Scope & Boundaries

- **In Scope**:
  - One leave action, used by every live-player exit control.
  - A Leave control in the header at every width, icon only.
  - Search and Leave on the full-screen map.
  - A leave that cannot fail half-way.
- **Out of Scope**:
  - Graph and Create for players.
  - Published-world visitors: their header button and drawer behave as today.
  - The host's side, the join flow and reconnecting.
  - Hiding and restoring the shell for the GM (#5462).

### Behaviour

| Where                     | Search                   | Leave                                         |
| ------------------------- | ------------------------ | --------------------------------------------- |
| Header, phone and desktop | existing button or input | new icon button, named "Leave session"        |
| Full-screen map           | new floating icon button | new floating icon button                      |
| Phone drawer              | n/a                      | existing button, same action, "Leave session" |

"Live player" is `isLiveSessionGuest()`, so the controls are there while still connecting.

Leaving: confirm, send goodbye, disconnect, then load the front page afresh so nothing of the host's session stays in
memory and the player's own vault loads normally.

### Acceptance Criteria

- [x] At 360px and 1440px a mocked live player has Search and "Leave session" as visible shell controls, one tap each.
- [x] On the full-screen map both are visible, work, and cover no other control, at 360px and 1440px.
- [x] Leave opens a confirmation; cancelling keeps the session connected and returns focus to the control.
- [x] Confirming sends the goodbye, disconnects, and lands on the front page without `shareId`.
- [x] If sending the goodbye throws, the connection is still closed and the player still lands there.
- [x] Tapping twice leaves once.
- [x] Published-world visitors, GMs and shared-vault members see no change.
- [x] No visible text on the header or map controls.

---

### Found while building

Search was one tap but found nothing for a live player: `searchStore` read every guest from the published-world
snapshot, which a live session never fills. It now reads that snapshot only for guests without a session name; live
players search the index of what the host shared, with the same visibility filter.

- [x] A live player's search returns an entry the host shared.

---

## 2. Technical Plan (How & Where)

All paths are under `apps/web/src/` unless noted.

- `lib/cloud-bridge/p2p/guest-service.ts`: `leaveSession()` disconnects in `finally`.
- `lib/components/layout/leave-session.ts` (new): confirm, leave, full page load of the base path. The session stores
  are left alone, as the load drops them and clearing the name first would flash the join dialog. Dependencies
  injected; a pending flag stops a second run. A thrown goodbye is logged, not shown.
- `lib/components/layout/LeaveSessionButton.svelte` (new): the icon button (`icon-[lucide--log-out]`).
- `lib/components/layout/AppHeader.svelte`: show it for a live player; keep today's "Exit Guest Mode" for other guests.
- `lib/components/VaultControls.svelte`: the guest exit uses the same action for a live player.
- `lib/components/map/LivePlayerControls.svelte` (new), mounted by `routes/(app)/map/+page.svelte`: Search and Leave,
  only while the shell is hidden. Also covers "Waiting for host". They sit near the top right, above the table
  sidebars and level with their headers, clear of the collapse buttons. An entry opened from search on a wide screen
  covers them until it is closed.
- `tests/mock-host-peer.ts` (new, apps/web): the mock host, shared with `guest-mode.spec.ts`.
- `lib/content/help/finding-your-way-around.md` and the `help-engine` `app-navigation` entry.
- `docs/ia/navigation-baseline.md`: close the "Leave session" open point.

**State**: one pending flag. Nothing is persisted.

### Key Technical Decisions & Tradeoffs

- **Full page load, not `goto`.** The session fills the vault, search index and map stores in memory; unpicking each is
  easy to get wrong.
- **Floating controls on the map, not the header.** The map keeps the screen.
- **One action.** The two existing exit paths already disagree; this removes that.

### Failure, Edge & Cancellation Paths

- **Positive**: tap Leave, confirm, front page, host sees the player gone.
- **Negative**: goodbye throws; connection already dropped.
- **Cancellation**: Cancel or Escape in the confirmation.
- **Edge**: leaving while still connecting; another confirmation already open (nothing happens); Guided Mode.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Tests (TDD)**: `leave-session.test.ts`, `guest-service` leave with a throwing send, `AppHeader.test.ts`
      for the three guest kinds (including the desktop disconnect that is missing today).
- [x] **Task 2: Action and header**.
- [x] **Task 3: Map controls**.
- [x] **Task 4: Browser test and docs**: `tests/live-player-exit.spec.ts` with the mock peer from
      `tests/guest-mode.spec.ts`, at 360px and 1440px, standard view and full-screen map.
- [x] **Task 5: Verification Gate**.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)
(cd apps/web && bunx playwright test tests/live-player-exit.spec.ts tests/guest-mode.spec.ts --workers 1)
bunx fallow audit --format json --quiet --explain --gate-marker agent
```

Then the `codex-review` specialist review. A real two-browser session is not covered by the mock.

Read-in-code findings above were fixed with tests. Focus return needed its own step: the confirmation makes the page
inert, which drops focus before the dialog can record it.

---

## 5. Owner decisions (2026-12-04, as recommended)

1. **Confirm before leaving.** Rejoining needs the link and a name again.
2. **Full-screen map.** Floating Search and Leave icons.
3. **Where the player lands.** The front page, loaded afresh.
