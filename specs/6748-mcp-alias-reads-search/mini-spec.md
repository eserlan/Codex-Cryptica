# 01 — MCP: Expose Entity Aliases in Reads and Alias-Aware Search Mini-Spec

**Issue**: [#6748](https://github.com/eserlan/Codex-Cryptica/issues/6748) (Slice 1 of Epic [#6747](https://github.com/eserlan/Codex-Cryptica/issues/6747))
**Status**: Ready for implementation

---

## 1. Specification (What & Why)

### Problem Statement

Epic [#6747](https://github.com/eserlan/Codex-Cryptica/issues/6747) enables alias management and rename continuity over MCP (for example, keeping canonical ancestral names alongside published names such as `Edith Fellward` / `Edith Marchbank` and `Hester Deepwell` / `Hester Malkin`). Before adding alias mutations (`#6749`) and atomic previous-title preservation on rename (`#6750`), MCP reads and search must expose clean, normalised aliases and resolve canonical names and aliases reliably.

Inspection of the current codebase found four concrete gaps:

1. **No shared native alias normaliser in `schema`**: `EntitySchema` stores `aliases: z.array(z.string().trim().min(1)).default([])` (`packages/schema/src/entity.ts:243`) with no length/control-character cap or per-alias visibility field. Native UI deduplication in `AliasInput.svelte:12-14` uses `value.trim().replace(/\s+/g, " ").toLowerCase()`, while `changes.ts:119-120` uses `title.normalize("NFC").trim().toLowerCase()`, and `bm25.ts:55-60` strips diacritics via NFD only for fuzzy search scoring.
2. **Unnormalised `aliases` on `get_entity` and missing `aliasesOmitted`**: `toSharedNote` (`packages/chat-bridge-engine/src/entries.ts:49`) forwards raw `aliases ?? []`, and `describe()` (`packages/chat-bridge-engine/src/answer.ts:484-486`) slices to `MAX_ALIASES = 16` and `EXCERPT_CHARS = 240` without deduplicating, dropping control characters, or emitting `aliasesOmitted` (unlike `labelsOmitted` and `connectionsOmitted`).
3. **`search_entities` omits `aliases` and misses edge-case alias matches**: `formatSearchResult` (`answer.ts:155-162`) never returns `aliases`. `score()` (`answer.ts:96-107`) joins `[note.title, ...note.aliases]` with `"\n"` and relies on `wordsOf()` (`[\p{L}\p{N}]{3,}`), which allows cross-boundary matches, fails to collapse repeated internal whitespace, drops 1–2 character aliases (e.g. `"Bo"`, `"Al"`, `"Jr"`), and gives title and alias identical weight. Worse, `VaultNoteSummary` (`types.ts:52-58`) lacks `aliases`, so unfiltered searches rely entirely on `findNotes()` (capped at 30 on legacy or `min(200, max(30, (offset+limit)*3))` on structured) and can miss exact alias hits outside the FlexSearch window.
4. **No ambiguity signal**: If two entities share the same alias (or one entity's canonical `title` equals another's `alias`), `search_entities` returns them as ordinary score ties with no indication that the alias is ambiguous across multiple entities.

This slice reuses native alias normalisation semantics via a pure helper in `packages/schema/src/aliases.ts`, extracts alias matching/bounding/ambiguity helpers into `packages/chat-bridge-engine/src/aliases.ts`, exposes normalised `aliases` (+ optional `aliasesOmitted`) on `get_entity` and `search_entities`, merges exact in-memory title/alias matches from `listNotes()` across foreground, background, and inactive-vault sources, deduplicates by entity ID, preserves pagination and label/type filters, and flags ambiguous exact matches without silently selecting a single entity.

### Scope & Boundaries

- **In Scope**:
  - Pure, tree-shakeable alias normalisation helpers in `packages/schema/src/aliases.ts` (re-exported from `packages/schema/src/index.ts`), matching `AliasInput.svelte` (`trim().replace(/\s+/g, " ").toLowerCase()`) plus NFC normalisation from `changes.ts:normalTitle`.
  - Pure alias bounding, exact-match scoring, and ambiguity detection helpers in `packages/chat-bridge-engine/src/aliases.ts`.
  - `aliases: normalizeEntityAliases(aliases)` in `toSharedNote()` (`packages/chat-bridge-engine/src/entries.ts`).
  - Optional `aliases?: string[]` on `VaultNoteSummary` (`packages/chat-bridge-engine/src/types.ts`), populated on foreground (`createVaultNoteSource`), background (`storedVault`), and inactive-vault (`InactiveVaultAccessProvider`) `listNotes()` implementations.
  - `get_entity` returning normalised, deduplicated `aliases` (capped at `MAX_ENTITY_ALIASES = 16`) with optional `aliasesOmitted` (omitted when `0`).
  - `search_entities` returning normalised `aliases` (capped at `MAX_SEARCH_ALIASES = 16`, with optional `aliasesOmitted`), exact-match provenance (`matchedBy?: "title" | "alias"`, `matchedAlias?: string`), and ambiguity signalling (`ambiguousMatch?: true` on exact-matching items, plus `ambiguousMatch?: true` and `ambiguousCount?: number` on structured envelopes when `>= 2` distinct entities match).
  - Exact canonical-title and alias matching merged with `findNotes()` IDs on unfiltered searches (when `source.listNotes` is present) and evaluated directly in `searchFiltered`, deduplicated by entity ID, with zero extra OPFS reads for non-matching entries.
  - Preservation of existing label/type filters, `labelMatch`, `limit`, `cursor` pagination, deterministic code-unit ordering, legacy `{ query }` bare-array compatibility, and `MAX_REPLY_CHARS - 200` double-serialised reply budget (including any new `ambiguousMatch` / `ambiguousCount` envelope metadata).
  - Tool description updates in `apps/workers/mcp-relay/mcp.js` for `get_entity` and `search_entities`.
  - Unit, background, foreground, inactive-vault, Dexie cross-layer contract, and Worker end-to-end regression tests.

- **Out of Scope**:
  - Creating or mutating aliases via MCP (`create_entity`, `update_entity_aliases`, etc. — deferred to `#6749`).
  - Atomic opt-in preservation of the old title as an alias during rename (deferred to `#6750`).
  - Changing `EntitySchema` in `packages/schema/src/entity.ts` (legacy frontmatter continues to load unchanged).
  - Changing `revisionOf` or `isEditable` in `packages/chat-bridge-engine/src/edits.ts` (kept unchanged so `#6748` does not invalidate existing edit revisions; `#6749` should revisit `aliasesOmitted` and whether `revisionOf` should cover `aliases`).
  - Adding a `package.json` subpath export `"./src/aliases"` in `packages/schema/package.json` (`mcp.js` needs no alias validator import in `#6748`; `#6749` can add it if mutation tools validate alias inputs in the Worker).
  - Adding `aliases` to `connections` entries inside `get_entity` (keeps payloads compact and avoids extra surface for linked hidden entities).
  - Adding a player-scoped MCP grant role or stripping hidden entities from GM-paired MCP reads (see Key Technical Decision 1 — flagged for confirmation).
  - Refactoring `AliasInput.svelte`, `entity-index-helpers.ts`, `vault-views.ts`, `packages/search-engine`, or `packages/search-orchestrator`.
  - Adding new MCP tools, changing `apps/workers/mcp-relay/relay.js`, `smoke.mjs`, or `fixture.txt`.
  - Any IndexedDB/OPFS/migration change, UI change, or public discovery page change (Constitution XIII does not apply).

### Acceptance Criteria

- [ ] `normalizeEntityAlias(raw)` trims surrounding whitespace, applies NFC normalisation, collapses internal `\s+` to a single space, preserves display casing, and rejects non-strings, blank-after-trim strings, control characters (`[\r\n\0]`), and values longer than `MAX_ENTITY_ALIAS_CHARS` (`240`).
- [ ] `normalizeEntityAliasKey(raw)` returns `normalizeEntityAlias(raw)?.toLowerCase() ?? null`, matching native `AliasInput.svelte` (`trim().replace(/\s+/g, " ").toLowerCase()`) plus NFC equivalence (`changes.ts:normalTitle`).
- [ ] `normalizeEntityAliases(raw)` drops invalid/control-char/over-long entries and deduplicates by `normalizeEntityAliasKey`, preserving first-seen display casing and order.
- [ ] `get_entity` returns normalised, deduplicated `aliases` (capped at `16`), includes `aliasesOmitted` only when `> 0`, never introduces a key named `content` (`#6516`), and leaves `connections` free of `aliases`.
- [ ] `search_entities` result items include normalised `aliases` (capped at `16`, with `aliasesOmitted` only when `> 0`) on legacy bare-array, filtered, unfiltered-paginated, and label-only/type-only results.
- [ ] Matching handles canonical `title` and all normalised `aliases` (even aliases beyond index `15` that are omitted from display output), collapses repeated internal whitespace, matches short 1–2 character exact aliases (e.g. `"Bo"`, `"Al"`, `"Jr"`), avoids cross-boundary `\n` matches, and still preserves existing fuzzy token matching and `gmOnlyExcerpt` lore matching.
- [ ] Candidate IDs from `findNotes()` and exact `listNotes()` matches are deduplicated strictly by `entity.id` before reading, scoring, and pagination; an entity matching on title, alias, and content appears once.
- [ ] Existing `labels`, `labelMatch` (`"all" | "any"`), `type`, `limit`, and `cursor` pagination continue to work identically across pages with deterministic `score desc, title asc, id asc` code-unit ordering; exact alias hits ranked past position 30 in FlexSearch are still returned.
- [ ] Ambiguous exact matches (`>= 2` distinct entities in the active filtered candidate scope whose canonical `title` or any normalised `alias` equals the normalised query) NEVER silently pick a single entity:
  - All matching entities are returned (subject to pagination and filters).
  - Exact-matching items include `matchedBy: "title" | "alias"` (`matchedAlias` set to the first matching display alias when `matchedBy === "alias"`) and `ambiguousMatch: true`.
  - Structured envelopes include `ambiguousMatch: true` and `ambiguousCount: <total distinct exact matches in filtered scope>` on every page (so page 2 still knows the match is ambiguous).
  - When label/type filters narrow the exact matches down to `1` entity, `ambiguousMatch` and `ambiguousCount` are omitted.
  - Non-exact matches and blank/label-only/type-only queries omit `matchedBy`, `matchedAlias`, `ambiguousMatch`, and `ambiguousCount`.
- [ ] Secrecy and visibility:
  - Hidden entities (drafts, reports, `visibility: "hidden" | "gm-only"`, `"hidden"` label, or `defaultVisibility: "hidden"` without reveal) always carry `hiddenFromPlayers: true` on `get_entity` and `search_entities`.
  - Lore-only hits place their snippet exclusively in `gmOnlyExcerpt` (never `excerpt`).
  - Guest vaults (`isGuest: true`) return `activeVaultId() === null` and `listNotes() === []`; `aiDisabled: true` returns `[]` / `null`.
  - No alias values or entity titles from hidden entries are ever copied into `excerpt` or `connections[].aliases`.
- [ ] Foreground (`createVaultNoteSource`), background (`storedVault` including pending `withChanges`), and inactive-vault (`InactiveVaultAccessProvider`) sources all return normalised `aliases` in `listNotes()` and enforce identical vault isolation, grant expiry, and mid-flight vault-switch cancellation.
- [ ] Reply sizes stay at or below `MAX_REPLY_CHARS - 200` measured after double JSON serialisation, including when `ambiguousMatch` / `ambiguousCount` metadata is present.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

**PR Slice Budget**: **19 files total** (3 new source/test files, 16 edited source/test files), **~450–550 estimated added lines**. Zero UI files, zero IndexedDB/OPFS migrations, zero new MCP tools, zero `package.json`, `vite.config.ts`, `relay.js`, `smoke.mjs`, or `fixture.txt` changes. Fits cleanly in **one PR slice** (matching WS01 `#6564`'s 19-file precedent and WS02 `#6565`'s 15-file precedent). Run `git diff --shortstat origin/staging...HEAD` before opening the PR and include a 1-line justification if it sits at 19 files.

- **Affected Packages / Files**:
  1. `packages/schema/src/aliases.ts` _(new)_: Pure zero-dependency exports (`sideEffects: false`, no Zod import, no top-level expressions):
     - `MAX_ENTITY_ALIAS_CHARS = 240` (matches `EXCERPT_CHARS` already used in `answer.ts:486`).
     - `normalizeEntityAlias(raw: unknown): string | null` — rejects non-strings, blank-after-trim, `[\r\n\0]`, and length `> 240`; returns `trimmed.normalize("NFC").replace(/\s+/g, " ")` preserving display casing.
     - `normalizeEntityAliasKey(raw: unknown): string | null` — returns `normalizeEntityAlias(raw)?.toLowerCase() ?? null`.
     - `normalizeEntityAliases(raw: readonly unknown[] | undefined | null): string[]` — drops invalid values and deduplicates by `normalizeEntityAliasKey`, preserving first-seen display casing and order.
  2. `packages/schema/src/aliases.test.ts` _(new)_: Unit tests covering trimming, internal whitespace collapse, NFC composition (`"E\u0301dith"` vs `"\u00c9dith"`), case-insensitive deduplication preserving first-seen display casing, non-string/empty/whitespace-only/control-char (`\r`, `\n`, `\0`) rejection, and length boundary (`240` vs `241`).
  3. `packages/schema/src/index.ts`: Add `export * from "./aliases";`.
  4. `packages/chat-bridge-engine/src/types.ts`: Add optional `aliases?: string[]` to `VaultNoteSummary` (optional so existing external/legacy mock `NoteSource` implementations stay valid).
  5. `packages/chat-bridge-engine/src/entries.ts`: Replace `aliases: aliases ?? []` in `toSharedNote` with `aliases: normalizeEntityAliases(aliases)`.
  6. `packages/chat-bridge-engine/src/aliases.ts` _(new)_: Single-responsibility module (keeps `answer.ts` from growing past its existing 615 lines; Constitution XIV):
     - `MAX_ENTITY_ALIASES = 16`, `MAX_SEARCH_ALIASES = 16`.
     - `EXACT_TITLE_BONUS = 10`, `EXACT_ALIAS_BONUS = 8`.
     - `boundAliases(aliases: readonly unknown[] | undefined, max: number)` returning `{ aliases, ...(omitted > 0 ? { aliasesOmitted: omitted } : {}) }` (mirrors `boundLabels`).
     - `matchNoteNameOrAlias(note: Pick<SharedNote, "title" | "aliases">, queryKey: string | null): { matchedBy: "title" | "alias"; matchedAlias?: string } | null` — checks exact normalised `title` first, then normalised `aliases` in first-seen order (all aliases, before display truncation).
     - `scoreNameOrAlias(note: Pick<SharedNote, "title" | "aliases">, words: string[], phraseKey: string | null): number` — scores `title` and each individual `alias` separately (never joining with `"\n"`), awarding `EXACT_TITLE_BONUS` for exact title match, `EXACT_ALIAS_BONUS` for exact alias match, and `+3` per matching word across `title` or any alias (plus `+1` for `content`/`lore` kept in `answer.ts`).
     - `findExactNameMatchIds(summaries: readonly VaultNoteSummary[], queryKey: string | null): string[]` — returns distinct entity IDs whose normalised `title` or any normalised `alias` equals `queryKey` (in-memory metadata only, zero OPFS reads).
     - `computeAmbiguousMatchIds(items: ReadonlyArray<Pick<SharedNote, "id" | "title" | "aliases">>, queryKey: string | null): Set<string>` — returns the set of distinct entity IDs with exact canonical-title or alias matches when `size >= 2`, or an empty `Set` when `<= 1` (or `queryKey === null`).
  7. `packages/chat-bridge-engine/src/search.ts`: Add optional `meta?: { ambiguousMatch?: true; ambiguousCount?: number }` parameter to `formatSearchPage` and include `...meta` in **both** the `envelopeOverhead` double-serialised measurement and the returned JSON envelope (so budget checks remain exact).
  8. `packages/chat-bridge-engine/src/answer.ts`:
     - Replace `MAX_ALIASES` and inline `score()` name joining with `boundAliases`, `scoreNameOrAlias`, `matchNoteNameOrAlias`, `findExactNameMatchIds`, and `computeAmbiguousMatchIds` from `./aliases`.
     - Compute `phraseKey = normalizeEntityAliasKey(phrase)` once per search.
     - In `describe()` (`get_entity`): replace raw `aliases.slice(...)` with `boundAliases(note.aliases, MAX_ENTITY_ALIASES)` inside `fixed` (remains intact if `content`/`lore` shrink inside the reply-size loop).
     - In `formatSearchResult(note, words, phraseKey, ambiguousIds)`: include `boundAliases(note.aliases, MAX_SEARCH_ALIASES)`; when `phraseKey !== null` and `matchNoteNameOrAlias(note, phraseKey)` matches, attach `matchedBy` (and `matchedAlias` if `"alias"`), plus `ambiguousMatch: true` if `ambiguousIds.has(note.id)`.
     - In `searchLegacyUnstructured` and `searchUnfiltered`: if `source.listNotes` is present, call `await source.listNotes()`, re-check `isGrantCurrent`, collect `exactIds = findExactNameMatchIds(summaries, phraseKey)`, and merge `[...new Set([...exactIds, ...findIds])]` (note: `exactIds` are prepended before candidate slicing so exact alias/title hits are never dropped by FlexSearch's `MAX_CANDIDATES = 30` or `MAX_UNFILTERED_CANDIDATES = 200` cap!). If `source.listNotes` is absent, fall back gracefully to `findIds` alone.
     - In `searchFiltered`: already reads all filtered summaries via `source.listNotes()`; compute `ambiguousIds` across **all** scored exact matches before slicing `[offset, offset + limit]`, so page 1 and page 2 both receive `{ ambiguousMatch: true, ambiguousCount: ambiguousIds.size }`.
     - In `scoreAndFormatPage`: compute `ambiguousIds` across the full `scored` array (before slicing) and pass `meta` (`ambiguousIds.size >= 2 ? { ambiguousMatch: true, ambiguousCount: ambiguousIds.size } : undefined`) to `formatSearchPage`.
     - Ensure `readAndScoreIds` deduplicates `ids` with `[...new Set(ids)]` so duplicates can never slip through even if a caller passes non-unique IDs.
     - Re-check `isGrantCurrent(grant, source, now(), envelope)` after every `await` (including the new optional `source.listNotes()` call in unfiltered paths).
  9. `packages/chat-bridge-engine/src/background.ts`: Add `aliases: normalizeEntityAliases(entry.aliases)` inside `storedVault.listNotes()`. (`readNote` already uses `toSharedNote`; `findNotes` already calls `rankNotes`.)
  10. `apps/web/src/lib/stores/chat-bridge.svelte.ts`: Add `aliases: normalizeEntityAliases(entry.aliases)` inside `createVaultNoteSource.listNotes()`. (`readNote` already uses `toSharedNote`.)
  11. `apps/web/src/lib/services/chat-bridge-inactive-source.ts`: Add `aliases: normalizeEntityAliases(entry.aliases)` inside `InactiveVaultAccessProvider.openScopedSource().listNotes()`. (`readNote` already uses `toSharedNote`.)
  12. `apps/workers/mcp-relay/mcp.js`: Update `searchEntitiesTool.description` (line 57) and `getEntityTool.description` (line 117) to document normalised `aliases`, optional `aliasesOmitted`, alias-aware exact matching, and `ambiguousMatch` / `ambiguousCount` signalling. Zero changes to schemas, validators, tool list, or `relay.js`.
  13. `packages/chat-bridge-engine/tests/answer.test.ts`:
      - Update existing `get_entity` / `search_entities` `toEqual` expectations to include `aliases` (and `aliasesOmitted` where applicable).
      - Add tests covering: normalised/deduped `aliases` + `aliasesOmitted` (>16) on `get_entity` and `search_entities`; whitespace-collapsed / NFC / case-folded matching; 1–2 char exact alias match (`"Bo"`); 17th alias still matching despite display cap; no cross-boundary `\n` match; ID deduplication across `findNotes` + `listNotes` + title/alias/content hits; exact alias hit ranked outside FlexSearch top 30; ambiguous alias (2 entities sharing `"Edith Marchbank"`) and title-vs-alias collision (`"Edith Fellward"`): returns both, sets `matchedBy`/`matchedAlias`/`ambiguousMatch`/`ambiguousCount` across page 1 & page 2, and clears ambiguity when label/type filter narrows to 1 entity; hidden entity secrecy (`hiddenFromPlayers: true`, `gmOnlyExcerpt` on lore-only hit, no `aliases` on `connections`); legacy search fallback when `listNotes` is omitted; mid-flight vault switch cancellation during `listNotes`; `MAX_REPLY_CHARS - 200` budget check with ambiguity metadata.
  14. `packages/chat-bridge-engine/tests/background.test.ts`: Update `storedVault.listNotes()` expectation (line 1403) to include `aliases`; add tests for `"Rex"` alias match on hidden `king`, alias preservation across pending `withChanges` edit/link, and `aiDisabled` returning `[]`.
  15. `packages/chat-bridge-engine/tests/scope.test.ts`: Include `aliases: n.aliases` in `makeSource.listNotes` (line 73).
  16. `apps/web/src/lib/stores/chat-bridge.test.ts`: Update `listNotes` `toEqual` expectation (line 918) to include `aliases`; add tests for normalised/deduped `aliases` on `readNote` and `listNotes`, `isGuest` and `aiDisabled` returning `[]`.
  17. `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`: Add real Dexie cross-layer contract tests (`cacheService` → `entityDb.graphEntities` → `openVault` → `withChanges` → `storedVault` → `answerCommand`) proving `aliases` round-trip through IndexedDB into `get_entity` and `search_entities`, whitespace/case normalisation works, ID deduplication holds, ambiguous aliases across visible + hidden entities return both with `hiddenFromPlayers: true` and `ambiguousMatch: true`, label/type filters + pagination stay intact, and vault isolation / `defaultVisibility: "hidden"` are enforced.
  18. `apps/web/src/lib/services/chat-bridge-inactive-source.contract.test.ts`: Assert `listNotes()` returns normalised `aliases` on `heroB` (`["Wanderer"]`) and `search_entities` matches `"  wanderer  "` in `vault-b` without leaking to `vault-a` or `vault-ungranted`.
  19. `apps/workers/mcp-relay/worker.test.js`: Update `search_entities` `toEqual` expectations (lines 1050–1089) to include `aliases: []`; add end-to-end alias-search and ambiguous-alias assertions through `ChatBridgeConnection` / `answerInBackground`.

- **Verified Unchanged Files (no edits required)**:
  - `packages/schema/src/entity.ts`, `packages/schema/package.json`, `packages/schema/src/subpath-exports.test.ts`, `apps/web/vite.config.ts`.
  - `apps/web/src/lib/services/chat-bridge-inactive-search.ts`: Already forwards `aliases: record.aliases` to `toSharedNote` and calls `rankNotes`.
  - `apps/web/src/lib/services/chat-bridge-vault-access.ts`: Already reads `aliases` from frontmatter (line 237) into `LocalEntity`.
  - `apps/web/src/lib/utils/entity-db.ts` & `apps/web/src/lib/services/cache-mapping.ts`: `GraphEntityRecord` extends `Omit<LocalEntity, "content" | "lore" | "contentPreview" | "contentLoaded">`, retaining `aliases` without a database migration.
  - `apps/web/src/lib/service-worker/chat-answers.ts`: `openVault()` forwards `GraphEntityRecord[]` straight into `withChanges` → `storedVault`.
  - `packages/chat-bridge-engine/src/changes.ts` & `packages/chat-bridge-engine/src/edits.ts`: Existing edits/labels/moves/links spread entries preserving `aliases`; `revisionOf` stays unchanged in `#6748`.
  - `apps/web/src/lib/stores/chat-bridge-publishing-labels.contract.test.ts`: Uses `expect.objectContaining(...)` on `search_entities` results (still run explicitly in Verification Gate).
  - `apps/workers/mcp-relay/relay.js`, `smoke.mjs`, `fixture.txt`: Unchanged (no new tools or permissions).
  - `packages/search-engine`, `packages/search-orchestrator`, `packages/ai-engine/src/vault-tool-*.ts`: Separate surfaces; unaffected.

- **Blast-Radius Caller & Test Check**:
  - `packages/chat-bridge-engine/tests/connection.test.ts` (mock `NoteSource` without `listNotes` — stays valid; run explicitly).
  - `apps/web/src/lib/stores/chat-bridge-publishing-labels.contract.test.ts` (unchanged consumer contract test; run explicitly).
  - `apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts` (unchanged; confirms `aliases` preservation on pending edits; run explicitly).
  - `packages/schema/src/subpath-exports.test.ts` & `scripts/package-side-effects.test.ts` (unchanged; run explicitly to verify `sideEffects: false` and unaffected `exports`).

- **Data Contracts & State Flow**:
  - No Svelte component changes, no new stores, no IndexedDB/OPFS/`localStorage` schema changes, and **no migration needed**.
  - `get_entity` reply: `{ ..., aliases: string[], aliasesOmitted?: number, labels: string[], labelsOmitted?: number, text, gmOnlyLore?, truncated?, connections, connectionsOmitted?, revision? }`. Never includes `content`; `connections` never include `aliases`.
  - `search_entities` result item: `{ id, title, type, hiddenFromPlayers?, aliases: string[], aliasesOmitted?: number, labels: string[], labelsOmitted?: number, matchedBy?: "title" | "alias", matchedAlias?: string, ambiguousMatch?: true, excerpt | gmOnlyExcerpt }`.
  - `search_entities` structured envelope: `{ vaultId?, results, truncated, nextCursor?, ambiguousMatch?: true, ambiguousCount?: number }`.
  - Legacy `{ query }`-only calls remain raw-string encoded and return a bare JSON array `[...]` (ambiguity is still signalled per item via `ambiguousMatch: true`).
  - `VaultNoteSummary`: `{ id, title, type, labels, aliases?: string[], hidden }`.

- **UI Conventions**: Not applicable (no frontend UI changes).

- **Constitution Alignment**:
  - **I (Library-First)**: Normalisation in `packages/schema/src/aliases.ts`; matching/bounding/ambiguity in `packages/chat-bridge-engine/src/aliases.ts`; thin wiring in `apps/web` and `apps/workers/mcp-relay`.
  - **II (TDD)** & **X (Coverage)**: Unit + real Dexie + inactive-vault + Worker E2E tests covering success, negative, ambiguity, secrecy, pagination, and cancellation paths.
  - **III (Simplicity & YAGNI)**: Reuses native `AliasInput.svelte` + `normalTitle` semantics, existing `listNotes()`, and existing `MAX_REPLY_CHARS - 200` budget logic without introducing a parallel alias subsystem or touching the search worker.
  - **V (Privacy)**: Vault-scoped, grant-checked before and after every `await`, guest-excluded, `aiDisabled`-gated, `hiddenFromPlayers: true` preserved, `gmOnlyExcerpt` segregated from `excerpt`, no `aliases` on `connections`, no relay caching/logging of aliases.
  - **VII (User Docs)**: Tool descriptions updated in `apps/workers/mcp-relay/mcp.js`; full operator/README updates can follow after Epic `#6747` finishes.
  - **VIII (DI)**: Extends existing injected `NoteSource` data shape (`VaultNoteSummary.aliases?`) without breaking existing mocks.
  - **XII (Labels Over Tags)**: Unchanged (`labels` only, never `tags`).
  - **XIII (Discovery Intent Governance)**: N/A (no public discovery page).
  - **XIV (Bounded Responsibility)**: New pure helpers go into `packages/schema/src/aliases.ts` and `packages/chat-bridge-engine/src/aliases.ts`. Pre-existing files over 500 lines (`chat-bridge.svelte.ts`, `mcp.js`, `answer.ts`, `background.ts`, `chat-bridge-inactive-source.ts`) stay near-flat (1–2 line additions in the stores/sources/mcp, and `answer.ts` delegates alias logic to `./aliases`).

### Key Technical Decisions & Tradeoffs

1. **GM-scoped secrecy model vs. hiding GM-only identities (open confirmation point)**:
   - Codex Cryptica has **no per-alias visibility field** and **no player-scoped MCP grant**. Consistent with WS01 (`#6564`) and WS02 (`#6565`), the paired MCP connector is GM-scoped: hidden entities (e.g. `Edith Fellward` while hidden/draft) are returned to the paired GM with `hiddenFromPlayers: true`, and lore-only snippets stay in `gmOnlyExcerpt` (never `excerpt`). Guest sessions (`isGuest: true`) and `aiDisabled` return empty/`null`, and `connections` entries never expose `aliases`.
   - _Open choice for parent/user_: Confirm `#6748` follows this GM-scoped `#6564`/`#6565` contract (flagging hidden entities with `hiddenFromPlayers: true` and segregating `gmOnlyExcerpt`/`gmOnlyLore`), rather than withholding hidden entities or stripping aliases from hidden entities over the GM connector.
2. **Normalisation rule: NFC + trim + collapse `\s+` + lowercase key (preserving display casing)**:
   - Matches `AliasInput.svelte:12-14` (`trim().replace(/\s+/g, " ").toLowerCase()`) plus `changes.ts:119-120` (`normalize("NFC")`). Display values keep original casing (e.g. `"Edith Marchbank"`), while deduplication and exact matching use `normalizeEntityAliasKey`.
   - _Tradeoff_: Diacritic stripping (`bm25.ts` NFD) is intentionally NOT applied to exact alias identity/deduplication so distinct accented names are not collapsed unexpectedly; foreground `findNotes()` still contributes fuzzy diacritic-insensitive hits.
3. **`MAX_ENTITY_ALIAS_CHARS = 240` and `MAX_ENTITY_ALIASES = 16` / `MAX_SEARCH_ALIASES = 16`**:
   - Reuses the existing `answer.ts` display caps (`MAX_ALIASES = 16`, `EXCERPT_CHARS = 240`) and matches `packages/ai-engine/src/vault-tool-output.ts:6` (`MAX_ENTITY_ALIASES = 16`). Matching runs against **all** normalised aliases before display capping, and `aliasesOmitted` surfaces any truncated count.
4. **In-memory exact matching via `VaultNoteSummary.aliases?` merged ahead of `findNotes()`**:
   - Guarantees exact alias/title hits (including 1–2 char aliases and aliases past FlexSearch's top-30 window) with zero extra OPFS reads on foreground, background, and inactive-vault sources. Keeping `aliases?` optional preserves backwards compatibility with external/legacy test stubs.
5. **Ambiguity scope = active filtered candidate set, signalled without suppressing results**:
   - When `>= 2` distinct entities match the exact normalised query (across canonical `title` or any `alias`) within the active label/type filter scope, every matching entity is returned with `ambiguousMatch: true` (and `ambiguousCount` on structured envelopes, computed before pagination slicing so page 2 stays consistent). Filtering with `labels`/`type` down to a single match cleanly resolves the ambiguity.
6. **Defer `revisionOf` and `isEditable` alias changes to `#6749`**:
   - Keeping `edits.ts` untouched ensures `#6748` cannot invalidate in-flight edit revisions for existing MCP clients. `#6749` (alias mutations) will decide whether `revisionOf` hashes normalised `aliases` and whether `isEditable` blocks edits when `aliasesOmitted > 0`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - `get_entity` on an entity with `["  Edith  Marchbank ", "edith marchbank", "E\u0301dith"]` returns deduplicated `["Edith Marchbank", "\u00c9dith"]` without `aliasesOmitted`.
  - `search_entities` for `"edith   marchbank"` matches an entity carrying alias `"Edith Marchbank"`, returns `aliases`, `matchedBy: "alias"`, `matchedAlias: "Edith Marchbank"`, and ranks it above prose-only hits.
  - Ambiguous query matching both `Edith Fellward` (alias `"Edith Marchbank"`) and `Edith Marchbank` (title `"Edith Marchbank"`) returns both entities (deduplicated by `id`), flags `ambiguousMatch: true` (and `ambiguousCount: 2` on structured envelopes across all pages), and resolves cleanly when a label/type filter isolates one.
- **Negative / Error Path**:
  - Malformed legacy frontmatter aliases (non-string, blank, `[\r\n\0]`, length `> 240`) → silently dropped by `normalizeEntityAliases` without throwing or bloating replies.
  - Missing `source.listNotes` on unfiltered search → gracefully falls back to `findNotes()` IDs (filtered search continues to fail closed with `null`).
  - Guest vault (`isGuest: true`) or `aiDisabled: true` → `listNotes()` returns `[]`, `readNote()` returns `null`.
  - Disconnected/revoked/expired share or vault mismatch → returns `null` / `410`.
- **Cancellation / Edge Cases**:
  - Vault switch or share expiry during `await source.listNotes()` on unfiltered search → post-await `isGrantCurrent` check drops the reply immediately.
  - Single entity matching on canonical `title`, multiple `aliases`, `content`, `lore`, `findNotes()`, AND `listNotes()` → deduplicated to 1 entry, `matchedBy: "title"`, `ambiguousMatch` omitted.
  - Entity with `17+` aliases → display capped at `16` with `aliasesOmitted`, yet alias #17 still matches queries and sets `matchedAlias`.
  - Title containing `"\n"` or two aliases `"Foo"` and `"Bar"` queried as `"foo bar"` → never cross-boundary matches across separate aliases.
  - Hidden entity matched solely on `gmOnlyLore` → `hiddenFromPlayers: true`, `gmOnlyExcerpt` (no `excerpt`), no `matchedBy`/`ambiguousMatch`.
  - Ambiguous match with large results near `MAX_REPLY_CHARS - 200` → `formatSearchPage` includes `ambiguousMatch` and `ambiguousCount` in `envelopeOverhead` so double-serialised replies never exceed the relay cap.
  - Background `storedVault` entry missing text in `texts` → excluded from `listNotes()` so exact alias hits stay consistent with `readNote()`.
  - Pending background `withChanges` edit/label/move/link on an entity with aliases → preserves `aliases` unchanged and remains searchable.

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (19 files, 0 UI, 0 migrations, ~450–550 estimated added lines):

- [ ] **Task 1: Tests first — schema alias helper** — Create `packages/schema/src/aliases.test.ts` covering trimming, internal whitespace collapse, NFC composition, case-insensitive deduplication preserving first-seen display casing, non-string/empty/control-char rejection, and boundary length (`240`/`241`).
- [ ] **Task 2: Schema alias helper** — Create `packages/schema/src/aliases.ts` (`sideEffects: false`, zero deps) and re-export from `packages/schema/src/index.ts`.
- [ ] **Task 3: Tests first — `chat-bridge-engine`** — Update `packages/chat-bridge-engine/tests/answer.test.ts`, `packages/chat-bridge-engine/tests/background.test.ts`, and `packages/chat-bridge-engine/tests/scope.test.ts` with failing tests for normalised `aliases` + `aliasesOmitted`, exact/short/whitespace/NFC alias matching, 17th-alias matching, no cross-boundary matching, ID deduplication, FlexSearch top-30 bypass, ambiguous alias + title/alias collision across pages and filter narrowing, secrecy (`hiddenFromPlayers`, `gmOnlyExcerpt`, `connections`), missing `listNotes` fallback, mid-flight vault switch cancellation, reply budget with ambiguity metadata, and pending `withChanges`.
- [ ] **Task 4: `chat-bridge-engine` implementation** — Add `aliases?: string[]` to `VaultNoteSummary` in `src/types.ts`, normalise in `src/entries.ts`, create `src/aliases.ts`, add optional `meta` to `formatSearchPage` in `src/search.ts`, update `src/answer.ts`, and populate `aliases` in `storedVault.listNotes()` in `src/background.ts`.
- [ ] **Task 5: Tests first — web stores & cross-layer contracts** — Update `apps/web/src/lib/stores/chat-bridge.test.ts`, `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`, and `apps/web/src/lib/services/chat-bridge-inactive-source.contract.test.ts` with alias round-trip, deduplication, ambiguity, secrecy (`hiddenFromPlayers`, `defaultVisibility: "hidden"`), `isGuest`/`aiDisabled`, and cross-vault isolation tests.
- [ ] **Task 6: Web source wiring** — Populate `aliases: normalizeEntityAliases(entry.aliases)` in `listNotes()` in `apps/web/src/lib/stores/chat-bridge.svelte.ts` and `apps/web/src/lib/services/chat-bridge-inactive-source.ts`.
- [ ] **Task 7: Worker description & E2E test** — Update `searchEntitiesTool.description` and `getEntityTool.description` in `apps/workers/mcp-relay/mcp.js`; update `toEqual` expectations and add end-to-end alias-search & ambiguous-alias tests in `apps/workers/mcp-relay/worker.test.js`.
- [ ] **Task 8: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 9: Verification gate** — Run `git diff --shortstat origin/staging...HEAD` and every command in Section 4; report what was and was not verified.

---

## 4. Verification Gate

```bash
# PR size check
git diff --shortstat origin/staging...HEAD

# Impacted-only tests
bun run test:changed

# Explicit cross-workspace / non-auto-selected checks listed in Section 2
bun test scripts/package-side-effects.test.ts
bun test packages/schema/src/subpath-exports.test.ts
bun test packages/chat-bridge-engine/tests/connection.test.ts
bunx vitest run apps/web/src/lib/stores/chat-bridge-publishing-labels.contract.test.ts apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts
bun run --filter @codex/mcp-relay test

# Impacted lint and scoped type-checks
bun run lint:changed
bun run typecheck:changed
# Inside apps/web when web is affected:
# bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error

# Fallow audit (0 introduced findings)
bun run fallow:audit

# Pre-PR review & stamp (Sweeps 0–8 on git diff origin/staging...HEAD)
bun scripts/codex-review-stamp.mjs
```
