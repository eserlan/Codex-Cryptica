# 01 — MCP: Discover Vault Labels and Expose Entity Labels Mini-Spec

**Issue**: [#6564](https://github.com/eserlan/Codex-Cryptica/issues/6564) (WS01 of Epic [#6563](https://github.com/eserlan/Codex-Cryptica/issues/6563))
**Status**: Ready for implementation

---

## 1. Specification (What & Why)

### Problem Statement

Connected MCP clients (such as ChatGPT) can search and read entries from a paired Codex Cryptica vault, but they cannot discover which labels exist across the vault or see which labels are attached to entries returned by `get_entity` and `search_entities`. Because labels are Codex Cryptica's single taxonomy (Constitution XII — overlapping labels such as `publishing` and `worldbuilding`, not folders), external assistants cannot orient themselves in a vault or prepare for label filtering (WS02 [#6565](https://github.com/eserlan/Codex-Cryptica/issues/6565)) and label editing (WS03).

This slice adds a canonical, pure entity-label normalisation helper in `packages/schema`, adds a read-only paginated `list_labels` MCP tool across both foreground and background relay paths, exposes normalised `labels` on `get_entity` and `search_entities` responses, and generalises read-tool argument parsing in `apps/workers/mcp-relay/mcp.js` cleanly enough for WS02 to plug in next.

### Scope & Boundaries

- **In Scope**:
  - Pure, tree-shakeable entity-label normalisation helper in `packages/schema/src/labels.ts` (re-exported from `packages/schema/src/index.ts`).
  - `labels?: string[]` on `VaultEntry`, normalised `labels: string[]` on `SharedNote`, and `labels` included on `get_entity` and `search_entities` replies (bounded with `labelsOmitted` when truncated).
  - Read-only `list_labels` command in `packages/chat-bridge-engine` and `apps/workers/mcp-relay` (`READS` + `tools`), returning GM-scoped vault label counts with `hiddenCount` omitted when `0`, deterministic sorting, bounded pagination (`limit` + `cursor`), and `MAX_REPLY_CHARS` protection.
  - Both foreground (`createVaultNoteSource`) and background (`storedVault`, including pending changes via `withChanges`) support for `list_labels` and `labels`.
  - Verification via contract tests that `GraphEntityRecord` (IndexedDB via `cacheService` and `openVault`) already persists and returns `labels` without a database migration.
  - Generalised read-tool argument validation/encoding in `apps/workers/mcp-relay/mcp.js` preserving raw string `command.value` for `get_entity` and `search_entities`, while encoding JSON for `list_labels`.
  - Backwards compatibility for existing RO/legacy OAuth grants, existing `get_entity` / `search_entities` callers, and existing `update_entity` edit revisions.

- **Out of Scope**:
  - Filtering `search_entities` by labels or changing `score()` in `answer.ts` (deferred to WS02 [#6565](https://github.com/eserlan/Codex-Cryptica/issues/6565)).
  - Adding, removing, or renaming labels via MCP (deferred to WS03).
  - Refactoring native UI label mutations (`apps/web/src/lib/stores/vault/entities.ts`, `entity-index-helpers.ts`, `LabelSettings.svelte`) to import the new schema helper — deferred to keep this PR within the 15–20 file budget and avoid widening blast radius into native vault writes.
  - Modifying `EntitySchema` in `packages/schema/src/entity.ts` (legacy frontmatter must continue to parse without failing Zod validation).
  - Modifying internal Oracle vault tools in `packages/ai-engine/src/vault-tool-*.ts` (separate tool surface that happens to share the name `get_entity`).
  - Updating `apps/workers/mcp-relay/fixture.txt` (it safely refuses unknown read commands such as `list_labels`).
  - Saved views, new IndexedDB stores/versions, or OPFS layout changes.
  - Public discovery pages (Constitution XIII does not apply) or in-app UI changes.

### Acceptance Criteria

- [ ] `normalizeEntityLabel` trims whitespace, lowercases (`"Publishing"` → `"publishing"`), preserves internal spaces and hyphens, and rejects non-strings, empty-after-trim strings, control characters (`[\r\n\0]`), and values longer than `MAX_ENTITY_LABEL_CHARS` (`64`).
- [ ] `normalizeEntityLabels` normalises each element via `normalizeEntityLabel`, drops invalid/over-long entries, and deduplicates case-insensitively while preserving first-seen order.
- [ ] `list_labels` is listed in `tools/list` for both read-only/legacy (`vault:read`) and read-write (`vault:read vault:write`) grants with `readOnlyHint: true`, `openWorldHint: false`, `destructiveHint: false`, and `additionalProperties: false`.
- [ ] `list_labels` accepts `{}` (or omitted arguments), optional integer `limit` (`1..200`, default `100`), and optional offset `cursor` matching `/^(0|[1-9]\d{0,5})$/`, returning JSON-RPC `-32602` on unknown, malformed, or out-of-range arguments.
- [ ] `list_labels` returns `{ labels: [{ label, count, hiddenCount? }], truncated, nextCursor? }` across all vault entities visible to the paired GM:
  - `count` counts distinct entities carrying that canonical label (so `["Publishing", "publishing"]` on one entity counts as `1`).
  - `hiddenCount` counts how many of those entities are hidden from players (`isSecret` / `!isPlayerSafeEntity(entry, defaultVisibility)` — including drafts, reports, `visibility: "hidden"`, `hidden` label, and `defaultVisibility: "hidden"` without reveal) and is omitted when `0`.
  - Sorted deterministically by `count` descending, then code-unit `label` ascending (never locale-dependent `localeCompare`).
  - Empty vault returns `{"labels":[],"truncated":false}` (not `"{}"`, so `mcp.js` never mistakes it for an unreadable reply).
  - Page size respects both `limit` and `MAX_REPLY_CHARS - 200` (measured after double JSON serialisation), emitting `truncated: true` and `nextCursor` when more labels remain, and omitting `nextCursor` when `truncated` is `false`.
  - Past-end valid cursor returns `{"labels":[],"truncated":false}`.
- [ ] `get_entity` includes canonical `labels: string[]` (capped at `64`, with `labelsOmitted` omitted when `0`) and never introduces a key named `content` (#6516).
- [ ] `search_entities` includes canonical `labels: string[]` on every result item (capped at `20`, with `labelsOmitted` omitted when `0`) while leaving ranking and matching behaviour unchanged (label-only text queries still return `[]` until WS02).
- [ ] Both foreground (`createVaultNoteSource`) and background (`storedVault`, including pending changes merged via `withChanges`) return normalised `labels` and identical `list_labels` semantics, and both strictly obey active vault scope, grant expiry, guest exclusion, and `aiDisabled`.
- [ ] `relay.js` retries `list_labels` on transient Durable Object resets just like `get_entity` and `search_entities`, and permits it on read-only sessions.
- [ ] Existing `get_entity` / `search_entities` raw-string wire format, `update_entity` edit revisions (`revisionOf`), and `scripts/package-side-effects.test.ts` remain intact.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

**PR Slice Budget**: 19 files total (2 new source files, 1 new test file, 9 edited source files, 7 edited test/smoke files). Zero UI files, zero schema migrations, zero `package.json` or `vite.config.ts` changes — fits cleanly in **one PR slice**.

- **Affected Packages / Files**:
  1. `packages/schema/src/labels.ts` _(new)_: Pure zero-dependency exports `MAX_ENTITY_LABEL_CHARS = 64`, `normalizeEntityLabel(raw: unknown): string | null`, and `normalizeEntityLabels(raw: readonly unknown[] | undefined | null): string[]`. No Zod import, no top-level expressions (`sideEffects: false` compliant).
  2. `packages/schema/src/labels.test.ts` _(new)_: Unit tests covering trimming, lowercasing, internal spaces/hyphens, mixed-case deduplication, non-string/empty/control-char/over-long rejection, and boundary length (`64` vs `65`).
  3. `packages/schema/src/index.ts`: Re-export `export * from "./labels";` (no new subpath export needed in WS01; see Tradeoffs).
  4. `packages/chat-bridge-engine/src/types.ts`:
     - Add `labels: string[]` to `SharedNote`.
     - Add `export interface VaultLabelSummary { label: string; count: number; hiddenCount: number }`.
     - Add optional `listLabels?(): Promise<VaultLabelSummary[]>` to `NoteSource` (optional so existing external/mock `NoteSource` implementations stay valid; `answerCommand` fails closed when omitted).
  5. `packages/chat-bridge-engine/src/entries.ts`: Add `labels?: string[]` to `VaultEntry`; pass `labels: normalizeEntityLabels(labels)` inside `toSharedNote`.
  6. `packages/chat-bridge-engine/src/labels.ts` _(new)_: Single-responsibility module for:
     - `DEFAULT_LIST_LABELS_LIMIT = 100`, `MAX_LIST_LABELS_LIMIT = 200`.
     - `aggregateLabels(entries: Iterable<{ labels?: readonly unknown[]; hidden: boolean }>): VaultLabelSummary[]` — normalises and deduplicates per entity, tallies `count` and `hiddenCount`, sorts by `b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)`.
     - `parseListLabelsArgs(value: string): { limit: number; offset: number } | null` — accepts `""` / `"{}"` as `{ limit: 100, offset: 0 }`; rejects invalid JSON, arrays, unknown keys, non-integer/out-of-range `limit`, or cursor not matching `/^(0|[1-9]\d{0,5})$/`.
     - `formatListLabelsPage(summaries: VaultLabelSummary[], args: { limit: number; offset: number }, maxReplyChars?: number): string` — omits `hiddenCount` when `0`, measures double-stringified length against `maxReplyChars - 200` including `truncated`/`nextCursor`, sets `truncated` and optional `nextCursor`.
  7. `packages/chat-bridge-engine/src/answer.ts`:
     - Add `MAX_ENTITY_LABELS = 64` and `MAX_SEARCH_LABELS = 20` (and small `boundLabels(labels, max)` helper returning `{ labels, ...(omitted > 0 ? { labelsOmitted: omitted } : {}) }`, mirroring `describeConnections`).
     - Include `boundLabels(note.labels, MAX_SEARCH_LABELS)` on each `search()` result item. Keep `score()` unchanged.
     - Include `boundLabels(note.labels, MAX_ENTITY_LABELS)` inside `describe()` (keeps `labels` intact when `content`/`lore` shrink inside the reply-size loop).
     - Handle `command.name === "list_labels"` in `answerCommand`: require `source.listLabels`, parse args (fail closed with `null` on invalid args), await `source.listLabels()`, re-check `isGrantCurrent(grant, source, now())` after awaiting, and return `formatListLabelsPage(...)`.
  8. `packages/chat-bridge-engine/src/background.ts`: Implement `listLabels()` inside `storedVault`, passing only entries that have matching text in `texts` (`texts.has(entry.id)`) so `list_labels` counts match the exact readable entries served by `get_entity` and `search_entities`. `withChanges` already preserves `labels` on existing, edited, and linked entries (and leaves pending created entries with `labels: undefined` → `[]`).
  9. `packages/chat-bridge-engine/src/index.ts`: Export `aggregateLabels` and `type VaultLabelSummary`.
  10. `packages/chat-bridge-engine/tests/answer.test.ts`: Update `voice`/`king` fixtures and existing `toEqual` assertions to include `labels`; update comment on line 107 ("fields we never send" → "fields text search does not score"); add tests for legacy mixed-case dedupe, label truncation (`labelsOmitted`), `list_labels` empty vault, sorting, pagination, `hiddenCount` omission, `MAX_REPLY_CHARS` page truncation, invalid args/cursor, missing `source.listLabels`, and mid-flight vault switch.
  11. `packages/chat-bridge-engine/tests/background.test.ts`: Add tests for `storedVault` / `answerInBackground` covering `list_labels`, `labels` in `get_entity` and `search_entities`, entries missing text excluded from counts, and pending `withChanges` edits/creates preserving labels.
  12. `apps/web/src/lib/stores/chat-bridge.svelte.ts`: Implement `listLabels()` in `createVaultNoteSource` calling `aggregateLabels(notes.allEntities.map((entry) => ({ labels: entry.labels, hidden: isSecret(notes, entry) })))`, returning `[]` when `isAiDisabled()` is `true`. (`readNote` already calls `toSharedNote`, so it picks up normalised `labels` automatically.)
  13. `apps/web/src/lib/stores/chat-bridge.test.ts`: Update line 389 `toEqual` expectation to include `labels: []`; add tests for normalised mixed-case `labels` in `readNote`, `listLabels` counts & `hiddenCount` (including `defaultVisibility: "hidden"` and `hidden`-labelled entries), and `aiDisabled` returning `[]`.
  14. `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`: Add real cross-layer contract tests (`cacheService` → Dexie `entityDb.graphEntities` → `openVault` → `withChanges` → `storedVault` → `answerCommand`) proving `labels` persist and round-trip in `get_entity`, `search_entities`, and `list_labels`, respect vault isolation and `defaultVisibility: "hidden"`, reflect pending background changes, and report `hiddenCount` accurately.
  15. `apps/workers/mcp-relay/relay.js`: Add `"list_labels"` to `READS` (`const READS = new Set(["get_entity", "search_entities", "list_labels"]);`).
  16. `apps/workers/mcp-relay/mcp.js`:
      - Add `list_labels` tool entry to `tools` (available in both RO/legacy and RW grants) with `readOnlyHint: true`, `openWorldHint: false`, `destructiveHint: false`, `additionalProperties: false`, optional `limit` (`integer`, `minimum: 1`, `maximum: 200`), optional `cursor` (`string`, `minLength: 1`, `maxLength: 6`, `pattern: "^(0|[1-9]\\d{0,5})$"`).
      - Replace single-key `argument(tool, args)` with a generalised `readArgument(tool, args)` helper:
        - `get_entity` and `search_entities` continue to accept `{ id }` / `{ query }` strictly and return the raw string value (100% backwards-compatible with existing tabs, service workers, and `fixture.txt`).
        - Object-arg read tools (`list_labels`, and later WS02's filtered `search_entities`) accept `undefined` or a plain object matching declared `properties`/`required`/`additionalProperties: false`, validating `string` (`minLength`, `maxLength`, non-blank, optional `pattern`) and `integer` (`minimum`, `maximum`), and returning `JSON.stringify(args ?? {})`.
  17. `apps/workers/mcp-relay/worker.test.js`:
      - Update legacy RO `tools/list` expectation (lines 230–233) to `["search_entities", "get_entity", "list_labels"]`.
      - Update full RW `tools/list` expectations (lines 257–265 and line 784) from 5 tools to 6 tools.
      - Add end-to-end test calling `list_labels` via `ChatBridgeConnection` and `answerInBackground`, checking `labels` on `get_entity`/`search_entities`, RO legacy access, empty vault response, and `-32602` on invalid `limit`, invalid `cursor`, or extra `vault` property.
  18. `apps/workers/mcp-relay/relay.test.js`: Add `list_labels` to read-retry and read-only session permission checks.
  19. `apps/workers/mcp-relay/smoke.mjs`: Update `tools/list` assertion (lines 100–109) from 5 tool names to 6 tool names (inserting `"list_labels"` after `"get_entity"`).

- **Verified Unchanged Files (no edits required)**:
  - `apps/web/src/lib/utils/entity-db.ts`: `GraphEntityRecord` extends `Omit<LocalEntity, "content" | "lore" | "contentPreview" | "contentLoaded">`, retaining `labels`, and Dexie versions 5–7 already index `*labels`.
  - `apps/web/src/lib/services/cache-mapping.ts`: `toCacheWriteBundle` spreads `...graphData` into `graphRecord`, preserving `labels`.
  - `apps/web/src/lib/service-worker/chat-answers.ts`: `openVault()` passes `GraphEntityRecord[]` straight into `withChanges` → `storedVault`.
  - `packages/chat-bridge-engine/src/changes.ts`: `applyEdit` and `applyLink` spread existing entries (preserving `labels`), `applyEntry` creates entries without `labels` (normalised to `[]`), and `revisionOf` hashes `[id, title, content, lore]` only.
  - `packages/schema/src/entity.ts`, `packages/schema/package.json`, `apps/web/vite.config.ts`: Unchanged.

- **Blast-Radius Caller & Test Check**:
  - `packages/chat-bridge-engine/tests/connection.test.ts` (mock `NoteSource` without `listLabels` — stays valid because `listLabels?` is optional).
  - `packages/schema/src/subpath-exports.test.ts` (unchanged; run to confirm `exports` map unaffected).
  - `scripts/package-side-effects.test.ts` (unchanged; run explicitly because `test:changed` may not auto-select it when editing `packages/schema/src/labels.ts`).
  - `apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts` (unchanged; confirms `withChanges` / `get_entity` compatibility).
  - `apps/workers/mcp-relay/README.md` (optional follow-up doc update once WS02/WS03 land; left out of this PR to keep scope focused).
  - `packages/ai-engine/src/vault-tool-*.ts` (unrelated internal Oracle tool surface; unaffected).

- **Data Contracts & State Flow**:
  - No Svelte component changes, no new stores, no IndexedDB/OPFS/`localStorage` schema changes, and **no migration needed**.
  - `VaultEntry.labels?: string[]` → `toSharedNote()` → `SharedNote.labels: string[]` (canonical lowercase, trimmed, deduplicated).
  - `get_entity` reply: `{ id, title, type, hiddenFromPlayers?, aliases, labels, labelsOmitted?, text, gmOnlyLore?, truncated?, connections, connectionsOmitted?, revision? }`. Never includes a key named `content`.
  - `search_entities` reply: array of `{ id, title, type, hiddenFromPlayers?, labels, labelsOmitted?, excerpt | gmOnlyExcerpt }`.
  - `list_labels` reply: `{ labels: [{ label: string, count: number, hiddenCount?: number }], truncated: boolean, nextCursor?: string }`.
  - `NoteSource.listLabels?()` is metadata-only in memory on foreground (`notes.allEntities`) and background (`entries` filtered by `texts.has(entry.id)`), never reading OPFS file bodies.
  - `revisionOf` continues to hash `[id, title, content, lore]`, so adding `labels` does not invalidate existing edit revisions.

- **UI Conventions**: Not applicable (no frontend UI changes).

- **Constitution Alignment**:
  - **I (Library-First)**: Normalisation in `packages/schema`, aggregation/pagination/formatting in `packages/chat-bridge-engine`, thin wiring in `apps/web` and `apps/workers/mcp-relay`.
  - **II (TDD)** & **X (Coverage)**: Unit + real cross-layer contract tests covering success, negative, empty, truncation, secrecy, and vault-switch paths.
  - **III (Simplicity & YAGNI)**: Reuses `isPlayerSafeEntity`, `MAX_REPLY_CHARS`, and native `trim().toLowerCase()` semantics; skips premature `entities.ts` refactor and subpath export.
  - **V (Privacy)**: Vault-scoped, grant-checked before and after async reads, guest-excluded, `aiDisabled`-gated, no relay caching or logging of label names.
  - **VII (User Docs)**: No new app UI surface; MCP pilot docs stay in `apps/workers/mcp-relay/README.md` (follow-up after Epic #6563 or WS02/WS03).
  - **VIII (DI)**: Reuses existing constructor-injected `ChatBridgeConnection` and `createVaultNoteSource` dependencies.
  - **XII (Labels Over Tags)**: Strictly uses `labels` / `list_labels` terminology everywhere; never exposes `tags`.
  - **XIII (Discovery Intent Governance)**: N/A (no public discovery page).
  - **XIV (Bounded Responsibility)**: All touched files stay under 500 lines (`chat-bridge.svelte.ts` ~432 lines, `relay.js` 416 lines, `answer.ts` ~255 lines, `mcp.js` ~235 lines). New pure logic lives in dedicated `labels.ts` modules.

### Key Technical Decisions & Tradeoffs

1. **GM-scoped `list_labels` with optional `hiddenCount` (locked-in decision)**:
   - _Note on issue #6564 text_: The original issue body mentioned "never leak hidden-only labels/counts". The locked-in product decision explicitly supersedes that for the paired GM connector: `list_labels` is **GM-scoped across all vault entities**, consistent with `get_entity` and `search_entities` (which already return `hiddenFromPlayers: true` and `gmOnlyLore` to the paired GM). To preserve secrecy awareness, every label tracks `hiddenCount` (entities where `isSecret` / `!isPlayerSafeEntity` is `true`, including drafts) and includes `hiddenCount` whenever `> 0`, omitting it when `0`. Guest sessions remain completely excluded (`activeVaultId() => null`).
2. **Trim + lowercase only (no internal whitespace collapse)**:
   - Native UI (`apps/web/src/lib/stores/vault/entities.ts:289,316,550–551`, `LabelSettings.svelte:19,40`, `LabelInput.svelte:32`, and `packages/vault-engine/src/label-suggestions.ts:49–50`) strictly uses `trim().toLowerCase()`, preserving spaces and hyphens (e.g. `"world-building"`, `"act 1"`). Matching that exact rule avoids silently altering existing vault labels and avoids mismatches when WS03 removes labels.
3. **`MAX_ENTITY_LABEL_CHARS = 64` (reject invalid on normalisation)**:
   - Above `label-suggestions.ts`'s `48` and `entity-template-public.ts`'s `30`, below relationship label's `160`. Rejecting non-strings, empty strings, `[\r\n\0]`, and strings `> 64` chars prevents malformed YAML frontmatter from bloating MCP replies.
   - _Tradeoff_: A legacy user-typed label longer than `64` chars would be omitted from MCP reads. If that arises in practice, raise the cap or return a bounded truncated warning in a follow-up.
4. **Sort order: `count` desc, then code-unit `label` asc**:
   - Most-used labels surface first when a vault is truncated, and code-unit comparison (`<` / `>`) guarantees identical order across browser, service worker, and Bun/Workers runtimes (unlike `localeCompare`).
5. **Offset cursor (`/^(0|[1-9]\d{0,5})$/`) over keyset cursor**:
   - Simple, stateless, trivially validated identically in `mcp.js` and `chat-bridge-engine` without sharing a cursor codec across the Worker bundle. _Tradeoff_: Less stable than a keyset cursor under concurrent label edits mid-pagination, which is acceptable for vault label sets (typically tens to a few hundred labels).
6. **Barrel export in `packages/schema/src/index.ts` (no new subpath export in WS01)**:
   - `mcp.js` only validates integer `limit` and regex `cursor` for `list_labels`; it does not need `normalizeEntityLabel` or `MAX_ENTITY_LABEL_CHARS` yet. Skipping a new entry in `packages/schema/package.json` `exports` avoids touching `package.json`, `subpath-exports.test.ts`, and `apps/web/vite.config.ts`. WS02 (`#6565`) can add `"./src/labels"` (matching `"./src/chat-bridge-creation"`) when `search_entities` starts accepting `labels: string[]`.
7. **Background `listLabels` skips entries without text**:
   - `storedVault` already returns `null` for entries missing from `texts` (`background.ts:62`). Filtering `listLabels` by `texts.has(entry.id)` guarantees `list_labels` counts agree with `get_entity` and `search_entities`.
8. **Optional `listLabels?` on `NoteSource` and generalised `readArgument` in `mcp.js`**:
   - Keeps `NoteSource` backwards-compatible with existing test stubs while failing closed (`return null`) if unimplemented. Keeping raw string `command.value` for `get_entity` and `search_entities` preserves compatibility with older browser tabs/workers; WS02 can opt into JSON encoding only when optional filter fields are supplied.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - Paired RO or RW client calls `list_labels` with `{}`, `{ limit: 50 }`, or `{ limit: 50, cursor: "50" }` → receives sorted `{ labels: [...], truncated, nextCursor? }` with `hiddenCount` omitted when `0`, identical across foreground and sleeping-page service worker paths.
  - `get_entity` and `search_entities` return canonical deduplicated `labels: string[]` (including legacy mixed-case entries like `["Publishing", "publishing"]` collapsed to `["publishing"]`).
  - Pending background changes (`withChanges`) stay reflected in `labels` and `list_labels` counts.
- **Negative / Error Path**:
  - `list_labels` called with extra properties (e.g. `{ vault: "other" }`), non-integer or out-of-range `limit` (`0`, `201`, `1.5`, `"10"`), malformed `cursor` (`"-1"`, `"01"`, `"abc"`, `""`), non-object args (array, string, null) → JSON-RPC `-32602` `"Invalid arguments"` in `mcp.js` (and `null` / refusal if sent directly to `answerCommand`).
  - `list_labels` on a disconnected/revoked/expired session → `410` / `"This connection has ended."`.
  - Transient Durable Object reset on `list_labels` → retried once by `readThrough` (since `"list_labels"` is in `READS`).
  - `list_labels` when `source.listLabels` is absent → `answerCommand` returns `null` (fail closed).
  - Guest vault or `aiDisabled` → `activeVaultId()` is `null` (guest) or `listLabels()` returns `[]` (`aiDisabled`).
  - Malformed/over-long/control-char legacy labels in frontmatter → dropped by `normalizeEntityLabels` without throwing or overflowing replies.
- **Cancellation / Edge Cases**:
  - Empty vault or vault with zero labels → `{"labels":[],"truncated":false}` (not `"{}"`, so `mcp.js` does not treat it as `unreadable()`).
  - Past-end valid cursor (e.g. `cursor: "500"` on a 3-label vault) → `{"labels":[],"truncated":false}`.
  - Large label set exceeding `MAX_REPLY_CHARS - 200` (including double JSON escaping) → stops before overflow, sets `truncated: true`, and emits `nextCursor` pointing to the next unreturned index.
  - Entity with `> 64` labels on `get_entity` (or `> 20` on `search_entities`) → returns bounded slice plus `labelsOmitted`.
  - Vault switch or share revocation while `await source.listLabels()` is in flight → post-await `isGrantCurrent` check returns `null` and drops the reply.
  - Duplicate mixed-case labels on one entity (`["Publishing", "publishing"]`) → counted once (`count: 1`, `hiddenCount: 1` if hidden).
  - Entry with missing `EntityContentRecord` in background `storedVault` → excluded from `listLabels` counts to stay consistent with `readNote` / `findNotes`.

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (19 files, 0 UI, 0 migrations):

- [ ] **Task 1: Tests first — schema normalisation** — Create `packages/schema/src/labels.test.ts` covering trimming, lowercasing, spaces/hyphens, deduplication, length boundary (`64`/`65`), empty/whitespace-only, non-string, and control characters (`\r`, `\n`, `\0`).
- [ ] **Task 2: Schema helper** — Create `packages/schema/src/labels.ts` and re-export from `packages/schema/src/index.ts`. Verify zero side effects (`sideEffects: false`).
- [ ] **Task 3: Tests first — `chat-bridge-engine`** — Update `packages/chat-bridge-engine/tests/answer.test.ts` and `packages/chat-bridge-engine/tests/background.test.ts` with failing tests for `labels` on `get_entity`/`search_entities`, `labelsOmitted`, `list_labels` (empty, mixed-case dedupe, `hiddenCount` omission, sort order, pagination, `MAX_REPLY_CHARS` truncation, invalid args/cursor, missing `source.listLabels`, vault-switch cancellation), `label-only` search remaining `[]`, missing-text exclusion, and pending `withChanges`.
- [ ] **Task 4: `chat-bridge-engine` implementation** — Update `types.ts`, `entries.ts`, add `labels.ts`, and update `answer.ts`, `background.ts`, and `index.ts`.
- [ ] **Task 5: Tests first — foreground store & SW contract** — Update `apps/web/src/lib/stores/chat-bridge.test.ts` (including existing `toEqual` fixture + `listLabels`, `hiddenCount`, `defaultVisibility: "hidden"`, `aiDisabled`) and `apps/web/src/lib/service-worker/chat-answers.contract.test.ts` (Dexie `GraphEntityRecord` round-trip, vault isolation, `defaultVisibility: "hidden"`, pending background changes).
- [ ] **Task 6: Foreground `NoteSource` wiring** — Implement `listLabels()` in `createVaultNoteSource` in `apps/web/src/lib/stores/chat-bridge.svelte.ts`.
- [ ] **Task 7: Tests first — `mcp-relay`** — Update `apps/workers/mcp-relay/worker.test.js`, `relay.test.js`, and `smoke.mjs` for 6 tools (3 legacy RO tools), `list_labels` read-retry and RO access, end-to-end `list_labels` + `labels` flow, empty vault reply, and invalid argument rejections.
- [ ] **Task 8: `mcp-relay` plumbing** — Add `"list_labels"` to `READS` in `apps/workers/mcp-relay/relay.js`; add `list_labels` tool definition and generalised `readArgument(tool, args)` in `apps/workers/mcp-relay/mcp.js`.
- [ ] **Task 9: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 10: Verification gate** — Run every command in Section 4 and report what was and was not verified (note: `smoke.mjs` requires local Playwright/Chromium + local Worker).

---

## 4. Verification Gate

```bash
# Impacted-only tests
bun run test:changed

# Explicit cross-workspace / non-auto-selected checks listed in Section 2
bun test scripts/package-side-effects.test.ts
bun test packages/schema/src/subpath-exports.test.ts
bun test packages/chat-bridge-engine/tests/connection.test.ts
bun run --filter @codex/mcp-relay test

# Impacted lint and scoped type-checks
bun run lint:changed
bun run typecheck:changed
# Or explicitly inside apps/web when web is affected:
# bunx svelte-check --tsconfig ./tsconfig.json --threshold error

# Fallow audit (0 introduced findings)
bun run fallow:audit

# Pre-PR review & stamp (Sweeps 0–8 on git diff origin/staging...HEAD)
bun scripts/codex-review-stamp.mjs
```
