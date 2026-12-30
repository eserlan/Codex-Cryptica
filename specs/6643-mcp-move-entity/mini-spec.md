# MCP: Move Existing Entities Between Parents Mini-Spec

**Issue**: [#6643](https://github.com/eserlan/Codex-Cryptica/issues/6643)
**Status**: Ready for implementation

---

## 1. Specification (What & Why)

### Problem Statement

In a real publishing-vault workflow (29 Dec 2026), _Winebridge District_ was created inside _Ashford_, and two locations (_The Crooked Copper_ and _Malkin's Stables_) needed to move from _Ashford_ into _Winebridge_ while retaining their descendants, artwork, labels, lore, visibility, and connections. Current MCP tools only accept `parentId` at creation time (`create_entity`), `update_entity` only edits `content`, `gmOnlyLore`, and `title`, and `create_relationship` explicitly refuses reparenting. Adding a second `located_in` edge is not a substitute for moving containment.

This work adds an explicit read-write `move_entity` tool (`{ id, newParentId, revision, requestId }`) and exposes canonical `parentId: string | null` on `get_entity`. Both reuse Codex Cryptica's native `entity.parent` containment model, whole-entity SHA-256 revisions, `requestId` idempotency, read-write scope gating, local-first OPFS/IndexedDB persistence, and both foreground and background service-worker relay paths.

### Scope & Boundaries

- **In Scope**:
  - Expose `"./src/sanitize-id"` in `packages/schema/package.json` so `apps/workers/mcp-relay` reuses `sanitizeId` without duplicating ID normalisation rules.
  - Expose canonical `parentId: string | null` on `SharedNote` (`toSharedNote`) and in `get_entity` (`describe()` in `packages/chat-bridge-engine/src/answer.ts`), keeping containment unambiguous even for root entries (`null`), missing/virtual parents, and entries that also carry independent `located_in` edges.
  - Include canonical `parentId` (`normalizeParentId`) in `Snapshot`, `revisionOf`, `addRevision`, `NoteEdits`, `NoteLabelEdits`, `changes.ts` `readBefore`, and `vaultWriter` conflict checks so concurrent moves invalidate prior revisions.
  - Add read-write tool `move_entity` (`{ id, newParentId, revision, requestId }`) across `packages/chat-bridge-engine` (new `src/move-edits.ts`), `apps/web` (`vaultMover`, `ChatBridgeChanges`, `chat-bridge.svelte.ts`, `chat-answers.ts`, `ChatBridgeChanges.svelte`), and `apps/workers/mcp-relay` (new `move.js`, wired into `mcp.js`).
  - Enforce same-vault scope, RW consent (`canWrite` + `vault:write`), non-guest/initialised vault state, live target existence, `sanitizeId(newParentId) === newParentId`, live cycle/self-parent checks (foreground, background `withChanges`, and reconciliation `saveMove`/`useTheirs`), and explicit rejection of root moves (`newParentId: null`) for subdirectory-backed files (`_path.length > 1` or `filePath` containing `/`).
  - Replace `entity.parent` in place through `notes.updateEntity(id, { parent, content })` (triggering immediate OPFS save), never copying or recreating the entity; preserve descendants, artwork, labels, aliases, text, GM-only lore, visibility, status, and all non-containment connections including independent `located_in` edges.
  - Update `apps/workers/mcp-relay` tool discovery (`16` RW / `7` RO tools), `smoke.mjs`, affected relay tests, and `apps/workers/mcp-relay/README.md`.
  - Keep rollout ordered: web/service-worker slices land before `mcp-relay` advertises `move_entity`.

- **Out of Scope**:
  - Bulk reparenting or moving multiple entities in one call.
  - Relocating OPFS files out of nested vault subdirectories or changing `parseMarkdown`'s folder-to-parent fallback in `apps/web/src/lib/stores/vault/adapters.svelte.ts` (follow-up if imported folder-nested entries need root moves; see Key Technical Decisions).
  - Hardening native explorer drag-and-drop (`EntityListItem.svelte`) or `detectCycle` in `apps/web/src/lib/stores/vault/entities.ts` for mixed-case IDs (parked follow-up; `move_entity` uses its own `sanitizeId`-safe `wouldCreateCycle` in `move-edits.ts`).
  - Adding entity-type, draft, or visibility restrictions beyond native UI rules (`ParentPickerModal.svelte` / `parent-picker-candidates.ts` allow any real vault entity as a parent).
  - Changing `create_entity`, `create_relationship`, `update_entity`, or `update_entity_labels` argument schemas or allowing `update_entity` to edit `parent`.
  - Changing `apps/workers/mcp-relay/relay.js` (existing `READS` / `FOREGROUND_WRITES` sets already enforce `move_entity` as a probe-gated write) or `apps/workers/mcp-relay/fixture.txt`.
  - New IndexedDB object stores/versions, OPFS layout changes, or public discovery pages (Constitution XIII does not apply).

### Acceptance Criteria

- [ ] `get_entity` returns explicit `parentId: string | null`:
  - Returns `null` for root entries and canonical `sanitizeId(entry.parent)` for child entries, including when the parent ID is dangling/virtual (no matching record) or when the entry also holds an independent `located_in` connection.
  - Preserves existing secrecy semantics: `connections` marks secret parents with `hiddenFromPlayers: true`, and `parentId` never exposes a parent's title, text, or GM-only lore.
- [ ] `Snapshot` and `revisionOf` include canonical `parentId`:
  - Changing an entry's `parent` (while keeping `title`, `content`, `lore`, and `labels` unchanged) invalidates prior revisions and causes subsequent `update_entity`, `update_entity_labels`, and `move_entity` calls using that revision to return `conflict`.
  - Mixed-case legacy `parent` values normalise identically via `sanitizeId` (`"Ashford"` == `"ashford"`), preventing false conflicts; `undefined`, `null`, and `""` all normalise to `null`.
- [ ] `move_entity` is exposed in `tools/list` **only** for RW grants (`vault:read` + `vault:write` with `canWrite: true`, `16` tools total) and omitted/rejected for RO and legacy grants (`7` RO tools / `3` legacy tools; `-32602` `"Unknown tool"` in `mcp.js`, `403` in `relay.js`).
- [ ] `move_entity` input validation (`encodeMove` in `mcp-relay` and `parseMoveEdit` in `chat-bridge-engine`):
  - Requires exactly `{ id, newParentId, revision, requestId }` (`additionalProperties: false`).
  - `id`, `revision`, and `requestId` must be trimmed non-empty strings (`1..300`) without control characters (`[\r\n\0]`).
  - `newParentId` must be either `null` or a trimmed non-empty string (`1..300`, no control characters) satisfying `sanitizeId(newParentId) === newParentId`.
  - Self-parenting (`sanitizeId(newParentId) === sanitizeId(id)`) is rejected (`-32602` in `mcp.js`, `status: "invalid"` in engine).
- [ ] Native-reusing single-entity move semantics (synthetic Ashford → Winebridge scenario):
  - Moving _The Crooked Copper_ and _Malkin's Stables_ from _Ashford_ into _Winebridge_ replaces `entity.parent` atomically via `updateEntity(id, { parent, content })` (immediate OPFS save), removes old containment from `parentToChildren.ashford` / `connections`, adds new containment in `parentToChildren.winebridge` / `connections`, and preserves _The Crooked Copper_'s nested tavern child unchanged.
  - Entity IDs, `content`, `gmOnlyLore`, `labels`, `aliases`, `image`/`thumbnail`/`images`, `visibility`, `status`, and unrelated edges (including an independent `located_in` edge) remain intact; native tree (`buildEntityTree`), graph index (`EntityIndexMaintainer.graphStructureVersion`), and reload reflect the move.
  - Root move (`newParentId: null`) clears `parent` to `undefined` for root-file entries (`_path.length <= 1` / `filePath` without `/`), and rejects subdirectory-backed entries with `status: "invalid"` because reload would otherwise re-derive `parent` from `_path`.
  - No-op moves (`oldParentId === newParentId` after passing availability, editing, content-load, revision, target-existence, and cycle checks) succeed without writing to disk (`updateEntity` not called) in foreground.
  - Foreground reply: `{ status: "saved", id, oldParentId, newParentId }`. Background reply: `{ status: "stored", id, oldParentId, newParentId, message }` (reflected immediately on subsequent `get_entity` reads via `withChanges`, reconciled on app open).
- [ ] Concurrency, idempotency, and failure safety:
  - Rejects cycles (direct, multi-hop, pre-existing loops without infinite traversal), self-parenting, missing entity, missing target parent, non-normalised target parent ID, subdirectory root move, wrong/switched vault, guest mode, uninitialised vault, `aiDisabled`, insufficient scope, and stale revisions with zero partial mutation.
  - Concurrent ancestor/target move creating a cycle (without changing the moved entity's own `revision`) is caught live in foreground `vaultMover`, background `planMove` (against `withChanges`), and app-open reconciliation (`saveMove` and `useTheirs`).
  - Replaying the same `requestId` + canonical payload returns the prior `saved`/`stored` outcome without re-running the move; reusing `requestId` with a different payload returns `conflict`; non-mutating outcomes (`editing`, `conflict`, `unavailable`, `invalid`) are evicted from `Receipts` for retry.
  - `relay.js` probes before sending, returns `403` on RO sessions, and returns `504` without retry on Durable Object reset.
- [ ] Reconciliation UI (`ChatBridgeChanges.svelte`) renders clashing/missing/cycle/subdirectory `kind: "move"` items clearly, offering `"Apply move"` only when `problem === "conflict"`, `"Copy text"`, and `"Discard"` (plus `"Try again"` on `"cycle"`).
- [ ] Refreshed staging connector exposes `move_entity` (`16` RW / `7` RO tools); `apps/workers/mcp-relay/README.md` documents an example call, `parentId` on `get_entity`, and limitations (single-entity only, subdirectory root-move rejection, no bulk reparenting).

---

## 2. Technical Plan (How & Where)

### Native Containment Findings (Grounded in Repo)

1. **Single field on entity**: Containment is stored solely on `entity.parent?: string` (`packages/schema/src/entity.ts:292`), normalised via `sanitizeId` on write (`apps/web/src/lib/stores/vault/entities.ts:73-74,102-103`) and deleted when `updates.parent === undefined` (`entities.ts:96-100`).
2. **No cycle check in `updateEntity`**: `EntityWriteMutations.updateEntity` (`apps/web/src/lib/stores/vault/entity-write-mutations.ts:129-174`) writes `parent` straight through without checking cycles or target existence. Cycle checking currently lives only in callers (`ParentPickerModal.svelte` via `parent-picker-candidates.ts` and `EntityListItem.svelte` via `detectCycle`).
3. **`detectCycle` case gap**: `entities.ts:700-726` compares raw IDs without `sanitizeId`, unlike `parent-picker-candidates.ts:16-44` and `entityTree.ts:177-185`. `move-edits.ts` provides a `sanitizeId`-safe, loop-terminating `wouldCreateCycle`.
4. **Subdirectory `_path` root-move trap**: `adapters.svelte.ts:78-90` derives `parent` from subdirectory segments when frontmatter `parent` is absent (`if (!parent && path && path.length > 1)`). Because `entity-persistence.ts:540` saves back to `latestEntity._path` and `stringifyEntity` omits `parent` when `undefined`, clearing `parent` on a subdirectory-stored file snaps it back under its folder parent on reload. Moving to an explicit `newParentId` survives reload because frontmatter `parent` wins over `_path`.
5. **Lazy-content metadata restore guard**: `entity-content-loader.svelte.ts:17-33` restores missing/undefined keys from disk if content was not yet loaded. Because `prepareWrite` awaits `loadEntityContent(id)` and checks `isContentVerified(id)` _before_ mutating, and `vaultMover` passes `content: prep.live.content ?? ""` to force an immediate OPFS save (`hasLongFormUpdate`), disk and memory never disagree after the move.
6. **Indexes and graph reactivity**: `entity-index-helpers.ts:23` and `entity-equality.ts:12` both include `parent`. `EntityIndexMaintainer.incrementalUpdate` (`entity-index-maintainer.svelte.ts:356-373`) removes `id` from `parentToChildren[oldEntity.parent]` (deleting empty arrays), appends `id` to `parentToChildren[newEntity.parent]`, and calls `patchGraphEntity` which bumps `graphStructureVersion`. Children (`parentToChildren[id]`) stay untouched.
7. **Existing `get_entity` gap**: `connectionsOf` (`packages/chat-bridge-engine/src/entries.ts:81-115`) silently drops `entry.parent` if the target record is missing (`if (!other) return;`) and mixes containment (`relation: "is inside"`) with explicit `located_in` edges inside `connections`.
8. **Current `mcp-relay` tool count**: RW `tools/list` currently advertises **15** tools (RO: **7** tools; legacy RO: **3** tools). Adding `move_entity` brings RW to **16** (RO stays **7**). Note that `smoke.mjs` is currently stale (asserting only 7 tools).

### Architecture & PR Slice Budget

The full change touches **36 unique files** across `packages/schema`, `packages/chat-bridge-engine`, `apps/web`, and `apps/workers/mcp-relay`. To satisfy the `<= 15–20` non-mechanical files rule and keep web/service-worker support deployed before `mcp-relay` advertises `move_entity`, Section 3 splits execution into **3 sequential PR slices**:

- **Slice 1 (18 files, 0 UI component edits, 0 migrations)**: `schema/src/sanitize-id` subpath + `parentId: string | null` on `SharedNote`/`get_entity` + canonical `parentId` in `Snapshot`/`revisionOf`/conflict checks.
- **Slice 2 (17 files, 1 UI component file, 0 migrations)**: `move_entity` pure engine module (`move-edits.ts`), background `changes.ts`, `connection.ts`, foreground `vaultMover`, `ChatBridgeChanges` reconciliation + `ChatBridgeChanges.svelte`, `chat-answers.ts`, and dedicated IndexedDB cross-layer contract test (`chat-bridge-move.contract.test.ts`).
- **Slice 3 (9 files, 0 UI, 0 migrations)**: RW-only `move_entity` relay exposure (`move.js`, `mcp.js`), relay/E2E/contract test updates, `smoke.mjs` sync, and `apps/workers/mcp-relay/README.md` docs.

#### Affected Packages / Files

**Slice 1 — `schema/src/sanitize-id`, `parentId` on `get_entity`, and `Snapshot`/`revisionOf` (18 files)**

1. `packages/schema/package.json`: Add `"./src/sanitize-id": "./src/sanitize-id.ts"` to `exports` (do not touch unrelated duplicate keys).
2. `packages/schema/src/subpath-exports.test.ts`: Update exact `exports` assertion and assert `"schema/src/sanitize-id"` resolves `sanitizeId`.
3. `packages/chat-bridge-engine/src/edits.ts`: Export `normalizeParentId(parent?: string | null): string | null` (`typeof parent === "string" ? sanitizeId(parent) || null : null`); add `parentId: string | null` to `Snapshot`; include `normalizeParentId(note.parentId)` in `revisionOf` and `addRevision` (defaulting `parentId = null`); pass `parentId: normalizeParentId(note.parentId)` in `NoteEdits.save`.
4. `packages/chat-bridge-engine/src/entries.ts`: Add optional `filePath?: string` and `_path?: string[]` to `VaultEntry`; set `parentId: normalizeParentId(entry.parent)` in `toSharedNote`.
5. `packages/chat-bridge-engine/src/types.ts`: Add optional `parentId?: string | null` to `SharedNote`.
6. `packages/chat-bridge-engine/src/answer.ts`: Emit `parentId: note.parentId ?? null` in `describe()` alongside `id`, `title`, `type`, `aliases`, `labels`.
7. `packages/chat-bridge-engine/src/label-edits.ts`: Populate `parentId: normalizeParentId(note.parentId)` in `NoteLabelEdits.save`.
8. `packages/chat-bridge-engine/src/changes.ts`: Populate `parentId: note.parentId ?? null` in `readBefore`.
9. `packages/chat-bridge-engine/src/index.ts`: Export `normalizeParentId`.
10. `packages/chat-bridge-engine/tests/answer.test.ts`: Update exact-equality `get_entity` assertions (lines 102, 112); test `parentId` for root (`null`), child, dangling/virtual parent, and alongside an independent `located_in` edge.
11. `packages/chat-bridge-engine/tests/edits.test.ts`: Update `live` fixture with `parentId: null`; test `parentId` drift invalidates `revision` and mixed-case `parentId` normalises consistently.
12. `packages/chat-bridge-engine/tests/label-edits.test.ts`: Update `live` fixture with `parentId: null`; test `parentId` drift triggers `conflict`.
13. `apps/web/src/lib/stores/chat-bridge-write.ts`: Compare `normalizeParentId(live.parent) === before.parentId` in `matchesBefore`.
14. `apps/web/src/lib/stores/chat-bridge-write.test.ts`: Update `before` fixture with `parentId: null`; test parent drift triggers `conflict` and mixed-case legacy `parent` does not falsely conflict.
15. `apps/web/src/lib/stores/chat-bridge-changes.svelte.ts`: Pass `parentId: normalizeParentId(live.parent)` in `applyTheirs`.
16. `apps/web/src/lib/stores/chat-bridge.test.ts`: Update `readNote` exact-equality assertion (`parentId: "book"` at line 593).
17. `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts`: Update `edit.before` and `labelsChange.before` fixtures with `parentId: null`.
18. `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`: Assert `get_entity` returns `parentId` and changing `parent` invalidates `revision`.

**Slice 2 — `move_entity` Engine, Web Stores, SW & Conflict UI (17 files)**

1. `packages/chat-bridge-engine/src/move-edits.ts` _(new)_: Define `MoveEdit`, `MoveEditResult`, `CommitMove`, `parseMoveEdit`, `canonicalMoveEditPayload`, `isSubdirectoryBacked`, `wouldCreateCycle`, and `NoteMoves` (reusing `Receipts`, `revisionOf`, and `normalizeParentId` from `./edits`).
2. `packages/chat-bridge-engine/src/changes.ts`: Add `kind: "move"` (`{ kind: "move"; before: Snapshot; edit: MoveEdit; oldParentId: string | null; newParentId: string | null }`) to `StoredChange`; add `applyMove` and `planMove` (checking entity existence, `revision`, target existence + `sanitizeId(id) === id`, `isSubdirectoryBacked` on root move, and `wouldCreateCycle` against `view.byId`); route `"move_entity"` in `planCommand`, `idOf`, `stored`, and `repeat` (using `canonicalMoveEditPayload`).
3. `packages/chat-bridge-engine/src/types.ts`: Add optional `commitMove?: CommitMove` to `BridgeDependencies`.
4. `packages/chat-bridge-engine/src/connection.ts`: Add `moves?: NoteMoves` to `Attempt`; initialise in `setPermissions` when `canWrite && !!commitMove`; route `name === "move_entity" && attempt.moves` in `dispatch`; include `moves` in `current()` guard and `addRevision` check (`edits || labelEdits || moves`).
5. `packages/chat-bridge-engine/src/index.ts`: Export `isSubdirectoryBacked`, `wouldCreateCycle`, `type CommitMove`, `type MoveEdit`, `type MoveEditResult`.
6. `packages/chat-bridge-engine/tests/move-edits.test.ts` _(new)_: Unit tests for `parseMoveEdit`, `isSubdirectoryBacked`, `wouldCreateCycle` (self, direct, deep, pre-existing loop termination, escaping loop to root/external parent, mixed-case IDs), and `NoteMoves` (single-use revision, replay vs `requestId` conflict, no-op, `editing` retryable, revocation, thrown error → `unknown`).
7. `packages/chat-bridge-engine/tests/background.test.ts`: Background `move_entity` tests (`stored` with `oldParentId`/`newParentId`, `get_entity` readback & `connections`, Ashford → Winebridge keeping child & `located_in`, cycle across two queued moves, `create_entity` then `move_entity` in one offline batch, missing parent, subdirectory root-move rejection, concurrent parent drift conflict, replay vs conflict).
8. `packages/chat-bridge-engine/tests/connection.test.ts`: `move_entity` over reconnect with `requestId` replay/conflict, RO refusal, mid-flight revocation.
9. `apps/web/src/lib/stores/chat-bridge-write.ts`: Export `vaultMover(notes, editing): CommitMove` (reusing `prepareWrite`, live target existence + `sanitizeId` check, `isSubdirectoryBacked` root guard, live `wouldCreateCycle`, no-op skipping `updateEntity`, immediate save via `{ parent: edit.newParentId ?? undefined, content: prep.live.content ?? "" }`).
10. `apps/web/src/lib/stores/chat-bridge-write.test.ts`: Tests for `vaultMover` (move preserving unrelated fields/descendants/images/labels/lore/connections/visibility, root move on root-file entry, subdirectory root-move rejection, no-op skips `updateEntity`, self/cycle/missing/non-normalised target rejected, concurrent parent/title/content/lore/label drift conflicts, editing, guest/vault switch).
11. `apps/web/src/lib/stores/chat-bridge-changes.svelte.ts`: Add `writeMove` to `ChatBridgeChangesDependencies` and `defaults()`; add `saveMove` (checking missing entity, missing target, live cycle, subdirectory root guard, close-after-save idempotency); extend `useTheirs` to apply `kind: "move"` against live state (re-checking target, subdirectory guard, and live cycle before writing).
12. `apps/web/src/lib/stores/chat-bridge.svelte.ts`: Pass `writeMove` default and `commitMove` wrapper (gated on `isAllowed() && current()`, emitting `notifyEdit`) into `ChatBridgeConnection`.
13. `apps/web/src/lib/service-worker/chat-answers.ts`: Add `move: "moved"` to `DONE` in `describe()`.
14. `apps/web/src/lib/components/settings/ChatBridgeChanges.svelte`: Support `kind: "move"` in `explain`, `textOf`, `headingOf`, and `applyLabelFor` (`"Apply move"` only when `problem === "conflict"`, `"Try again"` when `problem === "cycle"`, `"Copy text"`, `"Discard"`).
15. `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts`: Tests for clashing, missing, cycle-blocked, and subdirectory-blocked `kind: "move"` rows, `"Apply move"`, `"Try again"`, `"Copy text"`, `"Discard"`.
16. `apps/web/src/lib/stores/chat-bridge-move.contract.test.ts` _(new)_: Real IndexedDB cross-layer contract test covering Ashford → Winebridge (with _The Crooked Copper_, _Malkin's Stables_, nested tavern child, artwork, labels, GM lore, hidden visibility, and independent `located_in` edge), background `move_entity` → `get_entity` readback → `ChatBridgeChanges.save()` reconciliation, concurrent parent drift, concurrent ancestor cycle (target moved under subject while offline), subdirectory root-move refusal, `useTheirs` conflict resolution, discard, close-after-save idempotency, and `requestId` replay/conflict.
17. `apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts`: Wire `writeMove: vi.fn(vaultMover(notes, isEditing))` into `openPage()` so the existing contract harness compiles cleanly.

**Slice 3 — Relay Exposure, Smoke Check & Docs (9 files)**

1. `apps/workers/mcp-relay/move.js` _(new)_: Import `sanitizeId` from `"schema/src/sanitize-id"`; export `moveEntityTool` (`readOnlyHint: false`, `destructiveHint: false`, `openWorldHint: false`, `additionalProperties: false`, `required: ["id", "newParentId", "revision", "requestId"]`, `newParentId: { type: ["string", "null"], minLength: 1, maxLength: 300 }`) and `encodeMove(args)`.
2. `apps/workers/mcp-relay/mcp.js`: Import `moveEntityTool`/`encodeMove`; add to `WRITE_TOOLS`, `encodeWrite`, and RW-only `tools/list` (`16` RW / `7` RO); update `get_entity` description to document `parentId`.
3. `apps/workers/mcp-relay/worker.test.js`: Update RW `tools/list` expectation (`15` → `16`), keep RO (`7`) and legacy RO (`3`); add foreground & background E2E tests for `move_entity` (Ashford → Winebridge with child and `located_in`, root move, subdirectory root refusal, self/cycle/missing/`-32602`, replay vs conflict, RO `-32602` `"Unknown tool"`).
4. `apps/workers/mcp-relay/relay.test.js`: Verify `move_entity` is probed before send, returns `403` on RO sessions, and returns `504` without retry on Durable Object reset.
5. `apps/workers/mcp-relay/outbound-image-export.contract.test.js`: Update RW `tools/list` length assertion (`15` → `16`; RO stays `7`).
6. `apps/workers/mcp-relay/direct-image-transfer.contract.test.js`: Update RW `tools/list` length assertion (`15` → `16`).
7. `apps/workers/mcp-relay/publishing-vault.acceptance.test.js`: Add `"move_entity"` to expected RW `tools/list` array (RO stays `7`) and verify RO rejection.
8. `apps/workers/mcp-relay/smoke.mjs`: Sync `tools/list` assertion to the actual `16` RW tools (including `"move_entity"`) and add invalid-argument checks for `move_entity` (missing `newParentId`, self-parent).
9. `apps/workers/mcp-relay/README.md`: Add `"Moving entities (#6643)"` section with example call, `parentId` on `get_entity`, single-entity scope, `located_in` vs containment, subdirectory root-move limitation, and disposable staging rehearsal checklist.

#### Verified Unchanged Files

- `apps/workers/mcp-relay/relay.js`: `READS` omits `"move_entity"` and `FOREGROUND_WRITES` omits `"move_entity"`, so `relay.js` already enforces `403` on RO, `PROBE` for awake tabs, `changes` queue for service worker, and `504` no-retry on reset.
- `apps/workers/mcp-relay/update.js`: Kept untouched by placing `moveEntityTool` and `encodeMove` in `move.js`.
- `apps/web/src/lib/stores/vault/entity-index-maintainer.svelte.ts`, `entity-index-helpers.ts`, `entity-equality.ts`: Already react to `oldEntity.parent !== newEntity.parent` and bump `graphStructureVersion`.
- `apps/web/src/lib/stores/vault/entities.ts`, `entity-write-mutations.ts`, `entity-persistence.ts`: Reused directly via `notes.updateEntity(id, { parent, content })`.
- `apps/web/src/lib/stores/chat-bridge-create.ts`: Already validates `parentId` via `sanitizeId(id) === id && has(notes, id)`.
- `apps/web/src/lib/utils/entity-db.ts` and `apps/web/src/lib/services/cache-mapping.ts`: Already persist `parent` and `filePath` (`GraphEntityRecord`).

#### Blast-Radius Caller & Test Check

- `scripts/package-side-effects.test.ts`: Unchanged; run explicitly in Slice 1 because `packages/schema/package.json` changes.
- `packages/schema/src/subpath-exports.test.ts`: Updated in Slice 1.
- `apps/web/src/lib/stores/chat-bridge.test.ts`: Updated in Slice 1; run explicitly in Slice 2 (constructor accepts `Partial<ChatBridgeStoreDependencies>`).
- `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`: Updated in Slice 1; run explicitly in Slice 2.
- `packages/chat-bridge-engine/tests/connection.test.ts` (lines 34, 253, 308, 510): `SharedNote.parentId` is optional, so existing `readNote` mocks remain valid; updated for `move_entity` in Slice 2.
- `apps/web/src/lib/stores/vault/entities.test.ts` and `entity-index-maintainer.svelte.test.ts`: Unchanged; run to confirm no regressions in `parentToChildren` / `updateEntity` semantics if touched (not touched by this plan).

#### Data Contracts & State Flow

- **No database migration, no new IndexedDB object store/version, no OPFS layout change, no new `localStorage` key.**
- **Wire Contracts**:
  - `get_entity` reply adds: `parentId: string | null` (alongside existing fields).
  - `move_entity` input: `{ id: string, newParentId: string | null, revision: string, requestId: string }`.
  - `move_entity` foreground reply: `{ status: "saved", id, oldParentId, newParentId }` or `{ status: "invalid" | "editing" | "conflict" | "unavailable" | "unknown", reason?, message? }`.
  - `move_entity` background reply: `{ status: "stored", id, oldParentId, newParentId, message }` or `{ status: "invalid" | "conflict" | "unavailable", message }`.
  - Optional non-leaking `reason` enum on `move_entity` refusals: `"self_parent" | "cycle" | "missing_entity" | "missing_parent" | "subdirectory_root" | "stale_revision"`.
- **Whole-Entity Revision**:
  - `Snapshot`: `{ id, title, content, gmOnlyLore?: string, labels: string[], parentId: string | null }`.
  - `revisionOf`: SHA-256 of `JSON.stringify([id, title, content, lore, normalizeEntityLabels(labels), normalizeParentId(parentId)])`.
- **Persistence & Reactivity**:
  - Foreground: `vaultMover` → `notes.updateEntity(id, { parent: edit.newParentId ?? undefined, content: prep.live.content ?? "" })` → synchronous `EntityIndexMaintainer.incrementalUpdate` (`parentToChildren` + `graphStructureVersion`) → immediate OPFS write & `cacheService.set`.
  - Background: service worker `storeChange` appends `StoredChange { kind: "move" }` to `entityDb.appSettings[CHAT_BRIDGE_CHANGES_PREFIX + vaultId]` inside one readwrite transaction; `openVault` already loads `GraphEntityRecord` (carrying `parent` and `filePath`), so `planMove` and `withChanges` run deterministically without a DB migration.
  - Reconciliation UI: `ChatBridgeChanges.problems` (`$state.raw<StoredChange[]>`) surfaces clashing/missing/cycle/subdirectory moves in `ChatBridgeChanges.svelte`.

#### UI Conventions (`ChatBridgeChanges.svelte`)

- Svelte 5 Runes (`$props()`, `$state()`), unchanged component pattern.
- Existing Tailwind 4 semantic chrome tokens (`bg-chrome-surface`, `bg-chrome-bg`, `border-chrome-border`, `text-chrome-text`, `text-chrome-muted`, `hover:border-chrome-accent`, `focus-visible:ring-chrome-accent`).
- Accessible text buttons and `<details>`; no `lucide-svelte` imports.

#### Constitution Alignment

- **I (Library-First)**: Pure validation, cycle detection, subdirectory guard, and idempotency live in `packages/chat-bridge-engine/src/move-edits.ts`; `sanitizeId` comes from `packages/schema`.
- **II (TDD)** & **X (Coverage)**: Test-first unit tests plus real IndexedDB cross-layer contract test (`chat-bridge-move.contract.test.ts`) and `mcp-relay` E2E/contract tests covering success, negative, secrecy, cycle, conflict, and replay paths.
- **III (Simplicity & YAGNI)**: Reuses `prepareWrite`, `Receipts`, `revisionOf`, `normalizeParentId`, and `notes.updateEntity`; skips OPFS file-relocation refactors and bulk moves.
- **V (Privacy)**: Same-vault, RW-grant-gated, guest-excluded, `aiDisabled`-gated; generic cycle/missing messages avoid leaking details of unrelated entities; no relay logging or caching of entity IDs, titles, or hierarchy.
- **VII (User Docs)**: Tool description and `apps/workers/mcp-relay/README.md` document usage and limits; no new app UI settings page.
- **VIII (DI)**: Constructor/parameter injection (`commitMove`, `writeMove`, `editing`).
- **XIII (Discovery Intent Governance)**: N/A (no public discovery page).
- **XIV (Bounded Responsibility)**: New modules `move-edits.ts` (~190 lines) and `move.js` (~85 lines) keep `edits.ts` (~180), `update.js` (129), `changes.ts` (~445), `chat-bridge-write.ts` (~185), `chat-bridge-changes.svelte.ts` (~445), and `ChatBridgeChanges.svelte` (~180) under 500 lines. Three existing files are already above 500 lines (`connection.ts` 712, `chat-bridge.svelte.ts` 1033, `mcp.js` 790); each receives only a surgical ~10–15 line wiring edit mirroring `labelEdits` / `updateLabelsTool` rather than bundling unrelated decomposition into this feature.

### Key Technical Decisions & Tradeoffs

1. **Dedicated `move_entity` tool with required `newParentId: string | null`**:
   - Requiring `newParentId` explicitly prevents accidental root moves when a caller omits the field, and keeps `update_entity` focused on text/title replacements.
2. **Emit explicit `parentId: string | null` on `get_entity`**:
   - `connectionsOf` drops dangling parents and blends containment with `located_in` edges. Explicit `parentId` makes containment unambiguous in every state without altering `connections`.
3. **Include `normalizeParentId(parentId)` in `revisionOf` and `Snapshot`**:
   - Prevents `move_entity` (or `update_entity` / `update_entity_labels`) from silently clobbering a concurrent user reparenting on the same entity, mirroring WS03 `#6566` adding `labels` to `revisionOf`.
   - _Tradeoff_: Touches existing `Snapshot` and exact-equality read tests in Slice 1, which is why Slice 1 isolates that contract change cleanly.
4. **Live cycle detection at every commit boundary (not relying on `revision`)**:
   - Moving target `B` under subject `A` changes `B`'s revision, not `A`'s. Re-running `wouldCreateCycle` against live full-vault state in `vaultMover`, `planMove` (over `withChanges`), `saveMove`, and `useTheirs` closes the concurrent ancestor/target race completely.
   - `wouldCreateCycle` uses `sanitizeId` on both sides and a `visited` set so pre-existing cycles terminate and return `true`; root moves (`newParentId: null`) return `false` so callers can break a cycle cleanly.
5. **Reject root moves (`newParentId: null`) on subdirectory-backed files**:
   - Until `adapters.svelte.ts` supports an explicit root marker (e.g. `parent: null` suppressing `_path` derivation) or `entity-persistence.ts` relocates files on OPFS, clearing `parent` on `_path.length > 1` silently reverts on reload. Failing closed with `reason: "subdirectory_root"` prevents silent data-loss-like snapbacks while allowing root moves for all ordinary root-file entries (`_path: ["id.md"]`) and explicit moves between parents on any entry.
6. **Add `"./src/sanitize-id"` subpath in `packages/schema/package.json`**:
   - Reuses the single canonical `sanitizeId` implementation inside `apps/workers/mcp-relay/move.js`, matching `"./src/labels"` from `#6566`.
7. **Reuse `prepareWrite` and immediate `content`-carrying `updateEntity` save**:
   - Guarantees content is verified before mutation, prevents `restoreMissingMetadata` from re-hydrating stale disk `parent`, skips disk writes on no-op moves, and triggers immediate OPFS persistence rather than a debounced timer.
8. **Three sequential PR slices (`18 + 17 + 9`)**:
   - Keeps every PR within `<= 15–20` files, max 1 UI component file per PR, and ships web/SW support (Slices 1–2) before `mcp-relay` advertises `move_entity` (Slice 3).
9. **Background `problem` codes for reconciliation (`conflict`, `missing`, `cycle`, `subdirectory`)**:
   - Only `conflict` (where target exists, is not subdirectory-backed, and creates no cycle) offers `"Apply move"`; `useTheirs` re-validates all three invariants against live state before writing and updates `problem` instead of applying if conditions worsened.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - RW client reads _The Crooked Copper_ and _Malkin's Stables_ (`parentId: "ashford"`), calls `move_entity` to `newParentId: "winebridge"` with each entry's `revision` and unique `requestId`, receives `{ status: "saved", id, oldParentId: "ashford", newParentId: "winebridge" }` (foreground) or `{ status: "stored", ... }` (background), and sees `parentId: "winebridge"`, old containment removed, new containment present, nested tavern child preserved, and artwork/labels/text/lore/visibility/`located_in` untouched after reload.
  - Root-file entry moved with `newParentId: null` clears `parent` to `undefined`, returns `parentId: null` on `get_entity`, and stays at root after reload.
- **Negative / Error Path**:
  - Missing `newParentId` or extra properties (e.g. `{ vault: "other" }`), invalid strings, control chars, or non-normalised `newParentId` (`"Winebridge"` instead of `"winebridge"`) → `-32602` in `mcp.js` / `status: "invalid"` in engine.
  - Self-parent (`newParentId === id`, including mixed-case `id`) → `-32602` / `status: "invalid"`, `reason: "self_parent"`.
  - Direct or multi-hop cycle (including concurrent ancestor move after `get_entity` or across two queued background moves) → `status: "invalid"`, `reason: "cycle"`.
  - Missing entity or missing/virtual target parent → `status: "invalid"`, `reason: "missing_entity" | "missing_parent"`.
  - Root move on subdirectory-backed entry (`_path.length > 1` or `filePath` contains `/`) → `status: "invalid"`, `reason: "subdirectory_root"`.
  - Stale `revision` (including concurrent `parent`, `title`, `content`, `lore`, or `labels` edit) or reused `requestId` with different payload → `status: "conflict"`.
  - Entry actively open in editor (`editing(id)`) → `status: "editing"` (evicted from `Receipts`, retryable).
  - RO/legacy grant calls `tools/list` → `move_entity` omitted; calls `tools/call` → `-32602` `"Unknown tool"`; direct `/read` to `relay.js` → `403`.
  - Guest vault, uninitialised vault, `aiDisabled`, or mid-flight vault switch/revocation → `status: "unavailable"` (or dropped reply); zero mutation written.
  - Transient Durable Object reset → `504` (never retried by `readThrough`).
  - Thrown storage error → `status: "unknown"` (kept in `Receipts` so retries do not double-run).
- **Cancellation / Edge Cases**:
  - No-op move (`oldParentId === newParentId`): passes availability, editing, content-load, revision, target-existence, and cycle checks; foreground skips `updateEntity` and returns `saved`; background stores the record so `requestId` retries replay consistently.
  - Pre-existing cycle in vault (`A -> B -> A`): moving `A` to `newParentId: null` (root-file entry) or external `C` succeeds and breaks the cycle; moving `A` under `B` terminates and returns `reason: "cycle"`.
  - Close-after-save idempotency: if tab closes after `updateEntity` saves the move but before deleting the row from `appSettings`, next `saveMove` sees `normalizeParentId(live.parent) === edit.newParentId` and marks `"done"` without re-writing.
  - Entity deleted or moved into a cycle while offline: `saveMove` marks `problem: "missing"` or `problem: "cycle"` in `ChatBridgeChanges.problems` instead of mutating.
  - `entity` carries a dangling/deleted `parent`: `get_entity` still reports that `parentId`, allowing the caller to move it to a valid parent or root.
  - `create_entity(Winebridge, parentId: ashford)` followed by `move_entity(crooked-copper -> winebridge)` in one offline batch: `withChanges` makes `winebridge` visible to `planMove`, and `saveOnce` replays strictly in order.

---

## 3. Tasks & Execution Sequence (When)

### PR Slice 1: `schema/src/sanitize-id`, `parentId` on `get_entity` & `Snapshot`/`revisionOf` (18 files)

- [ ] **Task 1.1: Tests first — schema** — Update `packages/schema/src/subpath-exports.test.ts` for `"./src/sanitize-id"`.
- [ ] **Task 1.2: Schema export** — Add `"./src/sanitize-id": "./src/sanitize-id.ts"` to `packages/schema/package.json`.
- [ ] **Task 1.3: Tests first — engine** — Update `packages/chat-bridge-engine/tests/{answer,edits,label-edits}.test.ts` for `parentId: string | null` on `get_entity` (root, child, dangling parent, alongside `located_in`), `Snapshot.parentId`, `revisionOf` invalidation on parent change, and mixed-case normalisation.
- [ ] **Task 1.4: Engine updates** — Update `packages/chat-bridge-engine/src/{edits,entries,types,answer,label-edits,changes,index}.ts`.
- [ ] **Task 1.5: Tests first — web** — Update `apps/web/src/lib/stores/{chat-bridge-write,chat-bridge}.test.ts`, `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts`, and `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`.
- [ ] **Task 1.6: Web updates** — Update `apps/web/src/lib/stores/{chat-bridge-write.ts,chat-bridge-changes.svelte.ts}`.
- [ ] **Task 1.7: Slice 1 review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, run `bun scripts/codex-review-stamp.mjs`, and run Section 4 checks for Slice 1.

### PR Slice 2: `move_entity` Engine, Web Stores, SW & Conflict UI (17 files)

- [ ] **Task 2.1: Tests first — engine** — Create `packages/chat-bridge-engine/tests/move-edits.test.ts` and update `packages/chat-bridge-engine/tests/{background,connection}.test.ts` covering `parseMoveEdit`, `isSubdirectoryBacked`, `wouldCreateCycle`, `NoteMoves`, background `stored`/readback, multi-change offline batches, concurrent parent conflict, and reconnect replay.
- [ ] **Task 2.2: Engine implementation** — Create `packages/chat-bridge-engine/src/move-edits.ts`; update `changes.ts`, `types.ts`, `connection.ts`, and `index.ts`.
- [ ] **Task 2.3: Tests first — web & IndexedDB contract** — Create `apps/web/src/lib/stores/chat-bridge-move.contract.test.ts` (full Ashford → Winebridge scenario + concurrent ancestor cycle + subdirectory root guard + close-after-save idempotency + `requestId` replay/conflict); update `chat-bridge-write.test.ts`, `chat-bridge-changes.contract.test.ts`, and `ChatBridgeChanges.test.ts`.
- [ ] **Task 2.4: Web store, SW & UI implementation** — Update `chat-bridge-write.ts`, `chat-bridge-changes.svelte.ts`, `chat-bridge.svelte.ts`, `apps/web/src/lib/service-worker/chat-answers.ts`, and `apps/web/src/lib/components/settings/ChatBridgeChanges.svelte`.
- [ ] **Task 2.5: Slice 2 review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, run `bun scripts/codex-review-stamp.mjs`, and run Section 4 checks for Slice 2.

### PR Slice 3: Relay Exposure, Smoke Check, Docs & Rollout (9 files)

- [ ] **Task 3.1: Tests first — relay** — Update `apps/workers/mcp-relay/{worker.test.js,relay.test.js,outbound-image-export.contract.test.js,direct-image-transfer.contract.test.js,publishing-vault.acceptance.test.js,smoke.mjs}` for `16` RW / `7` RO / `3` legacy tools, foreground & background E2E `move_entity`, RO `403`/`-32602`, no-retry `504`, and invalid arguments.
- [ ] **Task 3.2: Relay plumbing & docs** — Create `apps/workers/mcp-relay/move.js`; wire `moveEntityTool`/`encodeMove` and `get_entity` `parentId` description in `apps/workers/mcp-relay/mcp.js`; document `move_entity` and limitations in `apps/workers/mcp-relay/README.md`.
- [ ] **Task 3.3: Slice 3 review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, run `bun scripts/codex-review-stamp.mjs`, and run Section 4 checks for Slice 3.
- [ ] **Task 3.4: Staging deploy & disposable-vault rehearsal** — Confirm Slices 1–2 are live on staging web/SW before deploying `mcp-relay` from Slice 3. Refresh the ChatGPT connector schema, verify `move_entity` appears (`16` RW / `7` RO tools), run the Ashford → Winebridge + nested tavern rehearsal on a **disposable** staging vault (checking tree, graph, artwork, labels, lore, visibility, `located_in`, reload, cycles, root move, and RO refusal), then record redacted results on `#6643`.

---

## 4. Verification Gate

Run per slice after implementation (impacted-only; never full-repo suites):

```bash
# Impacted-only tests
bun run test:changed

# Explicit cross-workspace / non-auto-selected checks
bun test scripts/package-side-effects.test.ts          # Slice 1
bun test packages/schema/src/subpath-exports.test.ts   # Slice 1
bun run --filter @codex/mcp-relay test                 # Slice 3 (and sanity check Slices 1-2 if desired)
# In apps/web (Slices 1 & 2):
bunx vitest run src/lib/stores/chat-bridge.test.ts src/lib/service-worker/chat-answers.contract.test.ts src/lib/stores/vault/entities.test.ts src/lib/stores/vault/entity-index-maintainer.svelte.test.ts

# Impacted lint and scoped type-checks
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error  # inside apps/web

# Fallow audit (0 introduced findings)
bun run fallow:audit

# Pre-PR review (Sweeps 0–8 on git diff origin/staging...HEAD), then stamp
bun scripts/codex-review-stamp.mjs
```

> Note: `apps/workers/mcp-relay/smoke.mjs` requires local Playwright/Chromium and an isolated local Worker (`PILOT_SECRET` >= 32 chars); explicitly report whether it was run or skipped in the Slice 3 PR summary.

### Parked Follow-Ups (Not in This Spec)

- `adapters.svelte.ts`: Support explicit root marker (`parent: null`) or OPFS file relocation so subdirectory-backed files can be moved to root via both native UI (`ParentPickerModal` / `EntityList`) and MCP.
- `entities.ts:detectCycle`: Normalise IDs with `sanitizeId` on both sides to match `parent-picker-candidates.ts` and `entityTree.ts`.
- Constitution XIV decomposition tickets for pre-existing >500-line files (`connection.ts` 712, `chat-bridge.svelte.ts` 1033, `mcp.js` 790).
