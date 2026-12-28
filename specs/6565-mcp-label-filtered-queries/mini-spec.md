# 02 — MCP: Filter Entity Queries by Labels Mini-Spec

**Issue**: [#6565](https://github.com/eserlan/Codex-Cryptica/issues/6565) (WS02 of Epic [#6563](https://github.com/eserlan/Codex-Cryptica/issues/6563))
**Status**: Ready for implementation
**Depends on**: WS01 [#6564](https://github.com/eserlan/Codex-Cryptica/issues/6564) (landed at `c1a5402`)

---

## 1. Specification (What & Why)

### Problem Statement

WS01 added `list_labels` and exposed normalised `labels` on `get_entity` and `search_entities` replies, so connected MCP clients can now see a vault's label taxonomy. However, `search_entities` still accepts only a mandatory raw-string `query`, returns at most 10 results with no pagination or truncation flag, cannot answer label-only queries, and relies on `source.findNotes(query, 30)` on the foreground — which truncates candidates before any label or type filter could run.

This slice extends `search_entities` with optional `labels`, `labelMatch` (`"all" | "any"`, defaulting to `"all"`), optional `type`, and bounded pagination (`limit`, `cursor`). Filtering runs before result limits and pagination via a new optional `listNotes?()` method on `NoteSource` (implemented on both foreground and background paths), while legacy `{ query }`-only calls keep their raw-string wire format and bare JSON array `[...]` response for full backwards compatibility.

### Scope & Boundaries

- **In Scope**:
  - Expose `"./src/labels": "./src/labels.ts"` in `packages/schema/package.json` `exports` (matching `"./src/chat-bridge-creation"`) so `apps/workers/mcp-relay/mcp.js` reuses `normalizeEntityLabel` directly without duplicating length or control-character rules.
  - Add `VaultNoteSummary` and optional `listNotes?(): Promise<VaultNoteSummary[]>` on `NoteSource` in `packages/chat-bridge-engine/src/types.ts`.
  - Add a dedicated `packages/chat-bridge-engine/src/search.ts` module handling structured `search_entities` argument parsing, label/type filtering, deterministic code-unit sorting, and bounded envelope formatting (`MAX_REPLY_CHARS - 200` double-serialised).
  - Update `packages/chat-bridge-engine/src/answer.ts` to support legacy `{ query }`-only bare-array calls, label-only (and type-only) queries, combined text + label + type queries, and unfiltered paginated text queries, always applying label and type filters before limits/pagination.
  - Implement `listNotes()` on both foreground (`createVaultNoteSource` in `apps/web/src/lib/stores/chat-bridge.svelte.ts`) and background (`storedVault` in `packages/chat-bridge-engine/src/background.ts`, excluding entries missing text and preserving pending `withChanges`).
  - Extend `search_entities` in `apps/workers/mcp-relay/mcp.js` with optional `query`, `labels`, `labelMatch`, `type`, `limit`, and `cursor`, validating array/enum/string/integer rules while preserving raw-string encoding for legacy `{ query }`-only calls.
  - Unit, background, foreground, real Dexie cross-layer contract, and Worker/Relay end-to-end tests covering intersection, union, unknown labels, empty/label-only queries, combined queries, filter-before-limit, pagination determinism, truncation, hidden entities, invalid arguments, and vault-switch cancellation.

- **Out of Scope**:
  - Adding, removing, or renaming labels via MCP (deferred to WS03).
  - Modifying `score()` to score labels during plain text search (bare-string text queries such as `"publishing"` still return `[]`).
  - Adding label filtering to `packages/search-engine` or `packages/search-orchestrator` (keeps blast radius out of the in-app Explorer search worker).
  - Modifying `apps/workers/mcp-relay/relay.js` (`"search_entities"` is already in `READS`), `apps/workers/mcp-relay/fixture.txt` (keeps working via legacy raw-string encoding), or `apps/workers/mcp-relay/smoke.mjs` (tool count remains 6 and its `{ query }`-only calls stay bare arrays).
  - Modifying `EntitySchema`, IndexedDB stores/versions, OPFS layout, `apps/web/vite.config.ts`, or `apps/web/src/lib/service-worker/chat-answers.ts`.
  - Modifying internal Oracle vault tools in `packages/ai-engine/src/vault-tool-*.ts`.
  - Saved views, public discovery pages (Constitution XIII does not apply), or in-app UI changes.

### Acceptance Criteria

- [ ] **Legacy backwards compatibility**: Calling `search_entities` with only `{ query: "..." }` sends the raw string `command.value` from `mcp.js`, keeps `score()` unchanged (labels are not text-scored), caps at 10 results, and returns a bare JSON array `[...]` (or `"[]"` on no match).
- [ ] **Structured response envelope**: Calling `search_entities` when any of `labels`, `type`, `limit`, or `cursor` is provided returns `{ results, truncated, nextCursor? }` (omitting `nextCursor` when `truncated` is `false`), staying at or below `MAX_REPLY_CHARS - 200` measured after double JSON serialisation. An empty match or past-end valid cursor returns `{"results":[],"truncated":false}` (never `"{}"`).
- [ ] **Tool schema & argument validation (`-32602`)**:
  - `search_entities` keeps `readOnlyHint: true`, `openWorldHint: false`, `destructiveHint: false`, and `additionalProperties: false`, with optional `query` (`string`, `maxLength: 300`), `labels` (`array` of `1..20` strings passing `normalizeEntityLabel`), `labelMatch` (`"all" | "any"`, default `"all"`), `type` (`string`, `1..64` chars, non-blank, no `[\r\n\0]`), `limit` (`integer`, `1..50`, default `10`), and `cursor` (`string`, matching `/^(0|[1-9]\d{0,5})$/`).
  - Rejects with JSON-RPC `-32602` (and `null` in `answerCommand`): unknown keys, non-object args, `{}` or pagination-only args (at least one of non-blank `query`, non-empty `labels`, or non-blank `type` is required), `labelMatch` without `labels`, empty `labels: []`, `labels` containing any non-string / blank / control-char / `> 64`-char entry, `labels.length > 20`, blank-only legacy `{ query: "   " }`, invalid `labelMatch`, invalid/blank/over-long/control-char `type`, invalid/out-of-range `limit`, or malformed `cursor`.
  - Allows `{ query: "", labels: ["npc"] }` and `{ query: "   ", labels: ["npc"] }` as label-only queries when `labels` (or `type`) is supplied.
- [ ] **Label normalisation & matching semantics**:
  - Request `labels` and entity labels are normalised via `normalizeEntityLabel` / `normalizeEntityLabels` from `schema` (case-insensitive, trimmed, deduplicated; spaces and hyphens preserved).
  - `labelMatch: "all"` (default) requires every normalised request label to be present on the entity; an unknown label yields `{"results":[],"truncated":false}`.
  - `labelMatch: "any"` matches entities carrying at least one normalised request label; mixing a known and an unknown label returns entities carrying the known label.
  - Optional `type` matches `entry.type.trim().toLowerCase()` case-insensitively (supports custom user entity types without hardcoding a closed enum).
- [ ] **Filter-before-limit**: When `labels` or `type` is present, label and type filters run against all entries returned by `source.listNotes()` **before** any text-candidate cap, result limit, or pagination slice. A matching entry ranked past position 30 in full-text search is still returned when filtered by its label/type.
- [ ] **Deterministic ordering across pages**:
  - Text queries (legacy and structured) sort by `score` descending, then code-unit `title` ascending (lowercased first, raw `title` tie-break), then code-unit `id` ascending — never locale-dependent `localeCompare`.
  - Label-only / type-only queries (omitted or blank `query`) sort by code-unit `title` ascending (lowercased first, raw `title` tie-break), then code-unit `id` ascending.
  - Sequential pagination via `nextCursor` returns disjoint, complete pages without gaps or duplicates on an unchanged vault.
- [ ] **GM-scoped secrecy & excerpts**:
  - Consistent with WS01, filtered queries cover all entries visible to the paired GM and preserve `hiddenFromPlayers: true` on hidden entries and `gmOnlyExcerpt` when text matches only `gmOnlyLore` (or when a label-only/type-only hit has blank `content` and non-blank `lore`).
  - `labels` on each result item remain bounded to `MAX_SEARCH_LABELS` (`20`) with optional `labelsOmitted`.
- [ ] **Foreground & background parity**: Both `createVaultNoteSource` (metadata-only `notes.allEntities`, zero OPFS reads for non-matching entries) and `storedVault` (excluding entries missing from `texts` and reflecting pending `withChanges` renames/edits/creates) implement `listNotes()`, honour active vault scope, grant expiry, guest exclusion (`isGuest` -> `[]`), and `aiDisabled` (`[]`), and drop replies if the grant stops being current during any `await`.
- [ ] **Relay resilience**: JSON-encoded `search_entities` calls continue to work on read-only / legacy `vault:read` grants and retry once on transient Durable Object resets.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

**PR Slice Budget**: 15 files total (1 new source file, 14 edited source/config/test files). Zero UI files, zero schema/DB migrations, zero changes to `relay.js`, `fixture.txt`, `smoke.mjs`, or `apps/web/vite.config.ts` — fits cleanly in **one PR slice**.

- **Affected Packages / Files**:
  1. `packages/schema/package.json`: Add `"./src/labels": "./src/labels.ts"` to `exports` (matching `"./src/chat-bridge-creation"`). Zero runtime change for `apps/web`, which already imports from `"schema"`.
  2. `packages/schema/src/subpath-exports.test.ts`: Extend the exact `exports` map expectation and dynamic import check with `"schema/src/labels"`.
  3. `packages/chat-bridge-engine/src/types.ts`:
     - Add `export interface VaultNoteSummary { id: string; title: string; type: string; labels: string[]; hidden: boolean }`.
     - Add optional `listNotes?(): Promise<VaultNoteSummary[]>` to `NoteSource` (optional so existing mock/external `NoteSource` implementations stay valid; `answerCommand` fails closed with `null` when filtered queries lack it).
  4. `packages/chat-bridge-engine/src/search.ts` _(new)_: Single-responsibility module mirroring `labels.ts`:
     - Constants: `DEFAULT_SEARCH_LIMIT = 10`, `MAX_SEARCH_PAGE_LIMIT = 50`, `MAX_SEARCH_FILTER_LABELS = 20`, `MAX_ENTITY_TYPE_CHARS = 64`, `READ_BATCH_SIZE = 16`, `MAX_UNFILTERED_CANDIDATES = 200`.
     - `SearchEntitiesRequest` type: `{ query: string; labels?: string[]; labelMatch: "all" | "any"; type?: string; limit: number; offset: number; structured: boolean }`.
     - `parseSearchEntitiesArgs(value: string): SearchEntitiesRequest | null`:
       - If `!value.trimStart().startsWith("{")`, parse as legacy raw text query (`structured: false`, `limit: DEFAULT_SEARCH_LIMIT`, `offset: 0`).
       - Otherwise try `JSON.parse`: if valid plain object, validate strictly against allowed keys (`query`, `labels`, `labelMatch`, `type`, `limit`, `cursor`), enforce `normalizeEntityLabel(item) !== null` on every label (`1..20` entries, deduplicated via `normalizeEntityLabels`), validate `labelMatch` (only allowed when `labels` is present; default `"all"`), validate `type` (`1..64` chars, non-blank, no `[\r\n\0]`, lowercased), validate `limit` (`1..50` integer), validate `cursor` (`/^(0|[1-9]\d{0,5})$/`), and require at least one of non-blank `query`, non-empty `labels`, or non-blank `type`; return `null` on any violation.
       - If `value` starts with `{` but fails `JSON.parse` (or parses to a non-plain value), treat it as a legacy raw text query so searching literal `{` text remains safe.
     - `compareByTitleAndId(a: { title: string; id: string }, b: { title: string; id: string }): number`: locale-independent code-unit compare on lowercased `title`, then raw `title`, then raw `id`.
     - `matchesNoteFilters(entry: VaultNoteSummary, req: SearchEntitiesRequest): boolean`: checks normalised `labels` (`every` for `"all"`, `some` for `"any"`) and optional lowercased `type`.
     - `formatSearchPage(items: Array<object | null>, offset: number, total: number, maxReplyChars?: number): string`: skips `null` entries while advancing `nextOffset`, stops before double-serialised length exceeds `maxReplyChars - 200`, sets `truncated = nextOffset < total`, omits `nextCursor` when `!truncated`, and returns `{"results":[],"truncated":false}` when empty or past-end.
  5. `packages/chat-bridge-engine/src/answer.ts`:
     - Update `rankNotes` sort tie-breaker to use `compareByTitleAndId` after `b.score - a.score` (guarantees identical deterministic ordering in `storedVault.findNotes()` and `search()`).
     - Update `excerptOf(note, words)` so that when `words.length === 0 && !note.content.trim() && note.lore.trim()`, it returns `{ gmOnlyExcerpt: excerptAround(note.lore, []) }` instead of `{ excerpt: "" }` (never leaking lore into `excerpt`).
     - Split `search()` cleanly into:
       - **Legacy path** (`!req.structured`): existing `source.findNotes(query, MAX_CANDIDATES)` → `readShared` → `score > 0` → `score desc, title asc, id asc` → slice `10` → bare JSON array `[...]`.
       - **Filtered path** (`req.labels || req.type`): require `source.listNotes` (fail closed with `null` if absent), `await source.listNotes()`, re-check `isGrantCurrent`, filter ALL entries via `matchesNoteFilters`, and sort by `compareByTitleAndId`.
         - If `!phrase` (label-only / type-only): slice `[offset, offset + limit]`, call `readShared` only for the slice, format via `formatSearchPage` (zero OPFS reads for non-page or non-matching entries).
         - If `phrase` (combined text + label + type): read all filtered candidates via `readShared` in bounded chunks of `READ_BATCH_SIZE` (`16`), checking `isGrantCurrent` between chunks (never calling `findNotes(query, 30)`), score each with `score()`, filter `score > 0`, sort by `score desc` then `compareByTitleAndId`, slice `[offset, offset + limit]`, and format via `formatSearchPage`.
       - **Unfiltered paginated path** (`req.structured && !req.labels && !req.type`, i.e. `query` + `limit`/`cursor`): call `source.findNotes(query, Math.min(MAX_UNFILTERED_CANDIDATES, Math.max(MAX_CANDIDATES, (offset + limit) * 3)))`, `readShared`, score/filter/sort deterministically, slice `[offset, offset + limit]`, and format via `formatSearchPage`.
     - Check `isGrantCurrent(grant, source, now())` after every async boundary before returning.
  6. `packages/chat-bridge-engine/src/background.ts`: Implement `listNotes()` inside `storedVault`, yielding `{ id: entry.id, title: entry.title, type: entry.type, labels: normalizeEntityLabels(entry.labels), hidden: isSecret(entry) }` only for entries where `texts.has(entry.id)` (consistent with `readNote` and `listLabels`).
  7. `packages/chat-bridge-engine/src/index.ts`: Export `type VaultNoteSummary`.
  8. `packages/chat-bridge-engine/tests/answer.test.ts`: Keep legacy bare-string assertions (including `"publishing"` / `"royalty"` returning `[]`); add `describe("search_entities filtering and pagination", ...)` covering `all` (default) vs `any`, unknown labels, label-only, type-only, combined `query` + `labels` + `type`, filter-before-limit with `> 30` text matches, code-unit `title`/`id` tie-breaking across pages, past-end cursor, empty envelope, lore-only excerpt secrecy, `MAX_REPLY_CHARS - 200` double-serialised truncation, invalid JSON args/labels/`labelMatch`/`type`/`limit`/`cursor`, missing `source.listNotes`, and mid-flight vault switch cancellation (during `listNotes` and between read batches).
  9. `packages/chat-bridge-engine/tests/background.test.ts`: Update line 446 comment (bare-string `"nobility"` remains `[]`, while `{"labels":["nobility"]}` finds `duke`); add tests for `storedVault.listNotes()` excluding missing-text entries and `answerInBackground` handling label-only, combined, and pending-`withChanges` (rename + content edit + create) filtered searches.
  10. `apps/web/src/lib/stores/chat-bridge.svelte.ts`: Implement `listNotes()` in `createVaultNoteSource` returning `[]` when `notes.isGuest || isAiDisabled()`, otherwise mapping `notes.allEntities` with `normalizeEntityLabels(entry.labels)` and `isSecret(notes, entry)` (zero OPFS reads).
  11. `apps/web/src/lib/stores/chat-bridge.test.ts`: Add tests for `createVaultNoteSource.listNotes()` covering normalised labels, `hidden` flags (drafts, `hidden` label, `defaultVisibility: "hidden"`), `isGuest`, and `aiDisabled`.
  12. `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`: Add real Dexie cross-layer contract tests (`cacheService` → `entityDb` → `openVault` → `withChanges` → `storedVault` → `answerCommand`) for `search_entities` with `labels` (`all`/`any`), label-only, combined `query` + `labels` + `type`, pagination, vault isolation, `defaultVisibility: "hidden"`, and pending background changes.
  13. `apps/workers/mcp-relay/mcp.js`:
      - Import `{ MAX_ENTITY_LABEL_CHARS, normalizeEntityLabel } from "schema/src/labels"`.
      - Replace the generated `search_entities` schema with an explicit `searchEntitiesTool` definition (optional `query`, `labels`, `labelMatch`, `type`, `limit`, `cursor`; `additionalProperties: false`; updated description explaining label filtering, `labelMatch`, pagination, and `hiddenFromPlayers`/`gmOnlyExcerpt`). Keep `get_entity` as-is in `LEGACY_READ_TOOLS`.
      - Extend `validateProperty` to support `enum`, optional single-line control-char checks (`noControlChars`), optional `allowEmpty` for `query` in structured mode, and bounded string `array` validated with `normalizeEntityLabel` (`itemValidator`).
      - Add `searchArgument(schema, args)`: if `args` is a plain object whose sole own key is `"query"`, delegate to `legacyArgument` and return the raw string; otherwise validate via `objectArgument`, reject `labelMatch` without `labels`, require at least one of non-blank `query`, non-empty `labels`, or non-blank `type`, and return `JSON.stringify(clean)`.
  14. `apps/workers/mcp-relay/worker.test.js`:
      - Keep RO/legacy `tools/list` (`3` tools) and full RW `tools/list` (`6` tools) checks; verify `search_entities` annotations and `additionalProperties: false`.
      - Add `-32602` validation matrix for `search_entities` (`{}`, `{ limit: 5 }`, `{ cursor: "0" }`, `{ labelMatch: "any" }`, `{ query: "king", labelMatch: "any" }`, `{ labels: [] }`, `{ labels: "npc" }`, `{ labels: [""] }`, `{ labels: ["bad\nlabel"] }`, `{ labels: ["x".repeat(65)] }`, `{ labels: Array(21).fill("a") }`, `{ labelMatch: "some" }`, `{ type: "" }`, `{ type: "a\nb" }`, `{ type: "x".repeat(65) }`, `{ limit: 0 }`, `{ limit: 51 }`, `{ limit: 1.5 }`, `{ limit: "10" }`, `{ cursor: "-1" }`, `{ cursor: "01" }`, `{ cursor: "abc" }`, `{ query: "x", vault: "other" }`, `{ query: "   " }`).
      - Extend both `ChatBridgeConnection` and `answerInBackground` end-to-end tests with legacy bare-array `{ query }`, label-only `{ labels }`, combined `{ query, labels, type }`, `labelMatch: "any"` with an unknown label, empty match envelope, and pagination.
  15. `apps/workers/mcp-relay/relay.test.js`: Add JSON-encoded `search_entities` (`{"labels":["publishing"]}`) to the read-retry and read-only session permission tests.

- **Verified Unchanged Files (no edits required)**:
  - `apps/workers/mcp-relay/relay.js`: `"search_entities"` is already in `READS` (`relay.js:13`).
  - `apps/workers/mcp-relay/fixture.txt` & `apps/workers/mcp-relay/smoke.mjs`: Legacy `{ query }`-only calls remain raw-string encoded and bare-array responses; tool list stays at 6 tools.
  - `apps/web/src/lib/service-worker/chat-answers.ts`, `apps/web/src/lib/utils/entity-db.ts`, `apps/web/src/lib/services/cache-mapping.ts`, `packages/chat-bridge-engine/src/changes.ts`: `GraphEntityRecord` already persists `labels` and `type`; `openVault` and `withChanges` preserve them on edits/links and leave pending creates with `labels: undefined` → `[]`.
  - `packages/schema/src/labels.ts` & `packages/schema/src/labels.test.ts`: Reused as-is.
  - `apps/web/vite.config.ts`: `apps/web` imports from `"schema"`, not `"schema/src/labels"`.

- **Blast-Radius Caller & Test Check**:
  - `packages/chat-bridge-engine/tests/connection.test.ts` (mock `NoteSource` omits `listNotes` — stays valid because `listNotes?` is optional; run explicitly in Verification Gate).
  - `apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts` (unchanged; confirms background read/write compatibility).
  - `scripts/package-side-effects.test.ts` (unchanged; run explicitly because `packages/schema/package.json` is edited).
  - `packages/search-orchestrator` and `packages/search-engine` (untouched; confirmed `SearchEngine.search` applies `limit` and `fetchLimit = Math.max(limit * 4, 40)` before external filtering and returns `[]` on blank queries, which is why WS02 uses `source.listNotes()`).
  - `packages/ai-engine/src/vault-tool-*.ts` (separate internal Oracle tool surface; unaffected).

- **Data Contracts & State Flow**:
  - No Svelte component changes, no new stores, no IndexedDB/OPFS/`localStorage` schema changes, and **no migration needed**.
  - Wire format for `search_entities`:
    - Legacy `{ query }` → raw string `command.value` → bare JSON array `Array<{ id, title, type, hiddenFromPlayers?, labels, labelsOmitted?, excerpt | gmOnlyExcerpt }>`.
    - Structured (`labels`, `type`, `limit`, or `cursor` present) → JSON string `command.value` → `{ results: Array<{ id, title, type, hiddenFromPlayers?, labels, labelsOmitted?, excerpt | gmOnlyExcerpt }>, truncated: boolean, nextCursor?: string }`.
  - `NoteSource.listNotes?()` returns lightweight metadata (`VaultNoteSummary[]`) from memory on both foreground (`notes.allEntities`) and background (`entries` filtered by `texts.has(entry.id)`).

- **UI Conventions**: Not applicable (no frontend UI changes).

- **Constitution Alignment**:
  - **I (Library-First)**: Label normalisation in `packages/schema`; search parsing, filtering, sorting, and pagination in `packages/chat-bridge-engine/src/search.ts`; thin wiring in `apps/web` and `apps/workers/mcp-relay`.
  - **II (TDD)** & **X (Coverage)**: Unit + real Dexie cross-layer contract + Worker/Relay E2E tests covering success, negative, empty, truncation, secrecy, and vault-switch cancellation paths.
  - **III (Simplicity & YAGNI)**: Reuses WS01's `normalizeEntityLabel`, `offset` cursor regex, `boundLabels`, `secrecy`, and `MAX_REPLY_CHARS - 200` double-serialised budget pattern without touching the in-app search worker.
  - **V (Privacy)**: Vault-scoped, grant-checked before and after every `await` (including between read batches), guest-excluded, `aiDisabled`-gated, no relay caching or logging of query text or label names.
  - **VII (User Docs)**: No new app UI surface; relay `README.md` update can follow once WS03 finishes Epic #6563.
  - **VIII (DI)**: Extends existing injected `NoteSource` interface with optional `listNotes?()`.
  - **XII (Labels Over Tags)**: Strictly uses `labels` / `labelMatch`; never exposes `tags`.
  - **XIII (Discovery Intent Governance)**: N/A (no public discovery page).
  - **XIV (Bounded Responsibility)**: All touched files stay under 500 lines (`chat-bridge.svelte.ts` ~445, `mcp.js` ~356, `answer.ts` ~260, `background.ts` ~222, `types.ts` ~140, new `search.ts` ~160).

### Key Technical Decisions & Tradeoffs

1. **Optional `listNotes?()` on `NoteSource` instead of extending `findNotes()`**:
   - `findNotes(query, limit)` delegates to `SearchEngine.search()` on foreground, which cannot run label-only queries and truncates at `limit` before external filtering. Adding `listNotes?(): Promise<VaultNoteSummary[]>` keeps `findNotes()` unchanged for legacy text search, avoids modifying `packages/search-engine` / `search-orchestrator`, requires zero OPFS reads for label-only / non-matching entries, and keeps existing mock `NoteSource` stubs compiling cleanly (failing closed with `null` when absent on filtered calls).
2. **Envelope triggered by `labels`, `type`, `limit`, or `cursor`; bare array preserved for `{ query }`-only**:
   - Preserves 100% wire and output backwards compatibility for existing clients, `smoke.mjs`, and `fixture.txt`, while giving paginated and filtered calls explicit `{ results, truncated, nextCursor? }`.
   - `labelMatch` without `labels` is rejected with `-32602` rather than ignored as a silent no-op.
3. **Allowing `type`-only queries alongside label-only and combined queries**:
   - Because the filter-first `listNotes()` path already handles blank/omitted `query` identically for `labels`, `type`, or both, allowing `{ type: "character" }` adds zero extra code and matches issue #6565 ("combined text/type filters where supported").
   - `type` is matched case-insensitively as a trimmed string (`1..64` chars, no `[\r\n\0]`) rather than a closed enum, because Codex Cryptica permits custom user entity types (`EntityTypeSchema = z.string()`).
4. **Batched `readShared` over ALL label/type-filtered candidates for combined queries**:
   - Guarantees exact filter-before-limit recall and exact pagination even when a label matches `> 30` text hits, without reading any entry outside the filter set. Reading in chunks of `16` and re-checking `isGrantCurrent` between chunks avoids opening hundreds of OPFS handles simultaneously and aborts promptly on vault switch.
   - _Tradeoff_: If a single label covers thousands of entities on a slow foreground OPFS device, reading every candidate's full text for a combined text+label query could approach the relay's 25s `HOLD_MS` timeout (background reads come from an in-memory IDB `Map`). A follow-up can add label indexing to `search-engine` or an opaque scan cursor only if real vaults hit that limit.
5. **Unfiltered paginated queries (`query` + `limit`/`cursor`, no `labels`/`type`)**:
   - Uses `findNotes(query, Math.min(200, Math.max(30, (offset + limit) * 3)))` so a plain text query with `{ limit: 5 }` does not read every file in a large vault. _Tradeoff_: Unfiltered text pagination is bounded at 200 FlexSearch candidates, whereas filtered queries scan the entire matching label/type subset.
6. **Subpath export `"./src/labels"` in `packages/schema/package.json`**:
   - Follows the exact `"./src/chat-bridge-creation"` convention used by `mcp.js` and `update.js`, letting `mcp.js` import `MAX_ENTITY_LABEL_CHARS` and `normalizeEntityLabel` directly rather than duplicating validation rules.
7. **Deterministic code-unit ordering (`title` asc, `id` asc)**:
   - Lowercased code-unit `title` compare, raw `title` tie-break, then raw `id` tie-break avoids `"alpha"` sorting after `"Zebra"` and guarantees identical page order across browser, service worker, and Bun/Workers runtimes (never `localeCompare`).
8. **Offset cursor (`/^(0|[1-9]\d{0,5})$/`) and `MAX_SEARCH_PAGE_LIMIT = 50`**:
   - Matches WS01's `list_labels` cursor contract without sharing a codec across the Worker bundle. Capping page `limit` at `50` (default `10`) bounds per-page OPFS reads and reply sizes (further capped by `MAX_REPLY_CHARS - 200` double-serialised).
   - _Tradeoff_: An offset cursor can shift under concurrent vault edits mid-pagination, which is acceptable for interactive assistant queries.
9. **Lore-only excerpt fallback on label-only / type-only queries**:
   - When `words` is empty and an entry has blank `content` but non-blank `lore`, emitting `gmOnlyExcerpt` instead of `{ excerpt: "" }` gives the GM useful context while keeping secrets strictly out of `excerpt`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - `{ query: "voice" }` → raw-string relay command → bare JSON array `[{ id, title, type, labels, excerpt }]` (max 10).
  - `{ labels: ["Publishing", "Worldbuilding"] }` (default `labelMatch: "all"`) → `{ results: [...], truncated, nextCursor? }` ordered by `title asc, id asc` containing only entries with both labels.
  - `{ labels: ["publishing", "unknown"], labelMatch: "any" }` → returns entries carrying `"publishing"`.
  - `{ query: "poisoned", labels: ["royalty"], type: "character" }` → filters by label+type first, scores text (including `gmOnlyLore`), orders by `score desc, title asc, id asc`, marks `hiddenFromPlayers: true` and `gmOnlyExcerpt`.
  - `{ query: "", labels: ["publishing"], limit: 2 }` → label-only pagination yielding `nextCursor: "2"` when more matches remain.
- **Negative / Error Path**:
  - Invalid args in `mcp.js` (unknown keys, `{}`, `{ limit: 5 }`, `{ labelMatch: "any" }` without `labels`, `labels: []`, non-array/non-string/blank/control-char/`> 64`-char label, `> 20` labels, blank-only legacy `query`, invalid `labelMatch`, invalid/blank/control-char/`> 64`-char `type`, `limit` outside `1..50` or non-integer, malformed `cursor`) → JSON-RPC `-32602` `"Invalid arguments"` (and `null` if sent directly to `answerCommand`).
  - Filtered query when `source.listNotes` is absent → `answerCommand` returns `null` (fail closed).
  - Unknown label with `labelMatch: "all"` (or sole unknown label with `"any"`) → `{"results":[],"truncated":false}`.
  - Disconnected/revoked/expired session → `410` / `"This connection has ended."`.
  - Transient Durable Object reset on filtered `search_entities` → retried once by `readThrough` (`"search_entities"` is in `READS`).
  - Guest vault (`isGuest: true`) or `aiDisabled: true` → `listNotes()` returns `[]`.
- **Cancellation / Edge Cases**:
  - Past-end valid cursor (e.g. `cursor: "500"`) → `{"results":[],"truncated":false}` (not `"{}"`).
  - `> 30` text matches where the sole entry carrying `labels: ["rare"]` sits outside FlexSearch's top 30 → still found because filtering runs on `source.listNotes()` before limits.
  - Vault switch or share expiry while `await source.listNotes()` or any batched `readShared` chunk is in flight → post-await `isGrantCurrent` check returns `null` and drops the reply immediately.
  - Entry disappears (`readNote` returns `null`) during a paginated read → skipped while `nextOffset` advances past its index so pagination never stalls or repeats.
  - Entry missing `EntityContentRecord` in background `storedVault` → excluded from `listNotes()` so pagination stays consistent with `readNote` and `listLabels`.
  - Oversized page exceeding `MAX_REPLY_CHARS - 200` (double-serialised) → stops before overflow, sets `truncated: true`, and sets `nextCursor` to the first unreturned index. (Note: if a single item alone somehow exceeds a tiny custom budget, stop rather than looping forever with an unchanged cursor — document/guard in `formatSearchPage` tests.)
  - Duplicate/mixed-case labels on request or entity (e.g. `["Publishing", "publishing"]`) → deduplicated cleanly before matching.
  - Legacy text query starting with `{` that is not valid JSON (e.g. `"{draft"`) → treated as literal text query rather than failing JSON parsing.
  - Pending background `create_entity` (no labels yet) and `update_entity` (rename / content edit) → immediately reflected in `listNotes()` sorting and combined text+label matching.

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (15 files, 0 UI, 0 migrations):

- [ ] **Task 1: Schema subpath export** — Add `"./src/labels": "./src/labels.ts"` to `packages/schema/package.json` `exports` and update `packages/schema/src/subpath-exports.test.ts`.
- [ ] **Task 2: Tests first — `chat-bridge-engine`** — Extend `packages/chat-bridge-engine/tests/answer.test.ts` and `packages/chat-bridge-engine/tests/background.test.ts` with failing tests for structured parsing/validation, `all`/`any` label matching, unknown labels, label-only/type-only/combined queries, filter-before-limit (`> 30` text matches), code-unit `title`/`id` ordering across pages, past-end cursor, empty envelope, lore-only excerpt, `MAX_REPLY_CHARS - 200` truncation, missing `source.listNotes`, mid-flight vault switch cancellation, missing-text exclusion in `storedVault.listNotes()`, and pending `withChanges`.
- [ ] **Task 3: `chat-bridge-engine` implementation** — Add `VaultNoteSummary` and `listNotes?()` to `src/types.ts`, create `src/search.ts`, update `src/answer.ts`, implement `listNotes()` in `src/background.ts`, and export `type VaultNoteSummary` from `src/index.ts`.
- [ ] **Task 4: Tests first — foreground store & SW contract** — Extend `apps/web/src/lib/stores/chat-bridge.test.ts` (`listNotes`, `hidden`, `defaultVisibility: "hidden"`, `isGuest`, `aiDisabled`) and `apps/web/src/lib/service-worker/chat-answers.contract.test.ts` (Dexie round-trip for filtered `search_entities`, `all`/`any`, combined query, pagination, vault isolation, `defaultVisibility: "hidden"`, and pending changes).
- [ ] **Task 5: Foreground `NoteSource` wiring** — Implement `listNotes()` in `createVaultNoteSource` in `apps/web/src/lib/stores/chat-bridge.svelte.ts`.
- [ ] **Task 6: Tests first — `mcp-relay`** — Extend `apps/workers/mcp-relay/worker.test.js` (tool schema, `-32602` validation matrix, legacy bare array vs structured envelope across `ChatBridgeConnection` and `answerInBackground`) and `apps/workers/mcp-relay/relay.test.js` (read-retry and RO grant coverage for JSON-encoded `search_entities`).
- [ ] **Task 7: `mcp-relay` plumbing** — Update `apps/workers/mcp-relay/mcp.js` to import `MAX_ENTITY_LABEL_CHARS` and `normalizeEntityLabel` from `"schema/src/labels"`, define `searchEntitiesTool`, extend `validateProperty`, and add `searchArgument` preserving raw-string encoding for legacy `{ query }`-only calls.
- [ ] **Task 8: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 9: Verification gate** — Run every command in Section 4 and report what was and was not verified (note: `smoke.mjs` requires local Playwright/Chromium + local Worker).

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
