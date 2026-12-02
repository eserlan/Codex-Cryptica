# Mini-Spec: #5435 — Reassess Director focus when player intent changes or a goal resolves

## Goal

Ensure the GM Director (`buildGMDirectorBriefWithPacing`, `rankOpenHeardScenarios`, `collectActionMatches`, `selectPursuedEmergentThread`, and `determineScenePosture` / `determineSuggestedActionKinds`) reassesses advisory focus when a primary goal resolves or player intent shifts to ordinary logistics, travel, rest, or exploration — allowing `mode: "open-world"` with no active focus while preserving explicit player focus, retaining dormant evidence, and restoring relevance if the player later returns to the case.

## Root Causes Found

1. **Incidental 1-token matches & weak disengagement/pivot recognition**:
   - `gm-director-action-matching.ts` (`matchActionToScenario`) promotes any scenario with `qualifyingHits >= 1` to `provenance: "player-action"` (`PROVENANCE_TIER = 4`), so ordinary logistics/travel/rest/dispatch actions containing a single shared noun (e.g. `"gate"`, `"road"`, `"deliver"`, `"report"`) hijack `active-pursuit` + `"investigate"`.
   - `emergent-threads.ts` (`findBestMatchingThread` in `selectPursuedEmergentThread`) matches an open thread on `tokenScore >= 1` (`bestScore >= 2`), and `EXPLORE_PIVOT_RE` only matches a narrow prefix list at the start of the action, missing courier/dispatch/travel/supplies/rest phrasing.
2. **Stale implicit focus after goal resolution**:
   - When `focusedScenarioId` / `focusedEmergentThreadId` is `null` (implicit advisory focus) and a primary goal has already resolved (`achieved`, `failed`, or `abandoned`) on a turn/sequence **more recent** than an open scenario's latest event or an open emergent thread's `updatedTurn`, `rankOpenHeardScenarios` (via `recent-event` / `current-location` / `investigative` fallback) and `selectPursuedEmergentThread` (`openThreads.at(-1)` on rehydration/no-action) still surface the pre-resolution dormant thread.
3. **Focus diagnostics**:
   - `directorDelivery` and `GMDirectorBrief` do not explicitly distinguish `"explicit"` vs `"implicit"` vs `"none"` focus provenance (`focusSource` / `focusReason`), making it harder to inspect why focus was selected, retained, or cleared without exposing private text.

## Plan

1. **`packages/adventure-engine/src/gm-director-action-matching.ts`**:
   - Add `isLogisticsOrTravelPivotAction(action)` (non-investigative ordinary logistics, courier prep, dispatch, travel, rest, camp, supplies) alongside `isDisengagementAction`.
   - When an action is a non-investigative logistics/travel/rest pivot, or when a scenario is dormant/pre-resolution with no explicit focus, require stronger signal (`exactPhrase` or `qualifyingHits >= 2`) instead of a single incidental word hit.
2. **`packages/adventure-engine/src/gm-director-scenario-ranking.ts`**:
   - Compute `latestResolvedTurnIndex` / `latestResolvedSequence` from resolved scenarios and emergent threads.
   - Demote implicit (`!isFocused`) scenarios whose latest event predates a more recently resolved goal (unless matched strongly by `player-action` with `exactPhrase` or `>= 2` hits), while keeping explicit `focusedScenarioId` active unless disengaged or stale location-bound.
   - Suppress background focus when `effectiveAction` is a logistics/travel/rest pivot without strong action match, or when only dormant pre-resolution scenarios exist.
3. **`packages/adventure-engine/src/emergent-threads.ts`**:
   - In `selectPursuedEmergentThread`:
     - Require `tokenScore >= 2` (or explicit `focusedEmergentThreadId`) for `effectiveAction` matching so 1 incidental word never latches onto a dormant thread.
     - Recognize logistics/travel/rest/disengagement pivots (not only prefix `EXPLORE_PIVOT_RE`) and return `undefined`.
     - When `focusedEmergentThreadId` is `null`/`undefined`, do not fall back to a dormant thread whose `updatedTurn` predates a more recently resolved outcome or recent non-matching turns.
4. **`packages/adventure-engine/src/gm-director-brief-contract.ts`, `gm-director-brief.ts`, `prompt.ts`, `turn-schemas.ts`, `types.ts`, `packages/ai-engine/src/adventure-interaction-input.ts`**:
   - Add non-private focus diagnostics (`focusSource?: "explicit" | "implicit" | "none"`) to `directorDelivery` (optional, backward-compatible) so diagnostics explain whether focus came from explicit player selection, implicit reassessment, or none (`open-world`), and verify `computeDirectorDeliveryTrace` refreshes the retained brief whenever focus/mode/posture changes.
5. **Tests**:
   - Add synthetic replay test in `packages/adventure-engine/tests/gm-director-brief.test.ts` (and `emergent-threads.test.ts`): gate investigation -> successful civic settlement -> courier preparation -> rest/travel stops pushing gate investigation, retains evidence, allows `open-world` / `"converse" | "travel" | "wait"`, and restores relevance when the player later returns to the gate case; plus active, resolved, cold, abandoned, explicit-focus, reload, and imported-scenario cases.
   - Add `focusSource` / brief-invalidation assertion in `packages/ai-engine/src/adventure-generation-info.test.ts` if applicable.
