# Mini-Spec: #5436 — Consolidate emergent threads around a durable case identity and meaningful title

## Goal

Ensure emergent player-led GM threads derive concise, player-safe semantic case titles (upgrading low-signal initial imperative/narration-fragment titles as evidence accumulates, while preserving user-edited titles) and safely reconcile duplicate threads that represent the same case without merging independent cases that merely share an NPC or location.

## Plan

1. **Schema (`packages/adventure-engine/src/types.ts`, `session-schema.ts`)**:
   - Add optional `userEditedTitle?: boolean` on `EmergentThread` (`emergentThreadSchema`) so user-edited titles are explicitly preserved and never overwritten during automatic title refinement or thread consolidation.
2. **Semantic Title Derivation & Refinement (`packages/adventure-engine/src/emergent-threads.ts`)**:
   - Export `isLowSignalThreadTitle(title)` (detects raw player imperatives like `"Inspect ..."`, `"Ask ..."`, `"Follow ..."`, narration fragments like `"You ..."`, `"Standing ..."`, or clipped mid-word `…` fragments) and `refineEmergentThreadTitle(thread, session, turnFacts)`.
   - Prefer `goal`, linked scenario `playerVisible.lead`, player-visible `ProvisionalFact` (`name: summary` clipped at clean word/clause boundaries), matching `objectives`, or clean recurring `knownFacts` — never GM-only facts or hidden secrets.
   - Call `refineEmergentThreadTitle` in `mergeIntoThread` (and `bootstrapEmergentThreadFromHistory`) when `!thread.userEditedTitle` and `isLowSignalThreadTitle(thread.title)`.
3. **Safe Duplicate Case Reconciliation (`packages/adventure-engine/src/thread-outcomes.ts`)**:
   - Enhance `reconcileDuplicateEmergentThreads(threads)` with `areThreadsSameCase(a, b)`:
     - Require non-conflicting goals (if both `a.goal` and `b.goal` are set, they must match or share `>= 2` topic tokens).
     - Match when: same `linkedScenarioId`, OR same normalized `title`, OR `sharedFactIds >= 2`, OR `sharedCommitmentIds >= 1`, OR (`sharedTopicTokens >= 3` AND (`sharedFactIds >= 1` || `sharedPersonIds >= 1` || same non-empty normalized `goal`)).
     - Keep independent cases sharing only an NPC and/or location separate.
   - In `mergeTwoThreads`, prefer a user-edited or higher-signal semantic title over a low-signal one, preserve `primary.id`, `idRemap`, `goal`, `outcome`, `provenance`, `openQuestions`, and all bounded references without forcing focus.
4. **Tests (`packages/adventure-engine/tests/emergent-threads.test.ts`, `thread-outcomes.test.ts`)**:
   - Long synthetic illicit-water-delivery investigation (25+ turns, 29+ facts) starting from a raw inspection command upgrades to a coherent semantic case title while preserving clues and respecting `userEditedTitle`.
   - Duplicate 3-turn narration-fragment thread sharing evidence/case is reconciled into the primary thread, while two independent cases sharing the same NPC/location remain separate.
