# Perf: Make Entity Auto-Link Mention Detection O(text length) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In [entity-mention-detector.ts](../../apps/web/src/lib/utils/entity-mention-detector.ts), `detectEntityMentions` checks `lower.startsWith(entry.text, pos)` for every index entry at every character offset — `O(L × E)` per scan. On issue #6497's Bun micro-benchmark, a single scan of 60,000 characters against 3,000 titles took **2,135 ms** (and 20k × 3,000 took 595 ms), causing main-thread jank on large notes or vaults.

The detector runs from [EntityAutoLinkExtension.ts](../../apps/web/src/lib/components/editor/EntityAutoLinkExtension.ts) inside `buildDecorations` (`doc.descendants`) on editor init, every `docChanged` transaction, and every `ENTITY_INDEX_CHANGED_META` transaction. `MarkdownEditor.svelte` dispatches `ENTITY_INDEX_CHANGED_META` whenever `entityIndex`, `currentEntityId`, or `onEntityClick` changes, and all three read-mode consumers derive a new `entityIndex` array reference whenever `vault.titleAndAliasIndex` updates (including every 40-entity chunk during vault load and every add/rename while an entity panel is open).

### Scope & Boundaries

- **In Scope**:
  - Replace the `O(L × E)` nested loop in `apps/web/src/lib/utils/entity-mention-detector.ts` with a compiled, cached Aho-Corasick matcher that traverses text in `O(L)` automaton transitions while preserving exact leftmost-longest, non-overlapping match semantics.
  - Export `CompiledEntityIndex`, `compileEntityIndex`, `detectEntityMentionsWithIndex`, `snapshotEntityIndex`, and `areEntityIndexesEqual` while preserving existing `EntityIndexEntry`, `DetectedMatch`, `sortEntityIndex`, and `detectEntityMentions` exports unchanged.
  - Handle overlaps, longest-match-first, aliases, case-insensitivity (including length-changing Unicode case folding such as `'İ'`), punctuation and Unicode word boundaries (surrogate-pair safe), self-exclusion (including duplicate-text collisions), empty inputs, and huge inputs.
  - Update `apps/web/src/lib/components/editor/EntityAutoLinkExtension.ts` to hold a compiled matcher and skip redundant compiles/rebuilds when the index is empty or structurally unchanged (and skip recompiling when only `currentEntityId` changed).
  - Add a minimal 1-line surgical cleanup in `apps/web/src/lib/components/MarkdownEditor.svelte` removing `void onEntityClick;` from the `ENTITY_INDEX_CHANGED_META` `$effect` (since click handling reads `options.onEntityClick` via getter at click time).
  - Add unit tests (success, negative/edge, and parity fuzz/property checks against a reference brute-force helper in the test file) plus a deterministic `60k chars × 3,000 titles` performance test asserting median scan time `< 30 ms` and an adversarial repeated-prefix benchmark test.
- **Out of Scope**:
  - Incremental range rebuilds on `docChanged` inside `EntityAutoLinkExtension.ts` (rationale in Section 2).
  - Throttling or debouncing `vault.titleAndAliasIndex` updates during 40-entity vault load chunks in `entity-index-maintainer.svelte.ts`.
  - Refactoring `MarkdownEditor.svelte`'s read-only wikilink pipeline (`entityLookup` creating a new `Map` and re-running `setContent` + `applyReadOnlyWikilinks` when `entityIndex` changes — noted as a separate follow-up).
  - Consolidating with `packages/entity-mention-engine` or `packages/adventure-engine/src/adventure-json/term-matcher.ts` (different contracts; rationale in Section 2).
  - Changing visual decoration markup, CSS classes, accessibility attributes, or click navigation behaviour.
  - Typographic quote vs apostrophe disambiguation for U+2019 (`’`) and NFD combining-mark (`\p{M}`) normalisation.
  - Any persistence, storage, schema, or public discovery-page changes.

### Acceptance Criteria

- [ ] `detectEntityMentions` and `detectEntityMentionsWithIndex` return identical results to the previous brute-force algorithm for all ASCII inputs, including overlaps, longest-match-first, aliases, case-insensitivity, apostrophe continuations (`Aldric's`), hyphen/underscore boundaries, self-exclusion, and duplicate-key self-exclusion.
- [ ] Unicode word boundaries (`[\p{L}\p{N}]` plus ASCII `'`), surrogate pairs, and length-changing lowercase folding (e.g. `'İ'` -> `'i\u0307'`) produce accurate UTF-16 `start`/`end` offsets and `matchedText` slices with no shifted indices or partial-character matches.
- [ ] Deterministic `60k chars × 3,000 titles` benchmark test passes with median warm scan time `< 30 ms` (well below the 2,135 ms baseline), and an adversarial repeated-prefix test (`"a ".repeat(200) + "b"` vs `"a ".repeat(15000)`) passes in `< 30 ms` with zero matches.
- [ ] `EntityAutoLinkExtension` returns `DecorationSet.empty` immediately when the compiled index is empty (no `doc.descendants` traversal), skips recompilation and doc rebuild when `ENTITY_INDEX_CHANGED_META` fires with structurally unchanged entries and unchanged `currentEntityId`, and reuses the compiled matcher when only `currentEntityId` changes.
- [ ] `EntityAutoLinkExtension` handles in-place mutation of `options.entityIndex` and `options.entityIndex` reassignment (including transitioning non-empty → empty and updating the index while editable so `setEditable(false)` immediately reflects the new ID).
- [ ] Impacted-only verification gate passes (`lint:changed`, `test:changed`, scoped `svelte-check`, `fallow:audit`, and `codex-review` stamp).

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

**PR Size**: 1 single focused PR — 3 production files (1 optional 1-line deletion) + 2 test files (`<= 5` files total, well within the `<= 15–20` file budget, zero new dependencies, no persistence or UI markup changes).

- **Files to Modify**:
  - [entity-mention-detector.ts](../../apps/web/src/lib/utils/entity-mention-detector.ts) (~99 lines → ~270–310 lines; stays well under Constitution XIV's 500-line trigger):
    - Implement compact Aho-Corasick compiler, cached matcher wrapper, offset-safe case folding, Unicode-aware word-boundary checks, snapshot/equality helpers, and update the stale T022 baseline comment at lines 1–2 with post-change timings.
  - [EntityAutoLinkExtension.ts](../../apps/web/src/lib/components/editor/EntityAutoLinkExtension.ts) (~200 lines → ~225–245 lines; well under 500 lines):
    - Replace `let sorted = sortEntityIndex(...)` with `compiled`, `lastSnapshot`, and `lastEntityId`.
    - Gate `state.init`, `ENTITY_INDEX_CHANGED_META`, and `tr.docChanged` with empty-index short-circuit and structural equality checks.
    - Pass `compiled` straight to `detectEntityMentionsWithIndex(node.text, compiled, lastEntityId)` inside `buildDecorations` (zero cache lookups per text node).
  - [MarkdownEditor.svelte](../../apps/web/src/lib/components/MarkdownEditor.svelte) (already **645 lines**, above Constitution XIV's 500-line trigger — **surgical 1-line deletion only**, shrinking to 644 lines and not widening any seam):
    - Remove `void onEntityClick;` at line 381 so parent re-renders creating inline closures (`DetailStatusTab.svelte:198`, `ZenContent.svelte:191`) stop dispatching redundant `ENTITY_INDEX_CHANGED_META` transactions.
    - Update the comment on lines 372–376 to reflect that the plugin skips unchanged indexes and only tracks `entityIndex` and `currentEntityId`.
  - [entity-mention-detector.test.ts](../../apps/web/src/lib/utils/entity-mention-detector.test.ts):
    - Retain all existing tests; add unit tests for new exports, Unicode/punctuation/case-folding edge cases, duplicate-text self-exclusion, mutation safety of the `WeakMap` cache, parity fuzz test vs local reference matcher, `60k × 3,000` perf benchmark (`< 30 ms` median), and adversarial repeated-prefix benchmark (`< 30 ms`).
  - [EntityAutoLinkExtension.test.ts](../../apps/web/src/lib/components/editor/EntityAutoLinkExtension.test.ts):
    - Retain all existing tests; add tests verifying rebuild/compile skipping on unchanged `ENTITY_INDEX_CHANGED_META` (spy on `compileEntityIndex` and/or `doc.descendants`), empty-index short-circuit on init and `docChanged`, `currentEntityId`-only change reusing the compiled matcher, in-place mutation of `options.entityIndex`, and combined `docChanged` + unchanged `ENTITY_INDEX_CHANGED_META` in the same transaction.

- **Blast-Radius Caller & Test Check** (all callers found via `rg`):
  - **Runtime callers of `detectEntityMentions` / `sortEntityIndex`**:
    - `apps/web/src/lib/components/editor/EntityAutoLinkExtension.ts` (imports `detectEntityMentions`, `sortEntityIndex`, `EntityIndexEntry`).
    - No other runtime callers in `apps/` or `packages/`.
  - **Type-only / prop callers of `EntityIndexEntry` and `entityIndex`**:
    - `apps/web/src/lib/components/MarkdownEditor.svelte` (line 32 type import, lines 43/55/86/166/379).
    - `apps/web/src/lib/components/entity-detail/DetailStatusTab.svelte` (lines 6, 99–106, 196; passes `[]` in edit mode).
    - `apps/web/src/lib/components/entity-detail/EntityGmNotes.svelte` (lines 6, 49–56, 108; omits `entityIndex` in edit mode so it defaults to `[]`).
    - `apps/web/src/lib/components/zen/ZenContent.svelte` (lines 3, 73–80, 189; omits `entityIndex` in edit mode so it defaults to `[]`).
  - **Tests referencing `entity-mention-detector`, `EntityAutoLinkExtension`, or `entityIndex`**:
    - `apps/web/src/lib/utils/entity-mention-detector.test.ts` (directly updated).
    - `apps/web/src/lib/components/editor/EntityAutoLinkExtension.test.ts` (directly updated).
    - `apps/web/src/lib/components/MarkdownEditor.wikilink.test.ts` (renders real `MarkdownEditor` with `entityIndex` — **must be run explicitly** in Verification Gate if `MarkdownEditor.svelte` is modified, or even if untouched to verify cross-module behaviour).
    - `apps/web/src/lib/components/entity-detail/DetailStatusTab.test.ts`, `EntityGmNotes.test.ts`, `apps/web/src/lib/components/zen/ZenContent.order.test.ts` (all three mock `MarkdownEditor.svelte`; unaffected contract).
  - **Upstream source note**: `apps/web/src/lib/stores/vault/entity-index-maintainer.svelte.ts` mutates `titleAndAliasIndex` in place via `.push()` and `.sort()` on add/update (lines 307–339, 470–502). Downstream `$derived.by` loops in `DetailStatusTab`, `EntityGmNotes`, and `ZenContent` produce a fresh `EntityIndexEntry[]` array whenever `titleAndAliasIndex` updates.

- **Data Contracts & State Flow**:
  - No Svelte store changes, no schema changes, no persistence changes, no migrations.
  - All state is transient in-memory inside the `entity-mention-detector.ts` `WeakMap` cache and each `EntityAutoLinkExtension` ProseMirror plugin closure.
  - **New public exports** in `entity-mention-detector.ts`:

```ts
export interface CompiledEntityIndex {
  /** True when the compiled index contains zero non-empty terms. */
  readonly isEmpty: boolean;
  /** Number of unique non-empty lowercase terms inserted into the automaton. */
  readonly termCount: number;
  /** Internal automaton state — opaque to callers. */
  readonly root: TrieNode;
}

export interface EntityIndexSnapshot {
  readonly texts: readonly string[];
  readonly ids: readonly string[];
}

export function compileEntityIndex(
  index: readonly EntityIndexEntry[],
): CompiledEntityIndex;

export function detectEntityMentionsWithIndex(
  text: string,
  compiled: CompiledEntityIndex,
  currentEntityId: string,
): DetectedMatch[];

export function snapshotEntityIndex(
  index: readonly EntityIndexEntry[],
): EntityIndexSnapshot;

export function areEntityIndexesEqual(
  snapshot: EntityIndexSnapshot,
  next: readonly EntityIndexEntry[],
): boolean;
```

- **Existing exports preserved**: `EntityIndexEntry`, `DetectedMatch`, `sortEntityIndex`, `detectEntityMentions`.
  - `detectEntityMentions(text, sortedIndex, currentEntityId)` delegates to a `WeakMap<readonly EntityIndexEntry[], { snapshot: EntityIndexSnapshot; compiled: CompiledEntityIndex }>` cache, validating `areEntityIndexesEqual(cached.snapshot, sortedIndex)` before reuse so in-place mutations never return stale results.
  - Empty input returns a shared `EMPTY_COMPILED_INDEX` singleton (`isEmpty: true`, `termCount: 0`).

- **Internal Data Structures & Algorithm**:
  - **Node layout** (reusing the compact single-child pattern from `packages/adventure-engine/src/adventure-json/term-matcher.ts`, keyed by numeric UTF-16 code units `0..65535` to avoid 1-char substring allocations in the hot loop):
    ```ts
    interface TrieNode {
      c0?: number;
      n0?: TrieNode;
      next?: Map<number, TrieNode>;
      fail: TrieNode | null;
      dictFail: TrieNode | null;
      /** Exact UTF-16 length of the lowercased term ending here (0 if non-terminal). */
      length: number;
      /** First entity ID for this term in input order (undefined if non-terminal). */
      primaryId?: string;
      /** First distinct alternate entity ID sharing this exact lowercase term. */
      secondaryId?: string;
    }
    ```
  - **Root fast table**: A 128-slot `asciiRoot: (TrieNode | undefined)[]` array (on `CompiledEntityIndex` or `root` subclass/wrapper) handles ASCII first code units in `O(1)` array indexing without `Map.get`. Non-ASCII code units (`>= 128`) fall back to `root.next` / `c0`.
  - **Why two ID slots (`primaryId`, `secondaryId`)**: `currentEntityId` can exclude at most one ID. Recording the first ID and the first distinct second ID in input order guarantees exact tie-breaking parity even if 2+ entities share an identical lowercase title/alias and one is self-excluded, with zero per-node array allocation.
  - **Build phase (`compileEntityIndex`)**:
    1. If `index.length === 0`, return `EMPTY_COMPILED_INDEX`.
    2. For each entry: skip if `entry.text.length === 0`; normalise with `entry.text.toLowerCase()` (defensive if caller passed mixed case); walk/insert UTF-16 code units from `root`; set `node.length = term.length` and assign `primaryId` / `secondaryId`.
    3. If `termCount === 0` (all entries were `""`), return `EMPTY_COMPILED_INDEX`.
    4. BFS from root's children to assign `fail` and `dictFail` links (`dictFail = fail.length > 0 ? fail : fail.dictFail`).
  - **Scan phase (`detectEntityMentionsWithIndex`)**:
    1. Return `[]` if `compiled.isEmpty || text.length === 0`.
    2. Compute `const lower = text.toLowerCase()`.
    3. If `lower.length !== text.length` (rare length-changing Unicode case folding such as `'İ'` → `'i\u0307'`), build `lowerToOrig: Int32Array` of length `lower.length + 1` in one `for (const cp of text)` pass: store `origPos` at the first unit of `cp.toLowerCase()`, `-1` at any interior unit of an expanded or astral character, and `text.length` as the final sentinel. When `lower.length === text.length`, skip this allocation (`lowerToOrig = null`).
    4. Walk `lower` left-to-right (`i = 0 .. lower.length - 1`) maintaining `node`:
       - Advance via failure links until `node === root` or child for `lower.charCodeAt(i)` exists (`O(L)` total transitions across the whole scan).
       - Let `lEnd = i + 1`. Gate `dictFail` traversal on the right boundary:
         - Fast path: `if (isWordCharAt(text, lEnd)) continue;` (mid-word positions cost zero `dictFail` steps).
         - Offset-mapped path: `const origEnd = lowerToOrig[lEnd]; if (origEnd === -1 || isWordCharAt(text, origEnd)) continue;`.
       - Walk `current = node.length > 0 ? node : node.dictFail`:
         - Resolve `origStart = lowerToOrig ? lowerToOrig[lEnd - current.length] : lEnd - current.length`. If `origStart === -1`, continue.
         - Pick `entityId = current.primaryId !== currentEntityId ? current.primaryId : current.secondaryId`. If `!entityId`, continue.
         - If `!isWordCharBefore(text, origStart)`: push candidate `{ start: origStart, end: origEnd, entityId }`.
    5. If `candidates.length === 0`, return `[]`.
    6. Sort `candidates` by `a.start - b.start || b.end - a.end`.
    7. Single greedy sweep (`cursor = 0`): emit each candidate with `c.start >= cursor`, set `matchedText = text.slice(c.start, c.end)`, and advance `cursor = c.end`.
  - **Word-boundary helper**:
    - ASCII (`code < 128`): branchless check / 128-entry `Uint8Array` lookup table matching `[a-zA-Z0-9']` (exact parity with the existing regex; `-` and `_` remain boundaries, `'` remains a word continuation so `"Aldric's"` does not match `"Aldric"`).
    - Non-ASCII (`code >= 128`): surrogate-aware full code-point decode (`codePointBefore` checks low surrogate `0xDC00–0xDFFF` preceded by high surrogate `0xD800–0xDBFF`; `codePointAt` for `end`), tested against `/[\p{L}\p{N}]/u`.
    - U+2019 (`’`) is intentionally **not** added to word characters because it also serves as a closing single quotation mark (e.g. `‘Aldric’`), which would break valid matches.
  - **`EntityAutoLinkExtension.ts` `apply()` logic**:
    ```ts
    const metaChanged = Boolean(tr.getMeta(ENTITY_INDEX_CHANGED_META));
    let needsRebuild = tr.docChanged;
    if (metaChanged) {
      const nextIndex = options.entityIndex;
      const nextEntityId = options.currentEntityId;
      if (!areEntityIndexesEqual(lastSnapshot, nextIndex)) {
        compiled = compileEntityIndex(nextIndex);
        lastSnapshot = snapshotEntityIndex(nextIndex);
        lastEntityId = nextEntityId;
        needsRebuild = true;
      } else if (nextEntityId !== lastEntityId) {
        lastEntityId = nextEntityId;
        needsRebuild = true;
      }
    }
    if (!needsRebuild) return old;
    if (compiled.isEmpty) return DecorationSet.empty;
    return buildDecorations(newState.doc, compiled, lastEntityId);
    ```
    - Note: `state.init` also checks `if (compiled.isEmpty) return DecorationSet.empty;`.
    - When `ENTITY_INDEX_CHANGED_META` fires while `editor.isEditable === true` with a changed index, the cached `DecorationSet` is still updated so `editor.setEditable(false)` (which dispatches no transaction) immediately displays current decorations (preserving `EntityAutoLinkExtension.test.ts:286-311`).
    - On mount, `MarkdownEditor.svelte`'s `$effect` fires once after `editor` becomes non-null; `areEntityIndexesEqual` detects no change and skips the redundant second compile/rebuild.

- **Constitution Alignment**:
  - **I (Library-First) & III (Simplicity / Reuse)**: Checked existing matchers before designing:
    - `packages/adventure-engine/src/adventure-json/term-matcher.ts` is boolean-only (no offsets, IDs, self-exclusion, or longest-match selection), treats `-` and `_` as word characters (incompatible with auto-link), and pulling `@codex/adventure-engine` into the editor chunk would couple unrelated domains. We reuse its compact `c0`/`n0` + `Map` node pattern without introducing a cross-package dependency.
    - `packages/entity-mention-engine/src/link.ts` is case-sensitive, `O(L × E)`, and treats `_` as a word character for Oracle `@`-mention linking.
    - Keeping the matcher inside the existing pure, zero-dependency `apps/web/src/lib/utils/entity-mention-detector.ts` is the smallest, cleanest fit.
  - **II (TDD) & X (Coverage)**: Tests written first; `entity-mention-detector.ts` stays well above the 80% utility coverage target and `EntityAutoLinkExtension.ts` above 50%.
  - **V (Privacy)**: 100% client-side, zero network calls.
  - **VIII (DI)**: `EntityAutoLinkExtension` remains DI-clean with no store imports.
  - **XI (Surgical Changes)**: Scoped strictly to mention detection and extension skip logic; no opportunistic refactors.
  - **XIV (Bounded Responsibility)**: `entity-mention-detector.ts` (~300 lines) and `EntityAutoLinkExtension.ts` (~240 lines) remain well under 500 lines; `MarkdownEditor.svelte` (645 lines) only loses 1 redundant line (`void onEntityClick;`).

### Key Technical Decisions & Tradeoffs

- **Aho-Corasick + candidate sort vs. boundary-anchored prefix trie**:
  - A boundary-anchored prefix trie is slightly simpler (~80 lines) and skips root lookups mid-word, **but** degenerates to `O(L × maxPrefixDepth)` on adversarial repeated-prefix inputs (e.g. entry `"a ".repeat(200) + "b"` against `"a ".repeat(15000)`).
  - Aho-Corasick guarantees `O(L)` automaton transitions even on adversarial prefixes, uses compact `c0`/`n0` + `Map` nodes with an ASCII root array, gates `dictFail` behind the right-boundary check, and sorts only valid boundary-matched candidates.
  - **Why candidate sort `(start asc, end desc)` is required (cannot drop shorter matches at the same `end`)**: Counterexample — entries `["x alpha", "alpha beta", "beta"]` on `"x alpha beta"`. At `end = 12`, `"alpha beta"` `[2, 12)` is longer than `"beta"` `[8, 12)`, yet `"x alpha"` `[0, 7)` blocks `[2, 12)` while allowing `[8, 12)`. Retaining all boundary-valid matches and sweeping `(start asc, end desc)` is mathematically equivalent to the legacy `while` loop.
- **Why NOT incremental range rebuilds on `docChanged`**:
  - `buildDecorations` enforces **first-occurrence-only** linking via a document-wide `seen` `Set` and respects explicit `#codex-entity-*` wikilink marks. Editing paragraph 1 (adding/removing a mention or wikilink) can suppress or promote matches in paragraph 10, so naive changed-range rescanning would corrupt the invariant.
  - All three production callers (`DetailStatusTab.svelte:196`, `EntityGmNotes.svelte:80-86`, `ZenContent.svelte:166-170`) pass `entityIndex = []` while editable, so edit-mode typing hits the empty-index early return in `O(1)` with zero scans.
  - In read mode, `docChanged` only fires on full `setContent(...)` and the immediately following `applyReadOnlyWikilinks(...)` pass (both document-level updates, not per-keystroke edits). With the `O(L)` matcher, two full scans of a 60k-char document take ~4–12 ms total (vs ~4,270 ms previously).
  - Revisit incremental tracking only if a future editable surface enables live auto-linking with a non-empty index.
- **Snapshot-based equality vs. reference-only equality**:
  - Comparing only `prevRef === nextRef` would miss in-place mutations (`options.entityIndex.push(...)`, documented in `EntityAutoLinkExtension.ts:29-31` and mirrored by `entity-index-maintainer.svelte.ts`) and would still rebuild on fresh arrays with identical contents.
  - Parallel `texts`/`ids` snapshot comparison costs ~5–15 µs for 3,000 entries and catches both identical-content new arrays, in-place array mutations, and in-place entry object mutations.
- **UI Conventions**: N/A — no visual UI or markup changes (existing decoration classes in `EntityAutoLinkExtension.ts:189` stay untouched).

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - Single-word, multi-word, alias, overlapping, shared-prefix, punctuation-adjacent (`(Aldric)`, `Aldric-born`, `Aldric,`, `Aldric.`), and Unicode (`Åsgard`, `Élodie`, `𐐀aldric` boundary) mentions match identically to the leftmost-longest reference spec, preserving original casing in `matchedText`.
  - Cached scans over 60k chars × 3,000 titles complete with median time `< 30 ms`.
- **Negative / Boundary / Error Paths**:
  - Empty `text`, empty `index`, or index containing only `{ text: "", id: "..." }` entries return `[]` / `DecorationSet.empty` immediately with zero automaton traversal or `doc.descendants` walk.
  - All matching entries excluded by `currentEntityId` return `[]`.
  - Duplicate lowercase entries for two distinct entities (`"ward"` → `e1`, `e2`): if `currentEntityId === "e1"`, resolves to `e2` rather than dropping the match; if neither is excluded, `e1` (first in input order) wins.
  - Possessive apostrophe (`"Aldric's"`), left/right embedded words (`"NotAldric"`, `"Aldricson"`), and Unicode letter embedding (`"øåsgard"`, `"𐐀aldric"`) do not match.
  - Length-changing case folding (`'İ'` → `'i\u0307'`): `'i'` alone never matches inside `'İ'` (`origEnd === -1` rejected), and subsequent matches report accurate UTF-16 offsets and original `matchedText` slices.
  - Entry text with uppercase characters (defensive): normalised via `.toLowerCase()` at compile time so lookups never silently miss.
  - Combined `tr.docChanged` + unchanged `ENTITY_INDEX_CHANGED_META` transaction still rebuilds decorations for the changed doc instead of erroneously returning `old`.
  - Known edge case (documented, out of scope): NFD combining marks (`\p{M}`) and U+2019 curly apostrophe (`’`) are treated as boundaries (avoiding false misses on `‘Aldric’`).
- **Cancellation / Lifecycle Case**:
  - `WeakMap` cache releases compiled automatons automatically when caller index arrays are garbage-collected (zero unbounded memory growth across vault switches).
  - Each `EntityAutoLinkExtension` instance owns its own `compiled`/`lastSnapshot`/`lastEntityId` closure state (preserving multi-editor independence).
  - Transitioning `entityIndex` from non-empty to `[]` resets `compiled` to `EMPTY_COMPILED_INDEX`, clears `lastSnapshot`, and drops decorations immediately.

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (5 files max):

- [ ] **Task 1: Tests first** — Add failing tests in `apps/web/src/lib/utils/entity-mention-detector.test.ts` (new exports, duplicate-text self-exclusion, overlapping back-to-back parity counterexample `["x alpha", "alpha beta", "beta"]`, mixed-case index entry, Unicode `\p{L}\p{N}` boundaries & surrogate pairs, `'İ'` case-folding offset fidelity, `WeakMap` mutation safety, deterministic parity check vs local brute-force reference helper, `60k × 3,000` `< 30 ms` median perf test, adversarial repeated-prefix `< 30 ms` test) and in `apps/web/src/lib/components/editor/EntityAutoLinkExtension.test.ts` (empty-index short-circuit, unchanged meta skips compile/rebuild, `currentEntityId`-only change skips recompile, in-place mutation detected, combined `docChanged` + unchanged meta still rebuilds).
- [ ] **Task 2: Core matcher** — Implement `CompiledEntityIndex`, `EntityIndexSnapshot`, `compileEntityIndex`, `detectEntityMentionsWithIndex`, `snapshotEntityIndex`, `areEntityIndexesEqual`, and the mutation-safe `WeakMap` cache inside `detectEntityMentions` in `apps/web/src/lib/utils/entity-mention-detector.ts`. Update the T022 comment at the top of the file with observed Bun/Vitest compile and scan timings.
- [ ] **Task 3: Extension & editor integration** — Update `apps/web/src/lib/components/editor/EntityAutoLinkExtension.ts` to use `CompiledEntityIndex` + snapshot/empty-index skipping. Remove `void onEntityClick;` (1 line) in `apps/web/src/lib/components/MarkdownEditor.svelte` (lines 372–381) and refresh the adjacent comment.
- [ ] **Task 4: Edge cases & polish** — Verify coverage (`>= 80%` for `entity-mention-detector.ts`, `>= 50%` for `EntityAutoLinkExtension.ts`), confirm no `console.log` or unused exports remain, and double-check both modified files stay well under 500 lines (`MarkdownEditor.svelte` net `-1` line).
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run the impacted-only commands in Section 4 (including `MarkdownEditor.wikilink.test.ts`).

---

## 4. Verification Gate

```bash
bun run test:changed
# Impacted consumer integration test (run explicitly in case test:changed does not select it):
bun --cwd apps/web run test -- src/lib/components/MarkdownEditor.wikilink.test.ts
# Optional focused coverage check on touched files:
bun --cwd apps/web run test:coverage -- src/lib/utils/entity-mention-detector.test.ts src/lib/components/editor/EntityAutoLinkExtension.test.ts
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # run in apps/web
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
