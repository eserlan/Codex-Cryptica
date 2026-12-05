# Oracle Adventure Play Context (Read-Only) Mini-Spec

**Issue**: [#5537](https://github.com/eserlan/Codex-Cryptica/issues/5537) — `[P1][Oracle] Include selected or most recent Adventure Play context (read-only) in Oracle chat`

## 1. Specification (What & Why)

### Problem Statement

GMs who play Solo Adventure Mode want to consult the regular Lore Oracle about events, clues, secrets, and emergent threads from their adventure sessions without manually copy-pasting transcripts or mutating Vault files. Currently, the Oracle only retrieves canonical Vault Markdown entities and has no read-only visibility into committed `AdventureSession` state.

### Scope & Boundaries

- **In Scope**:
  - Read-only, bounded projection of committed `AdventureSession` state (`storySoFar`, `visibleState.knownFacts`, `provisionalFacts`, `places`, `emergentThreads`, `scenarioCollection`, plus GM-only `hiddenState.secrets`, `hiddenState.gmThreads`, and scenario `gmOnly` fields / `gm` events) clearly labelled `[Adventure Play — provisional]`.
  - Default selection of the most recent readable adventure in the active Vault (`auto` mode), with a selector in Oracle chat to switch to specific adventure(s) or disable (`off`).
  - Strict Guest / published Vault isolation so adventure sessions and GM-only state are never loaded, displayed, or sent to the model in Guest or Demo mode.
  - Canon precedence rules instructing the Oracle that canonical Vault notes outrank `[Adventure Play — provisional]` and that conflicts must be flagged rather than silently overwriting Vault truth.
  - Support for both stateless chat generation (`aiContext` string) and the Gemini Interactions API delta flow (`LoreEntry` via `LoreDeltaTracker`).
- **Out of Scope**:
  - Promoting or committing provisional adventure items into permanent Vault Markdown notes (tracked in a separate follow-up issue).
  - Mutating `AdventureSession` files or Vault entities from the Oracle chat context loader.
  - Exposing Adventure Play context in Guest character chat (`guest-chat.svelte.ts`) or VTT player chat.

### Acceptance Criteria

- [ ] When a Vault has one or more readable adventures and the user is not in Guest/Demo mode, Oracle chat includes the most recent adventure's bounded `[Adventure Play — provisional]` projection by default without mutating any Vault or adventure files.
- [ ] The user can inspect which adventure(s) are included in Oracle chat, select one or more specific adventures, or switch adventure context off (`off`); selection is scoped per Vault.
- [ ] The projection includes `storySoFar`, `knownFacts`, `provisionalFacts`, `places`, `emergentThreads`, `scenarioCollection` summaries, `hiddenState.secrets`, `hiddenState.gmThreads`, and scenario `gmOnly` fields within a bounded character budget.
- [ ] In Guest/published Vault mode (`vault.isGuest` or `sessionModeStore.isGuestMode`) or Demo mode, the selector is hidden, no adventure sessions are read from OPFS, and any adventure context is stripped at both the store and `OracleGenerator` boundaries.
- [ ] System/prompt instructions state that Vault canon always outranks `[Adventure Play — provisional]` and instruct the Oracle to flag conflicts explicitly rather than silently overwriting Vault truth.
- [ ] Both the stateless chat path and the Interactions API delta path (`LoreEntry` with content hash) deliver the `[Adventure Play — provisional]` block and refresh automatically when the adventure session updates or selection changes.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/adventure-engine/src/oracle-play-context.ts` _(new)_: Pure, framework-agnostic `projectAdventurePlayContext(session, options?)` and `projectAdventurePlayContexts(sessions, options?)` helpers producing a bounded `[Adventure Play — provisional]` text block.
  - `packages/adventure-engine/src/index.ts`: Export the new projection helpers and budget constants (`DEFAULT_ORACLE_ADVENTURE_CONTEXT_CHARS`, `MAX_ORACLE_ADVENTURE_CONTEXT_CHARS`).
  - `packages/oracle-engine/src/types.ts`: Add optional `getAdventurePlayContext?: () => Promise<string | undefined>` and `isGuestMode?: boolean` to `OracleExecutionContext`.
  - `packages/oracle-engine/src/oracle-generator.ts`: In `generateChatResponse` (and `generateCreationResponse` when applicable), resolve `context.getAdventurePlayContext?.()` only when `!context.vault?.isGuest && !context.isGuestMode && !context.isDemoMode`. Append the `[Adventure Play — provisional]` block to `aiContext`, append a synthetic `LoreEntry` (`id: "__adventure_play__"`, `hash: entityContentHash(block)`) to `loreEntries` for Interactions delta tracking, and adjust the `noRelevantMatch` suffix so the Oracle still answers from `[Adventure Play — provisional]` when Vault canon has no match.
  - `packages/ai-engine/src/prompts/system-instructions.ts`: Add a concise `Adventure Play Context (Provisional)` subsection to `buildSystemInstruction` establishing Vault canon precedence and conflict-flagging behaviour.
  - `apps/web/src/lib/stores/oracle/adventure-context-selection.svelte.ts` _(new)_: Small reactive helper (injected into `OracleContextManager`) managing per-Vault selection state (`mode: "auto" | "custom" | "off"`, `selectedIds: string[]`), persisted in `localStorage` (`codex-oracle-adventure-context:<vaultId>`) via injected `StorageLike`, and reading sessions read-only via injected `AdventureSessionRepository` (`list` + `load`).
  - `apps/web/src/lib/stores/oracle/context-manager.svelte.ts`: Wire `adventureContext` selection helper via constructor DI (defaulting to `adventureSessionRepository` and `browserStorage`), expose `getAdventurePlayContext` (wrapped with `Comlink.proxy` when `oracleBridge.isReady`), and return `undefined` immediately when `s.vault.isGuest || s.sessionModeStore.isGuestMode || s.sessionModeStore.isDemoMode`.
  - `apps/web/src/lib/components/oracle/OracleChat.svelte`: Render a compact adventure-context pill/popover above the composer (hidden in Guest/Demo mode and when no readable adventures exist) allowing the GM to view the active selection (`Auto: <Title>`, `<N> adventures`, or `Off`), pick specific adventures, or disable.
- **Data Contracts & State Flow**:
  - `AdventureContextSelection`: `{ mode: "auto" | "custom" | "off"; selectedIds: string[] }`, stored per `vaultId` in `localStorage` (`codex-oracle-adventure-context:<vaultId>`).
  - Read-only OPFS access: `AdventureSessionRepository.list(vaultId)` returns `effectiveActiveId` (most recently updated active session) and `entries` sorted by `updatedAt` descending. In `"auto"` mode, resolve `effectiveActiveId ?? firstReadableEntry.id`, then call `repository.load(vaultId, id)` (accepting `"normal"`, `"duplicate-active-conflict"`, or `"migration-recovery"` read-only results; skipping `"unreadable"`).
  - No IndexedDB schema changes, no OPFS writes, and no `AdventureManager` lazy-load required to read context.
- **UI & Design Tokens**:
  - Compact pill/button and popover in `OracleChat.svelte` using Tailwind 4 semantic tokens (`bg-theme-surface`, `bg-theme-bg/50`, `border-theme-border`, `text-theme-primary`, `text-theme-text`, `text-theme-muted`).
  - Icons via Iconify utility classes (`class="icon-[lucide--scroll-text] w-3.5 h-3.5"`, `class="icon-[lucide--chevron-down] w-3.5 h-3.5"`, `class="icon-[lucide--check] w-3.5 h-3.5"`). Never import from `lucide-svelte`.
  - Svelte 5 Runes (`$state`, `$derived`, `$effect`) for reactive selection state and Vault-switch synchronisation.

### Key Technical Decisions & Tradeoffs

- **On-demand async getter on `OracleExecutionContext` vs. eager snapshot in `getExecutionContext()`**: `OracleContextManager.getExecutionContext()` is synchronous, whereas `AdventureSessionRepository.list()`/`load()` read OPFS asynchronously. Exposing `getAdventurePlayContext?: () => Promise<string | undefined>` (wrapped via `Comlink.proxy` for worker execution) ensures the Oracle always reads the latest committed session state without blocking synchronous context assembly or caching stale turn data.
- **Synthetic `LoreEntry` for Interactions API parity**: `TextGenerationChatService.generateViaInteraction` sends `loreEntries` (partitioned by `LoreDeltaTracker`) rather than the `context` string. Injecting `[Adventure Play — provisional]` as a `LoreEntry` (`id: "__adventure_play__"`) with `entityContentHash` ensures both stateless and Interactions paths receive the adventure context and automatically re-send only when the session changes.
- **Bounded projection budget**: Cap per-session projection at `DEFAULT_ORACLE_ADVENTURE_CONTEXT_CHARS` (3,500 chars) and multi-session total at `MAX_ORACLE_ADVENTURE_CONTEXT_CHARS` (6,000 chars), prioritising `storySoFar`, `knownFacts`, `hiddenState` (`secrets`, `gmThreads`), `scenarioCollection` (`gmOnly` + recent events), `emergentThreads`, `provisionalFacts`, and `places` so long campaigns stay within prompt budgets.
- **Defence-in-depth Guest isolation**: Enforce Guest/Demo blocking at three independent layers — UI (`OracleChat.svelte`), Store (`OracleContextManager` + selection helper), and Engine (`OracleGenerator`) — so no single bypass can leak `hiddenState` or adventure sessions in published Vaults.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Active Vault has a readable adventure; `"auto"` selects the most recent adventure, projects visible + GM-only state labelled `[Adventure Play — provisional]`, and the Oracle answers grounded in Vault canon first while referencing play events and flagging any contradictions.
- **Negative / Guest-Isolation Path**: In Guest/published Vault mode (`vault.isGuest === true` or `sessionModeStore.isGuestMode === true`), `OracleContextManager` returns `undefined` without touching `AdventureSessionRepository`, `OracleGenerator` discards any adventure context even if injected in tests, and `OracleChat.svelte` hides the selector.
- **Unreadable / Missing Session Edge Case**: If `AdventureSessionRepository.list(vaultId)` fails or returns `unreadable` entries, or a previously selected `sessionId` was deleted, degrade gracefully to `undefined` (or fall back to the next readable entry in `"auto"` mode) without throwing or blocking Oracle chat.
- **Empty / Disabled State**: When `mode === "off"` or the Vault has no adventures, `getAdventurePlayContext()` returns `undefined` and Oracle chat behaves identically to today.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD) — Projection & Guest Isolation**: Add unit tests in `packages/adventure-engine/src/oracle-play-context.test.ts` (happy path covering all required fields + GM-only fields, `[Adventure Play — provisional]` labelling, and character budget truncation) and in `packages/oracle-engine/src/oracle-generator.test.ts` (positive injection into `aiContext` + `loreEntries`, plus negative Guest-isolation test verifying `adventurePlayContext` is stripped when `isGuest` / `isGuestMode` is true).
- [ ] **Task 2: Tests (TDD) — Store Selection & Context Manager**: Add unit tests in `apps/web/src/lib/stores/oracle/tests/adventure-context-selection.test.ts` and `context-manager.test.ts` covering default `"auto"` most-recent selection, explicit multi/single selection, `"off"` mode, unreadable/deleted session fallback, and Guest/Demo isolation (verifying `repository.list`/`load` are never called).
- [ ] **Task 3: Adventure Engine Projection**: Implement `packages/adventure-engine/src/oracle-play-context.ts` and export it from `packages/adventure-engine/src/index.ts`.
- [ ] **Task 4: Oracle & AI Engine Wiring**: Update `packages/oracle-engine/src/types.ts`, `packages/oracle-engine/src/oracle-generator.ts`, and `packages/ai-engine/src/prompts/system-instructions.ts` for read-only adventure context injection, `LoreEntry` delta support, Guest guards, and canon-precedence instructions.
- [ ] **Task 5: Store & UI Integration**: Implement `apps/web/src/lib/stores/oracle/adventure-context-selection.svelte.ts`, wire DI in `apps/web/src/lib/stores/oracle/context-manager.svelte.ts`, and add the compact selector pill/popover to `apps/web/src/lib/components/oracle/OracleChat.svelte` (hidden in Guest/Demo mode) using Svelte 5 Runes, Tailwind 4 semantic tokens, and Iconify icons.
- [ ] **Task 6: Local Review (`codex-review`)**: Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 7: Verification Gate**: Execute impacted-only validation checks.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # inside apps/web when web is affected
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
