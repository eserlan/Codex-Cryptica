# Perf: Avoid Double Full-Document Markdown Serialisation per Keystroke Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In [MarkdownEditor.svelte](../../apps/web/src/lib/components/MarkdownEditor.svelte), every keystroke in edit mode serialises the entire ProseMirror document to Markdown twice: once in `onUpdate` (line 309) to emit the updated string to the parent, and a second time in the `content`-sync `$effect` (line 347) when the parent echoes that exact string back through the `content` prop. On long notes this doubles per-keystroke main-thread serialisation work for no behavioural benefit (GitHub issue [#6500](https://github.com/eserlan/Codex-Cryptica/issues/6500)).

### Scope & Boundaries

- **In Scope**:
  - Cache the most recently emitted Markdown string (`lastEmittedMarkdown`) so an echoed `content` update from `onUpdate` skips the redundant second `editor.storage.markdown.getMarkdown()` call in `$effect`.
  - Extract a small, zero-dependency pure helper module (`apps/web/src/lib/components/editor/markdown-sync.ts`) to keep `MarkdownEditor.svelte` (currently 651 lines, above Constitution XIV's 500-line review trigger) from growing and to make state-transition testing direct.
  - Add unit tests for the sync helper and a component-level integration test verifying `getMarkdown()` runs once per edit echo while external updates, mode toggles, empty strings, and error paths remain safe.
- **Out of Scope**:
  - Debouncing or idle-scheduling `onUpdate` serialisation (see rationale in Key Technical Decisions below; defer to a separate profiling-backed issue if single-pass serialisation still exceeds frame budget).
  - Changing `setContent` `emitUpdate` defaults in `tiptap-markdown` or modifying parent callers to key `MarkdownEditor` by entity ID.
  - Refactoring unrelated responsibilities in `MarkdownEditor.svelte` (wikilinks, vault image resolution, toolbar, bubble menu, Zen mode) or modifying any persisted schemas/stores.
  - Updating user-facing documentation or changelogs (internal performance fix with no user-facing workflow change).

### Acceptance Criteria

- [ ] When `editable` is `true` and a parent echoes the string emitted by `onUpdate` back into `content`, `editor.storage.markdown.getMarkdown()` is called **once** per edit (in `onUpdate`), not twice.
- [ ] Deleting all content to `""` and receiving `""` back hits the cache and does not trigger a second `getMarkdown()` call.
- [ ] Rapid batched edits (multiple `onUpdate` emissions before Svelte flushes `$effect`) skip `getMarkdown()` when the final echoed `content` matches the latest emitted string.
- [ ] External `content` changes (entity switch, undo/revert, programmatic update, clearing a note to `""` after submit, or parent-modified text that differs from `lastEmittedMarkdown`) still compare against live `getMarkdown()` and call `editor.commands.setContent(content)` when out of sync.
- [ ] Switching `editable` (`true → false → true`) never trusts a stale `lastEmittedMarkdown`; read-only wikilink rendering and returning to raw Markdown edit mode behave identically to before.
- [ ] If `getMarkdown()` or `onUpdate()` throws during an edit, or `setContent()` throws during sync, `lastEmittedMarkdown` is cleared so subsequent external updates cannot hit a stale cache.
- [ ] `MarkdownEditor.svelte` line count does not grow relative to its current 651 lines.
- [ ] No regression in `MarkdownEditor.compact.test.ts`, `MarkdownEditor.wikilink.test.ts`, or the existing Playwright harness specs (`/test/markdown-editor`).

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Single PR budget**: 4 non-mechanical/test files on 1 UI surface (well within the `<= 15–20` file limit; no multi-PR split needed).
- **Affected Packages / Files**:
  - `apps/web/src/lib/components/editor/markdown-sync.ts` (new): Small sibling helper matching the existing `vault-image.ts` convention in the same folder. Holds `MarkdownSyncState`, `MarkdownSyncAction`, `createMarkdownSyncState()`, `emitMarkdownUpdate()`, and `resolveMarkdownSyncAction()`.
  - `apps/web/src/lib/components/editor/markdown-sync.test.ts` (new): Unit tests covering every transition, cache hit/consumption, empty string, mode toggle, and error path.
  - `apps/web/src/lib/components/MarkdownEditor.svelte` (edit, currently 651 lines): Replace lines 307–318 (`onUpdate` + mount sync init) and lines 338–364 (`lastApplied*` + sync `$effect`) with calls to `markdown-sync.ts`. Clear `syncState.lastEmittedMarkdown` in `onDestroy` as defensive cleanup. Net line count should stay `<= 651` lines (Constitution XIV).
  - `apps/web/src/lib/components/MarkdownEditor.sync.test.ts` (new): Component-level integration test mounting the real `MarkdownEditor.svelte` with real Tiptap/ProseMirror and spying on `editor.storage.markdown.getMarkdown()` (wrapping `tiptap-markdown`'s `Markdown` extension `onBeforeCreate` via `vi.mock("tiptap-markdown", async (importOriginal) => ...)` because `tiptap-markdown/src/index.js` exports only `{ Markdown }`, not `MarkdownSerializer`).

- **Blast-Radius Caller Check** (no callers need code changes; props and events of `MarkdownEditor.svelte` are unchanged):
  - Direct caller: `apps/web/src/routes/test/markdown-editor/+page.svelte` (non-echoing harness; `handleUpdate` writes to `output`, never back to `content`).
  - Direct tests:
    - `apps/web/src/lib/components/MarkdownEditor.compact.test.ts`
    - `apps/web/src/lib/components/MarkdownEditor.wikilink.test.ts`
  - Consumers via `apps/web/src/lib/components/LazyMarkdownEditor.svelte` (all echo `onUpdate` straight back to `content`):
    - `apps/web/src/lib/components/zen/ZenContent.svelte` (lines 166–170: `editState.content`)
    - `apps/web/src/lib/components/entity-detail/DetailStatusTab.svelte` (lines 186–201: `editContent`, switches `editable` to `false` when a revision `draft` exists or saving finishes)
    - `apps/web/src/lib/components/entity-detail/EntityGmNotes.svelte` (lines 80–86: `editLore`)
    - `apps/web/src/lib/components/quicknote/JournalComposer.svelte` (lines 83–90: `noteText`, resets `noteText = ""` at line 40 on submit, calls `submitNote()` directly from `onSubmitShortcut` without blur)
    - `apps/web/src/lib/components/quicknote/JournalEntryEditForm.svelte` (lines 46–52: `draftOverride`)
  - Consumer unit tests (all mock `MarkdownEditor.svelte` or `LazyMarkdownEditor.svelte`, so unaffected): `ZenContent.related.test.ts`, `ZenContent.order.test.ts`, `ZenContent.connections.test.ts`, `DetailStatusTab.test.ts`, `EntityGmNotes.test.ts`, `JournalComposer.test.ts`, `JournalEntryRow.test.ts`, `SessionJournalView.test.ts`.
  - E2E tests (run optionally if Playwright is available; not auto-selected by `test:changed`): `apps/web/tests/markdown-editor.spec.ts`, `apps/web/tests/rich-text.spec.ts`.
  - No `packages/*` consumers, no persisted schemas, no GM-only secrecy changes, and no public discovery pages (Constitution XIII N/A).

- **Data Contracts & State Flow**:
  - **Svelte 5 Runes & local state**: `syncState` is a plain non-reactive object (`createMarkdownSyncState()`), matching the existing non-reactive `lastAppliedContent`, `lastAppliedEditable`, and `lastAppliedLookup` variables. The `$effect` at line 342 continues to track `editor`, `content`, `editable`, and `entityLookup`.
  - **Persistence**: Transient in-memory editor component state only. No IndexedDB, OPFS, `localStorage`, or `sessionStorage` changes; no migration required.
  - **State contract (`MarkdownSyncState`)**:
    - `lastAppliedContent: string | undefined`
    - `lastAppliedEditable: boolean | undefined`
    - `lastAppliedLookup: Map<string, string> | undefined`
    - `lastEmittedMarkdown: string | undefined` — invariant: holds the Markdown string emitted by the most recent `onUpdate` that has not yet been consumed by a matching `$effect` echo or invalidated by `setContent`, a mode change, or an error.
  - **Exact transitions**:
    1. `onMount`: after `new Editor(...)` and optional `applyReadOnlyWikilinks(...)`, set `lastAppliedContent = content`, `lastAppliedEditable = editable`, `lastAppliedLookup = entityLookup` (`lastEmittedMarkdown` remains `undefined`).
    2. `emitMarkdownUpdate(state, getMarkdown, onUpdate)`:
       - First set `state.lastEmittedMarkdown = undefined` so an exception in `getMarkdown()` never leaves a previous emission cached.
       - Call `const markdown = getMarkdown()`.
       - Set `state.lastEmittedMarkdown = markdown`. (Setting before invoking `onUpdate` also stays accurate if a caller uses Svelte `flushSync` inside `onUpdate`.)
       - Invoke `onUpdate?.(markdown)` inside `try { ... } catch (err) { state.lastEmittedMarkdown = undefined; throw err; }`.
    3. `resolveMarkdownSyncAction(state, { content, editable, entityLookup }, getMarkdown)`:
       - If `editable === true`:
         - `modeChanged = state.lastAppliedEditable !== true`
         - `contentChanged = content !== state.lastAppliedContent`
         - If `!modeChanged && !contentChanged`, return `"none"`.
         - Fast path: if `!modeChanged && state.lastEmittedMarkdown !== undefined && content === state.lastEmittedMarkdown`, consume the token (`state.lastEmittedMarkdown = undefined`) and return `"none"` **without** calling `getMarkdown()`.
         - Otherwise clear `state.lastEmittedMarkdown = undefined` and call `getMarkdown()`. Return `current !== content ? "apply-editable" : "none"`.
       - If `editable === false`:
         - If `content !== state.lastAppliedContent || editable !== state.lastAppliedEditable || entityLookup !== state.lastAppliedLookup`, clear `state.lastEmittedMarkdown = undefined` and return `"apply-readonly"`.
         - Otherwise return `"none"`.
    4. Executing the action in `$effect`:
       - `"apply-editable"`: call `editor.commands.setContent(content)` and `void resolveLocalImages()`. Because `lastEmittedMarkdown` was cleared _before_ calling `setContent`, if `tiptap-markdown`'s `setContent` (which forwards Tiptap's default `emitUpdate = true` in `node_modules/tiptap-markdown/src/Markdown.js` and `node_modules/@tiptap/core/src/commands/setContent.ts`) synchronously fires `onUpdate` with normalised Markdown, `lastEmittedMarkdown` captures that new string and is **not** clobbered afterwards.
       - `"apply-readonly"`: call `editor.commands.setContent(content)`, `applyReadOnlyWikilinks(editor, entityLookup)`, and `void resolveLocalImages()`.
       - Only after the action completes without throwing, commit `lastAppliedContent = content`, `lastAppliedEditable = editable`, and `lastAppliedLookup = entityLookup`.
    5. `onDestroy`: reset `syncState = createMarkdownSyncState()`.

- **UI Conventions**:
  - No markup, styling, Tailwind token, or icon changes. `MarkdownEditor.svelte` continues to use Svelte 5 Runes.

### Key Technical Decisions & Tradeoffs

- **Zero-risk `lastEmittedMarkdown` cache instead of debouncing/idle-scheduling `getMarkdown()`**:
  - Issue #6500 lists debouncing/idle-scheduling as optional and explicitly notes _"No in-browser profiling was done."_
  - All five app callers read parent state synchronously without guaranteeing a blur event:
    - `EntityDetailPanel.svelte` derives `isDirty` from `editContent`/`editLore` (lines 126–127) and reads them synchronously in `saveChanges()` (lines 312–313), `cancelEditing()`, and `guardedClose()`.
    - `JournalComposer.svelte` reads `noteText.trim()` directly inside `onSubmitShortcut` (Ctrl/Cmd+Enter inside `handleKeyDown`, no blur) and on clicking Add.
    - `JournalEntryEditForm.svelte` reads `draft` synchronously on clicking Save.
    - `ZenContent.svelte` writes directly to `editState.content`.
  - Debouncing `onUpdate` without a cross-caller flush contract (`blur`, `onSubmitShortcut`, `onDestroy`, save buttons, dirty-check guards, entity switches) introduces real data-loss and missed-confirmation risk.
  - Caching `lastEmittedMarkdown` immediately cuts serialisation work in half (2× → 1× per keystroke) with zero timing change, zero data-loss risk, and zero caller changes. Revisit debouncing only in a follow-up issue if in-browser profiling on long notes demonstrates that a single `getMarkdown()` call still exceeds frame budget, accompanied by an explicit flush-on-blur/submit/destroy/save contract.
- **Single-use echo token (consume on cache hit)**:
  - Checking `state.lastEmittedMarkdown !== undefined` handles `""` correctly (never rely on truthiness).
  - Clearing `lastEmittedMarkdown = undefined` on a cache hit prevents the cached value from outliving its matching `$effect` run (for instance, if a plugin or command later changed the document with `emitUpdate: false`).
  - Tradeoff: none for echoed edits, because each subsequent edit invokes `onUpdate` and sets a fresh token; if `entityLookup` changes while `editable` is `true` and `content` is unchanged, `!modeChanged && !contentChanged` already skips `getMarkdown()`.
- **Preserve `setContent` default `emitUpdate` behaviour**:
  - `tiptap-markdown` forwards `options` to Tiptap's `setContent`, where `emitUpdate` defaults to `true`. Clearing `lastEmittedMarkdown` _before_ calling `setContent` lets any synchronous normalisation emission populate `lastEmittedMarkdown` so the follow-up `$effect` also avoids a redundant `getMarkdown()`, without altering whether callers receive normalised output on external updates.
- **Sibling helper (`editor/markdown-sync.ts`) instead of inline logic or a new package**:
  - Follows Constitution XIV (do not widen a 651-line file when a small seam can be extracted) and matches `editor/vault-image.ts`.
  - Avoids creating a new `packages/*` workspace package for ~45 lines of editor-specific glue (Constitution III / YAGNI).
- **DI and `insertEmbed`**:
  - `emitMarkdownUpdate` and `resolveMarkdownSyncAction` take `getMarkdown` and `onUpdate` as arguments (pure/injectable, zero Tiptap import in `markdown-sync.ts`).
  - `insertEmbed(src)` calls `editor?.commands.insertContent(...)`, which fires `onUpdate` in edit mode and refreshes `lastEmittedMarkdown` automatically; in read-only mode `onUpdate` returns early and `lastEmittedMarkdown` is already `undefined`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Paths**:
  - Edit in editable mode echoed back to `content` → 1 `getMarkdown()` call total (in `onUpdate`), 0 in `$effect`.
  - Deleting all text to `""` and echoing `""` → 1 `getMarkdown()` call total.
  - Multiple synchronous keystrokes before `$effect` flushes → 1 `getMarkdown()` per keystroke, 0 in `$effect` when final prop matches latest emission.
  - `setContent` normalising un-formatted external Markdown and emitting synchronously → follow-up `$effect` hits `lastEmittedMarkdown` with 0 extra `getMarkdown()` calls.
- **Negative / Error Paths**:
  - `getMarkdown()` throws inside `onUpdate` → `lastEmittedMarkdown` was cleared before the call, so it remains `undefined` (no stale cache); error propagates as before.
  - `onUpdate(markdown)` callback throws → caught only to reset `lastEmittedMarkdown = undefined`, then rethrown so callers/error boundaries observe the failure and subsequent syncs fall back to live `getMarkdown()`.
  - `getMarkdown()` or `setContent()` throws inside `$effect` → `lastEmittedMarkdown` is already `undefined` and `lastApplied*` is not updated prematurely.
- **Cancellation / Edge Cases**:
  - Parent ignores `onUpdate` (like `routes/test/markdown-editor/+page.svelte`) or transforms the value before echoing → `content !== lastEmittedMarkdown`, so external updates fall back to `getMarkdown()` and reconcile. Note: if a non-echoing parent never changes the `content` prop value at all (e.g. `"A"` stays `"A"` after local edits), Svelte will not re-run `$effect` either before or after this change; that is pre-existing parent contract behaviour and out of scope.
  - Parent resets `content` to `""` after submit (`JournalComposer.svelte:40`) or reverts to previous text after editing → `content !== lastEmittedMarkdown` and `content !== lastAppliedContent`, triggering `getMarkdown()` and `setContent(content)`.
  - Mode transition `editable: true → false → true` (including read-only wikilinks stripped by `applyReadOnlyWikilinks`) → entering read-only clears `lastEmittedMarkdown`; returning to edit mode sees `modeChanged === true`, bypasses the fast path, calls `getMarkdown()`, and restores raw Markdown.
  - `entityLookup` changes while `editable === true` and `content` unchanged → returns `"none"` without calling `getMarkdown()`.
  - `entityLookup` changes while `editable === false` → returns `"apply-readonly"` and re-applies wikilinks with `lastEmittedMarkdown` cleared.
  - Component unmount (`onDestroy`) → resets `syncState` via `createMarkdownSyncState()`.
  - `editable === false` when `onUpdate` fires → returns early before calling `getMarkdown()` or mutating `syncState` (unchanged).

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests first (helper)** — Create `apps/web/src/lib/components/editor/markdown-sync.test.ts` covering: keystroke echo skip, empty-string `""` echo skip, single-use token consumption, batched updates, unchanged `content` with changed `entityLookup`, external `content` change / revert / reset to `""`, non-echoed / parent-transformed value fallback, `true → false → true` mode transitions, `setContent` synchronous re-emission ordering, and error paths (`getMarkdown()` throws in `onUpdate`, `onUpdate()` throws, `getMarkdown()` throws in `$effect`).
- [ ] **Task 2: Pure helper** — Create `apps/web/src/lib/components/editor/markdown-sync.ts` implementing `MarkdownSyncState`, `MarkdownSyncAction`, `createMarkdownSyncState()`, `emitMarkdownUpdate()`, and `resolveMarkdownSyncAction()`.
- [ ] **Task 3: Wire `MarkdownEditor.svelte`** — Replace the inline `onUpdate` body, mount init, `lastApplied*` variables, and sync `$effect` in `apps/web/src/lib/components/MarkdownEditor.svelte` with `markdown-sync.ts` helpers, and reset `syncState` in `onDestroy`. Confirm `wc -l apps/web/src/lib/components/MarkdownEditor.svelte` is `<= 651`.
- [ ] **Task 4: Component integration test** — Create `apps/web/src/lib/components/MarkdownEditor.sync.test.ts` mounting the real `MarkdownEditor.svelte` with a `tiptap-markdown` wrapper spy on `getMarkdown()`:
  - Echoed edit calls `getMarkdown()` exactly **1** time (0 extra on `rerender({ content: emitted })`).
  - External `content` change (revert / entity switch / `""` reset) updates the rendered ProseMirror DOM.
  - Throwing `onUpdate` clears the cache so a subsequent external update still syncs cleanly.
  - `editable: true → false → true` with `[[The Salt Road]]` restores raw wikilink syntax in edit mode.
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run the impacted-only commands in Section 4 (and optionally the Playwright harness specs if a browser is available in the execution environment; explicitly note what was/was not run).

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # run in apps/web
bun run fallow:audit
# Optional E2E check for the /test/markdown-editor harness (not auto-selected by test:changed):
# bunx playwright test tests/markdown-editor.spec.ts tests/rich-text.spec.ts # run in apps/web
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
