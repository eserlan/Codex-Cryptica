# Context retrieval decomposition review

Reviewed on 8 December 2026 against staging commit `1d9e194ce`, covering
implementation commits `b4412da06`, `f7216975e` and `1f56b9215`. The general
code review and local Codex review sweeps 0–8 have no open findings.

## Scope and compatibility

`packages/ai-engine/src/context-retrieval.service.ts` is now an 87-line
composition module. Ten sibling modules own record visibility and catalogues,
search, subject selection, style caching, content hydration, candidate
preparation, connections, diagnostics, context assembly and result formatting.
The largest extracted source module is 279 lines.

The original path still exports `DefaultContextRetrievalService` and
`contextRetrievalService`; the package entry point still re-exports that path.
Constructor injection, call-time default search configuration, formatter
overrides, retrieval arguments and return fields retain their existing
contracts. The supplied evidence lists no dead code to remove.

Compared all moved implementations with staging, including search and keyword
fallbacks, explicit and carried focus, pin priority, guest visibility, style
cache clearing, detached content hydration, truncation markers, body hashes,
diagnostic precedence and available-record fallbacks. The two repeated guest
search filters share one search path; indexed subject and catalogue visibility
share the record visibility helpers.

## Review sweeps

| Sweep                    | Concrete evidence and observed result                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Mechanical checks     | Changed-file Oxlint, oxfmt and UI-pattern checks pass. The affected-workspace type check reports zero errors and 23 warnings in 14 files. Fallow reports zero dead-code, complexity or duplication findings.                                                                                                                                                                                                                                   |
| 1. Revert check          | Every extracted module has direct behavioural tests, listed below, plus the original facade tests. Disconnecting an extraction fails its direct tests or facade assertions; reverting the complete refactor intentionally preserves behaviour. The public API test checks both default dependency resolution and formatter overrides.                                                                                                          |
| 2. Siblings              | Traced host and guest search, full-query and keyword results, indexed and unindexed subjects and catalogues, inbound and outbound edges, primary and enrichment entries, loaded and overflow pins. Guest filters and exclusions retain their staging semantics on every path.                                                                                                                                                                  |
| 3. Output guards         | No model parser, validator or schema contract changes. Hydration tests exercise void results, non-string fields, missing targets and rejected reads. Missing, hidden, draft, excluded and empty records have negative assertions.                                                                                                                                                                                                              |
| 4. Heuristics            | Compared subject matching, follow-up regexes, stop words, confidence thresholds and style keywords with staging. Counterexamples include `Al the Wise`, `Palace`, escaped `A+`, pronoun follow-ups and `what about Pagen?`; their existing matching rules are preserved.                                                                                                                                                                       |
| 5. Async and persistence | Style search and hydration still precede candidate search; candidate hydration still precedes lexical-evidence checks. Detached content and lore merge into existing records, and read failures propagate. Cache invalidation on Vault changes and explicit clearing is tested. No new persistence, timer, network or cancellation contract is introduced.                                                                                     |
| 6. Budgets               | The original 300-pin fixture still hydrates exactly 20 records, keeps output within its asserted 10,500-character allowance and records the final overflow pin as omitted for budget. Hydration deduplicates IDs and expands connections only from the first three hits. Assembly tests verify source order, over-budget enrichment omission and stable hashes when the active-file header changes. No new nested record lookup is introduced. |
| 7. Claims                | The net diff is an internal decomposition with focused tests. No public discovery route, user workflow, Help content, changelog entry, storage format or permission changes. The original class and singleton remain available through the package entry point; the web consumer suite passes.                                                                                                                                                 |
| 8. Re-review             | Rechecked all extracted loops, awaits, visibility helpers, fallback branches and source formatting against staging. No implementation correction was needed. This recovery adds review evidence only; stamp the final HEAD after committing the record.                                                                                                                                                                                        |

## Focused coverage

All module names below are prefixed with `context-retrieval-` under
`packages/ai-engine/src/`, with corresponding `.test.ts` files.

| Module        | Discriminating assertions                                                                                                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `records`     | Indexed titles deduplicate; aliases, drafts and exclusions are skipped; real visibility overrides detached metadata; fallback catalogues respect guest defaults.                                                  |
| `search`      | Guest title, alias and body weights retain their exact scores without the host index; keyword retries preserve options; both guest search paths filter hidden hits.                                               |
| `subject`     | Index order and longest fallback titles are preserved; short titles use escaped word boundaries; pin, subject, focus and search priority is explicit; a hidden follow-up does not fall back to the active record. |
| `style`       | Hydrated styles cache per Vault and clear explicitly; misses are not cached; a hidden first match does not select a later style.                                                                                  |
| `hydration`   | Detached bodies merge without replacing metadata; invalid values are ignored and errors propagate; pin reads stop at twenty and top-three neighbour IDs deduplicate.                                              |
| `candidates`  | Hydrated lore supplies lexical evidence; unrelated suggestions clear primary focus and retain rejection diagnostics; pins and newly named subjects supersede carried focus.                                       |
| `connections` | Outbound edges precede inbound edges; labels override types; missing and hidden neighbours are omitted.                                                                                                           |
| `diagnostics` | Search metadata overrides fallback match types; delivered and truncated statuses cannot be overwritten; guest diagnostics remain empty.                                                                           |
| `assembly`    | Source order, deduplication, body hashes, connection-only entries, enrichment, truncation, overflow markers, omissions and active-header hash stability are asserted.                                             |
| `output`      | Retrieval-status notes stay out of durable entries; style entries have a synthetic ID and stable hash; caller exclusions remain unchanged; guest results omit diagnostics.                                        |

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passes changed-file
  lint, formatting and UI-pattern checks.
- `bun scripts/test-changed.mjs --base origin/staging`: 60 tests pass in 12
  affected test files.
- Focused Vitest coverage run over `src/context-retrieval`,
  `oracle-followup-focus.test.ts`, `oracle-no-match.test.ts`,
  `polity-recall.test.ts` and `text-generation.service.test.ts`: 126 tests pass
  in 16 files. Coverage is scoped to `src/context-retrieval*.ts`: 99.68% lines,
  100% functions and 95.86% branches. Every extracted module exceeds the
  constitution's 70% coverage goal.
- Web consumer test `src/tests/ai/context-retrieval.svelte.spec.ts`: 9 tests
  pass through the public package export.
- `bun scripts/typecheck-changed.mjs --base origin/staging`: passes with zero
  errors and 23 warnings in 14 files.
- `bunx fallow audit --base origin/staging`: passes with zero introduced
  dead-code, complexity or duplication findings.
- `bun test scripts/codex-review-stamp.test.ts`: passes the matching, stale and
  missing-stamp assertions.
- `git diff --check origin/staging...HEAD`: passes.

Repository-wide suites, live model calls and a production build were not run.

## Publish recovery

`bun scripts/codex-review-stamp.mjs --check` reproduced the missing or stale
stamp failure for `1f56b9215`. The stamp lives in Git's common directory and
records a reviewed commit SHA; it is not a tracked source file.

Commit this review record, then run `bun scripts/codex-review-stamp.mjs` and
`bun scripts/codex-review-stamp.mjs --check` against the final HEAD. Exercise
the configured `.husky/_/pre-push` hook locally with a ref-update line on stdin
and staging as the comparison base. This verifies the actual changed-file lint
and stamp gate without pushing. A later commit requires a fresh stamp. No hook
bypass or hook changes are required.
