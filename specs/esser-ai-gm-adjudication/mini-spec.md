# Native ESSER Adjudication in the AI GM Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

ESSER vaults have a deterministic rules kernel (#5838) and rolls and Strikes on the sheet (#5839), but the AI GM and solo adventures still know nothing about them. The GM invents dice expressions and bands, so a vault that plays ESSER gets generic rolls and no consequence tracking. #5841 makes the existing adventure roll flow resolve ESSER checks with the kernel and the player's own sheet, and records Strikes safely. Generators (#5840) were dropped, so this slice stands alone.

### Scope & Boundaries

- **In Scope**:
  - An optional `esserCheck` on the `roll-required` proposal (mode, attribute, optional skill, label, opposed opponent with one combined bonus). The app rolls the d20, adds the sheet bonus and resolves it with `resolveStandardCheck` / `resolveOpposedCheck`.
  - A compact, versioned ESSER rules block plus the active sheet state, added to the GM prompt only when the vault system is ESSER.
  - An optional `esserStrikes` declaration on completed turns, recorded in an idempotent `esserLedger` on the session and applied to the player's sheet once.
  - Player-confirmed rests and confirmation for any Strike the result did not risk.
  - Roll prompt shows attribute, skill and outcome; a small Strikes panel handles confirmation and rest.
- **Out of Scope**:
  - Generators (#5840, closed), NPC sheets being edited by the GM, automatic milestone or level advancement, and D&D numbers (HP, AC, DC, CR, spell slots).
  - Changing neutral or Tales of the Valiant adventures, or the Adventure JSON schema version.

### Acceptance Criteria

- [ ] In an ESSER vault the GM requests a check by name; the model cannot supply dice, bonuses or totals, and any dice sent alongside an `esserCheck` are ignored.
- [ ] All four standard bands and all four opposed outcomes resolve deterministically. A tie never risks a Strike; a loss only risks one; a decisive win may inflict one.
- [ ] Interface pairs with Mind and scales with mastery; genre aliases on the sheet resolve; an unknown skill counts as untrained (+0).
- [ ] A declared player Strike is applied automatically only after a lost opposed check; otherwise the player confirms it. Rests are player-confirmed. Each ledger entry settles exactly once, across resume and replay.
- [ ] The player reaches "out" at capacity; further Strikes are clamped.
- [ ] Neutral and ToV vaults get byte-identical prompts, ignore ESSER fields, and show no ESSER controls.
- [ ] The prompt and outputs contain no D&D terms as game rules.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/stat-sheet-engine/src/rules-sources/esser-adjudication.ts`: pure helpers: actor bonus from sheet fields, strike state and strike application, compact GM context.
  - `packages/adventure-engine/src/esser-adjudication.ts`: zod schemas, ledger reducers (`recordEsserDeclarations`, `resolveEsserLedgerEntry`, `recordEsserRest`, NPC tally). Wired into `roll-reducer.ts`, `completed-turn.ts`, turn, roll and session schemas, `types.ts` and `prompt.ts` (`esserContext`).
  - `packages/ai-engine`: `esserContext` on the generation request, schema contract lines gated on `esser`, optional properties on the response schema.
  - `apps/web/src/lib/services/adventure/adventure-esser-port.ts` (+ `.default.ts`): injected port that reuses `EsserCheckService`, reads the player's sheet and writes Strikes back.
  - `apps/web/src/lib/stores/oracle/adventure-esser.ts`: workflow for rolling, settling, confirming, dismissing and resting; wired through `AdventureManager`, `AdventureRuntime` (metadata and prompt context) and `AdventureRolls.onRollResolved`.
  - `AdventureRollPrompt.svelte`, new `AdventureEsserStrikes.svelte`: Tailwind semantic tokens, Iconify icons.
- **Data Contracts & State Flow**:
  - All new session fields are optional (`pendingRoll.esserCheck`, `suppliedOutcome.esser`, `esserLedger`); `CURRENT_ADVENTURE_SCHEMA_VERSION` stays 3.
  - `CommitMetadata.esserEnabled` is set from the active vault system; without it the reducers drop ESSER fields.
  - Sheets stay the source of truth for Strikes; the ledger records what was settled so replay never double-applies.

### Key Technical Decisions & Tradeoffs

- The model names a check; the app rolls it. This reuses the roll seam and the #5839 service instead of a parallel engine.
- Strikes are the GM's decision, not a band's. Automatic application is limited to the one case the rules call a risk (a lost opposed check); everything else asks.
- Apply-then-mark ordering leaves a tiny crash window where a Strike could be applied twice. Marking first could lose it instead; the sheet is editable, so double-applying is the safer failure.
- Rules text comes from the bundled kernel reference; nothing is fetched at runtime.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: GM asks for a check, player presses Roll check, the result returns to the GM, any declared Strike lands on the sheet once.
- **Negative / Error Path**: unknown attribute, bad opponent bonus or an opposed check without an opponent is rejected without a result; a missing sheet resolves at +0 and skips Strike writes with a note.
- **Cancellation / Edge Case**: read-only sessions, a switched session mid-write, a Strike at capacity (clamped), and recovering at zero Strikes (clamped).

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Tests (TDD)**: kernel helpers, reducers, prompt, schema contract, port and cross-layer manager flow.
- [x] **Task 2: Core logic**: stat-sheet-engine helpers, adventure-engine ledger and schemas, ai-engine request and schema.
- [x] **Task 3: UI integration**: roll prompt and Strikes panel.
- [x] **Task 4: Edge cases**: ties, clamping, neutral regression, malformed requests.
- [ ] **Task 5: Local review (`codex-review`)** and stamp.
- [ ] **Task 6: Verification gate.**

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # apps/web, touched files
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```
