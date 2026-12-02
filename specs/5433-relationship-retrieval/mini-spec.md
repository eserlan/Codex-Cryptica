# Relationship-Grounded Canonical Retrieval (#5433) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In both Play and Ask GM (OOC) modes, contextual questions about world geography or polity relationships (such as asking where to deliver a dispatch or naming the capital of the current kingdom) fail to surface canonical Vault records when unrelated scenario text dilutes the single search query or when the answer lies multiple hops away (`location -> settlement -> kingdom -> capital`) or inside a connected record's text. `AdventureContextService` currently concatenates all scenario rumours, leads, GM-only truths, and investigation notes (including `unheard` and `resolved` scenarios) into a single 8-result search query, only checks World Entry neighbours when capacity remains, and in Ask GM drops hidden records _after_ top-k retrieval rather than filtering during candidate selection.

### Scope & Boundaries

- **In Scope**:
  - Separate retrieval purposes and ranking in `AdventureContextService` for both Play (`resolveActionRelevant`) and Ask GM (`prepareOoc`):
    1. Current action/question and explicitly requested entities/attributes first.
    2. Current place/participants and required canonical anchors.
    3. Genuinely pursued/focused scenarios and relevant commitments (excluding `unheard`/`resolved` scenarios from steering the primary direct query).
    4. Optional background/world-entry neighbours within remaining budget.
  - Bounded relationship expansion from contextual entities (current location, player character, anchors, and top direct hits) using the existing in-memory Vault graph snapshot (`getWorldSnapshot`) and lazy `getById` hydration—handling both typed edges (`parent`, `connections`) and textual attributes (e.g., capital named in a kingdom record's body), with cycle, depth, and fan-out bounds.
  - Purpose-aware candidate filtering for Ask GM (`ooc`) so `visibility: "hidden"` and future/inapplicable records are excluded _before_ consuming the bounded record budget, backfilling with eligible public sources.
  - Temporal applicability, canonical precedence, provenance (`sourceRecordId` / `displayName`), ambiguity handling, and graceful uncertainty when no evidence exists.
  - Deterministic unit tests (Play + Ask GM, indirect edges, textual-only capital, ambiguous names, hidden/future records, sparse/no-edge Vaults, 10k-record bounds, cache/reset/reload) plus a recorded model-backed replay comparing baseline vs improved retrieval.
- **Out of Scope**:
  - New GraphRAG datastore, full-Vault body reads on every turn, or a mandatory model-based query classifier per turn.
  - Indiscriminate `top-k` or `MAX_GROUNDING_RECORDS` / prompt-cap increases.
  - Session-memory relevance (#5202) and behavioural prompt wording (#5411).

### Acceptance Criteria

- [ ] With unrelated `unheard` and `resolved` scenario seeds present, a direct contextual geography question (e.g. "where to deliver the dispatch" / "what is the capital") retrieves the relevant canonical country/capital into `relevant` in both Play and Ask GM rather than being displaced by scenario noise.
- [ ] Indirect relationships (`location -> settlement -> kingdom -> capital`) and capitals named only in a connected kingdom record's text (no `capital` edge) are resolved within bounded depth/fan-out and without full-Vault body reads.
- [ ] Ask GM (`prepareOoc`) filters `hidden` and period-inapplicable records during candidate selection and backfills within the same bounded record budget, never leaking GM-only lore or hidden relationships.
- [ ] Ambiguous names, missing/sparse edges, and missing evidence are handled gracefully without substituting unrelated capital records or inventing geography.
- [ ] Existing `adventure-context-service`, `adventure-grounding-service`, and `adventure-retrieval-diagnostics` tests pass alongside new `#5433` tests; `bun run test:changed`, `bun run lint:changed`, and `svelte-check` pass with 0 errors.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `apps/web/src/lib/services/adventure/adventure-relationship-retrieval.ts` _(new helper module, Constitution XIV)_: Pure/bounded query partitioning, deictic/attribute term extraction (e.g. capital/ruler/country cues), and BFS/hop-bounded graph expansion over `getWorldSnapshot` entities (`parent`, visible `connections`, cycle guard, max depth 4, max visited/hydrated fan-out) with public-only filtering for OOC.
  - `apps/web/src/lib/services/adventure/adventure-context-service.ts`: Replace the single concatenated `[action, location, ...scenarioTerms]` search with tiered retrieval (`direct query` -> `bounded relationship expansion` -> `pursued scenario & world-entry backfill`), pass `purpose` (`"play"` vs `"ooc"`) so OOC filters hidden candidates before top-k truncation, and record stage/disposition reasons in `AdventureRetrievalDiagnostics`.
  - `apps/web/src/lib/services/adventure/adventure-grounding-service.ts`: Pass `purpose: "ooc"` (or `includeHidden: false`) when `prepareOoc` invokes `resolveActionRelevant`, preserving `projectPlayerSafeOocSources` as a defence-in-depth guard.
  - `apps/web/src/lib/services/adventure/adventure-retrieval-diagnostics.test.ts` & `adventure-context-service.test.ts`: Add deterministic regression suites covering indirect chains, textual-attribute capitals, scenario-noise isolation, Ask GM pre-filtering + backfill, ambiguous names, hidden/future records, sparse Vaults, and 10k-record bounds.
- **Data Contracts & State Flow**:
  - Reuses `AdventureSourceResolver` (`getWorldSnapshot`, `getById`, `search`) and `AdventureRetrievalDiagnostics` (`#5432`) without changing Vault storage, IndexedDB, OPFS, or `AdventureSession` schemas.
  - Graph traversal operates on the in-memory `Entity[]` index from `getWorldSnapshot` first, hydrating only the bounded selected candidates via `getById` (preserving the 10k-record Vault bound).
- **UI & Design Tokens**:
  - N/A (backend/client retrieval service only; no UI component changes).

### Key Technical Decisions & Tradeoffs

- **Extract `adventure-relationship-retrieval.ts` instead of expanding `adventure-context-service.ts`**: `adventure-context-service.ts` is already 673 lines (above the 500-line Constitution XIV review trigger); keeping graph expansion and query partitioning in a dedicated module keeps responsibilities bounded and unit-testable.
- **Two-stage search + bounded graph walk over `getWorldSnapshot` rather than raising `limit` or adding an LLM router**: Raising `limit` bloats prompt budgets and still fails on multi-hop `location -> settlement -> kingdom -> capital` chains where intermediate hops share no keywords with the question. A deterministic, hop-bounded walk from the current location/anchors costs zero extra model calls and zero full-Vault OPFS reads.
- **Pre-filter `hidden` / period-inapplicable candidates in OOC before slicing to budget**: Dropping hidden records only _after_ `slice(0, limit)` starves Ask GM of eligible public facts when hidden records rank high.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Direct question + location roots find the polity/capital (via edge or connected kingdom text) within 1–4 hops and place it in `relevant` with grounded provenance for both Play and Ask GM.
- **Negative / Error Path**: Resolver `search` failure propagates cleanly with `trace?.failed()`; unavailable/deleted records recorded via `trace?.unavailable(...)` without crashing; hidden or future-dated records are excluded in OOC and marked `filtered` in diagnostics.
- **Cancellation / Edge Case**: `AbortSignal` checked between async stages in `AdventureGroundingService`; sparse Vaults without `getWorldSnapshot` fall back gracefully to direct `search` without throwing; graph cycles and 10k-entity fan-outs terminate within fixed depth/node caps.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — Update `adventure-retrieval-diagnostics.test.ts` and add tests in `adventure-context-service.test.ts` covering `location -> settlement -> kingdom -> capital` (both edge-linked and text-only), scenario-noise isolation, Ask GM pre-filtering + backfill, ambiguous names, hidden/future records, sparse Vaults, and 10k-record bounds.
- [ ] **Task 2: Relationship & Query Helper** — Create `adventure-relationship-retrieval.ts` with query partitioning (excluding `unheard`/`resolved` scenarios from primary query) and hop/fan-out-bounded graph expansion.
- [ ] **Task 3: Context & Grounding Integration** — Wire tiered retrieval and OOC pre-filtering into `adventure-context-service.ts` and `adventure-grounding-service.ts`, preserving `AdventureRetrievalDiagnostics` trace accuracy.
- [ ] **Task 4: Live Replay & Comparison** — Run recorded/live comparison on Play and Ask GM against baseline (measuring retrieval hit rate, payload chars, and latency).
- [ ] **Task 5: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 6: Verification Gate** — Execute impacted-only verification checks.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
```
