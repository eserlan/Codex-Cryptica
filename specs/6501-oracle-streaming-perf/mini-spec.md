# Perf: Coalesce Oracle streaming updates and avoid whole-list re-renders (#6501) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

During Oracle chat streaming, every incoming chunk triggers unnecessary whole-list work across the engine, store and UI:

- `packages/oracle-engine/src/chat-history.svelte.ts` (`updateMessage`, lines 157–171) replaces the message object **and** reallocates `this.messages = [...]` on every chunk, causing Svelte 5 to re-evaluate the list and every sibling `<ChatMessage>` instance.
- `apps/web/src/lib/components/oracle/ChatMessage.svelte` calls `parseOracleResponse(message.content || "")` (line 67) and `isLoreMessage(message, oracle.messages)` (line 75, running `findIndex` across the full `oracle.messages` array on every instance) on every chunk, schedules `marked` + `DOMPurify.sanitize` on every chunk (`chat-message-controller.svelte.ts`, lines 215–233; `chat-message.helpers.ts`, lines 115–128), and evaluates `sourceEntitiesFor` / `linkEntityTitlesInHtml` (`DOMParser` in `apps/web/src/lib/components/oracle/link-entity-html.ts`, line 18) whenever `controller.htmlCache` updates.
- `ChatHistoryService` has no streaming coalescer or explicit active-stream identifier, and `ChatExecutor` / `GuestChatExecutor` call `updateMessage` synchronously per chunk while mutating the caller's raw `assistantMsg` reference (which can desync Svelte 5 `$state` proxy change detection if kept).
- `saveToDB` writes the entire chat history array as a single IndexedDB record (`chat_history_<vaultId>`). Streaming calls already pass `persist = false`, so persistence normally happens at `addMessage` and `setMessages`, but there is no guarantee that buffered partial text is flushed before `setMessages` / error `addMessage` or that a pending `debounceTimeout` from `addProposal` is cancelled before an immediate write.

> **Path corrections verified against the repository**: `ChatHistoryService` lives at `packages/oracle-engine/src/chat-history.svelte.ts` (not `apps/web/src/lib/stores/oracle/chat-history.svelte.ts`), and `link-entity-html.ts` lives at `apps/web/src/lib/components/oracle/link-entity-html.ts` (not `apps/web/src/lib/utils/link-entity-html.ts`).

### Scope & Boundaries

- **In Scope**:
  - Frame-coalescing (`requestAnimationFrame` with injectable scheduler and non-DOM `setTimeout` fallback) for streamed `persist = false` updates in `ChatHistoryService`, with explicit flush/cancel lifecycle hooks across stream end, abort, error, `switchVault` and `destroy`.
  - In-place mutation of the active streaming message in `ChatHistoryService` (zero `this.messages = [...]` reallocation) plus shallow cloning in `addMessage` so external raw references cannot poison Svelte 5 proxy equality checks.
  - Tracking transient `streamingMessageId` (`$state<string | null>`) on `ChatHistoryService`, exposed via `OracleChatManager.streamingMessageId`, with clean forwarding in `context-manager.svelte.ts`.
  - Passing index-derived `isLore` and `isStreaming` props from `OracleChat.svelte` into `ChatMessage.svelte`, removing `isLoreMessage(message, oracle.messages)` from `ChatMessage.svelte`.
  - Skipping `parseOracleResponse` and deferring `sourceEntitiesFor` / `linkEntityTitlesInHtml` (`DOMParser`) until `isStreaming` transitions to `false`.
  - Throttling `ChatMessageController.renderContent` during streaming (default `100ms`, leading + trailing, DI-configurable, flushed immediately on `!isStreaming` and `copyToClipboard`, cancelled on `destroy()`), while fixing the stale-error overwrite race in `renderContent`.
  - Deferring persistence cleanly to stream completion / failure (never writing on chunks, cancelling redundant `debounceTimeout` before immediate `saveToDB()`, preserving partial text on `ChatExecutor` error/abort and cancelling resurrected text on `GuestChatExecutor` abort).
  - Adding a deterministic 2,000-chunk / 200-message perf + cross-layer contract test.
- **Out of Scope**:
  - Migrating IndexedDB storage from a single `chat_history_<vaultId>` record to per-message records (would require a schema migration, backup/sync changes, and a second persistence surface). Revisit as a separate PR slice only if end-of-stream writes measure slow after this fix.
  - Modifying Adventure Mode's `streamedNarration` pipeline (`AdventureManager`, `AdventureTranscriptList.svelte`). That path is separate from `OracleChat.svelte` / `ChatMessage.svelte` and stays completely untouched so GM-only secrecy suppression remains unchanged.
  - Removing `bind:message` from `ConnectionWizard.svelte` / `MergeWizard.svelte` (neither reassigns `message`, and Svelte 5 fine-grained proxy mutations on the active message do not re-render siblings).
  - Changing `ChatMessage`'s existing `DOMPurify.sanitize` policy to `sanitizeMarkdownHtml(..., { allowImages: false })` (existing gap flagged under Technical Decisions below as a separate security follow-up so this perf fix does not alter existing rendering contracts or break `chat-message-controller.test.ts` expectations).
  - Decomposing `ChatMessage.svelte` (589 lines) or `OracleChat.svelte` (636 lines) beyond keeping edits strictly minimal and avoiding growth.

### Acceptance Criteria

- [ ] Streaming 2,000 chunks across 20 animation frames into a 200-message history triggers **0** `this.messages` array reallocations and at most 1 reactive message mutation per animation frame (plus final completion flush).
- [ ] Non-streaming sibling `<ChatMessage>` instances execute **0** `parseOracleResponse`, **0** `parserService.parse` / `DOMPurify.sanitize`, and **0** `linkEntityTitlesInHtml` (`DOMParser`) calls during streaming.
- [ ] The active streaming `<ChatMessage>` skips `parseOracleResponse` and `linkEntityTitlesInHtml` while `isStreaming` is `true`, throttles `renderMessageHtml` during streaming (every preview still passing through `DOMPurify.sanitize`), and runs both `parseOracleResponse` and `linkEntityTitlesInHtml` once on stream completion (`isStreaming` transitions to `false`).
- [ ] `mockDB.appSettings.put` is called **0** times during chunk streaming, **1** time at stream completion (`setMessages`), and redundant pending `debounceTimeout` writes are cancelled before immediate `saveToDB()` calls.
- [ ] Stream end, abort, error, `switchVault` and `destroy` behave cleanly: trailing buffered chunks are never lost on completion or `ChatExecutor` error, aborted `GuestChatExecutor` turns are cancelled before deletion (never resurrected by a pending rAF), `switchVault` flushes pending stream updates and debounced saves under the old vault key, and `destroy()` cancels pending rAF and `debounceTimeout` without saving (preserving `chat-history.test.ts` lines 308–319).
- [ ] `ChatMessageController.renderContent` ignores stale async successes and stale async rejections after a newer chunk starts or after `destroy()`.
- [ ] All GM-only secrecy tests (`gm-secrecy-outputs.test.ts`, `gm-secrecy-playthrough.test.ts`) and existing `oracle-executor.test.ts` / `host-char-chat-handler.test.ts` consumer tests pass unchanged.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

To satisfy the repository's PR slice budget (`<= 15–20` non-mechanical files, single surface per PR), the work is split into **2 sequential, independently mergeable PR slices**:

#### PR Slice 1 — Engine Coalescing, In-Place State & Context Bridge (10 files)

- `packages/oracle-engine/src/stream-coalescer.ts` _(new)_: Pure, framework-free `FrameScheduler` interface (defaulting to `requestAnimationFrame` / `cancelAnimationFrame` with `setTimeout(cb, 16)` / `clearTimeout` fallback for non-DOM runtimes) and a small `StreamUpdateCoalescer<T>` storing the latest merged patch per message id.
- `packages/oracle-engine/src/stream-coalescer.test.ts` _(new)_: Unit tests covering multi-chunk coalescing within one frame, `flush(id)` / `flush()`, `cancel(id)` / `cancel()`, non-DOM `setTimeout` fallback, and error resilience.
- `packages/oracle-engine/src/chat-history.svelte.ts` _(currently 257 lines)_:
  - Add optional DI `frameScheduler?: FrameScheduler` constructor parameter (defaulting to system rAF/timeout scheduler).
  - Add transient `streamingMessageId = $state<string | null>(null)` (never persisted in `saveToDB()`).
  - In `addMessage(msg)`, store `{ ...msg }` so external raw references (e.g. `ChatExecutor`'s local `assistantMsg`) cannot mutate the backing target behind Svelte 5's proxy and suppress change notifications.
  - In `updateMessage(id, updates, persist = true)`:
    - When `persist === false`: coalesce into `StreamUpdateCoalescer` and set `this.streamingMessageId = id` (never calls `saveToDB()`). On frame flush, mutate `this.messages[msgIndex]` in place via `Object.assign` without reallocating `this.messages`, and update `this.lastUpdated = this.clock.now()` once per flushed frame.
    - When `persist === true`: flush any pending coalesced patch for `id` first, mutate `this.messages[msgIndex]` in place, update `this.lastUpdated`, cancel any redundant `debounceTimeout`, and call `await this.saveToDB()`.
  - Add `flushStreamUpdates(id?: string)`, `cancelStreamUpdates(id?: string)` and `setStreamingMessageId(id: string | null)`.
  - In `setMessages(messages)`: cancel pending stream updates (authoritative array already incorporates flushed content), clear `streamingMessageId`, cancel redundant `debounceTimeout`, and call `await this.saveToDB()`.
  - In `removeMessage(id)` and `clearMessages()`: cancel pending stream update(s) before removing/clearing, clear `streamingMessageId` if affected, cancel redundant `debounceTimeout`, and call `await this.saveToDB()`.
  - In `switchVault(newVaultId)`: call `flushStreamUpdates()` and clear `streamingMessageId` before flushing `debounceTimeout` and calling `saveToDB()` under the **old** vault key.
  - In `destroy()`: call `cancelStreamUpdates()` and clear `streamingMessageId`; clear `debounceTimeout` without saving (preserving the existing test contract).
  - Add private `scheduleSave(delayMs = 500)` / `clearPendingSave()` helpers reusing `this.debounceTimeout` for `addProposal` and immediate-save cancellation.
- `packages/oracle-engine/src/chat-history.test.ts`: Tests for zero array reallocation on `updateMessage`, shallow-clone isolation in `addMessage`, rAF coalescing, `flushStreamUpdates` / `cancelStreamUpdates`, `streamingMessageId` lifecycle, `persist = false` zero-DB-write guarantee, `switchVault` flush to old vault key, `destroy()` cancel without saving, and `saveToDB()` error handling.
- `packages/oracle-engine/src/executors/chat-executor.ts`:
  - Call `context.chatHistory.flushStreamUpdates?.()` before reading `finalMsgs` in both `isCreationRequest` (line 179) and normal chat (line 213) branches so `draftingEngine.propose(combinedText, ...)` (line 244) and `setMessages(finalMsgs)` never see stale buffered text.
  - In `catch` (line 457): call `context.chatHistory.flushStreamUpdates?.()` and `context.chatHistory.setStreamingMessageId?.(null)` before `addMessage` (preserving partial text alongside the error message).
  - In `finally` (line 470): call `context.chatHistory.flushStreamUpdates?.()` and `context.chatHistory.setStreamingMessageId?.(null)` as an idempotent cleanup net.
- `packages/oracle-engine/src/executors/chat-executor.test.ts`: Tests for flush on completion (including trailing chunk after final `onPartial` call), flush + clear on thrown error / abort, and keeping `assistantMsg` content consistent on failure.
- `packages/oracle-engine/src/executors/guest-chat-executor.ts`:
  - On `aborted` (line 486): call `context.chatHistory.cancelStreamUpdates?.(assistantMsg.id)` and `context.chatHistory.setStreamingMessageId?.(null)` before filtering `assistantMsg.id` out of `currentMsgs` (so a pending rAF cannot resurrect it).
  - On completion (line 501): call `context.chatHistory.flushStreamUpdates?.()` before reading `finalMsgs`.
  - In `catch` (line 517) / `finally` (line 524): flush pending partial text on error and always clear `streamingMessageId`.
- `packages/oracle-engine/src/executors/guest-chat-executor.test.ts`: Tests for abort cancelling pending stream update without resurrection, and flush on completion / error.
- `apps/web/src/lib/stores/oracle/context-manager.svelte.ts`: Forward `flushStreamUpdates`, `cancelStreamUpdates` and `setStreamingMessageId` on the `chatHistory` wrapper (lines 151–172), and call `s.chatHistoryService.flushStreamUpdates?.()` inside `getMessages` (line 153) before returning `[...s.chatHistoryService.messages]` so PR 1 is 100% safe standalone before PR 2 lands.
- `apps/web/src/lib/stores/oracle/tests/context-manager.test.ts`: Verify `getMessages` flushes pending stream updates, new methods are forwarded cleanly, and minimal mocks (`{ messages: [] }`) still work via optional chaining.

#### PR Slice 2 — Store Getter, Oracle UI & Perf Contract Test (9 files)

- `apps/web/src/lib/stores/oracle/chat-manager.svelte.ts` _(currently 204 lines)_: Expose `get streamingMessageId(): string | null { return this.store.chatHistoryService?.streamingMessageId ?? null; }` (extends the existing `chat` manager, not the `OracleStore` facade).
- `apps/web/src/lib/stores/oracle/tests/chat-manager.test.ts`: Verify `streamingMessageId` getter reflects `chatHistoryService.streamingMessageId` (including `null` when absent).
- `apps/web/src/lib/components/oracle/chat-message.helpers.ts` _(currently 129 lines)_: Extract `resolveIsLore(content, prevMessage)` from lines 49–71; keep `isLoreMessage(message, messages)` exported and delegating to `resolveIsLore` for backwards compatibility.
- `apps/web/src/lib/components/oracle/chat-message.helpers.test.ts`: Add unit tests for `resolveIsLore` (previous user keywords, non-user previous message, length threshold, missing `prevMessage`).
- `apps/web/src/lib/components/oracle/chat-message-controller.svelte.ts` _(currently 342 lines)_:
  - Add optional DI deps `streamRenderIntervalMs = 100` and `now = Date.now`.
  - Add `private renderTimer`, `private lastRenderAt = 0`, `private renderGeneration = 0`, `private isDestroyed = false`.
  - Extend `renderContent(message, options?: { isStreaming?: boolean })` (default `{ isStreaming: false }`, preserving existing call signature):
    - When `isStreaming` is `true` and the leading render has already occurred within `streamRenderIntervalMs`, schedule a single trailing `setTimeout` for the remaining interval (throttle, not debounce, so long streams still update periodically).
    - When `isStreaming` is `false` (or leading chunk / interval elapsed), cancel any pending timer, stamp `lastRenderAt`, increment `renderGeneration`, call `renderMessageHtml(...)` (always running `DOMPurify.sanitize`), and apply `htmlCache` / `lastParsedContent` / error HTML only if `!this.isDestroyed && generation === this.renderGeneration`. Reset `lastRenderAt = 0` when `!isStreaming`.
  - In `copyToClipboard`, cancel any pending `renderTimer` if forcing an immediate re-render for stale cache.
  - In `destroy()`, set `this.isDestroyed = true`, clear `renderTimer`, and increment `renderGeneration` so late async parses cannot mutate destroyed state.
- `apps/web/src/lib/components/oracle/chat-message-controller.test.ts`: Tests for leading + trailing throttle during `isStreaming: true`, immediate flush when `isStreaming` becomes `false`, `DOMPurify.sanitize` invoked on every rendered preview, stale async parse success and stale async error discarded, `copyToClipboard` bypassing pending throttle, and `destroy()` cancelling pending render timer and ignoring late resolution.
- `apps/web/src/lib/components/oracle/ChatMessage.svelte` _(currently 589 lines — minimal surgical edit, zero net bloat)_:
  - Accept optional props `isLore?: boolean` and `isStreaming = false` alongside `message = $bindable()`.
  - Replace `parseOracleResponse(message.content || "")` (line 67) with `isStreaming ? EMPTY_PARSED : parseOracleResponse(message.content || "")` (shared constant `EMPTY_PARSED = {}`).
  - Replace `isLoreMessage(message, oracle.messages)` (line 75) with `let effectiveIsLore = $derived(isLore ?? (message.content?.length ?? 0) >= LORE_THRESHOLD)`. Update line 474 to use `!effectiveIsLore`.
  - Pass `oracle.isLoading || isStreaming` to `shouldShowActions` (line 77) so actions stay hidden while streaming.
  - Track `isStreaming` in the render `$effect` (lines 85–87): `const streaming = isStreaming; void controller.renderContent(message, { isStreaming: streaming });`.
  - Defer `sourceEntitiesFor` + `linkEntityTitlesInHtml` (lines 119–127) while `isStreaming` is `true`, returning `controller.htmlCache` directly until `isStreaming` flips to `false`.
- `apps/web/src/lib/components/oracle/OracleChat.svelte` _(currently 636 lines — minimal 6-line edit)_: Import `resolveIsLore` from `./chat-message.helpers` and pass `isLore` and `isStreaming={oracle.chat?.streamingMessageId === oracle.messages[i].id}` into `<ChatMessage>` (lines 478–480). Optional chaining keeps `OracleChat.prefill.test.ts` mocks passing untouched.
- `apps/web/src/lib/components/oracle/OracleChat.streaming-perf.test.ts` _(new)_: Cross-layer contract + performance test wiring real `ChatHistoryService` -> `OracleChat` -> `ChatMessage` with 200 seeded messages (including `sources`) and 2,000 streamed chunks across 20 controlled animation frames. Asserts exact zero-reallocation, sibling render/parse counts (`0`), coalesced flush count, deferred `DOMParser` (`0` during stream, `1` after), deferred `saveToDB` (`0` during stream, `1` on completion), `DOMPurify.sanitize` called on every rendered preview, and a generous CI-safe wall-clock ceiling (noting Bun/jsdom micro-benchmark vs real browser profiling).

#### Blast-Radius Caller Audit

Callers outside edited files checked via `rg`:

- `packages/oracle-engine/src/executors/revise-executor.ts` (lines 74, 117): calls `updateMessage(..., false)` once after `reviseEntityUpdate` resolves and immediately sets `finalMsgs[idx].content = assistantMsg.content` before `setMessages(finalMsgs)`. Safe because `setMessages` cancels pending stream updates and clears `streamingMessageId`.
- `packages/oracle-engine/src/oracle-executor.test.ts` (lines 660–686): uses a mock `chatHistory` and asserts `updateMessage` was called with `{ content: "partial response" }, false`. Safe unchanged because `ChatExecutor` still calls `updateMessage` directly.
- `apps/web/src/lib/cloud-bridge/p2p/handlers/host-char-chat-handler.test.ts` (line 505): calls `capturedHistory.updateMessage("m1", { content: "Final answer." })` and then `getMessages()`. Safe because `persist` defaults to `true` and `getMessages()` flushes pending updates.
- `apps/web/src/lib/components/oracle/OracleChat.prefill.test.ts` (lines 18–37): mocks `oracle` without `chat`. Safe because `OracleChat.svelte` uses `oracle.chat?.streamingMessageId`.
- `apps/web/src/lib/components/oracle/link-entity-html.test.ts`: unchanged; `linkEntityTitlesInHtml` signature is unmodified.
- `apps/web/src/lib/stores/oracle/tests/gm-secrecy-outputs.test.ts` and `gm-secrecy-playthrough.test.ts`: test Adventure Mode's separate `streamedNarration` path; listed in Section 4 as mandatory regression checks.

### Data Contracts & State Flow

- **State ownership**:
  - `ChatHistoryService.messages`: Svelte 5 `$state<ChatMessage[]>([])` — mutated in place during streaming (no array reallocation). `addMessage` shallow-clones incoming objects so external raw references cannot desync proxy reactivity.
  - `ChatHistoryService.streamingMessageId`: transient Svelte 5 `$state<string | null>(null)` — exposed read-only via `OracleChatManager.streamingMessageId` and forwarded via `context.chatHistory.setStreamingMessageId`.
  - `ChatMessageController.htmlCache`: Svelte 5 `$state("")` — updated at most once per `streamRenderIntervalMs` during streaming and flushed immediately on stream end.
- **Persistence**: Existing single IndexedDB record (`chat_history_<vaultId>` in `appSettings`). **No schema change and no migration required.** `streamingMessageId` is transient and excluded from `saveToDB()`. Streaming calls pass `persist = false` and never write to IndexedDB; `setMessages` / `addMessage` / `removeMessage` / `clearMessages` / `updateMessage(..., true)` cancel any redundant `debounceTimeout` and write once.
- **UI Conventions**: Svelte 5 Runes (`$state`, `$derived`, `$effect`), Tailwind 4 semantic tokens, Iconify utility classes (`icon-[lucide--*]`; no `lucide-svelte`). No new UI elements or icons are added.
- **DI**: `FrameScheduler` injected into `ChatHistoryService` (with rAF/timeout default); `streamRenderIntervalMs` and `now` injected into `ChatMessageController` (with `100` / `Date.now` defaults).

### Key Technical Decisions & Tradeoffs

- **Coalescing inside `ChatHistoryService` rather than only inside `ChatExecutor`**: Centralises rAF coalescing and `streamingMessageId` lifecycle in one place so `ChatExecutor`, `GuestChatExecutor` and any future streaming caller share the exact same behaviour without duplicating timer logic, while keeping `oracle-executor.test.ts`'s `updateMessage` spy contract intact.
- **Shallow-clone on `addMessage` to prevent Svelte 5 proxy desync**: `ChatExecutor.ts:117` mutates the local raw `assistantMsg.content = partial` before calling `updateMessage`. If `this.messages` held that same raw object inside a Svelte 5 `$state` proxy, mutating `raw.content` first would make `proxy.content === nextContent` during flush and silently suppress reactivity. Cloning `{ ...msg }` in `addMessage` eliminates this class of bug permanently.
- **Flush-at-stream-end on existing single IDB record instead of per-message IDB records**: Avoids an IndexedDB schema migration and backup/sync contract changes while keeping write count at `0` during streaming and `1` at completion. Per-message IDB persistence remains a possible future follow-up if large-history completion writes prove measurable.
- **Keep `updateMessage(..., true)` immediate rather than debounced**: Only infrequent user clicks (such as `updateMessageEntity`) pass `persist = true`; flushing immediately avoids a 500ms data-loss window if a user refreshes right after linking an entity, while `addProposal` retains its 500ms `scheduleSave()`.
- **Throttle (100ms leading + trailing) Markdown render during streaming, defer `DOMParser` until completion**: Keeps live formatted and `DOMPurify`-sanitised Markdown previews responsive without O(n²) `marked` + `DOMPurify` work on every frame. `chat-executor.ts` only attaches `message.sources` after stream completion anyway, so deferring `sourceEntitiesFor` + `linkEntityTitlesInHtml` removes dead work during streaming and guards against `DOMParser` running if `sources` are pre-populated.
- **Keep `renderMessageHtml` sanitisation contract unchanged; flag `allowImages: false` gap separately**: Every preview (mid-stream and final) continues to pass through `DOMPurify.sanitize(html, { ALLOWED_URI_REGEXP })` — zero regression in sanitisation. Note that `apps/web/src/lib/components/oracle/chat-message.helpers.ts:124–126` does not currently forbid `img`/`svg`/`iframe`/`style` tags the way `apps/web/src/lib/utils/markdown.ts:17–45` (`sanitizeMarkdownHtml(..., { allowImages: false })`) does; aligning `renderMessageHtml` with `allowImages: false` should be handled in a separate security-focused PR so it updates the `DomPurifyLike` contract and `chat-message-controller.test.ts` cleanly without mixing concerns.
- **GM secrecy isolation**: Adventure Mode's `streamedNarration` path is untouched; all secrecy filtering checks on streamed narration previews remain completely independent of this change.
- **Keep `ChatMessage.svelte` and `OracleChat.svelte` edits minimal**: Both files already exceed Constitution XIV's 500-line review trigger (589 and 636 lines); new logic lives in `stream-coalescer.ts` and `chat-message.helpers.ts`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Chunks coalesce into at most 1 in-place mutation per animation frame, `ChatMessageController` renders sanitised Markdown at most every `100ms`, siblings do not re-render, and stream completion flushes trailing text, flips `streamingMessageId` to `null`, parses metadata once, links entity titles once, and persists once via `setMessages`.
- **Negative / Error Path**:
  - Generation throws mid-stream in `ChatExecutor` or `GuestChatExecutor`: `flushStreamUpdates()` runs before adding the system error message so partial streamed text is persisted alongside the error; `streamingMessageId` is cleared in `finally`.
  - `parserService.parse` rejects on a stale chunk: `generation !== this.renderGeneration` or `this.isDestroyed` suppresses overwriting newer HTML with an error paragraph.
  - `saveToDB()` throws (e.g. quota error): existing silent catch in `saveToDB()` stays intact; in-memory message state remains consistent.
- **Cancellation / Edge Case**:
  - `GuestChatExecutor` returns `aborted: true`: `cancelStreamUpdates(assistantMsg.id)` and `setStreamingMessageId(null)` execute **before** filtering out `assistantMsg.id` so a delayed rAF tick cannot resurrect the removed message.
  - `ChatExecutor` turn aborted via `abortSignal`: `finally` flushes received partial text (matching current behaviour where `ChatExecutor` retains the assistant message) and clears `streamingMessageId`.
  - `switchVault` mid-stream: flushes pending stream update and pending `debounceTimeout` under the **old** vault key before switching.
  - `removeMessage(id)` / `clearMessages()` mid-stream: cancels pending stream update(s) before removal so a stale frame cannot mutate deleted state.
  - `ChatHistoryService.destroy()` mid-stream: cancels pending rAF and `debounceTimeout` without saving (matching `chat-history.test.ts:308–319`).
  - `ChatMessage` unmount mid-stream: `controller.destroy()` clears pending render timer and sets `isDestroyed = true`; `OracleStore` outlives the sidebar, so background streaming settles cleanly.
  - Non-DOM / SSR runtime (`requestAnimationFrame` undefined): `FrameScheduler` falls back to `setTimeout(cb, 16)` / `clearTimeout`.
  - User clicks Copy mid-stream: `copyToClipboard` bypasses any pending render throttle, renders and sanitises immediately, cancels the stale timer, and caches the result.

---

## 3. Tasks & Execution Sequence (When)

### PR Slice 1 — Engine Coalescing, In-Place State & Context Bridge (10 files)

- [ ] **Task 1.1: Tests first** — Create `packages/oracle-engine/src/stream-coalescer.test.ts` and extend `packages/oracle-engine/src/chat-history.test.ts`, `chat-executor.test.ts`, `guest-chat-executor.test.ts` and `apps/web/src/lib/stores/oracle/tests/context-manager.test.ts` covering coalescing, zero array reallocation, shallow-clone isolation, flush on completion/error, cancel on abort, `switchVault` flush, `destroy()` cancel without saving, and `getMessages()` flush.
- [ ] **Task 1.2: Implement coalescer & `ChatHistoryService`** — Add `packages/oracle-engine/src/stream-coalescer.ts` and update `packages/oracle-engine/src/chat-history.svelte.ts` with in-place mutation, `streamingMessageId`, `flushStreamUpdates`, `cancelStreamUpdates`, `setStreamingMessageId` and `scheduleSave` / `clearPendingSave`.
- [ ] **Task 1.3: Wire executors & context bridge** — Update `chat-executor.ts`, `guest-chat-executor.ts` and `apps/web/src/lib/stores/oracle/context-manager.svelte.ts`.
- [ ] **Task 1.4: Local review (PR 1)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 1.5: Verification gate (PR 1)** — Run Section 4 checks including impacted cross-workspace consumer tests (`oracle-executor.test.ts`, `host-char-chat-handler.test.ts`, `gm-secrecy-outputs.test.ts`, `gm-secrecy-playthrough.test.ts`).

### PR Slice 2 — Store Getter, Oracle UI & Perf Contract Test (9 files)

- [ ] **Task 2.1: Tests first** — Extend `chat-manager.test.ts`, `chat-message.helpers.test.ts`, `chat-message-controller.test.ts`, and add `apps/web/src/lib/components/oracle/OracleChat.streaming-perf.test.ts` (2,000 chunks across 20 frames into a 200-message history asserting zero reallocation, sibling render counts, throttled sanitised renders, deferred `DOMParser`, deferred `saveToDB`, and abort/error cleanup).
- [ ] **Task 2.2: Store getter & helpers** — Add `streamingMessageId` getter on `apps/web/src/lib/stores/oracle/chat-manager.svelte.ts`; extract `resolveIsLore` in `apps/web/src/lib/components/oracle/chat-message.helpers.ts` (keeping `isLoreMessage` delegating to it).
- [ ] **Task 2.3: Controller throttling & stale-error guard** — Update `apps/web/src/lib/components/oracle/chat-message-controller.svelte.ts` with leading+trailing streaming throttle, flush on `!isStreaming`, `copyToClipboard` bypass, `renderGeneration` + `isDestroyed` guards, and timer cleanup in `destroy()`.
- [ ] **Task 2.4: UI wiring** — Update `apps/web/src/lib/components/oracle/ChatMessage.svelte` and `apps/web/src/lib/components/oracle/OracleChat.svelte` to pass and consume `isLore` and `isStreaming`, skip `parseOracleResponse` and `linkEntityTitlesInHtml` while streaming, and pass `{ isStreaming }` to `controller.renderContent`.
- [ ] **Task 2.5: Local review (PR 2)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 2.6: Verification gate (PR 2)** — Run Section 4 checks including `OracleChat.prefill.test.ts`, `link-entity-html.test.ts`, `gm-secrecy-outputs.test.ts` and `gm-secrecy-playthrough.test.ts`.

---

## 4. Verification Gate

```bash
bun run test:changed
# Impacted cross-workspace / consumer tests (not guaranteed auto-selected by test:changed):
bun test packages/oracle-engine/src/oracle-executor.test.ts packages/oracle-engine/src/chat-history.test.ts packages/oracle-engine/src/executors/chat-executor.test.ts packages/oracle-engine/src/executors/guest-chat-executor.test.ts
(cd apps/web && bunx vitest run src/lib/cloud-bridge/p2p/handlers/host-char-chat-handler.test.ts src/lib/components/oracle/OracleChat.prefill.test.ts src/lib/components/oracle/link-entity-html.test.ts src/lib/stores/oracle/tests/gm-secrecy-outputs.test.ts src/lib/stores/oracle/tests/gm-secrecy-playthrough.test.ts)
bun run lint:changed
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
