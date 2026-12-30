# MCP: Revision-Safe Entity Alias Creation & Updates Mini-Spec

**Issue**: [#6749](https://github.com/eserlan/Codex-Cryptica/issues/6749) (Slice 2 of Epic [#6747](https://github.com/eserlan/Codex-Cryptica/issues/6747): MCP entity alias management and rename continuity)
**Depends on**: PR [#6755](https://github.com/eserlan/Codex-Cryptica/pull/6755) (`origin/feat/6748-mcp-alias-reads-search`, commit `a0d4fbae3` — `packages/schema/src/aliases.ts`, `packages/chat-bridge-engine/src/aliases.ts`, alias-aware `search_entities` and `get_entity`)
**Status**: Ready for implementation

---

## 1. Specification (What & Why)

### Problem Statement

PR [#6755](https://github.com/eserlan/Codex-Cryptica/pull/6755) (`#6748`) exposed normalised entity `aliases` on `get_entity` and added alias-aware matching and ambiguity detection to `search_entities`. However, connected read-write MCP clients still cannot supply initial aliases when calling `create_entity`, nor safely add or remove aliases on an existing entity. In addition, `Snapshot`, `revisionOf`, and `isEditable` do not yet include `aliases` or `aliasesOmitted`, so concurrent alias changes cannot invalidate stale write revisions and entries with more than `16` aliases are not guarded against partial-snapshot edits.

This feature extends `create_entity` with optional `aliases?: string[]` and adds a dedicated read-write `update_entity_aliases` tool (`{ id, revision, requestId, add?, remove? }`) mirroring `update_entity_labels` conventions. Both reuse `normalizeEntityAlias`, `normalizeEntityAliasKey`, and `normalizeEntityAliases` from `packages/schema/src/aliases.ts`, enforce strict write validation without silently overwriting existing alias display casing, protect whole-entity revisions, guarantee `requestId` idempotency, preserve unrelated fields/IDs/graph edges, gate on read-write authorisation and multi-vault scope, and support foreground, inactive-vault, and background service-worker paths.

### Scope & Boundaries

- **In Scope**:
  - Export `"./src/aliases"` in `packages/schema/package.json` so `apps/workers/mcp-relay` imports `MAX_ENTITY_ALIAS_CHARS`, `normalizeEntityAlias`, `normalizeEntityAliasKey`, and `normalizeEntityAliases` without duplicating validation logic.
  - Extend `create_entity` in `packages/schema/src/chat-bridge-creation.ts` (`creationTools` and `parseCreation`) with optional `aliases?: string[]` (up to `MAX_CREATION_ALIASES = 16`, each valid via `normalizeEntityAlias`, deduplicated by `normalizeEntityAliasKey` preserving first-seen display casing, strictly rejecting any invalid element rather than silently dropping it).
  - Persist initial `aliases` in foreground (`chat-bridge-create.ts`), inactive multi-vault (`chat-bridge-vault-access.ts` `executeCreateEntity`), and background (`packages/chat-bridge-engine/src/changes.ts` `applyEntry` + `chat-bridge-changes.svelte.ts` `saveEntry` reconciliation).
  - Include canonical `aliases: string[]` in `Snapshot` and `revisionOf` (`packages/chat-bridge-engine/src/edits.ts`, `changes.ts`, `chat-bridge-write.ts`, `chat-bridge-changes.svelte.ts`), and omit `revision` in `addRevision` when `aliasesOmitted > 0` (matching `labelsOmitted > 0`).
  - Add read-write tool `update_entity_aliases` across `packages/chat-bridge-engine` (`src/alias-edits.ts`, `changes.ts`, `types.ts`, `connection.ts`, `index.ts`), `apps/web` (foreground writer, inactive multi-vault writer, background service worker, app-open reconciliation, and `ChatBridgeChanges.svelte` conflict UI), and `apps/workers/mcp-relay` (`update.js`, `mcp.js`, `scope.js`, tests, `smoke.mjs`).
  - Enforce native alias semantics:
    - **Normalisation**: trim, NFC-compose, collapse internal whitespace runs to a single space, reject empty/blank strings, non-strings, control characters (`[\r\n\0]`), and strings exceeding `MAX_ENTITY_ALIAS_CHARS` (`240`).
    - **Duplicates & casing**: preserve display casing; deduplicate case/whitespace/NFC-insensitively (`normalizeEntityAliasKey`); never silently overwrite an existing alias's display casing when `add` supplies the same key in different casing.
    - **Overlap**: reject any request where `add` and `remove` contain the same normalised key.
    - **Bounds**: cap `create_entity.aliases`, `add`, `remove`, and the resulting post-mutation alias list at `MAX_ENTITY_ALIASES = 16` so MCP never creates an entity that immediately fails `isEditable` (`aliasesOmitted > 0`).
    - **Cross-entity collisions**: follow native Vault semantics (`EntitySchema`, `AliasInput.svelte`), which allow two entities to share an alias without overwriting either entity; never reject or mutate another entity.
  - Preserve unrelated fields (`title`, `content`, `lore`, `labels`, `parent`, `visibility`, `status`, `images`, `metadata`), entity `id`, and all graph `connections` / containment edges.
  - Enforce read-write authorisation (`canWrite && scope.includes("vault:write")`, multi-vault `WRITE_TOOL_NAMES` in `scope.js`, absent from `READS` in `relay.js`), revision conflict checks, `requestId` idempotency, and accurate `saved` / `stored` responses.
  - Support rollout ordering: PR Slices 1 and 2 (schema, engine, web, service worker) land before Slice 3 exposes `update_entity_aliases` in `apps/workers/mcp-relay`.

- **Out of Scope**:
  - Automatic alias addition during `update_entity` rename (`field: "title"`) — deferred to a later slice of Epic `#6747`.
  - Bulk alias editing across multiple entities or global alias renaming/merging.
  - Rewriting in-text mentions or connections when aliases change.
  - Changing native UI alias components (`AliasInput.svelte`, `EntitySchema`) or introducing a global cross-entity uniqueness constraint.
  - Modifying `update_entity` to accept `field: "aliases"` (it stays rejected to prevent full-list clobbering).
  - Modifying internal Oracle vault tools in `packages/ai-engine/`.
  - Updating `apps/workers/mcp-relay/README.md` or `fixture.txt` (follow-up once Epic `#6747` finishes).
  - New IndexedDB stores/versions, OPFS layout changes, or public discovery pages (Constitution XIII does not apply).

### Acceptance Criteria

- [ ] `create_entity` accepts optional `aliases?: string[]` (0–16 items):
  - Rejects non-arrays, `> 16` items, non-strings, empty/whitespace-only entries, control characters (`[\r\n\0]`), and entries exceeding `MAX_ENTITY_ALIAS_CHARS` (`240`) — invalid entries are never silently dropped on write.
  - Normalises valid entries with `normalizeEntityAlias` and deduplicates by `normalizeEntityAliasKey` preserving first-seen display casing.
  - Omits `aliases` from the parsed `Creation` when omitted by the caller (preserving backwards compatibility).
  - Persists initial `aliases` in foreground (`vaultCreator`), inactive multi-vault (`executeCreateEntity`), and background (`applyEntry` → `withChanges` → `ChatBridgeChanges.save()`), and reflects them immediately in `get_entity` and alias-aware `search_entities`.
  - Replaying the same `requestId` with equivalent whitespace/NFC variants replays `saved`/`stored`; reusing `requestId` with different display casing or different aliases returns `conflict`.
- [ ] `Snapshot`, `revisionOf`, and `isEditable` include canonical `aliases`:
  - Changing an entity's aliases invalidates prior revisions and returns `conflict` on subsequent `update_entity`, `update_entity_labels`, `move_entity`, and `update_entity_aliases` calls.
  - Legacy unnormalised or duplicate aliases on disk normalise via `normalizeEntityAliases` so they match `get_entity.aliases` and do not cause false conflicts.
  - Entries with `aliasesOmitted > 0` (`> 16` aliases) omit `revision` in `addRevision` so MCP clients fail closed instead of editing against a truncated snapshot.
- [ ] `update_entity_aliases` input validation (`encodeAliasEdit` in `mcp-relay` and `parseAliasEdit` in `chat-bridge-engine`):
  - Accepts `{ id, revision, requestId, expectedVaultId?, add?, remove? }` with `additionalProperties: false`.
  - Requires `id`, `revision`, and `requestId` as trimmed, non-blank strings of `1..300` chars with no control characters (`expectedVaultId`, when present, must pass `parseExpectedVaultId`).
  - `add` and `remove`, when present, must be arrays of `<= 16` strings, each valid via `normalizeEntityAlias`.
  - Rejects empty requests (neither `add` nor `remove` supplied, or both empty after normalisation).
  - Rejects any overlap between `add` and `remove` by `normalizeEntityAliasKey` (e.g. `add: ["The Shadow"]`, `remove: ["  the  shadow "]`).
  - Rejects any mutation whose resulting deduplicated alias list exceeds `MAX_ENTITY_ALIASES` (`16`).
- [ ] `update_entity_aliases` mutation semantics:
  - Removes entries whose `normalizeEntityAliasKey` matches any key in `remove`.
  - Appends entries from `add` whose `normalizeEntityAliasKey` is not already present (preserving existing display casing on already-present keys — zero silent overwrite).
  - Adding an already-present alias or removing an absent alias succeeds idempotently (after passing authorisation, editing, content-load, revision, and `requestId` checks).
  - Preserves unrelated aliases, entity `id`, `title`, `content`, `lore`, `labels`, `parent`, `visibility`, `status`, `images`, `metadata`, and all graph `connections`.
  - Allows cross-entity shared aliases per native Vault semantics without rejecting or altering any other entity.
  - Foreground response: `{ status: "saved", id, aliases }` (returns immediately without disk write when canonical list is unchanged; otherwise persists immediately via `updateEntity(id, { aliases, content: live.content ?? "" })`).
  - Inactive multi-vault response: `{ status: "saved", id, aliases }` (writes OPFS + Dexie cache under `withVaultWriteLock`, invalidates snapshot).
  - Background response: `{ status: "stored", id, aliases, message }` (reflected immediately in subsequent `get_entity` and `search_entities` reads via `withChanges` and reconciled cleanly on app open).
- [ ] Authorisation, scope, and idempotency:
  - Exposed in `tools/list` **only** for RW grants (`canWrite: true` and `vault:write`); RO/legacy grants receive `-32602 "Unknown tool"` in `mcp.js` and `403` in `relay.js`.
  - Listed in `WRITE_TOOL_NAMES` in `apps/workers/mcp-relay/scope.js` and absent from `READS` in `relay.js` (`PROBE` before awake-tab forwarding, `changes` queue for SW, `504` no-retry on DO reset).
  - Replaying the same `requestId` + same canonical payload (`canonicalAliasEditPayload`) replays the earlier outcome (`saved` or `stored`, including `aliases`) without re-running the mutation; reusing `requestId` with a different payload returns `conflict`.
  - Non-mutating outcomes (`editing`, `conflict`, `unavailable`, `invalid`) are evicted from `Receipts` so callers may retry.
- [ ] Conflict & reconciliation UI:
  - `ChatBridgeChanges.svelte` displays clashing or missing `kind: "aliases"` items with `"+alias"` / `"-alias"` diff lines, `"Apply alias change"` (additive/subtractive against live aliases, preserving unrelated user edits), `"Copy text"`, and `"Discard"` (hiding `"Apply alias change"` when `problem === "missing"`).
  - Close-after-save idempotency marks `kind: "aliases"` `"done"` when live aliases already match `applyAliasMutation(before.aliases, edit)`.
- [ ] GM-only secrecy rules:
  - Aliases on hidden entries (`visibility: "hidden"`, `status: "draft"`, `kind: "report"`, or `"hidden"` label) remain readable/editable only by the authorised GM connection and never leak via `connections` or unauthenticated paths; `hiddenFromPlayers` stays intact.
- [ ] Test coverage:
  - Empty, invalid (blank, non-string, control char, `> 240` chars, `> 16` items, post-mutation `> 16`, extra keys), duplicate (within `add`, within `remove`, already-present with different casing), overlap, cross-entity collision, stale revision, `aliasesOmitted > 0`, `editing`, guest/unavailable, RO/scope refusal, and `requestId` replay/mismatch tests across unit + real IndexedDB cross-layer contract tests.

---

## 2. Technical Plan (How & Where)

### Architecture & PR Slice Budget

The full cross-layer feature touches **33–35 files** across four boundaries (`packages/schema`, `packages/chat-bridge-engine`, `apps/web`, and `apps/workers/mcp-relay`), matching the footprint of `#6566` (`update_entity_labels`, which shipped as 3 slices of `18 + 16 + 5` files). Per the `AGENTS.md` / `.skillagen/mini-spec.md` PR size rule (`<= 15–20` non-mechanical files, one UI/persistence surface per PR, web/SW shipped before Worker advertisement), Section 3 splits execution into **3 sequential, independently mergeable PR slices** once PR `#6755` lands on `staging`:

- **PR Slice 1 — Schema Subpath, `create_entity.aliases`, & `Snapshot`/`revisionOf` (19 files, 0 UI, 0 migrations, ~350 added lines)**: Exports `"./src/aliases"`, adds optional `aliases` to `create_entity` end-to-end (including `executeCreateEntity` in `chat-bridge-vault-access.ts`), adds `aliases` to `Snapshot`/`revisionOf` and `aliasesOmitted > 0` to `isEditable`, and updates existing `Snapshot` test fixtures.
- **PR Slice 2 — `update_entity_aliases` Engine, Web Stores, Multi-Vault, SW & Conflict UI (19 files, 1 UI component, 0 migrations, ~700 added lines)**: Adds `alias-edits.ts`, `changes.ts`/`connection.ts`/`types.ts`/`index.ts` routing, `vaultAliasWriter`, `createInactiveVaultCommitAliases`, `ChatBridgeChanges` reconciliation + UI, SW `DONE.aliases`, and real IndexedDB cross-layer contract tests.
- **PR Slice 3 — Relay Exposure & Rollout (6 files, 0 UI, 0 migrations, ~260 added lines)**: Adds `updateAliasesTool` and `encodeAliasEdit` in `apps/workers/mcp-relay`, registers `"update_entity_aliases"` in `scope.js` `WRITE_TOOL_NAMES`, updates `mcp.js`, `worker.test.js`, `relay.test.js`, and `smoke.mjs`.

> **Note on file counts**: Slices 1 and 2 are right at the `<= 20` file mark (including co-located test files and small mechanical `aliases: []` updates on existing `Snapshot` fixtures). If Slice 2 grows beyond 20 non-mechanical files during implementation, split `chat-bridge-vault-access.ts` + `chat-bridge-inactive-source.ts` (+ their tests) into a tiny Slice 2b before Slice 3.

#### Affected Packages / Files

**PR Slice 1 — Schema Subpath, `create_entity.aliases` & `Snapshot.aliases`/`revisionOf` (19 files)**

1. `packages/schema/package.json`: Add `"./src/aliases": "./src/aliases.ts"` to `exports`.
2. `packages/schema/src/subpath-exports.test.ts`: Assert `"./src/aliases"` resolves `MAX_ENTITY_ALIAS_CHARS`, `normalizeEntityAlias`, `normalizeEntityAliasKey`, and `normalizeEntityAliases`.
3. `packages/schema/src/chat-bridge-creation.ts`: Import `MAX_ENTITY_ALIAS_CHARS`, `normalizeEntityAlias`, `normalizeEntityAliases` from `./aliases`; add `MAX_CREATION_ALIASES = 16` and `aliasesRule` to `create_entity`; split `accepts` array branch by field (`field === "aliases"` → `acceptsAliases`, `field === "labels"` → `acceptsLabels`); normalise `command.aliases` in `parseCreation` when present (omitting when absent).
4. `packages/schema/src/chat-bridge-creation.test.ts`: Add unit tests for `create_entity.aliases` (normalisation, display-casing preservation, dedupe by key, `[]`, omitted, non-array, control chars, `> 240` chars, `> 16` items).
5. `packages/chat-bridge-engine/src/edits.ts`: Add `aliases: string[]` to `Snapshot`; include `normalizeEntityAliases(aliases)` in `revisionOf` and `addRevision`; reject `aliasesOmitted > 0` in `isEditable`; pass `aliases: normalizeEntityAliases(aliases)` in `NoteEdits.save` and `StructuredNoteEdits.save`.
6. `packages/chat-bridge-engine/src/changes.ts`: In `applyEntry`, persist `normalizeEntityAliases(command.aliases)` when non-empty; in `readBefore`, include `aliases: note.aliases` in returned `Snapshot`. (`repeat()` already calls `parseCreation` for `create_entity`.)
7. `packages/chat-bridge-engine/tests/edits.test.ts`: Add `aliases` to fixtures; verify alias changes invalidate `revision`, legacy unnormalised/duplicate aliases match, and `aliasesOmitted: 1` omits `revision`.
8. `packages/chat-bridge-engine/tests/creations.test.ts`: Test `create_entity` with valid/mixed-case/whitespace/duplicate/invalid `aliases` and `requestId` replay vs casing-mismatch conflict.
9. `packages/chat-bridge-engine/tests/background.test.ts`: Test background `create_entity` with `aliases` reflected immediately in `get_entity` and alias-aware `search_entities`, plus replay vs conflict.
10. `packages/chat-bridge-engine/tests/connection.test.ts`: Update `readNote` fixtures if needed and assert `create_entity` forwards normalised `aliases`.
11. `apps/web/src/lib/stores/chat-bridge-create.ts`: In `initialFields(cmd)`, include `aliases` via `normalizeEntityAliases(cmd.aliases)` when non-empty.
12. `apps/web/src/lib/stores/chat-bridge-create.test.ts`: Test initial `aliases` normalised/deduplicated/persisted and omitted when empty.
13. `apps/web/src/lib/stores/chat-bridge-write.ts`: Export `sameAliases(a, b)` comparing exact `normalizeEntityAliases` output (display casing + order); include `sameAliases(live.aliases, before.aliases)` in `matchesBefore`.
14. `apps/web/src/lib/stores/chat-bridge-write.test.ts`: Add `aliases` to `before`/`live` fixtures; verify alias drift triggers `conflict` and duplicate legacy aliases do not falsely conflict.
15. `apps/web/src/lib/stores/chat-bridge-changes.svelte.ts`: Pass `aliases: normalizeEntityAliases(live.aliases)` into `applyTheirs`'s `before` snapshot; compare `sameAliases(live.aliases, command.aliases)` in `saveEntry`'s `isSame`.
16. `apps/web/src/lib/services/chat-bridge-vault-access.ts`: In `executeCreateEntity`, replace hardcoded `aliases: []` with `aliases: normalizeEntityAliases(command.aliases)`.
17. `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts`: Add `aliases: []` to `edit.before` / `move.before` fixtures.
18. `apps/web/src/lib/services/chat-bridge-vault-access.test.ts`: Add `aliases` to `Snapshot` literals; verify inactive-vault `create_entity` persists `aliases`.
19. `apps/workers/mcp-relay/worker.test.js`: Test `create_entity` with valid `aliases` (forwarded and normalised) and invalid `aliases` (`-32602`).

_(Mechanical 1-line check: verify `apps/web/src/lib/services/chat-bridge-inactive-source.contract.test.ts:510` compiles with `aliases: hero.aliases ?? []` — include in Slice 1 if `svelte-check` flags it.)_

**PR Slice 2 — `update_entity_aliases` Engine, Web Stores, Multi-Vault, SW & Conflict UI (19 files)**

1. `packages/chat-bridge-engine/src/alias-edits.ts` _(new)_: Define `AliasEdit`, `AliasEditResult`, `CommitAliases`, `parseAliasEdit(value)`, `applyAliasMutation(existing, edit)`, `hasAliasBoundOverflow(existing, edit)`, `canonicalAliasEditPayload(edit)`, and `NoteAliasEdits` (reusing `MAX_ENTITY_ALIASES` from `./aliases` and `isValidBridgeKey`, `parseJsonObject`, `StructuredNoteEdits` from `./edits`).
2. `packages/chat-bridge-engine/src/changes.ts`: Add `kind: "aliases"` (`{ kind: "aliases"; before: Snapshot; edit: AliasEdit; afterAliases: string[] }`) to `StoredChange`; add `applyAliases` (inside `withChanges`) and `planAliases` (checking post-mutation `<= MAX_ENTITY_ALIASES` bound); route `"update_entity_aliases"` in `planCommand`, `idOf`, `stored` (returning `{ status: "stored", id, aliases, message }`), and `CANONICAL_PAYLOADS`.
3. `packages/chat-bridge-engine/src/types.ts`: Add optional `commitAliases?: CommitAliases` to `BridgeDependencies`.
4. `packages/chat-bridge-engine/src/connection.ts`: Add `aliasEdits?: NoteAliasEdits` to `Attempt`; initialise in `setPermissions` when `canWrite && commitAliases`; route `name === "update_entity_aliases" && attempt.aliasEdits` in `dispatch`.
5. `packages/chat-bridge-engine/src/index.ts`: Export `applyAliasMutation`, `type AliasEdit`, `type AliasEditResult`, `type CommitAliases`.
6. `packages/chat-bridge-engine/tests/alias-edits.test.ts` _(new)_: Unit tests for `parseAliasEdit` (add-only, remove-only, both, empty/both-empty, key-insensitive overlap, extra keys, control chars, `> 240` chars, `> 16` items, `expectedVaultId`), `applyAliasMutation` (preserves unrelated aliases & existing display casing, removes by key, deduplicates), and `NoteAliasEdits` (single-use revision, replay vs casing/payload mismatch conflict, `editing` retryable, revocation, thrown error → `unknown`).
7. `packages/chat-bridge-engine/tests/background.test.ts`: Test background `update_entity_aliases` (`stored` with `aliases`, immediate `get_entity` + alias-search readback, cross-entity collision allowed without mutating other entity, post-mutation `> 16` rejected, concurrent conflict against title/content/lore/labels/aliases/parent, replay vs conflict, overlap rejected, RO/invalid cases).
8. `packages/chat-bridge-engine/tests/connection.test.ts`: Test `update_entity_aliases` across reconnect with `requestId` replay/conflict and refusal when `canWrite` is absent/false.
9. `apps/web/src/lib/stores/chat-bridge-write.ts`: Export `vaultAliasWriter(notes, editing, expectedVaultId): CommitAliases` reusing `prepareWrite`; reject post-mutation `> MAX_ENTITY_ALIASES` (`16`) with `{ status: "invalid" }`; skip disk write when `sameAliases(liveAliases, nextAliases)`; persist immediately with `{ aliases: nextAliases, content: prep.live.content ?? "" }`; return true persisted `normalizeEntityAliases(persisted?.aliases ?? nextAliases)`.
10. `apps/web/src/lib/stores/chat-bridge-write.test.ts`: Tests for `vaultAliasWriter` (add/remove preserving unrelated fields/edges/display casing, no-op skips `updateEntity`, post-mutation `> 16` invalid, conflict on title/content/lore/labels/aliases/parent, editing, guest/vault switch).
11. `apps/web/src/lib/stores/chat-bridge-changes.svelte.ts`: Add `writeAliases` to `ChatBridgeChangesDependencies` and `defaults()`; add `saveAliases` (with close-after-save idempotency checking `sameAliases(live.aliases, applyAliasMutation(before.aliases, edit))`); extend `useTheirs` / `applyTheirs` for `kind: "aliases"` (applying delta on live aliases so unrelated concurrent user alias edits are preserved, and returning `invalid` as error toast).
12. `apps/web/src/lib/stores/chat-bridge.svelte.ts`: Add `writeAliases: CommitAliases` dep + default + `commitAliases` wrapper (with `isAllowed() && current()` check and info notification `${client} updated aliases on ${before.title}.`).
13. `apps/web/src/lib/stores/chat-bridge.test.ts`: Add `writeAliases` mock to `setup()` and test `commitAliases` guard/notification.
14. `apps/web/src/lib/services/chat-bridge-vault-access.ts`: Export `createInactiveVaultCommitAliases(envelope, deps): CommitAliases` mirroring `createInactiveVaultCommitLabels` (using `runLockedVaultMutation`, `verifyLiveRevision`, `MAX_ENTITY_ALIASES` check, no-op skip, and `persistInactiveEntityWrite`).
15. `apps/web/src/lib/services/chat-bridge-inactive-source.ts`: Wire `commitAliases` wrapper alongside `commitLabels`/`commitMove` (checking `!released`, invalidating snapshot on `saved`).
16. `apps/web/src/lib/service-worker/chat-answers.ts`: Add `aliases: "updated aliases on"` to `DONE`.
17. `apps/web/src/lib/components/settings/ChatBridgeChanges.svelte`: Support `kind: "aliases"` in `explain`, `canRetry`, `textOf` (`+alias` / `-alias` lines), `headingOf` (`${change.title} (aliases)`), and `applyLabelFor` (`"Apply alias change"` when not `missing`).
18. `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts`: Tests for clashing and missing `kind: "aliases"` items, `"Apply alias change"`, `"Copy text"`, and `"Discard"`.
19. `apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts`: Real IndexedDB cross-layer contract tests covering background `update_entity_aliases` → `get_entity`/alias-`search_entities` readback → `ChatBridgeChanges.save()` reconciliation, chaining with `update_entity`, conflict + `useTheirs` preserving unrelated user aliases, discard, close-after-save idempotency, and hidden-entry secrecy (`hiddenFromPlayers: true` preserved).

**PR Slice 3 — Relay Exposure & Rollout (6 files)**

1. `apps/workers/mcp-relay/update.js`: Import `MAX_ENTITY_ALIAS_CHARS`, `normalizeEntityAlias`, `normalizeEntityAliasKey`, `normalizeEntityAliases` from `"schema/src/aliases"`; export `updateAliasesTool` (with `readOnlyHint: false`, `destructiveHint: true`, `openWorldHint: false`, `additionalProperties: false`, explicit description covering casing preservation, overlap rejection, `16`-alias cap, and cross-entity sharing) and `encodeAliasEdit(args)`.
2. `apps/workers/mcp-relay/scope.js`: Add `"update_entity_aliases"` to `WRITE_TOOL_NAMES` so multi-vault admission enforces `read_write` scope and `expectedVaultId`.
3. `apps/workers/mcp-relay/mcp.js`: Import `updateAliasesTool` and `encodeAliasEdit`; add to `WRITE_TOOLS`, `WRITE_ENCODERS`, `FILLED_IN` (see Decision #1 below), and `tools/list` write array (RW-only).
4. `apps/workers/mcp-relay/worker.test.js`: Update RW `tools/list` expectation (and keep RO unchanged); add E2E foreground/background tests for `update_entity_aliases` (RW success, RO `-32602`, overlap/invalid/duplicate/bounds `-32602`, stale revision & replay vs conflict, `update_entity` with `field: "aliases"` still rejected, `withVaultField` multi-vault checks).
5. `apps/workers/mcp-relay/relay.test.js`: Add `"update_entity_aliases"` to RO `403`, `PROBE` awake-tab forwarding, and `504` no-retry DO-reset `it.each` matrices.
6. `apps/workers/mcp-relay/smoke.mjs`: Update `tools/list` assertion to include `"update_entity_aliases"` after `"update_entity_labels"`.

#### Verified Unchanged Files

- `apps/workers/mcp-relay/relay.js`: `READS` stays `new Set(["get_entity", "search_entities", "list_labels"])` (plus image reads), so `update_entity_aliases` is automatically treated as a write.
- `apps/web/src/lib/stores/vault/entities.ts`: `createEntity` spreads `...initialData`, preserving `aliases` intact.
- `apps/web/src/lib/stores/vault/entity-write-mutations.ts`: `updateEntity` passes `aliases` through and saves immediately when `content` is included (`hasLongFormUpdate`).
- `apps/web/src/lib/stores/vault/entity-db.ts` and `apps/web/src/lib/services/cache-mapping.ts`: `GraphEntityRecord` already persists `aliases`.
- `apps/web/src/lib/components/labels/AliasInput.svelte`: Native UI stays unchanged.

#### Blast-Radius Caller & Test Check

- `apps/web/src/lib/services/chat-bridge-inactive-source.contract.test.ts`: Check `Snapshot` literal at line 510 in Slice 1 and verify `opened.commitAliases` is `undefined` for read-only grants in Slice 2; run explicitly in Verification Gate.
- `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`: Unchanged until Slice 2/optional test addition; run explicitly in Slices 1–2 Verification Gate.
- `scripts/package-side-effects.test.ts`: Unchanged; run explicitly in Slice 1 Verification Gate because `packages/schema/package.json` and `chat-bridge-creation.ts` change.
- `apps/workers/mcp-relay/multi-vault-scope.contract.test.js`: Run explicitly in Slice 3 Verification Gate because `scope.js` changes.
- `packages/chat-bridge-engine/tests/scope.test.ts`, `move-edits.test.ts`, `label-edits.test.ts`: Unchanged logic; run explicitly in Slices 1–2 Verification Gate because `revisionOf` and `Snapshot` change.

#### Data Contracts & State Flow

- **No database migration, no new IndexedDB store/version, no OPFS layout change, no new `localStorage` key.**
- **Wire Contracts**:
  - `create_entity` input: `{ requestId, title, type?, content?, gmOnlyLore?, parentId?, hidden?, labels?: string[], aliases?: string[] }`.
  - `update_entity_aliases` internal/engine input: `{ id, revision, requestId, expectedVaultId?, add?: string[], remove?: string[] }` (see Decision #1 for whether `revision`/`requestId` are omitted from the advertised MCP `inputSchema` via `FILLED_IN`).
  - `update_entity_aliases` foreground / inactive-vault reply: `{ status: "saved", id, aliases }` or `{ status: "invalid" | "editing" | "conflict" | "unavailable" | "unknown" }`.
  - `update_entity_aliases` background reply: `{ status: "stored", id, aliases, message }` or `{ status: "invalid" | "conflict" | "unavailable", message }`.
- **Whole-Entity Revision**:
  - `Snapshot`: `{ id, title, content, gmOnlyLore?: string, labels: string[], aliases: string[], parentId: string | null }`.
  - `revisionOf`: SHA-256 of `JSON.stringify([id, title, content, lore, normalizeEntityLabels(labels), normalizeEntityAliases(aliases), normalizeParentId(parentId)])`.
- **UI State Flow**: `ChatBridgeChanges.problems` (`$state.raw<StoredChange[]>`) surfaces `kind: "aliases"` conflicts/missing items in `ChatBridgeChanges.svelte`; `"Apply alias change"` calls `chatBridgeChanges.useTheirs(change)`, which loads content, verifies not editing, applies `add`/`remove` on live aliases (preserving unrelated concurrent user edits and existing display casing), saves immediately, and clears the row from `entityDb.appSettings`.

#### UI Conventions (`ChatBridgeChanges.svelte`)

- Svelte 5 Runes (`$props()`, `$state()`) — unchanged component pattern.
- Existing Tailwind 4 semantic chrome tokens (`bg-chrome-surface`, `bg-chrome-bg`, `border-chrome-border`, `text-chrome-text`, `text-chrome-muted`, `hover:border-chrome-accent`, `focus-visible:ring-chrome-accent`).
- No `lucide-svelte` imports (accessible text buttons and `<details>`).

#### Constitution Alignment

- **I (Library-First)**: Validation/normalisation in `packages/schema/src/aliases.ts`, edit/idempotency/background merge in `packages/chat-bridge-engine`, thin store/SW/UI/relay adapters.
- **II (TDD)** & **X (Coverage)**: Test-first unit + real IndexedDB cross-layer contract tests covering success, invalid, duplicate, overlap, stale, replay, cancellation, and secrecy paths.
- **III (Simplicity & YAGNI)**: Reuses `normalizeEntityAlias`, `normalizeEntityAliasKey`, `normalizeEntityAliases`, `MAX_ENTITY_ALIASES`, `StructuredNoteEdits`, `Receipts`, `revisionOf`, and native `createEntity`/`updateEntity`.
- **V (Privacy)**: Vault-scoped, RW-grant-gated, guest-excluded, `aiDisabled`-gated, multi-vault `WRITE_TOOL_NAMES` enforced; no relay logging or caching of alias text.
- **VIII (DI)**: Constructor/parameter injection (`commitAliases`, `writeAliases`, `editing`).
- **XIII (Discovery Intent Governance)**: N/A (no public discovery page).
- **XIV (Bounded Responsibility)**: New pure module `alias-edits.ts` (~180 lines) keeps `edits.ts` focused; additions to larger files (`edits.ts`, `changes.ts`, `connection.ts`, `chat-bridge.svelte.ts`, `chat-bridge-vault-access.ts`, `mcp.js`) are surgical (~15–45 lines each).

### Key Technical Decisions & Open Design Choices

1. **`revision` & `requestId` in `update_entity_aliases` advertised schema (Open Choice — Recommended: follow `FILLED_IN` convention)**:
   - Issue `#6749` names `update_entity_aliases(id, revision, requestId, add, remove)`.
   - Current repo convention (`#6647`, `apps/workers/mcp-relay/fill-in.js`) omits `revision` and `requestId` from the advertised `inputSchema` of `update_entity_labels` and `move_entity` (OpenAI's connector scan flagged them), while `fill-in.js` fills them in when absent and preserves caller-supplied values. `encodeAliasEdit` and `parseAliasEdit` always require all three.
   - _Alternative_: Omit `update_entity_aliases` from `FILLED_IN` and mark `revision` + `requestId` as `required` in `inputSchema` for stricter caller-controlled optimistic concurrency.
2. **Cross-entity alias collisions (Open Choice — Recommended: follow native allow semantics)**:
   - Native Vault (`EntitySchema`, `AliasInput.svelte`) allows two entities to share an alias; PR `#6755` (`#6748`) already detects ambiguity via `ambiguousMatch` / `ambiguousCount` on `search_entities`.
   - _Recommended default_: Allow shared aliases across entities without rejecting or altering the other entity, and never overwrite existing alias display casing on the target entity. Keep reply payload minimal (`{ status: "saved" | "stored", id, aliases }`).
   - _Alternative_: Also return non-blocking `sharedWith: [{ id, title, hiddenFromPlayers? }]` when another entity shares an added alias (GM-scoped, matching `search_entities` secrecy).
3. **Bounds aligned to `MAX_ENTITY_ALIASES = 16` (Open Choice — Recommended: cap input & post-mutation total at `16`)**:
   - PR `#6755` truncates `get_entity.aliases` at `MAX_ENTITY_ALIASES = 16` (`aliasesOmitted > 0` for 17+). Guarding `isEditable` on `!note.aliasesOmitted` prevents editing against truncated snapshots; capping `create_entity.aliases`, `add`, `remove`, and post-mutation totals at `16` prevents MCP writes from producing an immediately uneditable entity.
   - _Alternative_: Use `64` like labels only if `MAX_ENTITY_ALIASES` in `#6748` is also raised to `64`.
4. **Strict rejection on write vs drop-on-read**:
   - Reads (`#6748`) silently drop malformed legacy aliases so vaults stay readable. Writes (`#6749`) strictly reject any invalid element in `create_entity.aliases`, `add`, or `remove` so callers never believe a bad alias was stored.
5. **Display-casing preservation & idempotency keying**:
   - `applyAliasMutation` keeps the existing entry's display casing when `add` supplies the same `normalizeEntityAliasKey` in different casing (no silent overwrite).
   - `canonicalAliasEditPayload` sorts `add` and `remove` by `normalizeEntityAliasKey` and serialises the **normalised display strings**, so reordered lists and whitespace/NFC equivalents replay cleanly, whereas reusing a `requestId` with different requested display casing returns `conflict`.
6. **Self-title aliases allowed**:
   - Matches `AliasInput.svelte` and `EntitySchema`, which do not forbid an alias equal to the entity's own `title`.
7. **Three PR slices over one monolithic PR**:
   - Keeps every slice `<= 20` files and safely deploys web/SW handling before `mcp-relay` advertises `update_entity_aliases`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - RW client reads an entity via `get_entity`, receives `aliases` and `revision`, calls `update_entity_aliases` with `{ id, revision, requestId, add: ["Lord Vane"], remove: ["old name"] }`, receives `{ status: "saved", id, aliases }` (foreground / inactive vault) or `{ status: "stored", id, aliases, message }` (background), and sees canonical display-cased aliases with unrelated aliases, fields, ID, and graph edges untouched.
  - RW client calls `create_entity` with `aliases: ["Lord Vane", " lord  vane ", "The Regent"]`, persisting `["Lord Vane", "The Regent"]` across foreground, inactive multi-vault, and background paths.
- **Negative / Error Path**:
  - Missing both `add` and `remove`, both empty (`[]`), or extra properties (e.g. `{ vault: "other" }`) → `-32602` / `status: "invalid"`.
  - Overlap between `add` and `remove` after `normalizeEntityAliasKey` (e.g. `add: ["The Shadow"]`, `remove: ["  the shadow "]`) → `-32602` / `status: "invalid"`.
  - Non-string, blank, control char (`\r`, `\n`, `\0`), `> 240`-char alias, non-array, `> 16` items, or post-mutation count `> 16` → `-32602` / `status: "invalid"`.
  - RO/legacy grant calls `tools/list` → `update_entity_aliases` omitted; `tools/call` → `-32602 "Unknown tool"`; direct relay write → `403`.
  - Multi-vault call with wrong `expectedVaultId` or missing write grant → rejected by `scope.js` / engine.
  - `update_entity` with `field: "aliases"` → still rejected.
  - Stale `revision` after concurrent edit to `aliases`, `labels`, `title`, `content`, `lore`, or `parentId` → `status: "conflict"`.
  - Reused `requestId` with different payload or different display casing → `status: "conflict"`.
  - Entity open in editor (`editing(id)`) → `status: "editing"` (evicted from `Receipts`, retryable).
  - Guest vault, uninitialised vault, `aiDisabled`, or mid-flight vault switch/revocation → `status: "unavailable"` (or dropped reply); zero mutation written.
  - Transient Durable Object reset during `update_entity_aliases` → `504` (never retried by `readThrough`).
  - Thrown storage error → `status: "unknown"` (cached in `Receipts` so retries do not double-run).
- **Cancellation / Edge Cases**:
  - Adding an alias whose key already exists with different display casing (existing `"Lord Vane"`, `add: ["lord vane"]`) → succeeds idempotently keeping `"Lord Vane"`, skipping disk write in foreground when list is unchanged.
  - Removing an absent alias → succeeds idempotently after passing revision/requestId checks; skips disk write in foreground when list is unchanged.
  - Two entities sharing the same alias → allowed natively; neither entity's aliases are overwritten.
  - Entity with `> 16` aliases (`aliasesOmitted > 0`) → `addRevision` omits `revision` so MCP edits fail closed.
  - Hidden entity (`visibility: "hidden"`, `status: "draft"`, or `"hidden"` label) → `hiddenFromPlayers: true` remains intact after alias mutation.
  - Page closes after saving a background alias edit before removing it from `appSettings` → next `ChatBridgeChanges.save()` sees matching `sameAliases` and marks `"done"` without rewriting.
  - Background `update_entity_aliases` chained with `update_entity` (or vice versa) in one session → each checks the revision from the preceding `withChanges` view and reconciles in order.
  - Deleted entity before app-open reconciliation → surfaced as `problem: "missing"` in `ChatBridgeChanges.svelte` with `"Apply alias change"` hidden and `"Discard"` shown.

---

## 3. Tasks & Execution Sequence (When)

> Prerequisite: PR `#6755` (`feat/6748-mcp-alias-reads-search`) merged to `staging`.

### PR Slice 1: Schema Subpath, `create_entity.aliases` & `Snapshot`/`revisionOf` (19 files)

- [ ] **Task 1.1: Tests first — schema** — Extend `packages/schema/src/subpath-exports.test.ts` for `"./src/aliases"` and `packages/schema/src/chat-bridge-creation.test.ts` for `create_entity.aliases` (normalisation, display casing, dedupe, `[]`, omitted, invalid elements, control chars, `240`/`241` chars, `16`/`17` items).
- [ ] **Task 1.2: Schema changes** — Add `"./src/aliases"` to `packages/schema/package.json`; add `aliasesRule` and field-aware array validation in `packages/schema/src/chat-bridge-creation.ts`.
- [ ] **Task 1.3: Tests first — engine** — Update `packages/chat-bridge-engine/tests/{edits,creations,background,connection}.test.ts` for `Snapshot.aliases`, `revisionOf` invalidation on alias changes, `aliasesOmitted` omitting `revision`, `create_entity.aliases` readback + alias-search hit, and `requestId` replay vs casing-mismatch conflict.
- [ ] **Task 1.4: Engine changes** — Update `packages/chat-bridge-engine/src/edits.ts` and `packages/chat-bridge-engine/src/changes.ts` (`applyEntry`, `readBefore`).
- [ ] **Task 1.5: Tests first — web & relay** — Update `apps/web/src/lib/stores/{chat-bridge-create,chat-bridge-write}.test.ts`, `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts`, `apps/web/src/lib/services/chat-bridge-vault-access.test.ts`, and `apps/workers/mcp-relay/worker.test.js`.
- [ ] **Task 1.6: Web store updates** — Update `apps/web/src/lib/stores/{chat-bridge-create.ts,chat-bridge-write.ts,chat-bridge-changes.svelte.ts}` and `apps/web/src/lib/services/chat-bridge-vault-access.ts` (`executeCreateEntity`).
- [ ] **Task 1.7: Slice 1 review & verification gate** — Run `codex-review` on `git diff origin/staging...HEAD`, resolve findings, record stamp, run Section 4 checks for Slice 1.

### PR Slice 2: `update_entity_aliases` Engine, Web Stores, Multi-Vault, SW & Conflict UI (19 files)

- [ ] **Task 2.1: Tests first — engine** — Create `packages/chat-bridge-engine/tests/alias-edits.test.ts` and update `packages/chat-bridge-engine/tests/{background,connection}.test.ts` for `parseAliasEdit`, `applyAliasMutation`, `NoteAliasEdits`, background `stored`/readback, cross-entity collisions, post-mutation `> 16` bound, stale revision, overlap, and reconnect replay.
- [ ] **Task 2.2: Engine implementation** — Create `packages/chat-bridge-engine/src/alias-edits.ts`; update `changes.ts`, `types.ts`, `connection.ts`, and `index.ts`.
- [ ] **Task 2.3: Tests first — web stores, multi-vault & UI** — Update `apps/web/src/lib/stores/{chat-bridge-write,chat-bridge,chat-bridge-changes.contract}.test.ts` and `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts` for `vaultAliasWriter`, `commitAliases`, `saveAliases`, `useTheirs` additive merge, close-after-save idempotency, hidden-entry secrecy, and conflict/missing UI.
- [ ] **Task 2.4: Web store, multi-vault, SW & UI implementation** — Update `chat-bridge-write.ts`, `chat-bridge-changes.svelte.ts`, `chat-bridge.svelte.ts`, `chat-bridge-vault-access.ts`, `chat-bridge-inactive-source.ts`, `apps/web/src/lib/service-worker/chat-answers.ts`, and `apps/web/src/lib/components/settings/ChatBridgeChanges.svelte`.
- [ ] **Task 2.5: Slice 2 review & verification gate** — Run `codex-review` on `git diff origin/staging...HEAD`, resolve findings, record stamp, run Section 4 checks for Slice 2.

### PR Slice 3: Relay Exposure & Rollout (6 files)

- [ ] **Task 3.1: Tests first — relay** — Update `apps/workers/mcp-relay/{worker.test.js,relay.test.js,smoke.mjs}` for RW-only `update_entity_aliases` exposure, E2E foreground/background, RO `403`/`-32602`, no-retry `504`, overlap/invalid/duplicate/bounds rejections, and `update_entity` `field: "aliases"` still rejected.
- [ ] **Task 3.2: Relay plumbing** — Add `updateAliasesTool` and `encodeAliasEdit` in `apps/workers/mcp-relay/update.js`; add `"update_entity_aliases"` to `WRITE_TOOL_NAMES` in `apps/workers/mcp-relay/scope.js`; wire into `apps/workers/mcp-relay/mcp.js`.
- [ ] **Task 3.3: Slice 3 review & verification gate** — Run `codex-review` on `git diff origin/staging...HEAD`, resolve findings, record stamp, run Section 4 checks for Slice 3.
- [ ] **Task 3.4: Rollout** — Confirm Slices 1–2 are deployed to staging web/SW before deploying `mcp-relay` from Slice 3.

---

## 4. Verification Gate

Run per slice (impacted-only; never full-repo suites):

```bash
# Pre-PR size check (target <= 15-20 non-mechanical files, <= ~1,200 added lines)
git diff --shortstat origin/staging...HEAD

# Impacted-only tests
bun run test:changed

# Explicit cross-workspace / non-auto-selected checks
bun test scripts/package-side-effects.test.ts                                  # Slice 1
bun test packages/schema/src/subpath-exports.test.ts                           # Slice 1
bun test packages/chat-bridge-engine/tests/scope.test.ts packages/chat-bridge-engine/tests/move-edits.test.ts packages/chat-bridge-engine/tests/label-edits.test.ts  # Slices 1-2
bun run --filter @codex/mcp-relay test                                         # Slices 1 & 3
# In apps/web (Slices 1-2):
bunx vitest run src/lib/service-worker/chat-answers.contract.test.ts src/lib/services/chat-bridge-inactive-source.contract.test.ts

# Impacted lint and scoped type-checks
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error  # inside apps/web
# bun run lint:types inside any other affected workspace

# Fallow audit (0 introduced findings)
bun run fallow:audit

# Pre-PR review & stamp (Sweeps 0-8 on git diff origin/staging...HEAD)
bun scripts/codex-review-stamp.mjs
```

> Note: `apps/workers/mcp-relay/smoke.mjs` requires local Playwright/Chromium and an isolated local Worker (`PILOT_SECRET` >= 32 chars); report explicitly whether it was run or skipped.
