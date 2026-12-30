# Faster Search Re-indexing Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

When a vault has no saved search index, search indexes titles and labels first, then re-adds every entity with its full text. FlexSearch replaces an existing document by scanning every term in all four field indexes, so the second pass costs one full scan per entity. On a synthetic 1,600-entity vault (3.3 MB of text, Chromium worker) that pass took 30.8 s, about 90% of it removal. Searches can be delayed while the worker is busy.

Saving the index also compresses with JavaScript `fflate` (2.0 s for the same vault), although ADR 015 chose the browser's native compression (1.2 s).

### Scope & Boundaries

- **In Scope**:
  - Remove all already-indexed documents in a batch with one scan per field index.
  - Compress the saved index with the native `CompressionStream` where available.
- **Out of Scope**:
  - Single-entity edits and deletions (20 to 30 ms each today).
  - Changing what is indexed, tokenisation, ranking or batch size.
  - Incremental or per-segment index saves.
  - Replacing FlexSearch, or any WebAssembly implementation.

### Acceptance Criteria

- [x] Re-adding a batch of indexed documents gives the same index and search results as replacing them one at a time.
- [x] Re-adding a batch does not call FlexSearch's per-document removal.
- [x] Text that was replaced can no longer be found; documents outside the batch are untouched.
- [x] If FlexSearch's internals are not the expected shape, indexing still gives correct results through its own removal.
- [x] The saved index is gzip in both paths, and indexes saved before this change still load.
- [x] On the synthetic 1,600-entity vault, the full-text pass takes under 5 s on the machine that measured 30.8 s.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/search-engine/src/batch-removal.ts` (new): `removeDocuments(document, ids)`, the only code that touches FlexSearch internals.
  - `packages/search-engine/src/index-compression.ts` (new): `compressIndex(bytes)`, native gzip with an `fflate` fallback.
  - `packages/search-engine/src/index.ts`: call both helpers. It is already over 500 lines, so the logic goes in the new files.
  - `packages/search-engine/tests/batch-removal.test.ts` and `index-compression.test.ts` (new).
- **Callers checked**: `packages/search-orchestrator` (`search-index-pipeline.svelte.ts`, `search-index-persistence.ts`) and `apps/web/src/lib/workers/search.worker.ts`. Method signatures and the payload type do not change. The orchestrator's tests are run explicitly in the gate.
- **Data Contracts & State Flow**:
  - `CompressedSearchIndex` and its `fflate-json-v1` format name stay as they are: `compressSync` already writes gzip, so old and new payloads are interchangeable.
  - The payload is stored in the existing IndexedDB `searchIndex` table. No migration or index version bump.

### Key Technical Decisions & Tradeoffs

- **Batch removal over a second, fresh index.** Swapping in a fresh index would only help the first load. Batch removal also helps sync, import and bulk edits, and keeps metadata search working meanwhile.
- **FlexSearch internals over `fastupdate`.** `fastupdate` keeps an extra reference for every posting, and FlexSearch turns it off after an import, so restored indexes would not benefit. Relying on `map`, `reg` and `store` is a risk on upgrade; it is confined to one file with a shape check, and a test fails if the fast path stops being used.
- **Removal happens in the same synchronous step as the adds**, so a search never sees the batch missing.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: the batch's existing ids are removed in one scan, then each document is added as new.
- **Negative / Error Path**: unexpected internals mean no batch removal, and `add` replaces documents as today. A document that fails to add is reported in `failedIds`. If native compression is missing or fails, `fflate` is used.
- **Cancellation / Edge Case**: fewer than two existing ids skips the batch scan. A repeated id within one batch keeps the last version. Vault switching is unchanged because batches stay the unit of work.

### Constitution Check

- **I Library-First**: all changes are in the `search-engine` package. **II TDD**: tests come first. **III Simplicity**: no new dependency. **V Privacy**: all processing stays on the device. **XIV Bounded Responsibility**: new logic is in two small files.

---

## 3. Tasks & Execution Sequence (When)

One PR, about six files.

- [x] **Task 1: Tests first**: equivalence, fast path used, stale text gone, unexpected internals, repeated id, native and fallback compression, and restoring an old payload.
- [x] **Task 2: Batch removal**: add the helper and call it from `addBatchProgressive`.
- [x] **Task 3: Compression**: add the helper and call it from `exportIndexCompressed`.
- [x] **Task 4: Measure**: rerun the Chromium benchmark against the real engine.
- [x] **Task 5: Local review**: run `codex-review` on `git diff origin/staging...HEAD` and fix findings.
- [x] **Task 6: Verification gate**: run the commands in section 4.

---

## 4. Verification Gate

```bash
bun run test:changed
(cd packages/search-engine && bun run test)
(cd packages/search-orchestrator && bun run test) # consumer, not selected by test:changed
bun run lint:changed
bun run typecheck:changed
bun run fallow:audit
# codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```

---

## 5. Results

Median of three runs with the real `SearchEngine` in a Chromium 159 worker, on the synthetic 1,600-entity vault (3.3 MB of text). A real vault has not been measured.

| Step                          | Before | After |
| ----------------------------- | -----: | ----: |
| Full-text pass on a cold load | 30.8 s | 2.9 s |
| Compressed index save         |  2.8 s | 2.0 s |

FlexSearch's word cache is cleared by a 50 ms timer, and an unmodified index can differ by a few dozen terms between runs on text with doubled letters. The equivalence test therefore uses text that the cache does not affect.
