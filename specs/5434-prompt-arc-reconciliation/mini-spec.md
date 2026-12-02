# Prompt Arc Reconciliation & Opt-In Finish/Sequel Handoff (#5434) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In long-running adventures, the GM can delay emitting `threadOutcomes` until a later unrelated task (such as arranging an optional courier journey at sequence 62) even though the primary scenario goal was already achieved and evidenced earlier (e.g. compact ratified and cistern reopened at sequence 55). Furthermore, `selectPendingAdventureCompletion` only inspects `outcome.sourceTurnId === lastTurn.id` (so an unacknowledged completion is hidden after any subsequent turn), and when a player explicitly confirms via Ask GM (OOC) that the adventure is done, there is no read-only handoff to the existing explicit lifecycle controls (`Finish adventure`, `Continue exploring`, or grounded sequel candidates) without forcing further Play turns.

### Scope & Boundaries

- **In Scope**:
  - **Prompt & Director guidance (`packages/adventure-engine/src/prompt.ts`, `gm-director-brief.ts`)**: Instruct the GM to emit `threadOutcomes` on the exact turn that validated committed evidence establishes the primary scenario or emergent-thread goal, rather than deferring completion for optional follow-up offers or unresolved side mysteries; ensure open scenario/thread targets remain visible for reconciliation even when `directorEnabled` is off.
  - **Completion selection & deduplication (`packages/adventure-engine/src/thread-outcomes.ts`)**: Allow `selectPendingAdventureCompletion` to surface the most recent unacknowledged `achieved`/`failed` completion (not solely `lastTurn.id`, while still respecting `acknowledgedOutcomeIds` and `completionEventId` deduplication so completions appear at most once and never reappear on retry/reload).
  - **Ask GM read-only finish/continue handoff (`packages/adventure-engine/src/ooc.ts`, `AdventureOocTurn.svelte`, `adventure-focus-completion.svelte.ts`)**: Allow the OOC response schema/prompt to signal an explicit player finish/conclude acknowledgement (`arcConcluded` / `finishRequested` flag or equivalent structured signal, never generic keyword matching or OOC canon mutation) when the player explicitly states they are done, surfacing the existing explicit lifecycle controls (finish/archive, continue exploring, or grounded sequel candidates) without mutating `AdventureSession` or closing it automatically.
  - **Continuation & preview safety (`packages/adventure-engine/src/continuation-candidates.ts`)**: Ensure voluntary post-victory offers (such as a courier journey) remain optional grounded sequel candidates and are never auto-created as active scenarios or retroactive victory conditions on preview.
  - **Regression coverage**: Synthetic 65-turn-style diplomatic ratification/reopening replay, unacknowledged completion persistence across a later turn, OOC explicit-finish handoff (read-only), retry/reload deduplication, imported-package and genuinely open/abandoned/failed parity, and desktop/mobile UI tests.
- **Out of Scope**:
  - Replacing the `#5191`–`#5194` completion architecture or auto-closing `AdventureSession`.
  - Allowing Ask GM (OOC) to mutate story state, invent outcomes, or trigger completion from arbitrary OOC discussion or generic keywords.
  - Visual presentation polish tracked in `#5427`.

### Acceptance Criteria

- [ ] Synthetic ratification/public reopening achieves the primary objective at the evidence-bearing turn without inventing a later delivery condition.
- [ ] Unacknowledged `achieved`/`failed` completions remain surfaceable if a subsequent turn occurs before acknowledgement, and never reappear once acknowledged (including across retry/reload).
- [ ] When the player explicitly confirms via Ask GM that they are done, Ask GM respects the read-only fiction contract and offers explicit lifecycle controls to finish/archive, continue exploring, or launch a grounded sequel without requiring further Play turns.
- [ ] Voluntary post-victory offers (e.g. a courier trip) appear only as opt-in continuation candidates and are never auto-created on preview or treated as a condition of the original victory.
- [ ] Unresolved side questions, hero, world state, genuinely open/failed/abandoned outcomes, and imported packages remain preserved; `bun run test:changed`, `bun run lint:changed`, `svelte-check`, `fallow:audit`, and `codex-review` pass.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/adventure-engine/src/prompt.ts` & `gm-director-brief.ts`: Tighten `threadOutcomeBehavior` so primary arc completion is emitted on the evidence-bearing turn (keeping remaining side mysteries in `unresolvedConsequences` and post-victory hooks out of victory conditions).
  - `packages/adventure-engine/src/thread-outcomes.ts`: Update `selectPendingAdventureCompletion` to select the latest unacknowledged `achieved`/`failed` emergent thread or heard scenario completion (ordered by `outcome.sequence` descending, filtered by `acknowledgedOutcomeIds` and `buildCompletionCandidate`), preserving one-time deduplication.
  - `packages/adventure-engine/src/ooc.ts`: Add an optional, strictly structured `lifecycleIntent?: "finish-arc"` (or `"conclude"`) field on `AdventureOocResponse` (only when the player explicitly states they are finished with the arc; never mutating `AdventureSession` or `decisions`), and keep `projectPlayerSafeOocState` read-only.
  - `apps/web/src/lib/components/oracle/adventure/AdventureOocTurn.svelte` & `adventure-focus-completion.svelte.ts` (and `AdventureFocusStory.svelte` / `AdventureCompletionPanel.svelte` if needed): When an answered OOC exchange carries the explicit finish signal on an active session, offer the existing explicit lifecycle actions (`Finish adventure`, `Continue exploring`, or `AdventureCompletionPanel` handoff) without mutating canon.
  - `packages/adventure-engine/src/thread-outcomes.test.ts`, `ooc.test.ts`, `continuation-candidates.test.ts`, and `apps/web/src/lib/components/oracle/adventure/AdventureFocusPlay.test.ts`: Add unit and component tests covering all acceptance criteria and negative/failure paths.
- **Data Contracts & State Flow**:
  - Reuses existing `ThreadOutcome`, `acknowledgedOutcomeIds`, `AdventureCompletionSummary`, and `AdventureContinuationCandidate` contracts; any new OOC exchange field is optional and backward-compatible with old persisted sessions.
- **UI & Design Tokens**:
  - Svelte 5 Runes (`$derived`, `$state`), Tailwind 4 semantic tokens (`bg-theme-surface`, `text-theme-text`, `border-theme-border`), and Iconify classes (`icon-[lucide--*]`).

### Key Technical Decisions & Tradeoffs

- **Select latest unacknowledged completion rather than strictly `lastTurn.id`**: Checking only `lastTurn.id` caused an unacknowledged arc completion to disappear if another turn happened first. Selecting the latest unacknowledged `achieved`/`failed` outcome preserves one-time display via `acknowledgedOutcomeIds` and works cleanly for older sessions too.
- **Structured OOC `lifecycleIntent` instead of client-side keyword matching**: Matching words like `"done"` or `"finished"` in OOC text causes false positives (e.g. `"Are we done with the customs check?"`). Having the OOC model emit an explicit structured signal only when the player confirms finishing the arc—while keeping OOC 100% read-only and routing execution through existing explicit UI buttons—satisfies both accuracy and the read-only fiction contract.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Primary goal is reconciled on the evidence-bearing turn; `AdventureCompletionPanel` appears once; explicit OOC finish confirmation offers lifecycle buttons without extra Play turns.
- **Negative / Error Path**: Unvalidated `threadOutcomes` (missing committed evidence or targeting unheard scenarios) continue to be dropped; OOC questions merely asking about progress or rules never emit `lifecycleIntent`; acknowledgement/archive failures surface error notifications and remain guarded by `busy`.
- **Cancellation / Edge Case**: `AbortSignal` aborts in-flight OOC/Play requests cleanly; `readOnly` sessions hide mutation/finish actions; retry/reload never duplicates completions or continuation scenarios.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — Add failing tests in `thread-outcomes.test.ts`, `ooc.test.ts`, and `AdventureFocusPlay.test.ts` for unacknowledged completion across later turns, prompt/evidence-turn reconciliation, OOC read-only finish handoff, and negative/no-keyword-false-positive cases.
- [ ] **Task 2: Engine Reconciliation & Prompt** — Update `thread-outcomes.ts`, `prompt.ts`, and `ooc.ts` (plus `continuation-candidates.ts` if needed for preview non-mutation guards).
- [ ] **Task 3: UI Integration** — Wire the explicit read-only OOC finish/continue handoff into `AdventureOocTurn.svelte` / `adventure-focus-completion.svelte.ts` using Tailwind 4 semantic tokens and Iconify icons.
- [ ] **Task 4: Verification & `codex-review`** — Run `lint:changed`, `test:changed`, `svelte-check`, `fallow:audit`, and `codex-review` (Sweeps 0–8) with `bun scripts/codex-review-stamp.mjs`.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # Scoped to affected workspace
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
