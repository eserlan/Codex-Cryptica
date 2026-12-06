# Answer metadata decomposition review

Reviewed on 6 December 2026 against staging commit `3c7542809`. The reviewed
implementation commits are `1da2e22aa`, `5bdb42a1f` and `553dab7b0`.
The general code review and Codex-Cryptica review sweeps 0–8 have no open findings.

## Scope and compatibility

`apps/web/src/lib/content/answers/pages/metadata.ts` is a 29-line composition
module retaining the `answerSummaries` export and its existing import path.
The 198 per-answer modules share listing and discovery data with their full
articles; six category catalogues compose those summaries. The largest per-answer
metadata module is 108 lines. `scripts/answer-metadata.ts` owns generation,
formatting and stale generated-file cleanup; `sync-answers.ts` calls it.

Compared the staging versions of all 198 article exports and all 198 summaries
with the current modules using strict deep equality. Export names, complete
authoring objects, optional discovery fields, SEO data and registry key order
match. `bun scripts/sync-answers.ts` reports both indexes up to date and leaves
the working tree unchanged. No dead-code deletion was requested by the supplied
evidence; the Fallow audit reports no dead-code issues.

The UI checker change raises its Git diff buffer to 50 MiB so the decomposition
does not overflow the default subprocess buffer. Its regression test checks both
a clean large deletion and rejection of an introduced modal-focus defect.

## Review sweeps

| Sweep                    | Concrete evidence and observed result                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Mechanical checks     | Changed-file Oxlint, oxfmt, editorial, UI-pattern, reciprocal answer-link and discovery checks pass. The prescribed affected-workspace type-check passes with zero errors. Fallow reports zero introduced findings.                                                                                                                                                                                                                                     |
| 1. Revert check          | `pages/metadata.test.ts` imports every extracted answer and category module. Its per-module tests assert exact listing fields, shared identity, excluded body/SEO fields, category membership, uniqueness and ordering. `answer-metadata.test.ts` exercises the generated modules and the existing sync entry point. Removing or disconnecting an extraction fails these tests; reverting the whole refactor intentionally preserves content behaviour. |
| 2. Sibling sweep         | Checked all 198 answer modules and all six categories. Strict comparison against staging covers every article, including articles with schema-defaulted discovery fields. Caller tests cover the metadata registry, category registry, full answer registry and discovery registry.                                                                                                                                                                     |
| 3. Output guards         | No model, schema or untrusted-input validator changed. Generator tests cover absent discovery/canonical fields, empty input, deleted answers, retained handwritten/test files and a blocked destination.                                                                                                                                                                                                                                                |
| 4. Heuristics            | No prose-regex or UI-rule semantics changed. The large-diff CLI test proves the checker still rejects a modal without focus management. Existing parser, duplicate-entry and changed-line tests pass.                                                                                                                                                                                                                                                   |
| 5. Async and persistence | Generator writes propagate failures; a blocked summary destination leaves the previous registry intact. Regeneration skips identical formatted output without changing its modification time. Cleanup removes obsolete generated files while preserving unowned files and tests. These are repository generation operations; no browser persistence or network path changed.                                                                            |
| 6. Budgets               | The listing index sorts the 198 summaries once and composes six static catalogues. Generation iterates answers and categories without repeated whole-library searches. Full article bodies stay outside the metadata modules. The UI checker test supplies a deletion exceeding 2 MiB to exercise the enlarged buffer.                                                                                                                                  |
| 7. Claims                | Exact staging comparisons establish that public content, routes, discovery intent and article exports are unchanged. Regeneration preserves the decomposition. No new product workflow or changelog entry is needed.                                                                                                                                                                                                                                    |
| 8. Re-review             | Rechecked generator defaults, optional fields, all catalogue imports, cleanup ownership and the UI-checker buffer fix. Focused success and failure tests pass. This recovery commit records the review; it changes no implementation or hook policy.                                                                                                                                                                                                    |

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passes for the 409
  implementation files, including format, editorial, UI-pattern, answer mesh and
  discovery checks.
- `bun scripts/test-changed.mjs --base origin/staging`: 486 tests pass across
  seven affected files (426 web tests and 60 script tests).
- Focused Vitest caller tests for `answers/metadata-registry.test.ts`,
  `answers/categories.test.ts`, `answers/registry.test.ts` and
  `discovery/registry.test.ts`: 176 tests pass across four files.
- `bun test --coverage scripts/answer-metadata.test.ts`: seven tests pass;
  the extracted generator has 95.83% function coverage and 97.97% line coverage.
- `bun scripts/typecheck-changed.mjs --base origin/staging`: passes with zero
  errors and 23 warnings in 14 files, using the repository's
  `tsconfig.svelte-check.json` configuration.
- The additional test-inclusive `svelte-check --tsconfig ./tsconfig.json`
  invocation reports two existing test errors: a duplicate `isEntityHidden`
  property in `AdventureSurface.world.test.ts:52` and assignment to readonly
  `entities` in `oracle.svelte.test.ts:653`. Both files are identical to staging.
  The prescribed affected-workspace configuration excludes test files.
- `bunx fallow doctor --format json --quiet`: passes without warnings or failures.
- `bunx fallow audit --base origin/staging --format json --quiet`: passes with
  zero introduced dead-code, complexity, duplication, styling or diff-risk
  findings. Two complexity findings are inherited; catalogue wiring is classified
  as inherited or demoted duplication.
- `bun test scripts/codex-review-stamp.test.ts`: passes matching, stale and
  missing-stamp assertions.
- `git diff --check origin/staging...HEAD`: passes.

Repository-wide suites and a production build were not run. Vite reports an
existing configuration-loader warning about an extensionless import.

## Publish recovery

The publish attempt for `553dab7b0` failed because its local review stamp was
missing or stale. The stamp helper writes the reviewed commit SHA into Git's
common directory; it is local Git metadata and cannot be included in a commit.

Commit this review record first, then run `bun scripts/codex-review-stamp.mjs`
and `bun scripts/codex-review-stamp.mjs --check` against the final `HEAD`.
Verify the configured pre-push hook locally with a ref-update line on stdin and
staging as the comparison base. This executes changed-file checks and stamp
verification without pushing. Any subsequent commit requires a fresh stamp.
No hook bypass, push, pull request or merge is part of this recovery.
