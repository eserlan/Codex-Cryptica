# fix(mcp): Return revision metadata for truncated `get_entity` responses (#6799) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Observed 2026-12-31 on staging with imported one-shot entity `the-upstream-bell`: calling `get_entity` returned `truncated: true` with no `revision` field. Because `update_entity` (and the `fill-in.js` revision lookup behind `update_entity_labels`, `update_entity_aliases`, and `move_entity`) requires a valid `revision`, even title-only renames, label updates, alias updates, and moves became impossible on long entries.

The root cause is four connected issues across `packages/chat-bridge-engine`:

1. **`isEditable()` rejects truncated and omitted-metadata replies** ([edits.ts](../../packages/chat-bridge-engine/src/edits.ts#L212-L227)): it returns `false` whenever `note.truncated` is `true`, `labelsOmitted > 0`, `aliasesOmitted > 0`, or `JSON.stringify(answer).length > 63_000`. That last check also creates an 800-char dead zone against `describe()`'s `MAX_REPLY_CHARS - 200` (`63_800`) budget, where even an _untruncated_ note silently loses its `revision`.
2. **`addRevision()` hashes the serialised reply instead of the full `SharedNote`** ([edits.ts](../../packages/chat-bridge-engine/src/edits.ts#L270-L296)): simply deleting `!note.truncated` from `isEditable()` would hash truncated `text`, truncated `gmOnlyLore`, `title.slice(0, 240)`, capped `labels` (64), and capped `aliases` (16). Every write path verifies `revisionOf()` against the **full** stored note, so any write using a reply-derived hash would fail with `conflict`.
3. **`describe()` reserves a magic `- 200` margin rather than explicitly budgeting `revision`** ([answer.ts](../../packages/chat-bridge-engine/src/answer.ts#L869-L919)): `buildAnswer(limit)` does not include the `revision` field when measuring against `MAX_REPLY_CHARS` (`64_000`), and relies on `addRevision()` running afterwards in `connection.ts` and `background.ts` without access to the full `SharedNote`.
4. **Missing per-field truncation guard on body overwrites**: once truncated `get_entity` replies carry a valid `revision`, an LLM reading truncated `text` or `gmOnlyLore` could otherwise pass that truncated snippet back to `update_entity(field: "content" | "gmOnlyLore")` and silently destroy the unseen tail of the entry.

### Scope & Boundaries

- **In Scope**:
  - Always compute and attach a valid `revision` (v1 SHA-256 hex or v2 `v2:<vaultTag16>:<sha256>`) from the **full** `SharedNote` on `get_entity` replies regardless of content length, `gmOnlyLore` length, truncation, `labelsOmitted`, or `aliasesOmitted` (whenever the caller asks for revision metadata; preserving the existing `connection.ts` writer check — see Design Decisions).
  - Reserve exact worst-case `revision` field budget inside `describe()` before truncating `content`/`lore`, and eliminate the `63_000` vs `63_800` dead zone.
  - Keep `addRevision(text, vaultId?)` failing closed when called _without_ a full `SharedNote` on a truncated/omitted reply so no caller can accidentally hash truncated text.
  - Guard `update_entity(field: "content" | "gmOnlyLore")` against overwriting a field that was truncated by `get_entity` (`NoteEdits.save()` and `changes.ts:planEdit()`), while allowing `field: "title"` (and `update_entity_labels`, `update_entity_aliases`, `move_entity`).
  - Keep `fill-in.js` compatibility with both new (truncated + `revision`) and legacy (truncated without `revision`) responses; verify full `content` and `gmOnlyLore` preservation across active tab, inactive vault, and background SW write paths.
  - Add unit tests and a real cross-layer contract test using a long imported one-shot fixture modelled on `the-upstream-bell`.
- **Out of Scope**:
  - Raising `MAX_REPLY_CHARS` (`64_000`), `MAX_CONTENT_CHARS` (`32_000`), or `MAX_MESSAGE_CHARS` (`65_536`).
  - Chunked/paginated reading or partial-body patching for >32k `content` or `gmOnlyLore`.
  - Changing `overflowAnswer()` to emit a `revision` when fixed metadata _itself_ (e.g. a pathological 64k `parentId`) exceeds `MAX_REPLY_CHARS` (`answer.test.ts:244-245` explicitly requires `overflowAnswer` to remain non-editable).
  - Any UI component changes or database/OPFS/IndexedDB schema migrations.
  - Changing read-only connection behaviour in `connection.ts` (see Key Technical Decisions).

### Acceptance Criteria

- [ ] `get_entity` returns a valid `revision` (matching `revisionOf(fullNote)` in v1 or `revisionOfScoped(vaultId, fullNote)` in v2) and intact fixed metadata (`id`, `title`, `type`, `parentId`, `labels`/`labelsOmitted`, `aliases`/`aliasesOmitted`, `hasImage`, `imageCount`, `hiddenImageCount?`, `hiddenFromPlayers?`) for any note whose fixed metadata + connections fit within the reply budget, even when `content` or `gmOnlyLore` exceeds `32_000` chars or is shortened due to JSON escaping or connections.
- [ ] `describe()` explicitly reserves worst-case `revision` field bytes before slicing `content`/`lore`, and the final double-JSON-escaped reply including `revision` is always `<= MAX_REPLY_CHARS` (`64_000`) with zero `63_000`/`63_800` dead zone.
- [ ] Title-only `update_entity` (with and without `preserveOldTitleAsAlias`), `update_entity_labels`, `update_entity_aliases`, and `move_entity` succeed on a long truncated entity and preserve the **entire** `content` and **entire** `gmOnlyLore` verbatim across active tab (`chat-bridge-write.ts`), inactive scoped vault (`chat-bridge-vault-access.ts`), and background queue (`changes.ts` + `chat-answers.ts`).
- [ ] Stale revisions (or a revision computed from truncated text) are rejected with `conflict` across all write paths.
- [ ] Attempting `update_entity` with `field: "content"` or `field: "gmOnlyLore"` when that specific field would be truncated in `get_entity` is refused with `status: "invalid"` and `errorCode: "field_truncated"` without mutating the note or leaking `gmOnlyLore` text.
- [ ] Calling `addRevision(text)` _without_ a `fullNote` on a reply containing `truncated: true`, `labelsOmitted > 0`, or `aliasesOmitted > 0` continues to omit `revision` (fail closed).
- [ ] A cross-layer contract test covers a long imported one-shot (`> 40_000` chars of `content` plus `> 10_000` chars of `gmOnlyLore`, including quotes/newlines/unicode that expand JSON escaping) end-to-end: `get_entity` -> `revision` -> `update_entity(field: "title")` -> full `content` and full `gmOnlyLore` verified intact -> stale revision rejected -> `field: "content"` / `"gmOnlyLore"` overwrite refused.

---

## 2. Technical Plan (How & Where)

### Exact Response Budget Reservation Math

- Relay ceiling (`apps/workers/mcp-relay/relay-protocol.js:12`): `MAX_MESSAGE_CHARS = 65_536`.
- Engine ceiling (`packages/chat-bridge-engine/src/types.ts:25`): `MAX_REPLY_CHARS = 64_000`.
- Worst-case `revision` field (v2 scoped token `v2:<16 hex>:<64 hex>`):
  - Single-serialised: `,"revision":"v2:<16>:<64>"` = **98 chars** (v1 is 78 chars).
  - Double-JSON-escaped (as carried inside the WebSocket relay frame): 4 escaped quotes = **102 chars** (v1 is 82 chars).
- Explicit reservation in `describe()`:
  - Keep `const REPLY_OVERHEAD_CHARS = 200;` (`budget = MAX_REPLY_CHARS - REPLY_OVERHEAD_CHARS = 63_800`) **or** measure `buildAnswer(limit)` directly with a worst-case 85-char `v2:` revision placeholder (`"v2:" + "0".repeat(16) + ":" + "0".repeat(64)`) so metadata + connections + `truncated: true` + `revision` are **all** accounted for inside the exact `JSON.stringify(answer).length <= MAX_REPLY_CHARS - 98` (using `MAX_REPLY_CHARS - 100` for headroom or `MAX_REPLY_CHARS - 200` to preserve existing test invariants in `answer.test.ts:551,1002`).
  - **Recommended**: Keep `budget = MAX_REPLY_CHARS - 200` (`63_800`) AND reserve `RESERVED_REVISION_FIELD_CHARS = 104` explicitly (via constant + test assertion) inside `buildAnswer` / `describe()`, verifying `JSON.stringify(withRealRevision).length <= MAX_REPLY_CHARS` (`63_800 + 102 = 63_902 <= 64_000`). That preserves every existing `MAX_REPLY_CHARS - 200` contract test while eliminating the `63_000` dead zone in `edits.ts`.
  - When `limit === 0` and `Math.max(content.length, lore.length) > 0`, `buildAnswer(0)` already includes `truncated: true`, so the fast-fail metadata check accurately reserves space for both `truncated: true` and `revision` before falling back to `overflowAnswer()`.

### Architecture & Touchpoints

- **New small pure helper (keeps god files bounded — Constitution XIV)**:
  - `packages/chat-bridge-engine/src/entity-revision.ts` (~70 lines):
    - Exports `MAX_CONTENT_CHARS = 32_000`, `RESERVED_REVISION_FIELD_CHARS = 104`, `computeEntityTruncationLimit(note, connections, vaultId?)` (reused by both `describe()` and body-overwrite guards), and `isNoteFieldTruncated(note, field, connections?, vaultId?)`.
    - Exports `computeNoteRevision(note, vaultId?)` wrapping `revisionOf` / `revisionOfScoped`.
- **Engine files (surgical changes only; all existing files >500 lines)**:
  - `packages/chat-bridge-engine/src/answer.ts` (1,091 lines):
    - `describe()` uses `computeEntityTruncationLimit` / `RESERVED_REVISION_FIELD_CHARS` and optionally attaches `revision` directly from the loaded full `SharedNote` when `options?.includeRevision` is true.
    - `answerCommand(command, grant, source, now, isLive, options?)` accepts optional `{ includeRevision?: boolean }` and threads it into `dispatchStandardRead` -> `describe()` — **zero extra `source.readNote()` call and zero TOCTOU race**.
    - Keep `overflowAnswer()` non-editable (no `revision` attached).
  - `packages/chat-bridge-engine/src/edits.ts` (624 lines):
    - `addRevision(text, vaultId?, fullNote?)`:
      - When `fullNote` is provided: hash `fullNote` directly (never truncated reply fields), allow `truncated: true` / `labelsOmitted` / `aliasesOmitted`, and enforce only the real wire ceiling `JSON.stringify(withRevision).length <= MAX_REPLY_CHARS` (fixing the `63_000` dead zone).
      - When `fullNote` is omitted: preserve existing fail-closed `isEditable` behaviour (`!note.truncated`, `!labelsOmitted`, `!aliasesOmitted`, `<= 63_000`) so direct callers cannot hash truncated text.
    - `NoteEdits.save()`: before committing `field: "content"` or `field: "gmOnlyLore"`, check `isNoteFieldTruncated(note, edit.field, connections)` (passing `source.connectionsOf?.(edit.id)` if `NoteSource` provides it, else conservative `note[field].length > MAX_CONTENT_CHARS`). Return `{ outcome: "invalid", errorCode: "field_truncated" }` if truncated. Allow `field: "title"` unconditionally.
  - `packages/chat-bridge-engine/src/connection.ts` (1,397 lines):
    - Replace post-hoc `addRevision(text, vaultId)` calls in `replyTo()`, `replyToActiveScopedVault()`, and `replyToInactiveScopedVault()` with passing `{ includeRevision: hasWriter }` directly to `answerCommand()` (keeping the existing writer check unchanged).
    - Pass `connectionsOf` from `this.deps.source` (or `scoped.source`) into `NoteEdits` so connection-induced truncation is caught accurately.
  - `packages/chat-bridge-engine/src/background.ts` (698 lines):
    - Replace `.then((found) => addRevision(found, ...))` with `answerCommand(command, effectiveGrant, source, this.now, isLive, { includeRevision: true })` (fixing truncated reads in Service Worker background mode with zero extra read).
  - `packages/chat-bridge-engine/src/changes.ts` (923 lines):
    - In `planEdit()`, when `edit.field === "content"` or `edit.field === "gmOnlyLore"`, check `isNoteFieldTruncated(note, edit.field, connectionsOf(edit.id, ...))` and return `invalid("This field is too long to replace completely from chat because get_entity truncates it. You can still update the title, labels, aliases, or parent.", "field_truncated")` (keeping `errorCode` / message free of `gmOnlyLore` text).
- **Relay files (minimal doc/test touch only; no runtime bug found in relay)**:
  - `apps/workers/mcp-relay/mcp.js` (1,260 lines): **No code change required** (passes `get_entity` JSON through verbatim). Optional 1-sentence doc tweak on `getEntityTool.description` noting `revision` is included even when `truncated: true`.
  - `apps/workers/mcp-relay/update.js` (304 lines): Optional 1-sentence doc tweak on `updateTool.description` clarifying that on truncated entries `revision` enables `title` renames (plus labels/aliases/move), while replacing a truncated `content` or `gmOnlyLore` field is refused.
  - `apps/workers/mcp-relay/fill-in.js` (31 lines): **No code change required** — already extracts `JSON.parse(answer)?.revision`, so `update_entity_labels`, `update_entity_aliases`, and `move_entity` automatically work on truncated entries once `get_entity` emits `revision`.
- **Web write paths (verified safe — no production change required)**:
  - `apps/web/src/lib/stores/chat-bridge-write.ts` (358 lines): `prepareWrite()` loads full content (`notes.loadEntityContent(id)`), checks `isContentVerified(id)` and `matchesBefore(live, before)`. `patchOf({ field: "title", body }, prep.live)` returns `{ title: body, content: live.content ?? "" }` and `entity-write-mutations.ts:138-142` preserves `existing.lore` verbatim. `vaultLabelWriter`, `vaultAliasWriter`, and `vaultMover` preserve full `content` and `lore`.
  - `apps/web/src/lib/services/chat-bridge-vault-access.ts` (1,947 lines): `createInactiveVaultCommitNote`, `CommitLabels`, `CommitAliases`, and `CommitMove` all read full `live` from OPFS, verify `verifyLiveRevision` against full `live`, and spread `{ ...live, ... }`, preserving full `content` and `lore`.
  - `apps/web/src/lib/service-worker/chat-answers.ts` (700 lines): delegates to `answerInBackground` from `chat-bridge-engine`, which picks up the fix automatically.
- **Blast-radius callers & tests to verify**:
  - `packages/chat-bridge-engine/src/index.ts` (re-export `MAX_CONTENT_CHARS` only if needed externally; otherwise keep internal to package).
  - `packages/chat-bridge-engine/tests/edits.test.ts` (existing fail-closed tests for `addRevision` without `fullNote` stay green; add `fullNote` + `field_truncated` tests).
  - `packages/chat-bridge-engine/tests/answer.test.ts` (verify `overflowAnswer` remains non-editable; add long one-shot + dead-zone tests).
  - `packages/chat-bridge-engine/tests/connection.test.ts` & `packages/chat-bridge-engine/tests/background.test.ts` (verify truncated `get_entity` returns full-note `revision`, title edit succeeds, body overwrite refused).
  - `apps/workers/mcp-relay/worker.test.js` (line 2542 legacy no-revision stub stays green; add sibling case verifying `fill-in.js` forwards `revision` from a truncated `get_entity` reply).
  - `apps/web/src/lib/stores/chat-bridge-write.test.ts` (add long-note title-only update preserving full `content` + full `gmOnlyLore`).
  - `apps/web/src/lib/stores/chat-bridge-truncated-revision.contract.test.ts` (new real cross-layer contract test covering `answerCommand` -> `NoteEdits` -> `vaultWriter` + `changes.ts` + stale revision + `field_truncated` + GM-secrecy assertions).
- **Data Contracts & State Flow**:
  - No schema changes, no IndexedDB/OPFS migrations, no `localStorage` changes.
  - Revision format unchanged: v1 `<64 hex>`, v2 `v2:<16 hex>:<64 hex>`.
  - `NoteEdits` receipt/idempotency rules unchanged.
  - GM-only secrecy: `gmOnlyLore` stays in its dedicated field, never copied into `text`, `title`, or error messages; `hiddenFromPlayers` preserved on truncated and overflow replies.
- **UI Conventions**: N/A (no UI changes).

### Key Technical Decisions & Tradeoffs

1. **Compute `revision` inside `answerCommand` from the already-loaded `SharedNote` (vs a second `readNote()` in `connection.ts`)**: Eliminates TOCTOU race (revision always matches the exact snapshot read) and avoids double OPFS/IndexedDB reads on large one-shots.
2. **Keep `addRevision(text, vaultId?)` fail-closed when `fullNote` is omitted**: Guarantees no legacy or accidental caller can hash a truncated payload, while keeping `edits.test.ts:92-96` truthful.
3. **Per-field truncation safety guard (`field_truncated`) on `content`/`gmOnlyLore` writes**: Prevents an LLM from accidentally wiping the unseen tail of a truncated one-shot or GM secret section, while keeping `title`, `labels`, `aliases`, and `move` fully usable. (Alternative rejected: allowing arbitrary `content` overwrite on truncated notes risks silent data loss.)
4. **Preserve `connection.ts`'s existing writer gate (`hasWriter`) for attaching `revision`**: Keeps the PR minimal and matches existing behaviour; `background.ts` continues attaching `revision` unconditionally on `get_entity`. _(Open choice: if product wants `revision` on read-only foreground connections too for parity with `background.ts`, flip `includeRevision: true` in `connection.ts`.)_
5. **Keep `overflowAnswer()` non-editable**: Preserves `answer.test.ts:244-245`; normal long-body one-shots never hit `overflowAnswer()` because connections are capped at `MAX_CONNECTIONS_CHARS = 20_000` and `content`/`lore` slice down to `0` before overflow.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - `get_entity("the-upstream-bell")` on a 48k-char `content` + 15k-char `gmOnlyLore` imported one-shot returns `truncated: true`, intact metadata, capped `text`/`gmOnlyLore`, and a valid `revision` hashed from the **full** note.
  - `update_entity` with `field: "title"` (and `preserveOldTitleAsAlias: true`) succeeds, writes `"saved"` (or `"stored"` in SW), and leaves full 48k `content` and full 15k `gmOnlyLore` byte-for-byte unchanged.
  - `update_entity_labels`, `update_entity_aliases`, and `move_entity` succeed via `fill-in.js` forwarding the truncated entry's `revision`.
  - Un-truncated note sized between `63,001` and `63,800` double-escaped chars still returns `revision` and accepts edits (dead zone eliminated).
- **Negative / Error Paths**:
  - Stale `revision` (or a fabricated revision hashed over the truncated snippet) returns `conflict` without mutating the entity.
  - `update_entity` with `field: "content"` or `field: "gmOnlyLore"` on a field truncated in `get_entity` (whether >32k chars or reduced by escaping/connections) returns `invalid` + `errorCode: "field_truncated"` without mutating the note and without echoing `gmOnlyLore`.
  - Direct `addRevision(JSON.stringify({ ...note, truncated: true }))` without `fullNote` returns the reply without `revision`.
  - Legacy older-app reply `{ id: "long", truncated: true }` with no `revision` still causes `fill-in.js` to return `NOT_CHANGEABLE`.
  - Pathological fixed metadata exceeding `MAX_REPLY_CHARS` (e.g. 64k `parentId`) still returns `overflowAnswer` without `revision`.
- **Cancellation / Edge Cases**:
  - Vault switched or grant revoked mid-read returns `null` / `PAUSED` without emitting `revision`.
  - Escaping-heavy content (quotes, backslashes, newlines, CJK/emoji) < 32k chars that triggers halving still gets the **full-note** `revision` and flags `field_truncated` accurately for the affected field(s).
  - Entry with `labelsOmitted > 0` or `aliasesOmitted > 0` still gets a valid full-note `revision`, enabling title/label/alias/move operations safely.

---

## 3. Tasks & Execution Sequence (When)

**Single small PR Slice** (`~9–11` files, `~350–450` added lines — well under the `15–20` file / `~1,200` line budget):

- [ ] **Task 1: Tests first (red)** — Add failing tests covering:
  - `packages/chat-bridge-engine/tests/answer.test.ts`: long one-shot (`> 40_000` `content`, `> 10_000` `gmOnlyLore`, heavy JSON escaping) returns `truncated: true`, full-note `revision`, and fits `<= MAX_REPLY_CHARS`; `63_001–63_800` dead-zone note returns `revision`.
  - `packages/chat-bridge-engine/tests/edits.test.ts`: `addRevision(text, vaultId, fullNote)` attaches full-note revision on truncated/omitted replies; `addRevision(text)` without `fullNote` still omits `revision`; `NoteEdits` allows `field: "title"` on truncated note and refuses `field: "content"` / `"gmOnlyLore"` with `field_truncated`.
  - `apps/web/src/lib/stores/chat-bridge-truncated-revision.contract.test.ts`: cross-layer test with long imported one-shot `the-upstream-bell` verifying `get_entity` -> title rename -> full `content` & `gmOnlyLore` preserved in `vaultWriter` and `changes.ts` queue -> stale revision rejected -> body overwrite refused -> zero GM lore leak.
- [ ] **Task 2: Pure helper & engine fix** — Add `packages/chat-bridge-engine/src/entity-revision.ts`; update `answer.ts`, `edits.ts`, `connection.ts`, `background.ts`, and `changes.ts` cleanly.
- [ ] **Task 3: Relay verification & doc polish** — Add `fill-in.js` truncated-with-revision test case in `apps/workers/mcp-relay/worker.test.js` (keeping the legacy no-revision case); optionally clarify tool description text in `apps/workers/mcp-relay/mcp.js` and `update.js`.
- [ ] **Task 4: Write-path regression test** — Add a long-note title-only update test in `apps/web/src/lib/stores/chat-bridge-write.test.ts` verifying full `content` and full `gmOnlyLore` are preserved verbatim.
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run the impacted-only checks in Section 4.

---

## 4. Verification Gate

```bash
# Pre-PR size check (target: ~9-11 files, ~350-450 added lines, single logical slice):
git diff --shortstat origin/staging...HEAD

# Impacted tests (changed files + cross-workspace consumers listed in Section 2):
bun run test:changed
bunx vitest run \
  packages/chat-bridge-engine/tests/answer.test.ts \
  packages/chat-bridge-engine/tests/edits.test.ts \
  packages/chat-bridge-engine/tests/connection.test.ts \
  packages/chat-bridge-engine/tests/background.test.ts \
  apps/web/src/lib/stores/chat-bridge-write.test.ts \
  apps/web/src/lib/stores/chat-bridge-truncated-revision.contract.test.ts
bunx vitest run apps/workers/mcp-relay/worker.test.js

# Lint & scoped type-checks:
bun run lint:changed
(cd packages/chat-bridge-engine && bun run lint:types)
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error)

# Static analysis & review stamp:
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
