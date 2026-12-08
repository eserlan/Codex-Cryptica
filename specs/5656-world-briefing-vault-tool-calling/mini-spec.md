# FrontPage World Briefing Local Vault Tool-Calling Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

`FrontPageBriefing` currently generates the campaign World Briefing from a fixed pre-fetched slice of two keyword retrieval queries and frontpage-tagged notes. On larger or richly connected vaults, this fixed snapshot can miss major hubs, dominant factions, or active graph threads unless the model can inspect the vault on demand.

### Scope & Boundaries

- **In Scope**:
  - Wire bounded read-only local vault tool calling (`search_vault`, `get_entity`, `get_connections` via `VAULT_TOOL_DECLARATIONS`, `executeVaultToolCall`, and `runOracleToolLoop`) into the FrontPage World Briefing generation flow.
  - Wrap tool declarations in the exact Gemini/proxy shape `[{ functionDeclarations: VAULT_TOOL_DECLARATIONS }]` with a maximum of `2` tool rounds (`MAX_WORLD_BRIEFING_TOOL_ROUNDS = 2`) and a `12,000`-character tool response budget (`WORLD_BRIEFING_TOOL_CHAR_BUDGET = 12_000`).
  - Provide a compact, visibility-filtered list of top connected vault hubs (ranked by visible outbound + inbound degree) so the model can inspect key hubs and connections before writing the three-paragraph briefing.
  - Enforce `isRetrievalEntityVisible` across hub hints, search, entity retrieval, and outbound/inbound connection lookups.
  - Support `AbortSignal` end-to-end (`FrontPage.svelte` -> `FrontPageController` -> `WorldStore` -> `WorldServiceImplementation` -> `runBriefingWithVaultTools` -> `runOracleToolLoop` -> `fetch`) with graceful fallback when cancelled or when no tools are needed.
  - Keep `@codex/ai-engine` and `@codex/ai-engine/vault-tools` off the `/` initial entry bundle via lazy dynamic import in `world.svelte.ts`.
  - Add unit and cross-layer contract tests covering tool-assisted briefing generation, exact `[{ functionDeclarations: [...] }]` wire payload shape, 2-round hop cap, visibility filtering, `AbortSignal` cancellation, and graceful fallbacks.
- **Out of Scope**:
  - Write or vault-mutation tools during briefing generation.
  - Cover-image generation tool loops (`generateCoverImage`).
  - Changes to guest read-only FrontPage presentation or new modal/dialog UI chrome.

### Acceptance Criteria

- [x] When generating a World Briefing with an active populated vault and tool-capable generator, the tool loop passes `tools: [{ functionDeclarations: VAULT_TOOL_DECLARATIONS }]` and executes `search_vault`, `get_entity`, and `get_connections` locally against the active vault snapshot.
- [x] Tool execution is capped at `2` rounds (`MAX_WORLD_BRIEFING_TOOL_ROUNDS = 2`) and `12,000` response characters; hitting the round cap forces a final text synthesis turn with `tools` omitted.
- [x] Top hub selection and all tool responses enforce `isRetrievalEntityVisible` (omitting hidden entities, hidden connections, and GM `lore` when `isGuest` is true).
- [x] When no tools are needed (`roundsUsed = 0`) or when tool calling is unavailable for the configured generator/empty vault, generation succeeds via direct response without errors.
- [x] Cancelling via `AbortSignal` (or switching vaults / toggling `aiDisabled` / unmounting `FrontPage`) aborts in-flight requests cleanly, avoids persisting partial metadata, and preserves the existing briefing without surfacing a spurious error.
- [x] Unit and cross-layer contract tests cover tool-assisted briefing generation, exact `tools` payload shape, hop cap, visibility enforcement, fallback behaviour, and `AbortSignal` cancellation.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/ai-engine/src/vault-tools.ts`: Re-export `isRetrievalEntityVisible` and include visible inbound connections from `vault.inboundConnections` in `get_connections` so hub lookups capture incoming links while preserving `isRetrievalEntityVisible` and hidden-connection filters.
  - `packages/vault-engine/src/services/WorldService.ts`: Extend `WorldServiceDependencies` with optional `generateToolTurn` on `getSummaryGenerator` and an injected `generateWorldBriefingWithTools` callback; accept `options?: { signal?: AbortSignal }` on `generateWorldBriefing`, guard metadata persistence against aborted runs, and fall back to `generateResponse` when tool calling is unavailable or returns `null`.
  - `apps/web/src/lib/stores/world-briefing-tools.ts` (new): Pure Node-testable helper providing `MAX_WORLD_BRIEFING_TOOL_ROUNDS`, `WORLD_BRIEFING_TOOL_CHAR_BUDGET`, `selectTopVaultHubs`, `buildWorldBriefingSystemInstruction`, `createBriefingVaultToolDeps`, and `runBriefingWithVaultTools`.
  - `apps/web/src/lib/stores/world.svelte.ts`: Dynamically import `./world-briefing-tools.js` inside `generateWorldBriefingWithTools` using `$state.snapshot` vault data, add `options?: { signal?: AbortSignal }` and `cancelBriefing()` on `WorldStore`, cancel on vault switch, and treat `AbortError` as clean cancellation rather than a user-facing failure.
  - `apps/web/src/lib/components/world/front-page/front-page-controller.ts` & `apps/web/src/lib/components/world/FrontPage.svelte`: Forward `{ signal }` through `FrontPageController.generateBriefing`, and abort active briefing generation on unmount, vault switch, or `aiDisabled`.
- **Data Contracts & State Flow**:
  - `FrontPage.svelte` -> `FrontPageController.generateBriefing(context, { signal })` -> `WorldStore.generateBriefing(prompt, { signal })` -> `WorldServiceImplementation.generateWorldBriefing(vaultId, prompt, { signal })` -> `runBriefingWithVaultTools(...)` -> `runOracleToolLoop(...)` -> `TextGenerationService.generateToolTurn(...)` -> `createProxyModel` -> `oracle-proxy`.
  - Metadata persistence remains strictly in `WorldServiceImplementation.updateMetadata(vaultId, { description })` and is skipped whenever `signal?.aborted` is true or output is empty.
- **UI & Design Tokens**:
  - Reuses the existing `FrontPageBriefing` / `FrontPageBriefingPrompt` spinner and `aria-busy` state (`isRevisingBriefing`); no new icons or theme tokens required.

### Key Technical Decisions & Tradeoffs

- **Dependency injection across `@codex/vault-engine`**: Keeping `WorldServiceImplementation` decoupled from `@codex/ai-engine` and `@codex/oracle-engine` via `generateWorldBriefingWithTools` preserves package boundaries and avoids circular or unnecessary workspace dependencies.
- **Dynamic import of `world-briefing-tools.ts` in `world.svelte.ts`**: Because `(app)/+layout.svelte` imports `worldStore` statically, loading `world-briefing-tools.ts` (and `@codex/ai-engine/vault-tools`) dynamically on briefing generation keeps `/` entry bundle sizes unchanged.
- **2-round cap and 12,000-char budget**: Matches the sibling in-app generator tool loop (`#5654`) so World Briefing lookups remain fast and bounded on large vaults.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Model receives the briefing prompt plus visible top-hub hints and `tools: [{ functionDeclarations: VAULT_TOOL_DECLARATIONS }]`, performs 1–2 local lookups (`search_vault` / `get_connections` / `get_entity`), and writes a grounded three-paragraph briefing saved to vault metadata.
- **Negative / Error Path**: Missing `generateToolTurn` or empty/inactive vault falls back to `generateResponse`; unknown tools or invalid/hidden entity IDs return structured `{ error }` tool responses; non-abort transport failures surface through `worldStore.error` without corrupting metadata.
- **Cancellation / Edge Case**: `AbortSignal` firing before, during `fetch`, or during `executeVaultToolCall` aborts immediately with `AbortError`, leaves `worldStore.error` unset, skips `updateMetadata`, and preserves the existing briefing in UI state; reaching 2 tool rounds triggers a final synthesis turn with `tools` omitted.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Tests (TDD)** — Add failing unit and cross-layer contract tests in `packages/ai-engine/src/vault-tools.test.ts`, `packages/vault-engine/src/services/WorldService.test.ts`, `apps/web/src/lib/stores/world-briefing-tools.test.ts`, `apps/web/src/lib/stores/world.svelte.test.ts`, and `apps/web/src/lib/components/world/FrontPage.test.ts`.
- [x] **Task 2: Vault Tool Inbound Connections & Re-export** — Update `packages/ai-engine/src/vault-tools.ts` to expose `isRetrievalEntityVisible` and include visible inbound connections in `get_connections`.
- [x] **Task 3: World Briefing Tool Runner & Service Hook** — Implement `apps/web/src/lib/stores/world-briefing-tools.ts` and extend `packages/vault-engine/src/services/WorldService.ts` with `generateWorldBriefingWithTools` and `AbortSignal` handling.
- [x] **Task 4: Store & FrontPage Cancellation Integration** — Wire `world.svelte.ts`, `front-page-controller.ts`, and `FrontPage.svelte` with `AbortSignal` propagation and lifecycle cleanup.
- [x] **Task 5: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [x] **Task 6: Verification Gate** — Execute impacted-only validation against `origin/staging`.

---

## 4. Verification Gate

```bash
bun scripts/test-changed.mjs --base origin/staging
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/typecheck-changed.mjs --base origin/staging
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
