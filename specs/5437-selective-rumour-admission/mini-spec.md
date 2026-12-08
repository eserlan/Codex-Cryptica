# Mini-Spec: #5437 — Admit meaningful rumours selectively and deduplicate across nearby locations

## Goal

Prevent minor local colour and paraphrased nearby rumours from consuming durable scenario slots or crowding out player-engaged stories, while preserving deliberate mundane/false leads, independent hooks, and bounded state growth.

## Plan

1. **`packages/adventure-engine/src/contextual-rumours.ts`**:
   - Export `MAX_UNHEARD_SCENARIO_ITEMS = 5` (within `MAX_SCENARIO_COLLECTION_ITEMS = 8`).
   - Export `isSemanticallyDuplicateRumour(candidate, existingItems)` using normalized lead equality and bounded `threadTopicWords` overlap across `lead`, `rumour`, and `gmOnly.truth` (plus shared non-location `anchorRefs`) so paraphrased rumours about the same situation across nearby locations are deduplicated without collapsing genuinely distinct rumours.
   - Export `isActionableRumourCandidate(candidate)` to distinguish concrete situations/leads from trivial ambient colour while preserving deliberate `"exaggeration"` and `"dangerous misconception"` rumours.
   - Update `pruneUnheardScenariosForNewBatch` to enforce both `MAX_SCENARIO_COLLECTION_ITEMS` (8) and `MAX_UNHEARD_SCENARIO_ITEMS` (5), pruning only `unheard` non-manual items from other locations first and never discarding `heard`, engaged, or authored scenarios.
2. **`apps/web/src/lib/services/adventure/world-entry-background.ts`**:
   - Filter generated candidates with `isActionableRumourCandidate` and `isSemanticallyDuplicateRumour(candidate, existingItems)` (allowing 0 new scenarios if none qualify).
   - Respect `MAX_UNHEARD_SCENARIO_ITEMS` when sizing `itemsToSeed`.
3. **Tests**:
   - `packages/adventure-engine/tests/contextual-rumours.test.ts`: Test semantic deduplication across nearby locations (e.g. inn vs. weigh-house brass-balance rumours), actionable vs. ambient colour filtering, `MAX_UNHEARD_SCENARIO_ITEMS` cap preservation, and long-run revisit/travel state growth.
   - `apps/web/src/lib/services/adventure/world-entry-background.test.ts`: Test cross-location deduplication, selective admission (preserving false leads, allowing 0 new scenarios), and bounded unheard count across multiple location visits.
