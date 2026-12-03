# Play Owns Dice, Open VTT and the AI GM Off State Mini-Spec (#5456)

Part of #5453 (WS2 of #5424). Map: `docs/ia/navigation-baseline.md` §4, decision 3.

## 1. Specification (What & Why)

### Problem Statement

Dice live in the app header, away from the rest of playing, and the Play screen has no way to roll or to reach the VTT.
With AI disabled the AI GM entry vanishes from Play without saying why.

### What the code does today

- The header dice button (`dice-roller-button`) opens the Play Tools window (`DiceModal`: Dice, Decks, Tables). It is
  hidden in Guided Mode and shown to guests.
- `/play` shows Solo session, Threads and, only with AI on, the Adventure Mode card. Guests get one line saying solo
  sessions are not available.
- On a phone, Play is in the menu drawer, not the bottom bar. On desktop it is in the rail.
- The solo bar has its own quick roll and "More dice". VTT chat has its own dice button.

### Scope & Boundaries

- **In Scope**:
  - A "Dice and decks" card on `/play`: one-tap d4, d6, d8, d10, d12, d20 and d100, the latest result, "More dice" and
    "Draw from decks and tables" (both open Play Tools, on the Dice or Decks tab). Shown to guests too.
  - An "Open VTT" link on `/play` going to Map. It does not switch VTT mode on or start sharing.
  - With AI disabled, the AI GM card stays, is not actionable, and says: "Off because AI is disabled. Solo sessions
    still work."
  - Removing the header dice button where the new path meets the tap limit (see open decision 1).
- **Out of Scope**:
  - The Play hub and bottom bar (#5458). Until then `/play` is both the Play screen and the hub.
  - Moving or renaming the "Rolls & Decks" navigation item, or changing `/dice`, `/tables`, `/decks`.
  - A formula box on the card. Formulas stay in Play Tools.
  - Any change to Play Tools, the solo bar or VTT chat.

### Acceptance Criteria

- [ ] One tap on a die on `/play` rolls it and shows the result; the roll is in Session History, reaches a running
      journal, and is sent to session chat when VTT mode is on, as a Play Tools roll is.
- [ ] Walkthrough T10: 1 tap from Play; 2 from a World view on desktop; recorded in `walkthrough.ts`.
- [ ] Walkthrough T6 with AI off ends on the visible reason on phone and desktop.
- [ ] "Open VTT" lands on Map.
- [ ] `/dice` (with and without `?tab=`), `/tables` and `/decks` still work.
- [ ] Card controls are at least 44px, labelled, and nothing scrolls sideways at 360px.
- [ ] The header dice button follows decision 1 in every mode (test per mode).

---

## 2. Technical Plan (How & Where)

All paths are under `apps/web/src/` unless noted.

- `lib/components/solo/PlayDiceCard.svelte` (new): the die buttons, result and Play Tools buttons.
- `lib/services/roll-dice.ts` (new): parse, execute, add to history, send to session chat if VTT is on. Used by the card.
- `lib/components/solo/PlayAiGmCard.svelte` (new): the AI GM card with its on, resume and off states, moved out of
  `PlayPage.svelte`.
- `lib/components/solo/PlayPage.svelte`: add the dice card (outside the guest branch) and "Open VTT".
- `lib/stores/ui/modal-ui.svelte.ts` and `lib/components/dice/DiceModal.svelte`: open Play Tools on a requested tab.
- `lib/components/layout/AppHeader.svelte`: dice button per decision 1.
- Help: `dice-roller.md`, `guided-mode.md`, `finding-your-way-around.md`, and in `packages/help-engine` the
  `dice-roller` and `app-navigation` entries. Check `lib/config/help-feature-hints.ts`.
- `apps/web/scripts/screenshots/walkthrough.ts`: T6 AI-off success and T10 steps.
- `apps/web/tests/`: `dice-modal`, `dice-roll`, `random-decks` and `random-tables` specs click the header button; open
  Play Tools from `/play` instead.

**State**: the requested tab and the latest result are in memory. Nothing new is persisted; rolls use the existing
dice history. No schema change.

**UI**: Svelte 5 runes, `theme-*` tokens (this is page content), Iconify Lucide icons.

### Key Technical Decisions

- **Die buttons, not a text box**, so "quick roll" is one tap and needs no keyboard on a phone.
- **Play Tools is reused** for formulas, decks and tables, so there is one dice implementation.
- **Rolls & Decks stays one Prepare item**. Drawing is reachable from Play through the card; splitting the item is not
  needed.

### Failure, Edge & Cancellation Paths

- **Negative**: a roll that fails shows an error on the card and leaves the previous result. A failed history save does
  not hide the result.
- **Edge**: no vault or a loading vault still allows rolling. Guests see the dice card and "Open VTT", not solo or AI GM.
- **Cancellation**: closing Play Tools returns to Play unchanged.

---

## 3. Tasks

- [ ] **Task 1: Tests (TDD)**: roll service (history, VTT on and off, bad input), dice card, AI GM card states, Play page
      for guests, header button per mode.
- [ ] **Task 2**: roll service and the requested tab.
- [ ] **Task 3**: cards, "Open VTT", header change.
- [ ] **Task 4**: browser test at 360px and desktop, existing dice specs, walkthrough, help.
- [ ] **Task 5: Verification Gate**.

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)
(cd apps/web && bunx playwright test tests/play-dice.spec.ts tests/dice-modal.spec.ts tests/dice-roll.spec.ts tests/random-decks.spec.ts tests/random-tables.spec.ts --workers 1)
bunx fallow audit --format json --quiet --explain --gate-marker agent
```

Then the `codex-review` review and the walkthrough and reachability probe for before and after evidence (screenshots stay
out of git).

## 5. Owner decisions

The Tables and Decks split is already decided and recorded on #5456 (2026-12-02).

1. **Decided (owner, 2026-12-03): the header dice button goes in stages.** On desktop it is removed now for GMs (Play,
   then a die: 2 taps). On phones it stays until #5458 puts Play in the bottom bar, and #5458 removes it. Guests keep it,
   so rolling never takes them away from the view they were sharing.
