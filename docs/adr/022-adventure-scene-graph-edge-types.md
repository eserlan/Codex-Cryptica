# ADR 022: Scene graph edge types and Adventure JSON v2 boundary

- **Status:** Accepted design decision (v1 validation unchanged)
- **Decision date:** 2026-12-09
- **Related:** [Scene-reachability fix #5001](https://github.com/eserlan/Codex-Cryptica/issues/5001), [Follow-up #5045](https://github.com/eserlan/Codex-Cryptica/issues/5045), [ADR 021](./021-adventure-sources-playthrough-continuity.md)

## Context

In `adventure-json/v1`, scene reachability is checked by a breadth-first walk along `scenes[].branches[]` starting from `scenes[0]`. Today, every entry in `scenes[].branches[]` has the same shape (`targetSceneId`, `description`, optional `condition`, optional `optional`), so the validator treats a room-to-room movement branch and an authored narrative progression branch identically.

Issue #5045 asks two questions before changing any schema or validator:

1. How should distinct graph edge types (for example, geographical links vs. authored story progressions) be modelled in the Adventure JSON data model?
2. Is **Adventure JSON v2** required to represent those edge types?

## Decisions

### 1. Adventure JSON v2 is not required for typed scene edges

Typed scene edges can be represented in **`adventure-json/v1` via additive, optional fields** without breaking any existing v1 file, fixture, conversion prompt, or validator. Do not introduce an Adventure JSON v2 format solely for scene edge typing.

### 2. Keep geographical topology on `locations[].connections`

Geographical / spatial links (room-to-room, region-to-region, locked passages) already have a dedicated representation in `adventure-json/v1`:

- `locations[].connections[]` (`LocationConnectionSchema`) models spatial connectivity between locations.
- `scenes[].locationId` binds a scene to its location when one applies.

Authors and converters should not duplicate pure spatial topology into `scenes[].branches[]` except where moving between locations is itself a scene transition.

### 3. Model optional scene-branch semantics additively on `scenes[].branches[]` (future v1 slice)

When runtime retrieval, progression tracking, or graph inspection actually needs to distinguish kinds of scene transitions, extend `SceneTransitionBranchSchema` in `adventure-json/v1` with a single optional field (not yet implemented):

- `kind?: "progression" | "travel" | "trigger" | "return"`
  - `progression`: authored narrative or choice-driven advancement.
  - `travel`: scene transition triggered by moving between locations.
  - `trigger`: conditional, timed, or clue/state-triggered transition.
  - `return`: explicit loop-back or retreat to an earlier scene.
- **Backward compatibility:** omitting `kind` remains valid in v1 and is treated as an untyped transition by reachability checks.
- **v1 validation unchanged:** this ADR does not alter `validateAdventureJson` or the BFS reachability rule from #5001.

### 4. Criteria that would justify Adventure JSON v2

Reserve an `adventure-json/v2` proposal for genuinely **breaking** structural changes that cannot be expressed additively in v1, such as:

- Replacing the implicit `scenes[0]` entry-point convention with a required explicit graph root or multi-entry start structure.
- Moving scene and location links out of embedded arrays into a required top-level typed `edges` collection.
- Changing required fields, removing v1 collections, or altering visibility/epistemic defaults in a way that invalidates existing v1 packages.

## Consequences

- Existing `adventure-json/v1` packages, fixtures, conversion prompts, and reachability validation remain untouched.
- If a future slice needs edge-type-aware retrieval or graph rendering, it can add optional `branches[].kind` directly in v1 with a small, backward-compatible schema update and tests rather than paying the cost of a v2 migration and dual-format maintenance.
- No v2 proposal is needed until one of the breaking criteria in Decision 4 becomes a concrete product requirement.
