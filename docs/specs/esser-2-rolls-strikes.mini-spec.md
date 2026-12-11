# ESSER 2/5: Interactive Checks, Strikes, Token Quick Stats Mini-Spec

Issue: #5839 (parent epic #5837). Stacked on #5838 (PR #5843), which provides the rules kernel (`resolveStandardCheck`, `resolveOpposedCheck`, `applyStrike`, `recoverStrike`, `resetStrikes`), `readEsserCharacter` and the two ESSER sheets.

## 1. Specification (What & Why)

### Problem Statement

An ESSER sheet can store a character, but you can't play with it yet. There is no way to roll a check, see what the result means, or take and recover strikes. This slice adds those controls to the entity sheet and the VTT token. It works offline and without AI, and the GM stays in control of every consequence.

### Scope & Boundaries

- **In Scope**:
  - A field-to-control lookup that replaces the hard-coded ToV Luck/Doom branches in `StatSheetView` and `TokenQuickStats`. ToV behaviour is unchanged.
  - **Strikes control** on ESSER sheets and tokens:
    - shows strikes taken out of capacity and an OUT state
    - Take 1, Recover 1 (rest) and End of adventure (reset, with confirmation)
  - **Check panel** on ESSER Character and NPC/Adversary sheets:
    - standard or opposed check
    - skill (including Untrained +0) and attribute, or the NPC's combined bonus
    - optional typed d20 ("I rolled") for physical dice
    - the opponent either rolls (bonus plus an optional typed d20) or enters a total only
  - **Result display:**
    - total and band, or both totals, the signed margin and the outcome
    - a Turned result shows an explicit **Apply 1 Strike** button; nothing happens unless it is clicked
    - a Decisive result shows "May inflict 1 Strike" as text
    - NPC traits are shown with the result for the GM to rule on
  - Roll icons on each skill row that open the panel pre-filled.
  - Token quick stats: ESSER strikes are always shown, plus a **Check** button that expands the same panel in compact form.
  - Rolls go to dice history, and to the VTT roll feed when a VTT session is on. This uses the same path as existing dice fields.
- **Out of Scope**:
  - Linking an opponent entity, or applying strikes to a second entity.
  - AI GM (#5841), generators (#5840), help guide and import/export (#5842).
  - Secret GM rolls. Rolls follow the existing dice field behaviour.
  - Dice-history entries for typed (physical) rolls. Only app-rolled d20s create a dice-history `RollResult`.
  - Initiative, HP bars, damage.

### Decisions (owner, 2026-12-11)

| Question                    | Decision                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| Roll UI                     | A check panel at the top of the sheet, plus roll icons on each skill row that pre-fill it. |
| Physical dice               | Optional "I rolled" box for both sides, and a "total only" option for the opponent.        |
| Applying a strike on a loss | An **Apply 1 Strike** button on the result. Explicit, and only for people who can edit.    |
| Token                       | Strikes are always shown, plus a Check button that expands the panel.                      |
| Rest / reset                | Explicit actions (from #5838). Reset asks for confirmation when strikes are above 0.       |

### Acceptance Criteria

- [ ] `StatSheetView` and `TokenQuickStats` pick special controls through one lookup (`resolveSheetFieldControl`). ToV Luck/Doom still render through their existing test ids, and their existing tests pass unchanged.
- [ ] On an ESSER sheet, the `strikes` counter renders as the strikes control:
  - It shows `taken / capacity`, where capacity is `field.max`, defaulting to 3.
  - At capacity it shows **OUT**.
  - Take 1 stops at capacity with a visible reason.
  - Recover 1 stops at 0.
  - Reset asks for confirmation when taken > 0; cancelling leaves the value unchanged.
- [ ] Every change is saved through `vault.updateEntity` and survives a reload. A token linked to the entity shows the same value.
- [ ] Standard check on a character sheet: choosing Stealth (+3) and Agility (+2) with an app roll of 9 gives 14, Success with Cost. Untrained uses +0. A typed roll outside 1–20 is rejected inline, and nothing is rolled or recorded.
- [ ] Interface pre-selects Mind and notes that Interface uses Mind.
- [ ] A row with a usual attribute pre-selects it, and the attribute can still be changed.
- [ ] Opposed check, rated by margin:
  - Tie: Stalemate, no Apply button.
  - Margin −1 or lower: Turned, "Risk 1 Strike", **Apply 1 Strike** button. Clicking it takes 1 strike once; the button then disables. At capacity it shows OUT.
  - Margin 1–4: Partial.
  - Margin 5 or more: Decisive, "May inflict 1 Strike", no button.
- [ ] The opponent can be a roll plus bonus (app or typed d20) or a total only.
- [ ] An NPC sheet uses its single `bonus` and never adds an attribute or skill. Its trait text appears under the result.
- [ ] Guests (`vault.isGuest`) can roll but see no strike buttons or Apply button.
- [ ] App rolls are added to dice history with a label such as "Stealth + Agility". When `mapSession.vttEnabled`, the resolved message goes to the VTT feed; otherwise a notification is shown.
- [ ] The token for an ESSER entity always shows strikes, plus a Check button that expands the compact panel. Tokens for ToV and other systems are unchanged.
- [ ] Controls are at least 32px high, labelled, and keyboard-operable. Results are announced with `role="status"`. Layouts work on mobile width.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **`packages/stat-sheet-engine`**:
  - `rules-sources/esser-fields.ts` (new):
    - `isEsserStrikesField(templateId, field)`
    - `isEsserTemplate(templateId)`
    - `readEsserAdversary(fields)`: tier, bonus, capacity and trait, reported like `readEsserCharacter`
    - `esserSkillOptions(build)`: trained skills plus Untrained, with the usual attribute parsed from row text
- **`apps/web/src/lib/components/stats/field-controls.ts`** (new): `resolveSheetFieldControl(templateId, field)` returns `{ component, testIdPrefix, pinOnToken } | null`. Entries: ToV Luck, ToV Doom, ESSER Strikes.
- **`apps/web/src/lib/services/esser/esser-check-service.ts`** (new): `EsserCheckService` with constructor DI (`rollD20`, `diceHistory`, `mapSession`, `notify`). `run(request)` uses the typed d20 or rolls one, calls the kernel, records the roll and posts it to the VTT feed or a notification. It returns the kernel result plus the d20s used.
- **Components** (new, in `components/stats/esser/`):
  - `EsserStrikesControl.svelte`
  - `EsserCheckPanel.svelte`, which takes `compact`, `prefill` and `onApplyStrike`
  - `EsserCheckResult.svelte`
- **`StatSheetView.svelte`**:
  - Use the lookup.
  - Render the check panel above the fields when `isEsserTemplate`.
  - Pass a row-action snippet to `ItemTableNode` for the ESSER `skills` field.
- **`presentation/nodes/ItemTableNode.svelte`**: optional `rowAction?: Snippet<[Record<string, unknown>, number]>`, rendered in a trailing cell. Absent means no change.
- **`vtt/TokenQuickStats.svelte`**: use the lookup, pinning fields where `pinOnToken` is set, plus a Check toggle for ESSER templates.

### Data Contracts & State Flow

- No schema change. Strikes stay a counter's `value` on the sheet.
- The Apply button calls the same `persistFields` path as the strikes control, with `applyStrike(current, capacity)`.
- Panel state (mode, selections, typed rolls, last result) is component-local and kept in memory only.

### UI & Design Tokens

- Inputs and buttons follow `TovLuckControl`: `border-theme-border`, `text-theme-text`/`text-theme-muted`, hover `theme-primary`, h-8 controls.
- Outcome label: `text-theme-text`, bold. The OUT badge is `text-theme-text` with a `border-theme-danger` outline and an icon (`text-theme-danger` fails contrast in the western theme). Interactive borders use `border-theme-text/70`, and disabled controls show a dashed border and a not-allowed cursor rather than reduced opacity, so text stays at 4.5:1 in every theme.
- Icons: `icon-[lucide--dices]` (roll), `icon-[lucide--swords]` (opposed), `icon-[lucide--minus]` and `icon-[lucide--plus]`, `icon-[lucide--rotate-ccw]` (reset).

### Key Technical Decisions & Tradeoffs

- **Lookup by template and field, not by system profile.** The sheet's template decides its controls, as ToV does today, so a ToV sheet in an ESSER vault keeps ToV controls.
- **A service with DI for rolling**, so tests can fix the d20 and check what gets recorded and broadcast without mocking modules.
- **The row-action snippet extends `ItemTableNode` in one place** instead of copying the table, and it changes nothing when absent.
- **The token panel expands inline rather than in a floating popover.** It is simpler and keeps focus order inside the quick stats card.
- **The Apply button disables after one use per result**, so a double-click can't take two strikes.

### Failure, Edge & Cancellation Paths

- **Positive**: check, then Turned, then Apply, then strikes go 2→3, OUT is shown, then reload, still 3 and OUT.
- **Negative**:
  - A typed roll of 0, 21 or 2.5, or a non-integer opponent total, shows an inline error and records nothing.
  - A blank skill row is never offered as a skill.
  - A broken sheet value falls back as `readEsserCharacter` does, and its issue is shown under the panel.
- **Cancellation / Edge**:
  - Declining the reset confirmation leaves strikes unchanged.
  - Apply at capacity is clamped and reports "Already out".
  - Capacity below 1 (a broken `max`) falls back to 3 with a notice.
  - If the entity changes while the panel is open, the next roll uses the latest sheet values (derived, not captured).

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Engine (TDD)**: `esser-fields.ts` and its tests (strikes field detection, adversary reader with bad inputs, skill options with blank, duplicate and Interface rows).
- [ ] **Task 2: Lookup**: `field-controls.ts`, with tests; switch `StatSheetView` and `TokenQuickStats` over; run the ToV control tests unchanged.
- [ ] **Task 3: Service (TDD)**: `EsserCheckService` tests (fixed d20, typed d20, invalid typed d20, opposed with a total, VTT broadcast vs notify, no history entry for typed rolls).
- [ ] **Task 4: Strikes control**: component and tests (take to OUT, clamp, recover, reset confirm and cancel, read-only).
- [ ] **Task 5: Check panel and result**: component tests (standard band, untrained, Interface→Mind, tie, Turned with Apply once, Decisive text, NPC bonus and trait, guest without Apply).
- [ ] **Task 6: Sheet and token integration**: panel on ESSER sheets only, row-action shortcuts, token strikes and Check toggle; regression for ToV and generic tokens.
- [ ] **Task 7: Verification gate** and codex-review.

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bunx fallow audit --format json --quiet --explain --gate-marker agent
```
