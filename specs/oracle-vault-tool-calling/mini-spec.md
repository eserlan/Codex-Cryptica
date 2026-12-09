# Oracle Local Vault Tool-Calling Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Even with strong first-shot search ranking, pre-fetching 8 notes before the LLM sees the user's question breaks down on multi-hop or pronoun-heavy conversations (for example, _"Who is the current king of Pagen?"_ followed by _"Tell me of him"_ or _"Who are his rivals?"_). Giving the Lore Oracle a small set of read-only local vault tools lets the model choose its own search terms, fetch full entities by ID, and walk graph connections—while keeping the vault 100% on-device in the browser.

### Scope & Boundaries

- **In Scope**:
  - Define 3 read-only vault tool schemas for regular Oracle chat:
    1. `search_vault({ query, limit? })` — returns matching entity IDs, titles, types, and short excerpts.
    2. `get_entity({ id })` — returns the full visible lore fields for an entity.
    3. `get_connections({ id })` — returns connected entity IDs, titles, and relationship labels.
  - Extend `apps/workers/oracle-proxy` stateless/operation LLM forwarding so Gemini `tools` (`functionDeclarations`) and `functionCall` / `functionResponse` turns pass through cleanly.
  - Add a bounded browser-side tool loop in `@codex/ai-engine` / `@codex/oracle-engine` (e.g. max 3 tool rounds, hard character budget, abort-signal support) that executes tool calls locally against `VaultMinimal` + `AISearchService` and filters every result through `isRetrievalEntityVisible` / GM-only secrecy rules.
  - Record tool call counts and retrieved entity IDs in `OracleDiagnosticBuffer` (`?diagnostics=1`) without leaking raw lore bodies.
  - Surface a subtle status indicator in `OracleChat.svelte` while the Oracle is looking up vault records (using Svelte 5 Runes, Tailwind 4 semantic tokens, and Iconify `icon-[lucide--*]`).
- **Out of Scope**:
  - Write/mutation tools (creating, editing, or deleting entities from Oracle chat).
  - Solo Adventure Mode (`AdventureGenerator` / `AdventureSurface`) — regular Oracle chat only for this slice.
  - Allowing guest mode to bypass host-hidden or `gm-only` visibility boundaries.

### Acceptance Criteria

- [ ] When regular Oracle chat runs with tool calling enabled, the browser executes `search_vault`, `get_entity`, and `get_connections` locally against the active vault and returns tool results to the model within a configurable hop limit (default `3`).
- [ ] Every tool result enforces `isRetrievalEntityVisible` and strips/omits hidden entities in guest mode or when excluded.
- [ ] Follow-up questions like _"Who is the current king of Pagen?"_ → _"Tell me of him"_ can resolve `Király Tamas VII` via `get_entity` without relying solely on pre-turn heuristics.
- [ ] Cancelling (`AbortSignal`), exceeding the hop budget, or receiving an unknown/invalid tool name terminates cleanly and either produces a graceful final answer or surfaces a clear error without hanging.
- [ ] `OracleDiagnosticBuffer` records tool hops (tool names, entity IDs, latency) while keeping raw lore out of diagnostics.
- [ ] Unit tests cover multi-hop tool execution, visibility filtering, unknown tool rejection, hop-cap termination, and `AbortSignal` cancellation.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `apps/workers/oracle-proxy/src/llm/` (operation/stateless Gemini request & response handlers): Forward optional `tools` (`functionDeclarations`) and `functionCall` / `functionResponse` parts in the Gemini payload and return structured tool-call parts to the client.
  - `packages/ai-engine/src/vault-tools.ts` (new): Pure tool definitions (`VAULT_TOOL_DECLARATIONS`) and local executor (`executeVaultToolCall`) using constructor-injected `{ vault, searchService }` with strict Zod argument validation and `isRetrievalEntityVisible` enforcement.
  - `packages/oracle-engine/src/oracle-text-generation.ts` (or dedicated helper `oracle-tool-loop.ts`): Run up to `MAX_TOOL_ROUNDS = 3` rounds before streaming/returning the final answer, respecting `AbortSignal` and total character budget.
  - `packages/oracle-engine/src/oracle-diagnostics.ts`: Extend turn diagnostics with optional `toolCalls?: Array<{ name: string; ok: boolean; durationMs: number }>` (IDs/counts only, no raw lore bodies).
  - `apps/web/src/lib/components/oracle/OracleChat.svelte` & `apps/web/src/lib/stores/oracle/chat-manager.svelte.ts`: Expose transient `"Searching vault…"` status via `$state` while tool rounds run.
- **Data Contracts & State Flow**:
  - Browser-driven loop: Browser sends prompt + `VAULT_TOOL_DECLARATIONS` → `oracle-proxy` → Gemini. If Gemini responds with `functionCall` parts, the browser runs `executeVaultToolCall` locally in OPFS/IndexedDB/FlexSearch memory and sends the `functionResponse` turn back until Gemini returns text or `MAX_TOOL_ROUNDS` is reached.
  - **UI & Design Tokens**: Transient status badge uses `text-theme-muted` / `bg-theme-surface` and `class="icon-[lucide--search] h-3.5 w-3.5"`.

### Key Technical Decisions & Tradeoffs

- **Local browser execution over server-side callbacks**: Preserves Codex Cryptica's local-first privacy architecture — the Cloudflare Worker never reads or stores user vault data.
- **Hybrid pre-retrieval + tools**: Keeping lightweight BM25 pre-retrieval on obvious single-entity hits preserves instant 1-round latency, while tools rescue indirect, multi-hop, or ambiguous turns.
- **Hop cap (`MAX_TOOL_ROUNDS = 3`)**: Prevents runaway token spend or infinite tool loops on `gemini-3.5-flash-lite`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Model calls `search_vault("Rosintas")`, receives matching IDs/excerpts, calls `get_entity("kingdom-of-rosintas")`, and streams a grounded answer.
- **Negative / Error Path**: Model requests an unknown tool or invalid arguments, or asks for a hidden/non-existent entity ID — `executeVaultToolCall` returns a structured `{ error: "Not found" }` `functionResponse` so the model recovers without crashing.
- **Cancellation / Edge Case**: User clicks Stop (`AbortSignal` fires mid-tool-loop) -> loop aborts immediately before issuing the next proxy call; hitting `MAX_TOOL_ROUNDS` forces a final text synthesis turn with `tools` omitted.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — Add unit tests for `executeVaultToolCall` (valid lookup, guest/hidden visibility filter, invalid args/unknown tool), `oracle-tool-loop` (multi-hop, hop cap, `AbortSignal`), and `oracle-proxy` tool schema pass-through.
- [ ] **Task 2: Proxy Pass-Through** — Update `apps/workers/oracle-proxy` Gemini request/response handling to forward `tools` and `functionCall` / `functionResponse` parts.
- [ ] **Task 3: Local Vault Tool Executor & Loop** — Implement `packages/ai-engine/src/vault-tools.ts`, wire the bounded loop into `packages/oracle-engine`, and record tool hops in diagnostics.
- [ ] **Task 4: UI Status Integration** — Show transient `"Searching vault…"` status in `OracleChat.svelte` during tool execution.
- [ ] **Task 5: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 6: Verification Gate** — Execute impacted-only validation.

---

## 4. Verification Gate

```bash
bun scripts/test-changed.mjs --base origin/staging
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/typecheck-changed.mjs --base origin/staging
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```
