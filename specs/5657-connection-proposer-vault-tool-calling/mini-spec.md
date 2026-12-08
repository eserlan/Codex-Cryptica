# Connection Proposer Local Vault Tool-Calling Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

The Connection Proposer (`proposer.svelte.ts`) currently evaluates only the source entity's own text against a flat list of candidate titles and IDs. Because it cannot inspect connected neighbours or verify candidate records, it misses 2-hop implied relationships and can propose links to entities that are already connected or invalid under guest visibility rules. Wiring bounded, read-only local vault tool calling (`search_vault`, `get_entity`, `get_connections`) lets the model traverse existing neighbours and verify targets strictly on-device before proposing links.

### Scope & Boundaries

- **In Scope**:
  - Reuse `VAULT_TOOL_DECLARATIONS` (wrapped as `[{ functionDeclarations: VAULT_TOOL_DECLARATIONS }]`), `executeVaultToolCall`, and `runOracleToolLoop` for Connection Proposer analysis with a strict cap of **2 tool rounds** (`maxRounds: 2`), a bounded tool-response character budget, and `AbortSignal` cancellation support.
  - Extend `ProposerBridge` (`proposer-bridge.ts`) and `proposer.worker.ts` with cancellable `TOOL_TURN` / `CANCEL_TOOL_TURN` transport using `DefaultTextGenerationService.generateToolTurn`, preserving backwards compatibility for `ANALYZE`.
  - Extract shared prompt-building, JSON parsing, target resolution, and duplicate/self filtering into `@codex/proposer` (`packages/proposer/src/analysis.ts`) so `ProposerService`, `proposer.worker.ts`, and `proposer-analysis.ts` share one canonical implementation.
  - Enforce `isRetrievalEntityVisible` across candidate targets, existing-neighbour summaries, and every tool execution; deduplicate against existing outbound/inbound connections, rejected history, and self; and degrade gracefully on `AbortSignal` cancellation, budget exhaustion, or invalid/failing tool calls.
  - Add unit and cross-layer contract tests covering 2-hop discovery, duplicate avoidance, exact production `tools` payload shape (`[{ functionDeclarations: [...] }]`), hop cap (`maxRounds = 2`), visibility enforcement, and `AbortSignal` cancellation.
- **Out of Scope**:
  - Vault mutation tools or automatic connection creation without existing user/policy gates.
  - Changes to `apps/workers/oracle-proxy` (tool pass-through is already shipped via #5651) or UI redesign in `DetailProposals.svelte`.
  - Repository-wide test/lint runs; verification stays strictly impacted-only against `origin/staging`.

### Acceptance Criteria

- [x] Connection Proposer invokes `runOracleToolLoop` with `maxRounds: 2`, a bounded character budget, `AbortSignal`, and `tools: [{ functionDeclarations: VAULT_TOOL_DECLARATIONS }]`, enabling 2-hop relationship discovery via `get_connections`, `get_entity`, and `search_vault`.
- [x] Every local tool call and candidate/neighbour projection enforces `isRetrievalEntityVisible`, omitting hidden entities and GM-only `lore` in guest mode.
- [x] Proposals targeting the source entity itself, already-connected entities (outbound or inbound, including links added mid-flight), or rejected history are strictly excluded, with at most one highest-confidence proposal per target.
- [x] Cancelling via `AbortSignal`, `ProposerStore.cancelAnalysis`, or vault switch aborts in-flight worker requests cleanly without recording an error or showing failure notifications; invalid tool calls return structured error responses so the model can still recover.
- [x] Unit and cross-layer contract tests verify the end-to-end `tools` wire shape (`[{ functionDeclarations: [...] }]`), 2-hop discovery, hop cap, duplicate avoidance, visibility filtering, and `AbortSignal` cancellation.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/ai-engine/src/vault-tools.ts`: Re-export `isRetrievalEntityVisible` on the lightweight `./vault-tools` subpath so `proposer.svelte.ts` enforces visibility without pulling full `client-manager` into `/` entry chunks.
  - `packages/proposer/src/analysis.ts` (new): Shared pure constants (`CONNECTION_PROPOSER_SYSTEM_INSTRUCTION`, `CONNECTIONS_RESPONSE_SCHEMA`, `PROPOSER_MAX_CONTENT_CHARS`), prompt builder (`buildConnectionProposerPrompt`), label/ID normalisation, and strict JSON parser/resolver/deduplicator (`parseAndResolveProposals`).
  - `packages/proposer/src/service.ts` & `packages/proposer/src/index.ts`: Reuse shared helpers from `analysis.ts` and export them from `@codex/proposer`.
  - `apps/web/src/lib/workers/proposer.worker.ts`: Export testable worker message handler (`createProposerWorkerHandler`) supporting `TOOL_TURN`, `CANCEL_TOOL_TURN`, and `ANALYZE` via `DefaultTextGenerationService` and `aiClientManager`.
  - `apps/web/src/lib/cloud-bridge/proposer-bridge.ts`: Add `generateToolTurn` with `AbortSignal` forwarding via `CANCEL_TOOL_TURN` (never passing non-cloneable `AbortSignal` to `postMessage`) and error-name preservation.
  - `apps/web/src/lib/stores/proposer-analysis.ts` (new): Bounded Connection Proposer tool-loop orchestrator (`analyzeEntityConnectionsWithTools`) wiring `runOracleToolLoop` (`maxRounds: 2`, `PROPOSER_TOOL_CHAR_BUDGET = 12_000`), `VAULT_TOOL_DECLARATIONS`, `executeVaultToolCall`, `isRetrievalEntityVisible`, snapshot-pinned `createProposerVaultToolDeps`, and live `filterPersistableProposals`.
  - `apps/web/src/lib/stores/proposer.svelte.ts`: Constructor-inject `searchService`, track `AbortController` instances per active entity analysis (`cancelAnalysis`), invoke `analyzeEntityConnectionsWithTools` when `proposerBridge.generateToolTurn` is available (keeping `analyzeEntity` fallback for legacy mocks), re-validate live vault connections/visibility after async completion, and handle `AbortError` gracefully.
- **Data Contracts & State Flow**:
  - `ProposerStore.analyzeEntityById` snapshots visible vault state and invokes `analyzeEntityConnectionsWithTools` -> `runOracleToolLoop` (`maxRounds = 2`) -> `ProposerBridge.generateToolTurn` -> `proposer.worker.ts` (`TOOL_TURN`) -> `DefaultTextGenerationService.generateToolTurn` -> `oracle-proxy` / Gemini.
  - Tool calls returned by the model are executed locally on the main thread via `executeVaultToolCall` (no `excludeIds` passed to `executeVaultToolCall` so existing neighbours remain inspectable for 2-hop traversal; duplicate exclusion happens in `availableTargets` and `parseAndResolveProposals` + post-await live vault check).
  - Persisted proposal storage in IndexedDB (`ProposerService`) and Svelte 5 `$state` / `$derived` structures in `ProposerStore` remain schema-compatible.

### Key Technical Decisions & Tradeoffs

- **Dedicated `proposer-analysis.ts` + `@codex/proposer/analysis.ts` over extending `proposer.svelte.ts`**: `proposer.svelte.ts` already exceeds the 500-line Constitution XIV trigger; extracting pure prompt/resolution logic into `packages/proposer` and tool orchestration into `proposer-analysis.ts` avoids widening the store facade and removes duplication with `proposer.worker.ts`.
- **Main-thread tool execution via `ProposerBridge.generateToolTurn`**: Mirrors PR #5651's `OracleBridge` architecture (`TOOL_TURN` / `CANCEL_TOOL_TURN`), keeping live `vault`, `loadEntityContent`, and `searchService` on the main thread without adding a circular dependency between `ProposerStore` and `OracleBridge`, and keeping heavy worker modules off the `/` entry bundle.
- **Not passing `excludeIds` to `executeVaultToolCall`**: Passing connected neighbour IDs as `excludeIds` would block `get_connections` and `get_entity` from inspecting direct neighbours, breaking 2-hop discovery. Neighbours remain inspectable (subject to `isRetrievalEntityVisible`), while `availableTargets` and `parseAndResolveProposals` enforce duplicate avoidance.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Model inspects direct neighbour `B` via `get_connections` / `get_entity` (round 1), optionally verifies 2-hop candidate `C` via `get_entity` / `search_vault` (round 2), and returns `{ "connections": [...] }` proposing `A -> C`.
- **Negative / Error Path**: Unknown tools, invalid arguments, hidden/missing entities, or thrown search errors return structured `{ ok: false, response: { error } }` tool payloads so the model can finish gracefully; malformed JSON or exhausted tool-response character budgets degrade to `[]`.
- **Cancellation / Edge Case**: `AbortSignal` pre-aborted or fired mid-turn, `cancelAnalysis`, or vault switch triggers `CANCEL_TOOL_TURN`, rejects with `AbortError`, and exits `ProposerStore.analyzeEntityById` cleanly without setting `analysisError`, notifying errors, or writing stale proposals. Reaching the 2-round cap forces a final synthesis turn with `tools` omitted.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Tests (TDD)** — Add failing unit and cross-layer contract tests in `packages/proposer/tests/analysis.test.ts`, `apps/web/src/lib/stores/proposer-analysis.test.ts`, `apps/web/src/lib/cloud-bridge/proposer-bridge.test.ts`, `apps/web/src/lib/workers/proposer.worker.test.ts`, and `apps/web/src/lib/stores/proposer.svelte.test.ts`.
- [x] **Task 2: Pure Proposer Analysis (`@codex/proposer`)** — Implement `packages/proposer/src/analysis.ts`, export from `index.ts`, and reuse in `packages/proposer/src/service.ts`.
- [x] **Task 3: Worker & Bridge Tool Transport** — Add `TOOL_TURN` / `CANCEL_TOOL_TURN` handling to `proposer.worker.ts` and `generateToolTurn` with `AbortSignal` support to `proposer-bridge.ts`.
- [x] **Task 4: Proposer Store & Tool Loop Integration** — Implement `apps/web/src/lib/stores/proposer-analysis.ts` and wire bounded tool calling, visibility checks, live deduplication, and cancellation into `apps/web/src/lib/stores/proposer.svelte.ts`.
- [x] **Task 5: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [x] **Task 6: Verification Gate** — Execute impacted-only tests, lint, type-check, Fallow audit, and `apps/web` entry-graph/worker build verification.

---

## 4. Verification Gate

```bash
bun scripts/test-changed.mjs --base origin/staging
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/typecheck-changed.mjs --base origin/staging
bun run fallow:audit
bun run --cwd apps/web build
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
