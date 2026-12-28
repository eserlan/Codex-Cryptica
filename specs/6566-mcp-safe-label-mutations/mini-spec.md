# 03 — MCP: Add and Remove Entity Labels Safely Mini-Spec

**Issue**: [#6566](https://github.com/eserlan/Codex-Cryptica/issues/6566) (WS03 of Epic [#6563](https://github.com/eserlan/Codex-Cryptica/issues/6563))
**Status**: Ready for implementation

---

## 1. Specification (What & Why)

### Problem Statement

WS01 ([#6564](https://github.com/eserlan/Codex-Cryptica/issues/6564), landed at `c1a5402`) gave connected MCP clients label discovery (`list_labels`) and read access to entity `labels`, while `update_entity` deliberately rejects `field: "labels"` to prevent clients from clobbering unrelated labels with a whole-list replacement. External assistants also cannot attach initial labels when creating an entry via `create_entity`.

This workstream adds a dedicated read-write `update_entity_labels` tool (`{ id, add?, remove?, revision, requestId }`) for safe additive/subtractive label edits and extends `create_entity` with optional initial `labels?: string[]`. Both reuse the repository's canonical lowercase label normalisation (`schema`), native Vault persistence, whole-entity revision checks, `requestId` idempotency, read-write scope gating, and both foreground and background relay paths.

### Scope & Boundaries

- **In Scope**:
  - Expose `"./src/labels"` in `packages/schema/package.json` so `apps/workers/mcp-relay` reuses `MAX_ENTITY_LABEL_CHARS`, `normalizeEntityLabel`, and `normalizeEntityLabels` without duplicating validation rules.
  - Extend `create_entity` in `packages/schema/src/chat-bridge-creation.ts` (`creationTools` and `parseCreation`) with optional `labels?: string[]` (strictly rejecting invalid elements, normalising valid elements to canonical lowercase, deduplicating case-insensitively), and persist initial labels in both foreground (`chat-bridge-create.ts`) and background (`changes.ts` `applyEntry` + `chat-bridge-changes.svelte.ts` reconciliation).
  - Include canonical `labels` in `Snapshot` and `revisionOf` (`packages/chat-bridge-engine/src/edits.ts`, called from `changes.ts`), and omit `revision` when `labelsOmitted > 0` (matching `truncated: true`), so concurrent edits to labels, title, content, or lore trigger `conflict` cleanly without revision deadlocks.
  - Add read-write tool `update_entity_labels` (`{ id, add?, remove?, revision, requestId }`) across `packages/chat-bridge-engine`, `apps/web` (foreground writer, background `withChanges` readback, app-open reconciliation, and `ChatBridgeChanges.svelte` conflict UI), and `apps/workers/mcp-relay`.
  - Allow adding/removing `"hidden"` and `"revealed"` like any other label, without mutating `entity.visibility`, keeping `isSecret` / `isPlayerSafeEntity` evaluation consistent on readback.
  - Enforce RW scope only (`update_entity_labels` never appears in `tools/list` and is rejected in `tools/call` for read-only/legacy grants, and returns `403` in `relay.js`).
  - Keep `update_entity` rejecting `field: "labels"`.
  - Support rollout ordering: web/service-worker slices land before `mcp-relay` advertises `update_entity_labels`, followed by connector schema refresh.

- **Out of Scope**:
  - Filtering `search_entities` by labels or changing `score()` in `answer.ts` (WS02 [#6565](https://github.com/eserlan/Codex-Cryptica/issues/6565)).
  - Bulk label rename/delete/add across multiple entities via MCP.
  - Changing `entity.visibility` automatically when adding or removing `"hidden"` / `"revealed"` labels (e.g. a dedicated `set_entity_visibility` tool).
  - Refactoring native UI label mutations (`apps/web/src/lib/stores/vault/entities.ts`, `LabelSettings.svelte`, `LabelInput.svelte`) or `EntitySchema` in `packages/schema/src/entity.ts`.
  - Modifying internal Oracle vault tools in `packages/ai-engine/src/vault-tool-*.ts`.
  - Updating `apps/workers/mcp-relay/fixture.txt` (it safely refuses unknown commands) or `apps/workers/mcp-relay/README.md` (follow-up doc refresh once Epic #6563 completes).
  - New IndexedDB object stores/versions, OPFS layout changes, or public discovery pages (Constitution XIII does not apply).

### Acceptance Criteria

- [ ] `create_entity` accepts optional `labels?: string[]` (up to `64` items):
  - Normalises each label with `normalizeEntityLabel` (trim + lowercase) and deduplicates case-insensitively preserving first-seen order.
  - Rejects non-arrays, `> 64` items, non-strings, empty/whitespace-only entries, control characters (`[\r\n\0]`), and entries exceeding `MAX_ENTITY_LABEL_CHARS` (`64`) — invalid entries are never silently dropped on write.
  - Omits `labels` from the parsed `Creation` when omitted by the caller (preserving backwards compatibility).
  - Persists initial labels in both foreground (`vaultCreator` → `createEntity`) and background (`applyEntry` → `withChanges` → `ChatBridgeChanges.save()`), and reflects them immediately in `get_entity`, `search_entities`, and `list_labels` (including `hiddenCount`).
  - Replaying the same `requestId` with equivalent mixed-case `labels` (e.g. `["Publishing"]` then `["publishing"]`) replays `stored`/`saved` instead of falsely returning `conflict`.
- [ ] `Snapshot` and `revisionOf` include canonical `labels`:
  - Changing an entry's labels, title, content, or lore invalidates prior revisions and returns `conflict` on subsequent `update_entity` or `update_entity_labels` calls.
  - Legacy mixed-case duplicate labels (e.g. `["Publishing", "publishing"]`) normalise to `["publishing"]` so they do not trigger false conflicts against the `get_entity` revision.
  - Entries with `labelsOmitted > 0` (`> 64` labels) omit `revision` in `addRevision`, preventing clients from editing against a partial label snapshot.
- [ ] `update_entity_labels` is exposed in `tools/list` **only** for RW grants (`vault:read vault:write` with `canWrite: true`) and never exposed or accepted for RO/legacy grants (`-32602` `"Unknown tool"` in `mcp.js`, `403` in `relay.js`).
- [ ] `update_entity_labels` input validation (`encodeLabelEdit` in `mcp-relay` and `parseLabelEdit` in `chat-bridge-engine`):
  - Accepts `{ id, add?, remove?, revision, requestId }` with `additionalProperties: false`, required strings `id`, `revision`, `requestId` (`1..300`, trimmed, non-blank).
  - `add` and `remove`, when present, must be arrays of `<= 64` valid labels; invalid items are rejected (`-32602` in `mcp.js`, `status: "invalid"` in engine).
  - At least one of `add` or `remove` must be non-empty after normalisation.
  - Any overlap between `add` and `remove` after canonical lowercase normalisation (e.g. `add: ["Publishing"]`, `remove: [" publishing "]`) is rejected.
- [ ] `update_entity_labels` mutation semantics:
  - Lowercases added labels (`"Publishing"` → `"publishing"`), deduplicates case-insensitively, removes matching labels case-insensitively, and preserves unrelated existing labels, entity `id`, `title`, `content`, `lore`, `aliases`, `parent`, `visibility`, and `connections`.
  - Adding an already-present label or removing an absent label succeeds idempotently (after passing `revision` and `requestId` checks).
  - Adding or removing `"hidden"` and `"revealed"` works like any other label without mutating `entity.visibility`; readback `hiddenFromPlayers` and `list_labels.hiddenCount` reflect `isPlayerSafeEntity(entry, defaultVisibility)`.
  - Foreground response: `{ status: "saved", id, labels }` (reading persisted canonical labels after `vault.updateEntity` / `applyAutoLabels`), persisted immediately via `content: live.content ?? ""` (or returning immediately without disk write when canonical labels are unchanged).
  - Background response: `{ status: "stored", id, labels, message }` (immediately reflected in subsequent `get_entity`, `search_entities`, and `list_labels` reads via `withChanges`), reconciled cleanly on app open.
- [ ] Idempotency (`requestId`):
  - Same `requestId` + same canonicalised payload replays the prior outcome (`saved` or `stored`, including `labels`) without re-running the mutation.
  - Same `requestId` + different payload returns `conflict`.
  - Outcomes that changed nothing (`editing`, `conflict`, `unavailable`, `invalid`) are forgotten in `Receipts` so the caller may retry.
- [ ] `relay.js` treats `update_entity_labels` as a write (absent from `READS`): `403` on RO sessions, `PROBE` before sending to an awake tab, handed to service worker in `changes`, and `504` (never retried) on transient Durable Object reset.
- [ ] `update_entity` with `field: "labels"` continues to be rejected.
- [ ] `ChatBridgeChanges.svelte` displays clashing or missing `kind: "labels"` changes with clear summary, `"Apply label change"` (additive/subtractive against live labels), `"Discard"`, and `"Try again"` / `"Copy text"` rules consistent with existing conflict UX.

---

## 2. Technical Plan (How & Where)

### Architecture & PR Slice Budget

The full change touches **30 unique files** across four boundaries (`packages/schema`, `packages/chat-bridge-engine`, `apps/web` stores/SW/settings UI, and `apps/workers/mcp-relay`). To obey the `<= 15–20` non-mechanical files rule and keep every intermediate PR green and safely deployable, Section 3 divides the work into **3 sequential PR slices**:

- **Slice 1 (18 files, 0 UI component edits, 0 migrations)**: `schema/src/labels` subpath export + optional `labels` on `create_entity` end-to-end + canonical `labels` in `Snapshot`/`revisionOf` (protects existing writes from concurrent label edits immediately and ensures `create_entity` never silently drops `labels`).
- **Slice 2 (16 files, 1 UI component file, 0 migrations)**: `update_entity_labels` across `chat-bridge-engine`, foreground store, background service worker, app-open reconciliation, and `ChatBridgeChanges.svelte`.
- **Slice 3 (5 files, 0 UI, 0 migrations)**: Expose RW-only `update_entity_labels` in `apps/workers/mcp-relay` and update `smoke.mjs`. Deploying Slices 1–2 before Slice 3 ensures browsers and service workers understand `update_entity_labels` before ChatGPT sees it in `tools/list`.

#### Affected Packages / Files

**Slice 1 — Schema Subpath, `create_entity` Labels & `Snapshot`/`revisionOf` (18 files)**

1. `packages/schema/package.json`: Add `"./src/labels": "./src/labels.ts"` to `exports`.
2. `packages/schema/src/subpath-exports.test.ts`: Assert `"./src/labels"` resolves `MAX_ENTITY_LABEL_CHARS`, `normalizeEntityLabel`, and `normalizeEntityLabels`.
3. `packages/schema/src/chat-bridge-creation.ts`: Import `MAX_ENTITY_LABEL_CHARS`, `normalizeEntityLabel`, `normalizeEntityLabels` from `./labels`; add optional `labels` array rule (`maxItems: 64`, `items: { type: "string", minLength: 1, maxLength: MAX_ENTITY_LABEL_CHARS }`) to `create_entity`; validate every element in `accepts` via `normalizeEntityLabel(item) !== null`; normalise `labels` in `parseCreation` when present (omitting when absent).
4. `packages/schema/src/chat-bridge-creation.test.ts` _(new)_: Unit tests for `create_entity` optional `labels` (normalisation, dedupe, `[]`, omitted, invalid elements, control chars, `> 64` chars, `> 64` items, non-array).
5. `packages/chat-bridge-engine/src/edits.ts`: Add `labels: string[]` to `Snapshot`; include `normalizeEntityLabels(note.labels)` in `revisionOf` and `addRevision`; reject `labelsOmitted > 0` in `isEditable`; pass `labels: normalizeEntityLabels(note.labels)` from `NoteEdits.save` to `commit`.
6. `packages/chat-bridge-engine/src/changes.ts`: In `applyEntry`, persist normalised `labels` when non-empty; in `planEdit`, include `labels: note.labels` in `before`; in `repeat`, normalise `create_entity` via `parseCreation(name, sent)` before `sortedJson` so mixed-case retries replay cleanly.
7. `packages/chat-bridge-engine/tests/edits.test.ts`: Update `live` fixture with `labels: []`; test label mutation invalidates `revision` and `labelsOmitted: 1` omits `revision`.
8. `packages/chat-bridge-engine/tests/creations.test.ts`: Test `create_entity` with valid mixed-case `labels` (normalised) and invalid `labels` (rejected), plus mixed-case `requestId` replay.
9. `packages/chat-bridge-engine/tests/background.test.ts`: Test background `create_entity` with `labels` reflected in `get_entity`, `search_entities`, and `list_labels` (including `hiddenCount`), and mixed-case `requestId` replay vs conflict.
10. `packages/chat-bridge-engine/tests/connection.test.ts`: Update `readNote` fixture in the reconnect-edit test (line 224) to include `labels: []`.
11. `apps/web/src/lib/stores/chat-bridge-create.ts`: Pass normalised `labels` in `initialFields(cmd)` when non-empty.
12. `apps/web/src/lib/stores/chat-bridge-create.test.ts`: Test initial `labels` normalised and persisted, and omitted when empty.
13. `apps/web/src/lib/stores/chat-bridge-write.ts`: Compare `normalizeEntityLabels(live.labels)` against `normalizeEntityLabels(before.labels)` in `vaultWriter`'s conflict check (add small `sameLabels` helper).
14. `apps/web/src/lib/stores/chat-bridge-write.test.ts`: Update `before` fixture with `labels: ["guide"]`; test label drift triggers `conflict` and mixed-case duplicate legacy labels do not falsely conflict.
15. `apps/web/src/lib/stores/chat-bridge-changes.svelte.ts`: Pass `labels: normalizeEntityLabels(live.labels)` into `write` inside `useTheirs`; compare canonical `labels` in `saveEntry`'s `isSame` check.
16. `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts`: Update `edit.before` fixture to include `labels: []`.
17. `apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts`: Test background `create_entity` with `labels` → `list_labels`/`get_entity` readback → `ChatBridgeChanges.save()` reconciliation and close-after-save idempotency.
18. `apps/workers/mcp-relay/worker.test.js`: Test `create_entity` with valid `labels` (accepted, forwarded, normalised) and invalid `labels` (`-32602`).

**Slice 2 — `update_entity_labels` Engine, Web Stores, SW & Conflict UI (16 files)**

1. `packages/chat-bridge-engine/src/label-edits.ts` _(new)_: Define `MAX_LABEL_MUTATION_ITEMS = 64`, `LabelEdit`, `LabelEditResult`, `CommitLabels`, `parseLabelEdit(value)`, `applyLabelMutation(existing, edit)`, `canonicalLabelEditPayload(edit)`, and `NoteLabelEdits` (reusing `Receipts` and `revisionOf` from `./edits`).
2. `packages/chat-bridge-engine/src/changes.ts`: Add `kind: "labels"` (`{ kind: "labels"; before: Snapshot; edit: LabelEdit; afterLabels: string[] }`) to `StoredChange`; add `applyLabels` (inside `withChanges`) and `planLabels`; route `"update_entity_labels"` in `storeChange`, `idOf`, `stored` (returning `{ status: "stored", id, labels, message }`), and `repeat` (using `canonicalLabelEditPayload`).
3. `packages/chat-bridge-engine/src/types.ts`: Add optional `commitLabels?: CommitLabels` to `BridgeDependencies`.
4. `packages/chat-bridge-engine/src/connection.ts`: Add `labelEdits?: NoteLabelEdits` to `Attempt`; initialise in `setPermissions` when `canWrite && this.deps.commitLabels`; route `name === "update_entity_labels" && attempt.labelEdits` in `dispatch`.
5. `packages/chat-bridge-engine/src/index.ts`: Export `applyLabelMutation`, `type CommitLabels`, `type LabelEdit`, `type LabelEditResult`.
6. `packages/chat-bridge-engine/tests/label-edits.test.ts` _(new)_: Unit tests for `parseLabelEdit` (add-only, remove-only, both, empty/both-empty rejected, case-insensitive overlap rejected, extra keys, control chars, `> 64` chars, `> 64` items), `applyLabelMutation` (preserves unrelated labels, lowercases, deduplicates, `"hidden"`/`"revealed"`), and `NoteLabelEdits` (single-use revision, replay vs `requestId` conflict, `editing` retryable, revocation, thrown error → `unknown`).
7. `packages/chat-bridge-engine/tests/background.test.ts`: Test background `update_entity_labels` (`stored` with `labels`, immediate `get_entity`/`search_entities`/`list_labels` readback, `"hidden"`/`"revealed"` visibility interaction, concurrent conflict against title/content/lore/labels, replay vs conflict, overlap rejected, RO/invalid cases).
8. `packages/chat-bridge-engine/tests/connection.test.ts`: Test `update_entity_labels` over reconnect with `requestId` replay and conflict, and refusal when `canWrite` is absent/false.
9. `apps/web/src/lib/stores/chat-bridge-write.ts`: Export `vaultLabelWriter(notes, editing): CommitLabels` (reuses shared availability/content-load/editing/snapshot check helper with `vaultWriter`; skips disk write when labels are unchanged; persists immediately via `content: live.content ?? ""` when changed; returns `{ status: "saved", id, labels }` using post-`updateEntity` `normalizeEntityLabels(notes.entities[id].labels)` so `applyAutoLabels` is accurately reflected).
10. `apps/web/src/lib/stores/chat-bridge-write.test.ts`: Tests for `vaultLabelWriter` (add/remove preserving unrelated labels/text, no-op skips `updateEntity`, mixed-case normalisation, `"hidden"`/`"revealed"` labels without mutating `visibility`, `"past"` auto-label interaction, conflict on title/content/lore/labels, editing, guest/vault switch).
11. `apps/web/src/lib/stores/chat-bridge-changes.svelte.ts`: Add `writeLabels` to `ChatBridgeChangesDependencies` and `defaults()`; add `saveLabels` (with idempotent already-applied check against `applyLabelMutation(before.labels, edit)`); extend `useTheirs` to apply `kind: "labels"` against live labels (preserving unrelated concurrent user label additions).
12. `apps/web/src/lib/stores/chat-bridge.svelte.ts`: Pass `writeLabels` default and `commitLabels` wrapper (with `isAllowed() && current()` check and info notification) into `ChatBridgeConnection`.
13. `apps/web/src/lib/service-worker/chat-answers.ts`: Add `labels: "updated labels on"` to `DONE` in `describe()`.
14. `apps/web/src/lib/components/settings/ChatBridgeChanges.svelte`: Support `kind: "labels"` in `explain`, `headingOf`, `textOf` (formatted `+label` / `-label` lines), and actions (`"Apply label change"` calling `useTheirs`, `"Copy text"`, `"Discard"`; omit apply button when `problem === "missing"`).
15. `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts`: Tests for clashing and missing `kind: "labels"` items, `"Apply label change"` action, and `"Copy text"`.
16. `apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts`: Real IndexedDB cross-layer contract tests covering background `update_entity_labels` → `get_entity`/`search_entities`/`list_labels` readback → `ChatBridgeChanges.save()` reconciliation, chaining with `update_entity`, conflict + `useTheirs` preserving unrelated user labels, discard, close-after-save idempotency, and `"hidden"`/`"revealed"` vs `entity.visibility: "hidden"` precedence.

**Slice 3 — Relay Exposure (5 files)**

1. `apps/workers/mcp-relay/update.js`: Import `MAX_ENTITY_LABEL_CHARS`, `normalizeEntityLabel`, `normalizeEntityLabels` from `"schema/src/labels"`; export `updateLabelsTool` (with `readOnlyHint: false`, `destructiveHint: false`, `openWorldHint: false`, `additionalProperties: false`, clear description noting visibility precedence over `"hidden"`/`"revealed"` labels and `visibility: "hidden"`/`status: "draft"`) and `encodeLabelEdit(args)`.
2. `apps/workers/mcp-relay/mcp.js`: Expose `updateLabelsTool` in `tools/list` **only** when `props.canWrite` is `true`; accept `name === updateLabelsTool.name` in `callTool`'s `props.canWrite` gate; route it to `encodeLabelEdit(args)` in `encodeWrite`.
3. `apps/workers/mcp-relay/worker.test.js`: Update RW `tools/list` expectation from 6 → 7 tools (keeping legacy RO at 3 tools); add E2E foreground and background tests for `update_entity_labels` (RW success, RO rejection, overlap/invalid `-32602`, replay vs conflict, `update_entity` with `field: "labels"` still rejected, `hiddenCount` updating after `"hidden"`/`"revealed"` change).
4. `apps/workers/mcp-relay/relay.test.js`: Verify `update_entity_labels` returns `403` on RO sessions and returns `504` without retry on Durable Object reset.
5. `apps/workers/mcp-relay/smoke.mjs`: Update `tools/list` assertion from 6 → 7 tools (inserting `"update_entity_labels"` after `"update_entity"`).

#### Verified Unchanged Files (no edits required)

- `apps/workers/mcp-relay/relay.js`: `READS` remains `new Set(["get_entity", "search_entities", "list_labels"])`, so `update_entity_labels` is automatically enforced as a write (`403` on RO, `PROBE` for awake tabs, `changes` queue for service worker, `504` no-retry on reset).
- `apps/web/src/lib/stores/vault/entities.ts`: `createEntity` already spreads `initialData.labels` and defaults `labels: []`; `updateEntity` preserves unrelated fields and runs `applyAutoLabels`.
- `apps/web/src/lib/stores/vault/entity-write-mutations.ts`: `updateEntity` passes `labels` through and saves immediately when `content` is included (`hasLongFormUpdate`).
- `apps/web/src/lib/stores/vault/entity-label-mutations.ts`: Native single/bulk UI label mutations stay unchanged.
- `apps/web/src/lib/stores/vault/entity-db.ts` and `apps/web/src/lib/services/cache-mapping.ts`: `GraphEntityRecord` already persists and indexes `*labels`.
- `apps/web/vite.config.ts`: `apps/web` imports from `"schema"` barrel, not `"schema/src/labels"`.

#### Blast-Radius Caller & Test Check

- `apps/web/src/lib/stores/chat-bridge.test.ts`: Unchanged (`Partial<ChatBridgeStoreDependencies>` keeps existing `setup()` valid); run explicitly in Slice 2 verification gate.
- `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`: Unchanged (uses `revision` opaquely); run explicitly in Slices 1–2 verification gate.
- `scripts/package-side-effects.test.ts`: Unchanged; run explicitly in Slice 1 verification gate because `packages/schema/package.json` and `chat-bridge-creation.ts` change.
- `apps/web/src/lib/stores/vault/entities.test.ts` and `entity-label-mutations.test.ts`: Unchanged; verify no native label regressions.
- `packages/schema/src/visibility.test.ts`: Unchanged; canonical source of `isPlayerSafeEntity` precedence truth table.

#### Data Contracts & State Flow

- **No database migration, no new IndexedDB store/version, no OPFS layout change, no new `localStorage` key.**
- **Wire Contracts**:
  - `create_entity` input: `{ requestId, title, type?, content?, gmOnlyLore?, parentId?, hidden?, labels?: string[] }`.
  - `update_entity_labels` input: `{ id, add?: string[], remove?: string[], revision, requestId }`.
  - `update_entity_labels` foreground reply: `{ status: "saved", id, labels }` or `{ status: "invalid" | "editing" | "conflict" | "unavailable" | "unknown" }`.
  - `update_entity_labels` background reply: `{ status: "stored", id, labels, message }` or `{ status: "invalid" | "conflict" | "unavailable", message }`.
- **Whole-Entity Revision**:
  - `Snapshot`: `{ id, title, content, gmOnlyLore?: string, labels: string[] }`.
  - `revisionOf`: SHA-256 of `JSON.stringify([id, title, content, lore, normalizeEntityLabels(labels)])`.
- **System Visibility Labels Truth Table** (verified directly in `packages/schema/src/visibility.ts:18-134`):
  1. `status === "draft"` or `kind === "report"` → ALWAYS hidden (`isPlayerSafeEntity` returns `false`), regardless of labels or `visibility`.
  2. `entity.visibility === "hidden"` or `"gm-only"` → ALWAYS hidden, even if `"hidden"` label is removed or `"revealed"` label is added.
  3. `"hidden"` label (or legacy tag) → ALWAYS hidden (precedence: `'hidden' > 'revealed' > defaultVisibility`).
  4. `"revealed"` (or `"visible"`) label, with none of (1)–(3) active → player-visible even when `defaultVisibility === "hidden"`.
  5. Otherwise falls back to `defaultVisibility === "visible"`.
- **UI State Flow**: `ChatBridgeChanges.problems` (`$state.raw<StoredChange[]>`) surfaces `kind: "labels"` conflicts/missing items in `ChatBridgeChanges.svelte`; `"Apply label change"` calls `chatBridgeChanges.useTheirs(change)`, which loads content, verifies not editing, applies `add`/`remove` on live labels, saves immediately, and clears the row from `entityDb.appSettings`.

#### UI Conventions (`ChatBridgeChanges.svelte`)

- Svelte 5 Runes (`$props()`, `$state()`) — unchanged component pattern.
- Existing Tailwind 4 semantic chrome tokens (`bg-chrome-surface`, `bg-chrome-bg`, `border-chrome-border`, `text-chrome-text`, `text-chrome-muted`, `hover:border-chrome-accent`, `focus-visible:ring-chrome-accent`).
- No `lucide-svelte` imports (existing component uses accessible text buttons and `<details>`).

#### Constitution Alignment

- **I (Library-First)**: Validation/normalisation in `packages/schema`, edit/idempotency/background merge in `packages/chat-bridge-engine`, thin store/SW/UI/relay wiring.
- **II (TDD)** & **X (Coverage)**: Test-first unit + real IndexedDB cross-layer contract tests covering positive, negative, secrecy, conflict, replay, and cancellation paths.
- **III (Simplicity & YAGNI)**: Reuses `normalizeEntityLabel`, `normalizeEntityLabels`, `Receipts`, `revisionOf`, `isPlayerSafeEntity`, and native `vault.updateEntity` / `createEntity`.
- **V (Privacy)**: Vault-scoped, RW-grant-gated, guest-excluded, `aiDisabled`-gated; no relay logging or caching of label names.
- **VII (User Docs)**: No new app settings screen or navigation; MCP tool descriptions explain semantics and visibility precedence.
- **VIII (DI)**: Constructor/parameter injection (`commitLabels`, `writeLabels`, `editing`).
- **XII (Labels Over Tags)**: Strictly `labels` / `update_entity_labels` terminology everywhere.
- **XIII (Discovery Intent Governance)**: N/A (no public discovery page).
- **XIV (Bounded Responsibility)**: New pure module `label-edits.ts` keeps `edits.ts` focused; every touched file remains under 500 lines (`chat-bridge.svelte.ts` ~450, `changes.ts` ~345, `connection.ts` ~365, `chat-bridge-changes.svelte.ts` ~375, `mcp.js` ~295).

### Key Technical Decisions & Tradeoffs

1. **Dedicated `update_entity_labels` tool (keep `update_entity` rejecting `field: "labels"`)**:
   - Prevents clients from accidentally wiping unrelated labels via full-array replacement and preserves existing `worker.test.js` / `background.test.ts` contracts.
2. **Add `"./src/labels"` subpath in `packages/schema/package.json`**:
   - Avoids duplicating `MAX_ENTITY_LABEL_CHARS` or `normalizeEntityLabel` inside `apps/workers/mcp-relay/update.js` (and unblocks WS02 `#6565` too). `apps/web/vite.config.ts` does not need editing.
3. **Strict rejection on write (vs WS01's drop-on-read)**:
   - On reads (`WS01`), `normalizeEntityLabels` silently drops malformed legacy frontmatter labels so vaults never break. On writes (`WS03`), both `create_entity` and `update_entity_labels` reject any invalid item explicitly so clients never think an invalid label was saved.
4. **Preserve `entity.visibility` when editing `"hidden"` / `"revealed"` labels**:
   - Matches the locked-in decision and avoids unexpected side effects when managing labels. Because `entity.visibility: "hidden"` takes precedence over labels in `isPlayerSafeEntity`, the tool description states this explicitly so assistants do not assume adding `"revealed"` overrides `hidden: true` on `create_entity` or `status: "draft"`.
5. **Canonical `labels` order in `revisionOf` and `isEditable` guard for `labelsOmitted > 0`**:
   - `revisionOf` hashes `normalizeEntityLabels(note.labels)` (first-seen order, matching `toSharedNote` and `get_entity.labels`). Guarding `isEditable` on `!note.labelsOmitted` prevents permanent `conflict` deadlocks on entries with `> 64` labels.
   - _Tradeoff_: Entities with `> 64` labels cannot be edited via MCP until pagination or a higher cap is added.
6. **Canonical sorted `add`/`remove` for idempotency keys (`canonicalLabelEditPayload`)**:
   - Replaying the same `requestId` with equivalent casing/order (e.g. `["Publishing"]` vs `["publishing"]` or `["a", "b"]` vs `["b", "a"]`) replays cleanly; any semantically different mutation returns `conflict`.
   - For `create_entity`, `repeat()` in `changes.ts` runs `parseCreation(name, sent)` before `sortedJson` so mixed-case retries match the normalised stored `payload`.
7. **Three slices (`18 + 16 + 5`) over one PR or an oversized two-PR split**:
   - Keeps every PR comfortably within `<= 15–20` files, compiles cleanly at every commit, prevents `create_entity` from accepting `labels` before the foreground store persists them, and ships web/SW support before the Worker exposes `update_entity_labels`.
8. **Additive/subtractive `"Apply label change"` on conflict (`useTheirs`)**:
   - Passing live labels as `before` into `vaultLabelWriter` applies ChatGPT's `add`/`remove` delta on top of the user's current labels instead of overwriting unrelated labels the user added while offline.
9. **No-op label edits skip disk write in foreground**:
   - If canonical labels are unchanged after `applyLabelMutation` (and all availability, editing, content-load, and revision checks pass), `vaultLabelWriter` returns `{ status: "saved", id, labels }` without calling `updateEntity` or bumping `updatedAt`.
10. **Native `applyAutoLabels` (`"past"`) interaction**:
    - Because `vault.updateEntity` runs `applyAutoLabels`, adding `"past"` without `end_date` (or removing `"past"` with `end_date`) is overridden by native storage rules; `vaultLabelWriter` returns the true post-save normalised labels from `notes.entities[id].labels`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - RW client reads an entity via `get_entity`, receives `labels` and `revision`, calls `update_entity_labels` with `{ id, add: ["Publishing"], remove: ["old"], revision, requestId }`, receives `{ status: "saved", id, labels }` (foreground) or `{ status: "stored", id, labels, message }` (background), and sees canonical lowercase labels with all unrelated labels/content/lore/title/connections intact on `get_entity`, `search_entities`, and `list_labels`.
  - RW client calls `create_entity` with `labels: ["Publishing", "publishing", "World-Building"]`, persists `["publishing", "world-building"]` in both foreground and background, and sees accurate `list_labels` counts and `hiddenCount` immediately.
  - Background `update_entity_labels` adding `"hidden"` to a visible entity updates `hiddenFromPlayers: true` and increments `hiddenCount` immediately on readback; removing `"hidden"` (when `visibility` is not `"hidden"` and `defaultVisibility` is `"visible"`) restores player visibility.
- **Negative / Error Path**:
  - Missing both `add` and `remove`, or both empty (`[]`), or extra properties (e.g. `{ vault: "other" }`) → `-32602` in `mcp.js` / `status: "invalid"` in engine.
  - `add` and `remove` overlap after trim + lowercase (`add: ["Publishing"]`, `remove: [" publishing "]`) → `-32602` / `status: "invalid"`.
  - Non-string, blank, control-char (`\r`, `\n`, `\0`), `> 64`-char label, non-array, or `> 64` items on either `create_entity.labels` or `update_entity_labels` → `-32602` / `status: "invalid"`.
  - RO/legacy grant calls `tools/list` → `update_entity_labels` omitted; calls `tools/call` → `-32602` `"Unknown tool"`; direct `/read` to `relay.js` → `403`.
  - `update_entity` with `field: "labels"` → still rejected.
  - Stale `revision` after concurrent edit to `labels`, `title`, `content`, or `lore` → `status: "conflict"`.
  - Reused `requestId` with a different payload → `status: "conflict"`.
  - Entity actively open in editor (`editing(id)`) → `status: "editing"` (not cached in `Receipts`, retryable).
  - Guest vault, uninitialised vault, `aiDisabled`, or mid-flight vault switch/revocation → `status: "unavailable"` (or dropped reply); zero mutation written.
  - Transient Durable Object reset during `update_entity_labels` → `504` (never retried by `readThrough`).
  - Thrown storage error → `status: "unknown"` (cached in `Receipts` so retries do not double-run).
- **Cancellation / Edge Cases**:
  - Entity with `visibility: "hidden"` (e.g. created with `hidden: true`) or `status: "draft"` or `kind: "report"`: removing `"hidden"` label or adding `"revealed"` label succeeds on labels without making the entity player-visible (`hiddenFromPlayers: true` remains).
  - Entity with both `"hidden"` and `"revealed"` labels: `"hidden"` takes precedence (`hiddenFromPlayers: true`).
  - Entity with `> 64` labels (`labelsOmitted > 0`): `addRevision` omits `revision` so edits fail closed instead of looping on mismatch.
  - No-op `update_entity_labels` (adding an already-present label or removing an absent label): passes revision/requestId checks, succeeds with unchanged `labels`, skips redundant disk write in foreground.
  - Entity with `end_date` and auto-label `"past"`: native `applyAutoLabels` enforces `"past"`; foreground response returns true persisted labels. Note: `saveLabels` close-after-save idempotency check compares normalised labels against `applyLabelMutation(before.labels, edit)`, so an `end_date` entity modified for `"past"` safely surfaces a conflict rather than falsely assuming completion.
  - Page closes right after saving a background label edit before removing it from `appSettings`: next `ChatBridgeChanges.save()` sees matching canonical labels and marks `"done"` without re-writing.
  - Background `update_entity_labels` followed by `update_entity` (or vice versa) in the same session: each checks the revision produced by the previous `withChanges` view, and app-open reconciliation replays them strictly in order.
  - Background `stored` change where user deleted the entity before opening the app: surfaced as `problem: "missing"` in `ChatBridgeChanges.svelte` with `"Apply label change"` hidden and `"Discard"` available.

---

## 3. Tasks & Execution Sequence (When)

### PR Slice 1: Schema Subpath, `create_entity` Labels & `Snapshot`/`revisionOf` (18 files)

- [ ] **Task 1.1: Tests first — schema** — Add `packages/schema/src/chat-bridge-creation.test.ts` and extend `packages/schema/src/subpath-exports.test.ts` for `"./src/labels"` and `create_entity` optional `labels` (normalisation, dedupe, `[]`, invalid elements, control chars, length/item caps).
- [ ] **Task 1.2: Schema changes** — Add `"./src/labels"` in `packages/schema/package.json` and extend `packages/schema/src/chat-bridge-creation.ts` (`creationTools` + `parseCreation`).
- [ ] **Task 1.3: Tests first — engine** — Update `packages/chat-bridge-engine/tests/{edits,creations,background,connection}.test.ts` for `Snapshot.labels`, `revisionOf` invalidation on label changes, `labelsOmitted` omitting `revision`, `create_entity` `labels` readback + `hiddenCount`, and mixed-case `requestId` replay.
- [ ] **Task 1.4: Engine changes** — Update `packages/chat-bridge-engine/src/edits.ts` (`Snapshot`, `revisionOf`, `addRevision`, `isEditable`, `NoteEdits.save`) and `packages/chat-bridge-engine/src/changes.ts` (`applyEntry`, `planEdit`, `repeat`).
- [ ] **Task 1.5: Tests first — web & relay** — Update `apps/web/src/lib/stores/{chat-bridge-create,chat-bridge-write,chat-bridge-changes.contract}.test.ts`, `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts`, and `apps/workers/mcp-relay/worker.test.js`.
- [ ] **Task 1.6: Web store updates** — Update `apps/web/src/lib/stores/{chat-bridge-create.ts,chat-bridge-write.ts,chat-bridge-changes.svelte.ts}`.
- [ ] **Task 1.7: Slice 1 review & verification gate** — Run `codex-review` on `git diff origin/staging...HEAD`, fix findings, record stamp, and run Section 4 commands for Slice 1.

### PR Slice 2: `update_entity_labels` Engine, Web Stores, SW & Conflict UI (16 files)

- [ ] **Task 2.1: Tests first — engine** — Create `packages/chat-bridge-engine/tests/label-edits.test.ts` and update `packages/chat-bridge-engine/tests/{background,connection}.test.ts` for `parseLabelEdit`, `applyLabelMutation`, `NoteLabelEdits`, background `stored`/readback/`hiddenCount`, visibility precedence, concurrent conflicts, and reconnect replay.
- [ ] **Task 2.2: Engine implementation** — Create `packages/chat-bridge-engine/src/label-edits.ts`; update `changes.ts`, `types.ts`, `connection.ts`, and `index.ts`.
- [ ] **Task 2.3: Tests first — web stores & UI** — Update `apps/web/src/lib/stores/{chat-bridge-write,chat-bridge-changes.contract}.test.ts` and `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts` for `vaultLabelWriter`, `saveLabels`, `useTheirs` additive merge, close-after-save idempotency, `"hidden"`/`"revealed"` vs `visibility: "hidden"`, `"past"` auto-label, and conflict/missing UI.
- [ ] **Task 2.4: Web store, SW & UI implementation** — Update `chat-bridge-write.ts`, `chat-bridge-changes.svelte.ts`, `chat-bridge.svelte.ts`, `apps/web/src/lib/service-worker/chat-answers.ts`, and `apps/web/src/lib/components/settings/ChatBridgeChanges.svelte`.
- [ ] **Task 2.5: Slice 2 review & verification gate** — Run `codex-review` on `git diff origin/staging...HEAD`, fix findings, record stamp, and run Section 4 commands for Slice 2.

### PR Slice 3: Relay Exposure & Rollout (5 files)

- [ ] **Task 3.1: Tests first — relay** — Update `apps/workers/mcp-relay/{worker.test.js,relay.test.js,smoke.mjs}` for 7 RW tools / 3 RO legacy tools, `update_entity_labels` E2E foreground & background, RO `403`/`-32602`, no-retry `504`, overlap/invalid rejections, and `update_entity` `field: "labels"` still rejected.
- [ ] **Task 3.2: Relay plumbing** — Add `updateLabelsTool` and `encodeLabelEdit` to `apps/workers/mcp-relay/update.js`; wire RW-only exposure and `encodeWrite` in `apps/workers/mcp-relay/mcp.js`.
- [ ] **Task 3.3: Slice 3 review & verification gate** — Run `codex-review` on `git diff origin/staging...HEAD`, fix findings, record stamp, and run Section 4 commands for Slice 3.
- [ ] **Task 3.4: Rollout & connector schema refresh** — Confirm Slices 1–2 are deployed to staging web/SW before deploying `mcp-relay` from Slice 3, then refresh the connector schema in ChatGPT and verify `create_entity` (with `labels`) and `update_entity_labels` on the publishing vault.

---

## 4. Verification Gate

Run per slice after implementation (impacted-only, never full-repo suites):

```bash
# Impacted-only tests
bun run test:changed

# Explicit cross-workspace / non-auto-selected checks
bun test scripts/package-side-effects.test.ts          # Slice 1
bun test packages/schema/src/subpath-exports.test.ts   # Slice 1
bun run --filter @codex/mcp-relay test                 # Slices 1 & 3
# In apps/web (Slices 1 & 2):
bunx vitest run src/lib/stores/chat-bridge.test.ts src/lib/service-worker/chat-answers.contract.test.ts

# Impacted lint and scoped type-checks
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error  # inside apps/web

# Fallow audit (0 introduced findings)
bun run fallow:audit

# Pre-PR review & stamp (Sweeps 0–8 on git diff origin/staging...HEAD)
bun scripts/codex-review-stamp.mjs
```

> Note: `apps/workers/mcp-relay/smoke.mjs` requires local Playwright/Chromium and an isolated local Worker (`PILOT_SECRET` >= 32 chars) and should be explicitly reported as run or skipped in the PR summary.
