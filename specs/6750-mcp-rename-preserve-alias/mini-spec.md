# MCP: Preserve Previous Title as Alias During Entity Rename Mini-Spec

**Issue**: [#6750](https://github.com/eserlan/Codex-Cryptica/issues/6750) (Slice 3 of Epic [#6747](https://github.com/eserlan/Codex-Cryptica/issues/6747): MCP entity alias management and rename continuity)
**Depends on**: PR [#6755](https://github.com/eserlan/Codex-Cryptica/pull/6755) (`#6748` — alias-aware `get_entity` / `search_entities`) and `#6749` (`origin/feat/6749-s2-alias-edits-engine-web`, commit `db720470c` — `create_entity.aliases`, `Snapshot.aliases`, `revisionOf`, `update_entity_aliases`, `applyAliasMutation`, `MAX_ENTITY_ALIASES = 16`)
**Status**: Ready for implementation (wait for `#6749` to merge to `staging` or branch from its tip)

---

## 1. Specification (What & Why)

### Problem Statement

Connected read-write MCP clients can rename an entity via `update_entity` (`field: "title"`) and can separately manage aliases via `update_entity_aliases` (`#6749`), but there is no atomic way to rename an entity while preserving its previous title as an alias. Doing rename and alias addition in two calls leaves a window where a mid-flight failure, stale revision, or concurrent edit loses rename continuity and breaks old-name search and auto-linking.

This change adds an opt-in boolean flag `preserveOldTitleAsAlias?: boolean` to `update_entity` (only valid when `field === "title"`). When omitted or `false`, behaviour is completely unchanged. When `true`, rename and alias addition happen atomically under the same whole-entity revision, `requestId` idempotency receipt, and write lock across foreground, inactive multi-vault, and background service-worker paths—preserving existing aliases, entity ID, and graph connections, enforcing the `MAX_ENTITY_ALIASES = 16` bound, keeping GM-only secrecy intact, and leaving prose and `[[Old Title]]` wiki links untouched.

### Scope & Boundaries

- **In Scope**:
  - Extend `Edit` and `parseEdit` (`packages/chat-bridge-engine/src/edits.ts`) with optional `preserveOldTitleAsAlias?: boolean`, accepted only when `field === "title"`.
  - Add a pure helper `planTitleRenameAliases` in `packages/chat-bridge-engine/src/alias-edits.ts` reusing `normalizeEntityAlias`, `normalizeEntityAliasKey`, `normalizeEntityAliases` (`schema`) and `applyAliasMutation` (`alias-edits.ts`).
  - Add `canonicalEditPayload` in `packages/chat-bridge-engine/src/edits.ts` and reuse it in both `NoteEdits.apply` and `CANONICAL_PAYLOADS.update_entity` (`packages/chat-bridge-engine/src/changes.ts`) so `preserveOldTitleAsAlias: false` and omitted canonicalise identically while `true` vs `false` on a reused `requestId` returns `conflict`.
  - Extend `CommitNote` return union with `"invalid"` for live-write alias cap overflow or unnormalisable legacy old titles (`> 240` chars, empty, or `[\r\n\0]`), rejecting atomically before mutating `title` or `aliases`.
  - Atomic single-write persistence in:
    - Foreground `vaultWriter` (`apps/web/src/lib/stores/chat-bridge-write.ts`): single `notes.updateEntity(id, { title, aliases, content })`.
    - Inactive multi-vault `createInactiveVaultCommitNote` (`apps/web/src/lib/services/chat-bridge-vault-access.ts`): single `runLockedVaultMutation` + `persistInactiveEntityWrite`.
    - Background SW `planEdit` + `applyEdit` (`packages/chat-bridge-engine/src/changes.ts`): validates upfront before queueing, projects both `title` and `aliases` onto `byId`, and updates revision for subsequent queued commands.
  - App-open reconciliation (`apps/web/src/lib/stores/chat-bridge-changes.svelte.ts`) checking **both** `title` and `aliases` in `saveEdit` close-after-save recovery and handling `"invalid"` without infinite retry.
  - Conflict UI update (`apps/web/src/lib/components/settings/ChatBridgeChanges.svelte`) indicating when a queued rename also keeps the previous name as an alias and explaining `"invalid"` / alias-limit failures clearly.
  - Worker schema & description update (`apps/workers/mcp-relay/update.js`) exposing `preserveOldTitleAsAlias` on `update_entity`, deployed **after** Slice 1 web/SW ships.
  - Tests documenting exact native search, `[[Old Title]]` / auto-link, `@mention`, and GM secrecy behaviour (no prose rewriting).
- **Out of Scope**:
  - Rewriting `[[Old Title]]` wiki links or plain-text prose references in other entities (only `node-merge.service.svelte.ts:297` rewrites wiki links during node merges; rename never rewrites text).
  - Adding per-alias visibility metadata to `EntitySchema.aliases` (`packages/schema/src/entity.ts:243`).
  - Adding a new MCP tool (reuses `update_entity` as specified in `#6750`).
  - Changing `update_entity` default title-collision behaviour when `preserveOldTitleAsAlias` is omitted or `false` (strict backward compatibility).
  - Modifying `apps/web/src/lib/service-worker/chat-answers.ts` or `apps/web/src/lib/services/chat-bridge-inactive-source.ts` (both delegate directly to `chat-bridge-engine` / `createInactiveVaultCommitNote`).
  - UI toggles in the native Codex Cryptica rename input (MCP-only scope).
  - New IndexedDB object stores, OPFS layout changes, or schema migrations.

### Acceptance Criteria

- [ ] Calling `update_entity` with `field: "title"` and `preserveOldTitleAsAlias` omitted or `false` behaves identically to before (existing aliases untouched; canonical payload omits `preserveOldTitleAsAlias`).
- [ ] Calling `update_entity` with `preserveOldTitleAsAlias: true` (or `false`) when `field !== "title"` is rejected fail-closed (`invalid` in engine, JSON-RPC `-32602` in relay). Non-boolean values (e.g. `"true"`, `1`, `null`) are also rejected.
- [ ] Calling `update_entity` with `field: "title"`, `preserveOldTitleAsAlias: true`, valid `revision` and `requestId` updates `title` and appends normalised `before.title` to `aliases` in **one atomic write**, preserving entity `id`, unrelated fields (`content`, `gmOnlyLore`, `labels`, `parent`, `visibility`, `status`, `images`, `metadata`), graph `connections`, and all existing aliases (including their original display casing).
- [ ] **No-op / case-only / whitespace-only / NFC-equivalent rename** (`normalizeEntityAliasKey(before.title) === normalizeEntityAliasKey(body)`): does not add a redundant self-alias; existing `aliases` remain unchanged.
- [ ] **Already-present alias**: if `before.aliases` already contains `normalizeEntityAliasKey(before.title)` (even with different casing), existing display casing is preserved without duplication.
- [ ] **Reverting to an existing alias**: if `body` matches an existing entry in `before.aliases`, existing aliases are preserved (nothing is silently removed) and `before.title` is appended if absent and within cap.
- [ ] **Cap enforcement**: if adding `before.title` would push `aliases.length` past `MAX_ENTITY_ALIASES` (`16`), the entire rename is rejected atomically (`status: "invalid"`, `errorCode: "alias_limit_exceeded"`); neither `title` nor `aliases` changes. Entities already over 16 aliases remain uneditable because `isEditable` (`edits.ts:147`) omits `revision` when `aliasesOmitted > 0`.
- [ ] **Unnormalisable legacy old title**: if `normalizeEntityAlias(before.title)` returns `null` (e.g. imported title `> 240` chars, blank, or containing `[\r\n\0]`), the rename fails closed (`status: "invalid"`, `errorCode: "invalid_old_title"`) rather than silently dropping the old title.
- [ ] **Revision safety & idempotency**: stale revision returns `conflict` with zero mutation; replaying the exact same `(requestId, canonicalEditPayload)` returns the original `"saved"` / `"stored"` outcome without double-writing; reusing `requestId` with a different `preserveOldTitleAsAlias` (`true` vs `false`/omitted) returns `conflict`.
- [ ] **Background continuity & reconciliation**: in background SW mode, `planEdit` validates upfront before queueing, `applyEdit` updates both `title` and `aliases` in `byId` so a subsequent `get_entity` / `search_entities` / `update_entity` sees the new title, preserved alias, and new revision; on app open, `saveEdit` close-after-save recovery only marks `"done"` when **both** `title` and expected `aliases` match (and does not loop on `"invalid"`).
- [ ] **GM secrecy**: renaming a hidden entity (`!isPlayerSafeEntity(entity, defaultVisibility)`, including `visibility: "hidden"`, `hidden` label, `status: "draft"`, `kind: "report"`, or `defaultVisibility: "hidden"`) keeps the preserved old title strictly on that hidden entity (`hiddenFromPlayers: true` in MCP reads, excluded entirely from `GuestExporter` and guest `titleAndAliasIndex`). Never copies/leaks a secret old title onto another entity or public surface.
- [ ] **Native discovery verified**: after rename with `preserveOldTitleAsAlias: true`, MCP `search_entities` finds the entity via the old title with `matchedBy: "alias"` and `matchedAlias`, `get_entity` returns the new `title` and preserved old title in `aliases`, and prose/`[[Old Title]]` text is unchanged.
- [ ] **Rollout safety**: Slice 1 (engine + web + SW) merges and deploys to staging **before** Slice 2 (`mcp-relay`).

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

**Slice 1 — Engine, Web Stores, Multi-Vault, SW Reconciliation & Conflict UI** (15 files, 0 migrations, ~300–400 estimated added lines):

- `packages/chat-bridge-engine/src/alias-edits.ts` (199 lines):
  - Add pure helper `planTitleRenameAliases(before: Pick<Snapshot, "title" | "aliases">, newTitle: string, preserveOldTitleAsAlias?: boolean): TitleRenameAliasesResult` reusing `normalizeEntityAlias`, `normalizeEntityAliasKey`, `normalizeEntityAliases`, `applyAliasMutation`, and `MAX_ENTITY_ALIASES`.
- `packages/chat-bridge-engine/src/edits.ts` (530 lines — already over Constitution XIV 500-line trigger; keep change surgical by delegating alias calculation to `alias-edits.ts`):
  - Extend `Edit` with `preserveOldTitleAsAlias?: boolean`.
  - Add `"preserveOldTitleAsAlias"` to `EDIT_KEYS`.
  - In `valid(edit)`: require `typeof edit.preserveOldTitleAsAlias === "boolean"` and `edit.field === "title"` whenever `Object.hasOwn(edit, "preserveOldTitleAsAlias")`.
  - Add `canonicalEditPayload(edit: Edit): string` (omits `preserveOldTitleAsAlias` unless `true`, sorts keys deterministically, normalises optional `expectedVaultId`).
  - Extend `CommitNote` return union with `"invalid"`.
  - Add optional `errorCode` forwarding when `NoteEdits.save` rejects an invalid old title or alias limit (reuse `planTitleRenameAliases` in `NoteEdits.save` before calling `commit`, so foreground fails closed fast with `invalid` + `errorCode` — `alias_limit_exceeded` or `invalid_old_title`).
  - Switch `NoteEdits.apply` receipt comparison from raw `payload` to `canonicalEditPayload(edit)`.
- `packages/chat-bridge-engine/src/changes.ts` (897 lines — existing god file trigger; keep edits minimal and reuse `planTitleRenameAliases` / `canonicalEditPayload`):
  - In `applyEdit`: when `edit.field === "title"` and `edit.preserveOldTitleAsAlias === true`, compute `nextAliases = planTitleRenameAliases(entry, edit.body, true)` and update `{ ...entry, title: edit.body, ...(nextAliases.ok ? { aliases: nextAliases.aliases } : {}) }`.
  - In `planEdit`: validate `planTitleRenameAliases(before, edit.body, edit.preserveOldTitleAsAlias)` upfront before returning the `StoredChange`; return `invalid(...)` on `invalid_old_title` or `alias_limit_exceeded` so invalid renames are never queued.
  - In `CANONICAL_PAYLOADS.update_entity`: use `canonicalEditPayload(edit)` (via `parseEdit(value)`) instead of raw `sortedJson(sent)`.
- `packages/chat-bridge-engine/src/index.ts`:
  - Export `planTitleRenameAliases`, `canonicalEditPayload`, and `type TitleRenameAliasesResult`.
- `apps/web/src/lib/stores/chat-bridge-write.ts` (331 lines):
  - In `vaultWriter`: when `edit.field === "title"` and `edit.preserveOldTitleAsAlias === true`, call `planTitleRenameAliases(prep.live, edit.body, true)`. Return `"invalid"` if `!ok` before calling `notes.updateEntity`. Otherwise pass `{ title: edit.body, aliases: result.aliases, content: prep.live.content ?? "" }` in a single `notes.updateEntity` call (which updates memory synchronously, refreshes `titleAndAliasIndex`, and calls `persistence.scheduleSave(..., { immediate: true })` once in `entity-write-mutations.ts:144-156`).
  - Export/reuse `sameAliases` already defined in this file.
- `apps/web/src/lib/services/chat-bridge-vault-access.ts` (1,341 lines — surgical edit inside `createInactiveVaultCommitNote` only):
  - When `edit.field === "title"` and `edit.preserveOldTitleAsAlias === true`, call `planTitleRenameAliases(live, edit.body, true)`. Return `"invalid"` if `!ok`. Otherwise persist `{ ...live, title: edit.body, aliases: result.aliases }` in the single `persistInactiveEntityWrite` call inside `runLockedVaultMutation`.
- `apps/web/src/lib/stores/chat-bridge-changes.svelte.ts` (570 lines — surgical edit in `saveEdit` and `Outcome` only):
  - Extend `Outcome` with `"alias_limit"` (or `"invalid"` — see Key Technical Decisions).
  - In `saveEdit`: map `result === "invalid"` to `"alias_limit"` / `"invalid"` instead of retrying endlessly as `"later"`. In the close-after-save recovery branch (`result === "conflict"`), when `edit.field === "title" && edit.preserveOldTitleAsAlias`, require **both** `live.title === edit.body` AND `sameAliases(live.aliases, expectedAliases)` before treating the change as `"done"`.
  - In `useTheirs`: handle `result.status === "invalid"` by notifying clearly (and marking the problem state so the user can discard or remove an alias first).
- `apps/web/src/lib/components/settings/ChatBridgeChanges.svelte` (188 lines):
  - In `textOf(change)`: for `kind === "edit"` with `edit.field === "title" && edit.preserveOldTitleAsAlias`, append `\n\nAlso keep "${change.before.title}" as an alias.` so the user sees both halves of the rename before clicking **Replace mine with this**.
  - In `explain(change)` / `applyLabelFor(change)`: handle the `"invalid"` / alias-limit outcome with clear copy (no broken apply button).
- **Tests (Slice 1)**:
  - `packages/chat-bridge-engine/tests/edits.test.ts`
  - `packages/chat-bridge-engine/tests/background.test.ts`
  - `apps/web/src/lib/stores/chat-bridge-write.test.ts`
  - `apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts` (cross-layer contract test: SW `storeChange` → `withChanges` → `saveEdit` → conflict/`useTheirs` → `GuestExporter` secrecy)
  - `apps/web/src/lib/services/chat-bridge-inactive-source.contract.test.ts` (cross-layer inactive multi-vault atomic rename+alias + revision invalidation + hidden-entity secrecy)
  - `apps/web/src/lib/service-worker/chat-answers.contract.test.ts` (SW rename+alias round-trip + hidden-entity secrecy)
  - `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts`

**Slice 2 — Relay Exposure & Rollout** (2–3 files, ~60–90 estimated added lines, base: `staging` after Slice 1 deploys):

- `apps/workers/mcp-relay/update.js` (206 lines):
  - Add `"preserveOldTitleAsAlias"` to `ALLOWED_EDIT_KEYS`.
  - Add `preserveOldTitleAsAlias: { type: "boolean", description: ... }` to `updateTool.inputSchema.properties`.
  - Update `updateTool.description` to document: opt-in `preserveOldTitleAsAlias` on `field: "title"`, atomic alias addition within the 16-alias cap, no silent prose/`[[Old Title]]` rewriting, and the reveal hazard when a hidden entity is later made visible (or when renaming a visible entity whose old title is sensitive).
  - Update `encodeEdit(args)`: reject non-boolean `preserveOldTitleAsAlias` and reject whenever `Object.hasOwn(args, "preserveOldTitleAsAlias") && args.field !== "title"`; omit the key when `false` so canonical payloads match omitted requests.
- **Tests (Slice 2)**:
  - `apps/workers/mcp-relay/worker.test.js` (E2E `update_entity` rename with `preserveOldTitleAsAlias: true`, default backward compatibility, `field !== "title"` and non-boolean rejections, `search_entities` resolving old title as `matchedBy: "alias"`, `get_entity` returning new title + preserved alias, cap overflow rejection, stale revision, idempotent replay, hidden-entity secrecy).
  - `apps/workers/mcp-relay/relay.test.js` (only if relay forwarding assertions need updating; verify during Task 2.1).

**Blast-Radius Caller Check** (consumers of `CommitNote`, `parseEdit`, `NoteEdits`, `update_entity` outside edited files):

- `apps/web/src/lib/services/chat-bridge-inactive-source.ts`: wraps `baseCommitNote` and returns `outcome` directly; invalidates snapshot on `"saved"` (no change needed, covered by `chat-bridge-inactive-source.contract.test.ts`).
- `apps/web/src/lib/stores/chat-bridge.svelte.ts`: holds `write: CommitNote` type and passes it to `ChatBridgeConnection` (no change needed; verify with `svelte-check`).
- `packages/chat-bridge-engine/src/connection.ts`: routes `update_entity` to `NoteEdits.apply` (no change needed; run `packages/chat-bridge-engine/tests/connection.test.ts`).
- `packages/chat-bridge-engine/src/scope.ts`: types `commitNote?: CommitNote` (no change needed; verify with workspace type-check).
- `apps/web/src/lib/service-worker/chat-answers.ts`: delegates to `answerInBackground` / `storeChange` (no code change needed; verify with `chat-answers.contract.test.ts`).

### Data Contracts & State Flow

- **Schema / Types**:
  - `Edit.preserveOldTitleAsAlias?: boolean` (`packages/chat-bridge-engine/src/edits.ts`).
  - `CommitNote` return type: `"saved" | "editing" | "conflict" | "unavailable" | "invalid"`.
  - `TitleRenameAliasesResult`:
    - `{ ok: true; aliases: string[]; changed: boolean }`
    - `{ ok: false; errorCode: "invalid_old_title" | "alias_limit_exceeded"; message: string }`
  - `Snapshot` already includes `aliases: string[]` (`#6749`).
  - `revisionOf` already hashes `[id, title, content, lore, normalizeEntityLabels(labels), normalizeEntityAliases(aliases), normalizeParentId(parentId)]` (`edits.ts:156-175`), so adding the old title as an alias naturally changes the entity revision.
- **Persistence**: Uses existing Vault OPFS entity save (`notes.updateEntity` / `persistInactiveEntityWrite`) and existing IndexedDB `CodexEntityDb.appSettings` queue (`CHAT_BRIDGE_CHANGES_PREFIX`). **Zero schema migrations, zero new stores, zero new `localStorage` keys.**
- **Atomicity**:
  - Foreground: single `notes.updateEntity(id, { title, aliases, content })` call → one in-memory replacement (`entities.ts:80-112`), one `replaceTitleAndAliasEntries` call (`entity-index-maintainer.svelte.ts:375`), one `persistence.scheduleSave(..., { immediate: true })` call.
  - Inactive vault: single `runLockedVaultMutation` lock + single `persistInactiveEntityWrite` call.
  - Background: single `storeChange` entry (`kind: "edit"` with `edit.preserveOldTitleAsAlias: true`) applied in one `applyEdit` step.

### UI Conventions

- `ChatBridgeChanges.svelte` keeps its existing Tailwind 4 semantic tokens (`border-chrome-border`, `bg-chrome-surface`, `text-chrome-text`, `text-chrome-muted`, `border-chrome-muted`, `focus-visible:ring-chrome-accent`), Svelte 5 Runes, and plain accessible prose (Constitution IX). No new icons or dependencies.

### Native Behaviour & Limitations (Verified)

Do **not** silently rewrite prose or wiki links on rename. Exact current behaviour:

1. **Read-mode entity auto-links** (`apps/web/src/lib/components/editor/EntityAutoLinkExtension.ts`, `apps/web/src/lib/utils/entity-mention-detector.ts`, `vault.titleAndAliasIndex`):
   - Indexes both `entity.title` and every `entity.aliases[]` entry (lowercased, longest-first Aho-Corasick). Updated reactively via `replaceTitleAndAliasEntries` (`entity-index-maintainer.svelte.ts:375`) on rename + alias update.
   - **Limitation**: Explicit marks carrying `[data-entity-id]` are skipped (`EntityAutoLinkExtension.ts:139,173`), and when two distinct entities share the same lowercase title/alias, Aho-Corasick keeps only `primaryId` (and `secondaryId` for self-link suppression, `entity-mention-detector.ts:174-179`), silently linking to the first entity without disambiguation.
2. **Literal `[[Old Title]]` wiki links** (`packages/vault-engine/src/utils/wikilink.ts`):
   - Prose is never rewritten during rename (only `node-merge.service.svelte.ts:247,297` rewrites `[[Source Title]]` during merges).
   - **Limitation**: There is no vault-wide `[[Target]]` → `resolveEntityByName` click-resolver in `wikilink.ts` (it only provides `decodeEntityLinkId("#codex-entity-...")`, `parseWikilinkParts()`, and `stripWikilinks()`). Raw `[[Old Title]]` text is matched in read mode by `EntityAutoLinkExtension` because `[` and `]` act as non-word boundaries—only while `Old Title` remains in `aliases` (and is not shadowed by a longer match or another entity's `primaryId`).
3. **Oracle `@mention` resolution** (`packages/entity-mention-engine/src/resolve.ts:25`):
   - Searches `[entity.title, ...(entity.aliases ?? [])]` over visible candidates only; returns `status: "ambiguous"` when two entities match the same name/alias.
4. **Oracle reply auto-linking (`linkTitles`)** (`packages/entity-mention-engine/src/link.ts:10-40`):
   - **Limitation**: Matches **only** exact, case-sensitive `candidate.title`—never `aliases`. Old titles preserved as aliases will not be auto-linked inside Oracle reply text.
5. **Native & MCP search**:
   - Explorer/picker (`apps/web/src/lib/utils/entity-search-match.ts:12-22`): case-insensitive substring match over `title` and `aliases`.
   - FlexSearch / BM25 (`packages/search-orchestrator/src/search-index-pipeline.svelte.ts:475`, `packages/search-engine/src/bm25.ts:41,48,113`): indexes `aliases` (NFD diacritic-insensitive, weight `2.5` vs `title`), refreshed when `patch.aliases !== undefined` (`search.svelte.ts:194`).
   - MCP `search_entities` (`#6748`): exact and partial match across canonical `title` and all normalised `aliases` (even past the 16-item display cap), emitting `matchedBy: "alias"`, `matchedAlias`, and `ambiguousMatch: true` (`ambiguousCount` on structured responses) when `>= 2` distinct entities match.
6. **Secret old titles & reveal hazard**:
   - `EntitySchema.aliases` (`packages/schema/src/entity.ts:243`) has no per-alias visibility field.
   - Hidden entities (`!isPlayerSafeEntity(entity, defaultVisibility)`) stay completely excluded from `GuestExporter` (`packages/vault-engine/src/services/GuestExporter.ts:78`) and guest `titleAndAliasIndex`, and carry `hiddenFromPlayers: true` in MCP reads (`packages/chat-bridge-engine/src/answer.ts:144-145`).
   - **Limitation**: If a GM later un-hides/publishes a previously hidden entity, every alias on it—including a preserved old title—becomes visible to players. Likewise, preserving a sensitive old title on an already visible entity exposes it to players unless removed with `update_entity_aliases`.

### Key Technical Decisions & Tradeoffs

1. **Extend `update_entity` vs add a new `rename_entity` tool**: Extending `update_entity` with optional `preserveOldTitleAsAlias?: boolean` matches `#6750`, avoids tool-surface bloat, and keeps the default call 100% backward compatible.
2. **Place `planTitleRenameAliases` in `alias-edits.ts` instead of `edits.ts`**: `edits.ts` is already 530 lines (above Constitution XIV's 500-line trigger); reusing `applyAliasMutation` inside `alias-edits.ts` (199 lines) avoids duplicating normalisation/deduplication logic (Constitution III) and keeps `edits.ts` minimal.
3. **Canonicalise `preserveOldTitleAsAlias: false` as omitted**: Treating omitted and `false` as the same canonical payload keeps replays consistent, while switching `true` ↔ `false` on a reused `requestId` still returns `conflict`.
4. **Native cross-entity collision handling (explicit open choice — confirm before coding if stricter rejection is preferred)**:
   - **Recommended (Option A — match native Vault / `#6748` / `#6749`)**: Never overwrite or mutate another entity. Intra-entity duplicates preserve existing display casing; case/whitespace/NFC-equivalent self-renames skip adding a self-alias; cap overflow (`> 16`) and unnormalisable old titles fail closed (`invalid`). Cross-entity alias collisions (when another entity already holds `oldTitle` as its `title` or `alias`) are allowed without mutating the other entity and are surfaced natively by `search_entities` (`ambiguousMatch: true`) and `@mention` (`status: "ambiguous"`).
   - **Alternative (Option B — strict rejection on cross-entity collision)**: Reject `preserveOldTitleAsAlias: true` with `conflict` (`errorCode: "alias_collision"`) whenever another entity already has `normalizeEntityAliasKey(before.title)` as its title or alias. Tradeoff: prevents renaming a duplicate-named entity with continuity, and requires checking all vault entities inside every commit path (foreground, inactive vault, and background SW).
5. **Two-slice rollout (`engine + web + SW` before `mcp-relay`)**: Mirrors `#6749`. Deploying `mcp-relay` first would send `preserveOldTitleAsAlias` to older web/SW code whose `EDIT_KEYS` rejects unknown keys.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - Visible entity `"Edith Fellward"` (aliases `["Lady Edith"]`) renamed to `"Edith Marchbank"` with `preserveOldTitleAsAlias: true` → single atomic write produces `title: "Edith Marchbank"`, `aliases: ["Lady Edith", "Edith Fellward"]`, new revision, unchanged `id`/`connections`/prose; `search_entities("Edith Fellward")` returns `matchedBy: "alias"`, `matchedAlias: "Edith Fellward"`.
  - Default call (`preserveOldTitleAsAlias` omitted or `false`) → only `title` changes; `aliases` untouched.
- **Negative / Error Paths**:
  - `preserveOldTitleAsAlias` supplied with `field: "content"` or `field: "gmOnlyLore"`, or non-boolean value → rejected (`invalid` / `-32602`).
  - Entity has 16 distinct aliases and `before.title` is not already among them → rejected atomically (`invalid`, `errorCode: "alias_limit_exceeded"`); `title` and `aliases` remain unchanged.
  - Legacy `before.title` exceeds 240 chars or contains `[\r\n\0]` → rejected atomically (`invalid`, `errorCode: "invalid_old_title"`).
  - Stale revision or reused `requestId` with flipped `preserveOldTitleAsAlias` → `conflict`; zero mutation.
  - Read-only token / revoked grant / wrong `expectedVaultId` / `isGuest` / `aiDisabled` → refused (`-32602` / `unavailable`).
  - App-open reconciliation hits `"invalid"` (e.g. user filled all 16 alias slots while offline) → surfaced in `ChatBridgeChanges.svelte` instead of looping as `"later"`.
- **Edge & Cancellation Paths**:
  - Mid-flight vault switch or tab close (`!current()`) before/after `loadEntityContent` → aborted cleanly with `"unavailable"`.
  - Entity already has `> 16` aliases (`aliasesOmitted > 0`) → `isEditable` omits `revision`, blocking the write cleanly before commit.
  - Rename to exact same title or case/whitespace/NFC-equivalent title → no self-alias added; existing aliases untouched.
  - Rename reverting to an existing alias → existing aliases kept intact; old title appended if within cap.
  - Hidden entity (`visibility: "hidden"`, `hidden` label, `draft`, `report`, or `defaultVisibility: "hidden"`) renamed with `preserveOldTitleAsAlias: true` → old title remains exclusively on that hidden entity (`hiddenFromPlayers: true` in MCP reads; completely omitted from `GuestExporter` and guest `titleAndAliasIndex`).
  - Close-after-save crash recovery in `saveEdit`: if only `title` landed without the preserved alias, recovery reports `"conflict"` rather than falsely dropping the queued change as `"done"`.

---

## 3. Tasks & Execution Sequence (When)

### PR Slice 1: Engine, Web Stores, Multi-Vault, SW Reconciliation & Conflict UI (15 files)

- [ ] **Task 1.1: Tests first — engine** — Update `packages/chat-bridge-engine/tests/edits.test.ts` and `packages/chat-bridge-engine/tests/background.test.ts` for `preserveOldTitleAsAlias` validation (`field !== "title"`, non-boolean), `planTitleRenameAliases` (happy path, existing casing preserved, no-op/case-only self-alias skip, revert to existing alias, `> 16` cap overflow, legacy `> 240`-char / control-char old title), `canonicalEditPayload` idempotency (`false` == omitted, `true` != `false`), stale revision, background `applyEdit` projection + readback, and hidden-entity secrecy.
- [ ] **Task 1.2: Engine implementation** — Add `planTitleRenameAliases` in `packages/chat-bridge-engine/src/alias-edits.ts`; update `edits.ts` (`Edit`, `EDIT_KEYS`, `valid`, `canonicalEditPayload`, `CommitNote`, `NoteEdits`), `changes.ts` (`planEdit`, `applyEdit`, `CANONICAL_PAYLOADS.update_entity`), and `index.ts` exports.
- [ ] **Task 1.3: Tests first — web, multi-vault, SW & UI** — Update `apps/web/src/lib/stores/chat-bridge-write.test.ts`, `apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts`, `apps/web/src/lib/services/chat-bridge-inactive-source.contract.test.ts`, `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`, and `apps/web/src/lib/components/settings/ChatBridgeChanges.test.ts` covering atomic `{ title, aliases, content }` writes, cap overflow `"invalid"`, close-after-save verifying both `title` and `aliases`, `useTheirs`, conflict UI copy, native `titleAndAliasIndex` update check, and `GuestExporter` secrecy for hidden entities.
- [ ] **Task 1.4: Web store, multi-vault & UI implementation** — Update `apps/web/src/lib/stores/chat-bridge-write.ts`, `apps/web/src/lib/services/chat-bridge-vault-access.ts`, `apps/web/src/lib/stores/chat-bridge-changes.svelte.ts`, and `apps/web/src/lib/components/settings/ChatBridgeChanges.svelte`.
- [ ] **Task 1.5: Slice 1 local review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, record stamp with `bun scripts/codex-review-stamp.mjs`, and run Section 4 checks for Slice 1.

### PR Slice 2: Relay Exposure & Rollout (2–3 files)

- [ ] **Task 2.1: Tests first — relay** — Update `apps/workers/mcp-relay/worker.test.js` (and `relay.test.js` only if affected) for `preserveOldTitleAsAlias` E2E rename + `search_entities` alias resolution + `get_entity` readback, default backward compatibility, `field !== "title"` / non-boolean rejections, `> 16` alias overflow, stale revision, idempotent replay, and hidden-entity secrecy.
- [ ] **Task 2.2: Relay plumbing** — Update `ALLOWED_EDIT_KEYS`, `updateTool.inputSchema`, `updateTool.description`, and `encodeEdit` in `apps/workers/mcp-relay/update.js`.
- [ ] **Task 2.3: Slice 2 local review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, record stamp with `bun scripts/codex-review-stamp.mjs`, and run Section 4 checks for Slice 2.
- [ ] **Task 2.4: Rollout** — Confirm Slice 1 is deployed to staging web/SW **before** deploying `mcp-relay` from Slice 2.

---

## 4. Verification Gate

Run per slice (impacted-only; never full-repo suites):

```bash
# Pre-PR size check (target <= 15-20 non-mechanical files, <= ~1,200 added lines)
git diff --shortstat origin/staging...HEAD

# Impacted-only tests
bun run test:changed

# Explicit cross-workspace / non-auto-selected checks
bun test packages/chat-bridge-engine/tests/connection.test.ts packages/chat-bridge-engine/tests/alias-edits.test.ts packages/chat-bridge-engine/tests/scope.test.ts  # Slice 1
# Inside apps/web (Slice 1):
bunx vitest run src/lib/service-worker/chat-answers.contract.test.ts src/lib/services/chat-bridge-inactive-source.contract.test.ts src/lib/stores/chat-bridge-changes.contract.test.ts
bun run --filter @codex/mcp-relay test                                         # Slice 2

# Impacted lint and scoped type-checks
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error  # inside apps/web (Slice 1)
# bun run lint:types inside packages/chat-bridge-engine when modified

# Fallow audit (0 introduced findings)
bun run fallow:audit

# Pre-PR review & stamp (Sweeps 0-8 on git diff origin/staging...HEAD)
bun scripts/codex-review-stamp.mjs
```
