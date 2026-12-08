# In-App Generators Read-Only Local Vault Tool Calling Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In-app campaign generators (`aiGeneratorGateway`, `GenerateRelatedButton`, and world-aware roll tables) currently receive only a small static campaign context block. On larger vaults, generated NPCs, factions, locations, and quests can miss existing naming conventions, neighbouring places, or active factions because the model cannot look up related records on demand.

### Scope & Boundaries

- **In Scope**:
  - Reuse `VAULT_TOOL_DECLARATIONS` and `executeVaultToolCall` (`@codex/ai-engine/vault-tools`) with `runOracleToolLoop` (`@codex/oracle-engine`) inside `ProxyAIGeneratorGateway` when an active vault tool provider is supplied.
  - Bound generator tool calling to `MAX_GENERATOR_TOOL_ROUNDS = 2`, a strict character budget (`GENERATOR_TOOL_CHAR_BUDGET = 12_000`), and `AbortSignal` cancellation.
  - Wire the active vault tool provider into in-app campaign generators (`createCampaignGeneratorService`, which also powers `GenerateRelatedButton`) and world-aware tables (`TableGenerationService`).
  - Enforce `isRetrievalEntityVisible` and GM-secrecy boundaries via `executeVaultToolCall` (guest vaults never see hidden entities, hidden connections, or GM-only `lore`).
  - Keep public no-login `/generators` and `/tools` completely unaffected (no active vault -> no tools attached).
  - Add TDD unit tests covering multi-hop lookup during in-app generation, hop cap (max 2 rounds), `AbortSignal` cancellation, visibility/GM-secrecy enforcement, and no-vault / public-generator fallback.
- **Out of Scope**:
  - Write/mutation vault tools (all tools remain strictly read-only).
  - Server-side tool execution in `oracle-proxy` (all tool calls execute locally in the browser).
  - Streaming tool-call deltas through `generateContentStream` (when vault tools are active in `completeStream`, it delegates to the bounded tool-calling loop and emits `started` -> `complete`/`error`, matching the existing interaction fallback).
  - UI changes to generator modals or public `/generators` pages.

### Acceptance Criteria

- [ ] When an active vault with entities is present, in-app generator requests (`complete` and `completeStream`) attach `VAULT_TOOL_DECLARATIONS` and resolve multi-hop `search_vault`, `get_entity`, and `get_connections` calls locally via `runOracleToolLoop`.
- [ ] Tool calling is capped at `MAX_GENERATOR_TOOL_ROUNDS = 2`; if the model still requests tools after round 2, a final synthesis call is made with tools omitted.
- [ ] `AbortSignal` cancellation aborts cleanly before or during tool execution and model turns without hanging.
- [ ] Visibility and GM-secrecy boundaries are preserved: guest vaults cannot retrieve hidden entities, hidden connections, or GM-only `lore`.
- [ ] When no vault is active (or the vault has no entities, or no vault tool provider is injected — as on public `/generators`), no tools are attached and the single-shot / streaming behaviour is unchanged.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `apps/web/src/lib/services/generators/generator-vault-tools.ts`: New focused helper exporting `MAX_GENERATOR_TOOL_ROUNDS = 2`, `GENERATOR_TOOL_CHAR_BUDGET = 12_000`, `createVaultToolDepsSnapshot`, and `runGeneratorVaultToolLoop`.
  - `apps/web/src/lib/services/generators/ai-generator-gateway.ts`: Add optional constructor-injected `getVaultToolDeps?: () => VaultToolDependencies | null` to `ProxyAIGeneratorGateway`; delegate non-interaction `complete` and `completeStream` calls to `runGeneratorVaultToolLoop` when `getVaultToolDeps()` returns non-null dependencies.
  - `apps/web/src/lib/components/generators/campaign-generator-service.ts`: Pass a vault-aware `ProxyAIGeneratorGateway` wired with `createVaultToolDepsSnapshot(deps.vault, searchService)` when no custom `aiGeneratorGateway` is injected (covering in-app Generators and `GenerateRelatedButton`).
  - `apps/web/src/lib/services/table-generation-service.ts`: Wire vault-aware `ProxyAIGeneratorGateway` when no custom `aiGateway` is injected.
  - `apps/web/src/lib/services/generators/generator-vault-tools.test.ts` and `apps/web/src/lib/services/generators/ai-generator-gateway.test.ts`: Unit tests for multi-hop lookup, hop cap, `AbortSignal`, guest visibility/secrecy, and no-vault fallback.
- **Data Contracts & State Flow**:
  - Constructor-based DI (`getVaultToolDeps?: () => VaultToolDependencies | null`) keeps `ProxyAIGeneratorGateway` decoupled from Svelte stores and keeps the `/` entry graph clean.
  - No persistence, IndexedDB, or OPFS schema changes.

### Key Technical Decisions & Tradeoffs

- **Dedicated helper (`generator-vault-tools.ts`)**: Keeps `ai-generator-gateway.ts` well below the 500-line review trigger (Constitution XIV) and isolates tool-loop orchestration for direct unit testing.
- **Opt-in via DI (`getVaultToolDeps`)**: Public no-login `/generators` and existing `ProxyAIGeneratorGateway` unit tests pass no vault provider, guaranteeing zero behavioural drift and zero vault bundle coupling on public routes.
- **Reuse `runOracleToolLoop` + `executeVaultToolCall`**: Avoids duplicating tool-call parsing, character budgeting, abort handling, and visibility checks across Oracle and Generators.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Model invokes `search_vault` -> `get_entity` / `get_connections` across up to 2 rounds, then returns valid JSON extracted via `extractJsonObject`.
- **Negative / Error Path**: Unknown tool name, invalid args, or hidden/missing entity returns structured `{ error }` payload to the model; model synthesis still completes or surfaces an error cleanly.
- **Cancellation / Edge Case**: `AbortSignal` already aborted or aborted mid-tool throws `AbortError`; empty/inactive vault returns `null` from `createVaultToolDepsSnapshot` and bypasses tool calling entirely; exceeding 2 rounds forces a final synthesis turn with `tools` omitted.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — Add unit tests in `generator-vault-tools.test.ts` and `ai-generator-gateway.test.ts` covering multi-hop lookup, max 2 rounds cap, `AbortSignal` cancellation, guest visibility/GM-secrecy, and no-vault fallback.
- [ ] **Task 2: Core Logic** — Implement `generator-vault-tools.ts` and integrate `getVaultToolDeps` into `ProxyAIGeneratorGateway` (`ai-generator-gateway.ts`).
- [ ] **Task 3: In-App Wiring** — Wire `createVaultToolDepsSnapshot` in `campaign-generator-service.ts` and `table-generation-service.ts`.
- [ ] **Task 4: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/feat/5649-oracle-vault-tool-calling...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 5: Verification Gate** — Run impacted-only lint, typecheck, tests, and Fallow audit.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/feat/5649-oracle-vault-tool-calling
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # in apps/web
bun scripts/test-changed.mjs --base origin/feat/5649-oracle-vault-tool-calling
bun run fallow:audit
# Run codex-review (Sweeps 0-8), then stamp:
bun scripts/codex-review-stamp.mjs
```
