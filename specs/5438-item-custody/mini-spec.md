# Mini-Spec: Preserve Established Item Custody (#5438)

## Goal

Preserve established item custody (which custodian holds which item) across narration, structured facts, scene movement, rest, OOC, and session reload/reset, without introducing a second item store or inferring transfers from accidental wording.

## Root Causes Identified

1. **Place-scoped `knownFacts` eviction (`places.ts` + `prompt-state.ts`)**: `knownFacts` added in an earlier place are tagged with that `placeId`. Once the player moves to a new place, `projectVisibleState` removes them from `playerVisibleState.knownFacts` and moves them to `elsewhere` (capped at 5 facts per place, 120 chars), causing established custody facts to disappear across scene movement or long play.
2. **No authoritative custody projection in bounded prompt state (`prompt-state.ts`, `prompt-compaction.ts`, `prompt.ts`)**: There is no compact, authoritative summary of established custody derived from `visibleState.knownFacts`, `provisionalFacts` (`kind: "item"`), and `causalCommitments` (`supporting-explanation` only, excluding `belief-testimony` and `speculative-plan`), nor explicit prompt rules distinguishing established custody from disputed NPC claims, intentions, and unknown custodians.
3. **No commit-time validation for custody contradictions (`completed-turn.ts`)**: `applyCompletedTurn` checks referential integrity and secret leakage, but does not reject turns whose narration or patch contradicts established item custody without an explicit transfer.

## Changes

1. **`packages/adventure-engine/src/item-custody.ts`** (new pure module):
   - `extractEstablishedItemCustody(session)`: derives current established `{ item, custodian, factId }` entries from `visibleState.knownFacts`, active `provisionalFacts` (`kind === "item"`), and `supporting-explanation` `causalCommitments` (ignoring `belief-testimony`, `speculative-plan`, intentions, and unknown custodians). Handles duplicate/similar item names and resolves hero/NPC custodian aliases via `playerCharacter` and `people`.
   - `detectItemCustodyContradiction(session, proposal, meta)`: detects when narration or state patches assert a different custodian for an item with established custody without an explicit transfer in action/patch/narration, while allowing explicit transfers, intentions/plans, disputed/challenged claims, and unknown custodians.
2. **Bounded Context & Prompting (`prompt-state.ts`, `prompt-compaction.ts`, `prompt.ts`)**:
   - Include `establishedCustody` in `projectVisibleState(session)` when non-empty (capped/bounded so there is no indiscriminate context inflation).
   - Preserve `establishedCustody` in `compactHotPromptState` (`prompt-compaction.ts`).
   - Add concise custody consistency rules in `prompt.ts` (`buildPromptBehavior`).
3. **Commit-Time Guard (`completed-turn.ts`)**:
   - Call `detectItemCustodyContradiction` in `completedTurnProposalError`; return `error("conflicting-patch", ...)` so `adventure-turn-retry.ts` can retry with correction.
4. **Tests & Evaluation**:
   - `packages/adventure-engine/tests/item-custody.test.ts`: unit + multi-turn fixture tests covering hero-held seal & envoy-held compact across conversation, rest, scene movement, OOC, reset/reload, explicit transfer, unreliable NPC testimony, duplicate item names, legacy sessions, and unknown custodian.
   - `apps/web/src/lib/stores/oracle/tests/adventure-item-custody.test.ts`: model-backed/stubbed replay verifying `generateAcceptedTurn` retries on custody contradiction and preserves narrative/state agreement.

## Verification

- `bun run test:changed`
- `bun run lint:changed`
- `bun run fallow:audit`
- `cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error`
- `codex-review` + `bun scripts/codex-review-stamp.mjs`
