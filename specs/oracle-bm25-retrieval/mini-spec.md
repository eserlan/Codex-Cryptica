# Oracle BM25 / IDF Retrieval & Focus Tie-Breaker Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Production Oracle diagnostics (`?diagnostics=1`) revealed two retrieval defects on conversational queries:

1. **Filler words and substring matching crowd out proper nouns**: On `"Tell me of Rosintas"`, `"tell"` and `"me"` remain in the query after stop-word stripping. Strict AND search returns zero hits, so `SearchEngine` falls back to `suggest: true` OR-mode on `title` with `tokenize: "full"` (matching every substring). Two-letter substrings like `"me"` match unrelated titles (`aranymez`, `elemental`, `emeavism`, `emeric`, `emese`, `experiment`) and `"tell"` matches `foretellings`, filling all 8 retrieval slots alphabetically before `"Rosintas"` appears.
2. **Length-based focus tie-breaker steals topic**: In `resolveReplyPrimaryEntityId`, a lower-ranked connected entity mentioned in passing (`"The Emberleaf Circle"`, 20 chars) beat the `#1` scored subject (`"Kingdom of Rosintas"`, 19 chars) solely because its title was 1 character longer.

### Scope & Boundaries

- **In Scope**:
  - Add BM25 + IDF (Inverse Document Frequency) + whole-token scoring for Oracle context retrieval across `title`, `aliases`, `keywords`, and `content` (both host vaults and guest vaults).
  - Ensure whole-word/phrase matches and rare corpus terms (such as proper nouns in any language) strongly outrank high-frequency conversational filler words and accidental 2-letter substrings, without relying solely on a brittle language-specific stop-word list.
  - Fix `resolveReplyPrimaryEntityId` in `packages/oracle-engine/src/conversation-focus.ts` so title length only breaks substring/prefix collisions (e.g. `"Király"` vs `"Király Tamas VII"`), while unrelated candidates prefer higher retrieval score / earlier mention in the reply.
  - Unit tests covering `"Tell me of Rosintas"` (must retrieve `Kingdom of Rosintas` at top rank), Hungarian/non-English proper nouns, and the `"Kingdom of Rosintas"` vs `"The Emberleaf Circle"` tie-breaker.
- **Out of Scope**:
  - Multi-hop LLM tool calling (`search_vault`, `get_entity`, `get_connections`) — covered in [`specs/oracle-vault-tool-calling/mini-spec.md`](../oracle-vault-tool-calling/mini-spec.md).
  - Local semantic/vector embeddings or external search servers.
  - Changes to FlexSearch's persisted index format or IndexedDB schema.

### Acceptance Criteria

- [ ] Querying `"Tell me of Rosintas"` ranks `Kingdom of Rosintas` (and other `Rosintas` entities) above unrelated titles containing `"me"` or `"tell"`, with `noRelevantMatch: false`.
- [ ] Rare corpus terms automatically receive higher IDF weight than frequent words across any language, and whole-token matches outrank substring hits.
- [ ] Empty or filler-only queries (e.g. `"Really?"` with no focus, or `"tell me of"`) return `[]` rather than noisy substring matches.
- [ ] `resolveReplyPrimaryEntityId` keeps `"Kingdom of Rosintas"` as `primaryEntityId` when `"The Emberleaf Circle"` is also mentioned in the reply, while still preferring `"Király Tamas VII"` over `"Király"`.
- [ ] Unit tests cover positive retrieval, non-English/invented proper nouns, filler-only negative paths, and reply focus tie-breaking.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/search-engine/src/index.ts` (or extracted helper `packages/search-engine/src/bm25.ts` to keep `SearchEngine` bounded under Constitution XIV): Compute corpus document-frequency (`df`) stats and BM25/IDF field-weighted scores across indexed/retrieved candidates, and tighten `suggest: true` fallback so 2-character substring noise cannot flood `resultsMap`.
  - `packages/ai-engine/src/context-retrieval-search.ts`: Apply matching BM25/IDF + whole-token scoring to `guestSearch()` so guest vaults follow the same ranking contract as host vaults.
  - `packages/oracle-engine/src/conversation-focus.ts`: Restrict `isBetterReplyMatch` length preference to cases where one candidate's matched surface form is a substring/prefix of the other; otherwise break ties by retrieval order (`candidateIndex`) then earliest mention in the reply.
  - `packages/search-engine/src/index.test.ts`, `packages/ai-engine/src/context-retrieval-search.test.ts`, `packages/oracle-engine/src/conversation-focus.test.ts`: Unit tests for BM25/IDF ranking, substring suppression, and focus tie-breaking.
- **Data Contracts & State Flow**:
  - In-memory corpus term statistics (`docCount` and per-token `df`) maintained incrementally on `add` / `remove` / `importIndex` in `SearchEngine` (never persisted as a new IndexedDB store).
  - Existing `SearchResult` (`id`, `title`, `type`, `path`, `matchType`, `score`, `excerpt`) contract remains unchanged.

### Key Technical Decisions & Tradeoffs

- **BM25/IDF over an ever-growing stop-word list**: Stop-word lists fail on non-English words, fantasy titles, and conversational verbs (`tell`, `show`, `explain`, `give`). IDF derives importance directly from the vault's own vocabulary with zero extra latency.
- **Keep FlexSearch as the candidate generator, re-rank with BM25**: FlexSearch handles fast fuzzy/prefix recall in the Web Worker; re-ranking retrieved candidates (plus exact whole-token/title scans) with BM25/IDF avoids rebuilding the worker persistence format.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Multi-word natural-language query (`"Tell me of Rosintas"`) ranks exact/rare entity matches first, delivering relevant lore within the character budget.
- **Negative / Error Path**: Query containing only common/unmatched words returns `[]` cleanly so `evaluateSearchEvidence` can flag `noRelevantMatch: true` rather than injecting unrelated lore.
- **Cancellation / Edge Case**: Empty vault (`docCount === 0`), 1-entity vault (guarded `log(1 + ...)` IDF so single-doc vaults still score > 0), and stale index entries without cached text fall back safely to field base scores.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — Add failing unit tests in `packages/search-engine`, `packages/ai-engine`, and `packages/oracle-engine` for `"Tell me of Rosintas"`, filler-only queries, and `"Kingdom of Rosintas"` vs `"The Emberleaf Circle"`.
- [ ] **Task 2: Core BM25 / IDF Scorer** — Implement pure BM25/IDF + whole-token scorer helper in `packages/search-engine/src/` and wire into `SearchEngine` (`add`/`remove`/`importIndex`/`search`) and `guestSearch`.
- [ ] **Task 3: Reply Focus Tie-Breaker** — Update `isBetterReplyMatch` in `packages/oracle-engine/src/conversation-focus.ts` so length only resolves substring collisions.
- [ ] **Task 4: Edge Cases & Polish** — Verify empty vault, 1-doc vault, diacritics, and `suggest: true` fallback limits.
- [ ] **Task 5: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 6: Verification Gate** — Execute impacted-only validation.

---

## 4. Verification Gate

```bash
bun scripts/test-changed.mjs --base origin/staging
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/typecheck-changed.mjs --base origin/staging
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```
