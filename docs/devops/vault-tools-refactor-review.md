# Vault tools decomposition review

Reviewed on 9 December 2026 against staging commit `d107f7adf`, covering
implementation commits `1c8a7b0ea` through `200ae1e62`. The general code review
and Codex review sweeps 0–8 have no open findings.

## Scope and compatibility

`packages/ai-engine/src/vault-tools.ts` is a 78-line dispatch and compatibility
module. Fifteen sibling modules own the tool contract, arguments, ID handles,
entity lookup, output bounds, errors, player-safe projection, entity hydration,
connection traversal, search stamps, document indexing, cache state, index
maintenance, ranking and search execution. The largest extracted source module
is 250 lines. The supplied evidence lists no dead code to delete.

The original module retains every public value and type export, and `index.ts`
still re-exports it. Compared the moved implementations with staging, including
argument error messages, missing-record responses, lossless ID handles, guest
visibility, authorised reveals, temporal filtering, GM-only provenance,
hydration, search ranking and shared examination budgets. Stamp comparisons
now name metadata, content, collections and load-state checks; maintenance names
budget creation, batch yielding and revision commits. Repeated response errors,
entity summaries, alias bounds and excerpt truncation use shared helpers.

## Review sweeps

| Sweep                    | Concrete evidence and observed result                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Mechanical checks     | Changed-file lint, formatting and UI-pattern checks pass. The affected-workspace type check reports zero errors and 27 warnings in 15 files. Fallow reports zero introduced dead-code, complexity or duplication findings.                                                                                                                                                                                                                                                          |
| 1. Revert check          | Every extracted module has a corresponding direct test file, detailed below. The original facade suite is unchanged apart from importing shared fixtures. Removing a re-export or breaking handler wiring fails contract or facade assertions; reverting the entire behaviour-preserving decomposition intentionally leaves behaviour unchanged.                                                                                                                                    |
| 2. Siblings              | Traced host, guest and explicit player-visible modes through search, entity lookup and connections, including local/service search, outgoing/incoming edges, hidden roots/targets/labels, exclusions, authorised IDs and all five temporal classifications.                                                                                                                                                                                                                         |
| 3. Output guards         | Argument tests reject empty values, unknown keys and invalid limits including `null` and `NaN`. Lookup rejects missing and prototype IDs; hydration rejects unavailable results; malformed inbound connection data is ignored. No argument or schema contract changed.                                                                                                                                                                                                              |
| 4. Heuristics            | Search tokenisation, BM25 weights, partial matching and the one-character fallback retain their staging implementations. Projection tests exercise hidden wiki links, reference definitions beyond the indexing prefix and links cut at the content bound. No new prose heuristic was introduced.                                                                                                                                                                                   |
| 5. Async and persistence | Hydration re-reads live metadata and visibility after loading. Cancellation propagates before work, after hydration/service search and at the 64-operation indexing yield. Dirty work drains before backfill; revisions commit only after pending work completes. Cache keys still separate vaults, exclusions, authorised IDs, content caps and temporal policies. No persistence or network operation was added.                                                                  |
| 6. Budgets               | Existing 150-record and 120-record fixtures verify incremental backfill, a 4,000-character indexing prefix, bounded stamp reads, rotating refresh windows and zero unchanged reads with mutation deltas. Direct tests cover character/tokenisation limits, empty snapshots and cancellation after 64 of 70 records. Connection tests share one examination budget across both directions; facade tests cap output and oversized fields. No new nested record scans were introduced. |
| 7. Claims                | This is an internal decomposition. Public declarations, defaults, result shapes and imports remain compatible. No new public page, user workflow, Help requirement, storage contract or permission is introduced.                                                                                                                                                                                                                                                                   |
| 8. Re-review             | Rechecked the extracted loops, awaits, fallback branches, error helpers and summary/alias helpers against staging. No implementation correction was needed. This recovery commit records the review; stamp its final HEAD afterwards.                                                                                                                                                                                                                                               |

## Focused tests

Each module below has a matching `.test.ts` under `packages/ai-engine/src/`.

| Module                          | Discriminating assertions                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `vault-tool-contract`           | Exact public runtime export set, declaration identity, required arguments and numeric defaults.                                      |
| `vault-tool-arguments`          | Trimmed query/ID values, omitted limits, invalid-limit table, unknown keys and empty required values.                                |
| `vault-tool-handles`            | Long-ID round trips, stable handles, least-recently-used eviction, vault isolation and injected registries.                          |
| `vault-tool-entities`           | Snapshot/map precedence, removed host records, guest fallback, prototype keys and refreshed ID maps.                                 |
| `vault-tool-output`             | Bounded metadata and aliases without source mutation, lore fallback and deduplicated private text.                                   |
| `vault-tool-errors`             | Structured failure shape, absent/live signals and stable `AbortError` details with a custom abort reason.                            |
| `vault-tool-projection`         | Hidden/excluded/authorised records, every temporal classification and hidden-link redaction before truncation.                       |
| `vault-tool-entity`             | Bounded GM context, hidden-record provenance, live metadata after hydration, unavailable records and cancellation.                   |
| `vault-tool-connections`        | Direction order, deduplication, hidden labels, shared work budgets, malformed inbound data and cancellation.                         |
| `vault-tool-search-stamps`      | Each tracked field changes the stamp; replacement objects invalidate it; private lore and aliases beyond the indexing prefix do not. |
| `vault-tool-search-index`       | Shared postings and document frequencies survive single-document removal; disallowed records are stamped without tokenisation.       |
| `vault-tool-search-state`       | Stable owners, set-order normalisation, policy isolation, variant eviction and shrinking-array cleanup.                              |
| `vault-tool-search-maintenance` | Resumable budgets, dirty deltas, revision commits, reset, cursor rotation, scheduler fallbacks and mid-batch cancellation.           |
| `vault-tool-search-ranking`     | Exact title/alias/body ordering, partial matches, unmatched multi-token queries and bounded one-character scans.                     |
| `vault-tool-search`             | Service-result filtering/deduplication, private excerpt provenance, player-safe local indexing, backfill metadata and cancellation.  |

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passes changed-file
  Oxlint, oxfmt and UI-pattern checks.
- `bun scripts/test-changed.mjs --base origin/staging`: 91 tests pass in 16
  affected test files.
- Focused Vitest coverage over `src/vault-tool*.ts`: 99.46% lines, 100%
  functions and 91.66% branches. Every extracted module exceeds the
  constitution's 70% coverage goal.
- Seven web consumer suites pass 63 tests: guest chat tools, generator vault
  tools, world briefing tools, proposer analysis, Oracle context manager,
  proposer worker and proposer bridge.
- `bun run build` in `apps/web`: passes, including entry graph budgets and the
  compiled-rune check. Critical CSS processing inlines 1,245 pages and warns
  that eight pages were skipped. The generated sitemap change was discarded.
- `bun scripts/typecheck-changed.mjs --base origin/staging`: passes with zero
  errors and 27 warnings in 15 files.
- `bunx fallow audit --base origin/staging`: passes with zero introduced
  dead-code, complexity or duplication findings.
- `bun test scripts/codex-review-stamp.test.ts`: passes matching, stale and
  missing-stamp assertions.
- `git diff --check origin/staging...HEAD`: passes.

Repository-wide suites and live model calls were not run.

## Publish recovery

`bun scripts/codex-review-stamp.mjs --check` reproduced the missing or stale
stamp failure for `200ae1e62`. The stamp records a reviewed commit SHA in Git's
common directory and is not a tracked source file.

After committing this review record, run `bun scripts/codex-review-stamp.mjs`
and its `--check` mode against final HEAD. Exercise the configured
`.husky/_/pre-push` hook locally with a ref-update line on stdin and staging as
the comparison base to verify the actual lint and stamp gate without pushing.
Any subsequent commit requires a fresh stamp. No hook bypass or hook change is
needed.
