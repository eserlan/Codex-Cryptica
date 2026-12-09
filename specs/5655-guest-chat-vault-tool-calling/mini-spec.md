# Guest Character Chat Local Vault Tool Calling Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In Guest Character Chat (`GuestChatPanel` and P2P host-relayed guest chats), an in-character NPC only sees a narrow static context built from its own record and immediate 2-hop connections. When a player asks the NPC about another town, faction, or person in the world, the NPC cannot look up other player-visible vault records on demand.

### Scope & Boundaries

- **In Scope**:
  - Wire `VAULT_TOOL_DECLARATIONS` and `executeVaultToolCall` (`packages/ai-engine/src/vault-tools.ts`) with `runOracleToolLoop` (`packages/oracle-engine/src/oracle-tool-loop.ts`) into Guest Character Chat (`GuestChatExecutor`, `GuestChatStore`, and `HostCharChatHandler`).
  - Enforce strict guest-mode visibility (`isGuest: true`, `isRetrievalEntityVisible`) at every layer so hidden / `gm-only` entities, hidden connections, and GM `lore` fields can never be returned through `search_vault`, `get_entity`, or `get_connections`.
  - Bound tool execution to `MAX_GUEST_CHAT_TOOL_ROUNDS = 2` with `AbortSignal` support and graceful fallback to standard `generateResponse` on tool-loop error (while respecting cancellation on `AbortError`).
  - Add unit tests covering player-visible tool calls, explicit negative security tests proving hidden / `gm-only` entities and GM `lore` never leak, hop cap enforcement, error fallback, and `AbortSignal` cancellation.
- **Out of Scope**:
  - Modifying the NPC's existing static `hybrid` private-lore prompt calibration or `GuestChatSettings` UI.
  - Exposing tool-call diagnostic panels or write/mutation vault tools in Guest Character Chat.
  - Changing P2P protocol message schemas.

### Acceptance Criteria

- [ ] When `generateToolTurn` and `executeVaultTool` are available on `OracleExecutionContext.textGeneration`, `GuestChatExecutor` runs `runOracleToolLoop` with `MAX_GUEST_CHAT_TOOL_ROUNDS = 2` and `guestMode: true`.
- [ ] Tool execution in Guest Character Chat always enforces `isGuest: true` (even when executed on the host for P2P guests or host "try it yourself" sessions), guaranteeing `search_vault`, `get_entity`, and `get_connections` never return `gm-only` / hidden entities, hidden connections, or GM `lore` fields.
- [ ] Tool execution is bounded to at most 2 tool rounds, forcing a final text-only turn with tools omitted when the cap is reached.
- [ ] Aborting via `AbortSignal` cancels in-flight tool loops without triggering a fallback `generateResponse` call or leaving `isGenerating` stuck.
- [ ] Non-abort errors during the tool loop gracefully fall back to `context.textGeneration.generateResponse(...)`.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/oracle-engine/src/executors/guest-chat-tool-loop.ts` (new): Exports `MAX_GUEST_CHAT_TOOL_ROUNDS = 2`, `canRunGuestChatToolLoop`, and `runGuestChatToolTurn` wrapping `runOracleToolLoop` with forced `isGuest: true` and `guestMode: true`.
  - `packages/oracle-engine/src/executors/guest-chat-executor.ts`: Invokes `runGuestChatToolTurn` when tool-calling dependencies are present, falling back to `generateResponse` on non-abort error and stopping cleanly on `AbortError`.
  - `packages/oracle-engine/src/executors/guest-chat-tool-loop.test.ts` (new): Unit tests for player-visible `search_vault` / `get_entity` / `get_connections`, explicit negative security tests for hidden / `gm-only` entities and GM `lore`, 2-round hop cap, error fallback, and `AbortSignal` cancellation.
  - `apps/web/src/lib/services/guest-chat-tools.ts` (new): Shared helper `buildGuestChatToolDependencies` wiring `VAULT_TOOL_DECLARATIONS`, `generateToolTurn`, and `executeVaultToolCall` with forced `isGuest: true` and `$state.snapshot(...)` for both local and P2P host execution.
  - `apps/web/src/lib/stores/guest-chat.svelte.ts`: Wires `buildGuestChatToolDependencies` and an `AbortController` (`cancelGeneration`) into `sendMessageLocally`.
  - `apps/web/src/lib/cloud-bridge/p2p/handlers/host-char-chat-handler.ts`: Wires `buildGuestChatToolDependencies` into host-relayed guest chat execution.
- **Data Contracts & State Flow**:
  - Uses existing `TextGenerationToolTurnRequest` (`systemInstruction`, `guestMode: true`, `tools`, `signal`) and `VAULT_TOOL_DECLARATIONS`.
  - Transient `AbortController` per active local guest chat request; no IndexedDB, OPFS, or schema changes.
- **UI & Design Tokens**:
  - No visual redesign required; existing `GuestChatPanel.svelte` thinking indicator continues to reflect `guestChatStore.isGenerating`.

### Key Technical Decisions & Tradeoffs

- **Dedicated helper modules (`guest-chat-tool-loop.ts` and `guest-chat-tools.ts`)**: Keeps `guest-chat-executor.ts` and `guest-chat.svelte.ts` bounded under Constitution XIV and avoids duplicating tool wiring between local and P2P host paths.
- **Defence-in-depth `isGuest: true`**: Enforced both in `buildGuestChatToolDependencies` (web layer) and inside `runGuestChatToolTurn` (oracle-engine layer) so no caller can accidentally pass `isGuest: false` into Guest Character Chat tool execution.
- **Graceful fallback on non-abort errors only**: If a provider or worker rejects a tool turn, falling back to `generateResponse` preserves in-character chat continuity; if the user or caller aborts via `AbortSignal`, cancellation is respected immediately without issuing another model call.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Model emits `search_vault` / `get_entity` / `get_connections` calls; only player-visible entities and public `content` are returned; model synthesises an in-character reply within at most 2 tool rounds.
- **Negative / Error Path**: Hidden / `gm-only` entities return `{ error: "Not found" }` and are excluded from search and connection results; GM `lore` is stripped from excerpts and `get_entity` payloads; unexpected tool-turn failures fall back to `generateResponse`.
- **Cancellation / Edge Case**: `AbortSignal` aborts the tool loop cleanly without calling `generateResponse`; reaching `MAX_GUEST_CHAT_TOOL_ROUNDS = 2` forces a final synthesis turn with `tools: undefined`.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — Add failing unit tests in `packages/oracle-engine/src/executors/guest-chat-tool-loop.test.ts` covering happy path, hidden/`gm-only` + GM `lore` security negatives, 2-round hop cap, error fallback, and `AbortSignal` cancellation.
- [ ] **Task 2: Core Logic / Engine** — Implement `packages/oracle-engine/src/executors/guest-chat-tool-loop.ts` and wire into `GuestChatExecutor`.
- [ ] **Task 3: Web & P2P Integration** — Implement `apps/web/src/lib/services/guest-chat-tools.ts` and wire into `GuestChatStore` and `HostCharChatHandler`.
- [ ] **Task 4: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/feat/5649-oracle-vault-tool-calling...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 5: Verification Gate** — Execute impacted-only repository quality checks.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/feat/5649-oracle-vault-tool-calling
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # in apps/web
bun scripts/test-changed.mjs --base origin/feat/5649-oracle-vault-tool-calling
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```
