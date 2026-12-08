# Action-Fulfilment Classification for Movement & Companions (#5440) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In sequence 54 of a live playtest, a player requested to leave a council chamber alongside an envoy while retaining custody of an object. The narration described the departure and companionship, and committed facts recorded departure and custody, yet the GM-only `actionResolution` trace reported `credible-blocked` / `credible-block` / `accepted`.

Investigation shows three contributing gaps:

1. `CREDIBLE_BLOCK_RE` in `packages/adventure-engine/src/action-resolution.ts` matched bare `\bsealed\b` (false-positiving on objects such as a `"sealed case"` or `"sealed dossier"`), and `isCredibleBlockTurn` short-circuited on `MOVEMENT_ACTION_RE` regardless of committed facts or departure claims.
2. `classifyActionResolution` treated any `visiblePatch.location !== undefined` as `moved = true` without checking whether the authoritative location or place actually changed, and `completed-turn.ts` did not pass `locationChanged` or `placeMoved`.
3. When a movement action lacked an authoritative location/place/scene commit (`!moved`) and was not genuinely blocked, `resolveOutcomeAndEvidence` could fall through to `state-patch` or `quiet-play` (`"resolved"`) solely from partial facts or prose, instead of `"unknown"` (`"none"`).

### Scope & Boundaries

- **In Scope**:
  - Refine `CREDIBLE_BLOCK_RE` so `"sealed"` only matches blocking barrier contexts rather than sealed objects.
  - Prevent `isCredibleBlockTurn` from firing when committed facts or narration indicate conflicting departure/arrival claims rather than a genuine block.
  - Pass `placeMoved` and `locationChanged` from `completed-turn.ts` to `classifyActionResolution` so authoritative movement is verified against prior state.
  - Classify movement actions with missing/conflicting authoritative movement commits (when not genuinely blocked or seeking clarification) as `outcome: "unknown"`, `evidenceCategory: "none"`, rather than `"resolved"` or `"credible-blocked"`.
  - Include `alongside you` in `COMPANION_TRAVEL_RE` in `npc-presence.ts` for companion travel reconciliation.
  - Add regression tests covering successful committed departure with companion & custody, genuine refusal/block, missing/conflicting movement evidence, conversation, roll, partial patch, retry, and legacy/uninstrumented diagnostic metadata.
- **Out of Scope**:
  - Fabricating movement commits from narration prose.
  - Introducing a second classifier service or changing the `ActionResolutionOutcome` / `ActionEvidenceCategory` schema contract.

### Acceptance Criteria

- [x] Successful committed departure with companion and custody is classified `resolved` (`movement`), even when narration mentions sealed objects.
- [x] Genuine refusal or blocked passage without movement commit remains `credible-blocked` (`credible-block`).
- [x] Missing or conflicting movement evidence is classified `unknown` (`none`), never confidently labelled `credible-blocked` or `resolved`.
- [x] Existing quiet observation, investigation, witness-limit, clarification, roll, partial/dropped patch, retry, and legacy diagnostic metadata behaviours remain intact.

---

## 2. Technical Plan (How & Where)

- `packages/adventure-engine/src/action-resolution.ts`:
  - Narrow `"sealed"` in `CREDIBLE_BLOCK_RE` to barrier contexts.
  - Generalise movement action detection (`isMovementAction`) and add conflicting departure detection (`hasDepartureClaim`) for `!moved` turns.
  - Accept optional `placeMoved` and `locationChanged` in `classifyActionResolution` options (defaulting `locationChanged` to `turn.visiblePatch.location !== undefined` for direct callers).
  - Return `{ outcome: "unknown", evidenceCategory: "none" }` for movement actions lacking an authoritative move when not credibly blocked or clarifying.
- `packages/adventure-engine/src/completed-turn.ts`:
  - Compute `placeMoved` and `locationChanged` using `normalizePlaceName` and pass them to `classifyActionResolution`.
- `packages/adventure-engine/src/npc-presence.ts`:
  - Add `alongside\s+you` to `COMPANION_TRAVEL_RE`.
- `packages/adventure-engine/tests/action-resolution.test.ts`:
  - Add regression fixtures for sequence 54 (committed movement + companion + custody with `"sealed"` object), missing movement patch / conflicting evidence, genuine refusal, conversation, roll, partial patch, retry, and legacy diagnostic metadata.
