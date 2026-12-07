# Oracle generator decomposition review

Reviewed on 7 December 2026 against staging commit `a379b527f`. The implementation
commits are `fb34922ce`, `2b492c92b`, `53fe907d3` and `4410e6103`.
The general code review and local Codex review sweeps 0–8 have no open findings.

## Scope and compatibility

`packages/oracle-engine/src/oracle-generator.ts` is a 137-line composition module
preserving `OracleGenerator`, its eight public methods, the four visualization
types and the original import path. The package entry point continues to
re-export that path. Seven sibling modules own art-direction inheritance,
visualization prompt preparation, image-provider dispatch, query retrieval,
Adventure Play context, text generation and turn diagnostics. The largest
extracted source module is 248 lines.

Compared every extracted responsibility with the staging implementation and traced
the chat, creation and visualization callers. Retrieval arguments, focus and pin
handling, generation options, context ordering, model selection, prompt metadata,
diagnostic delivery and propagated errors retain their existing behaviour.
The supplied evidence lists no dead code to delete.

## Review sweeps

| Sweep                    | Concrete evidence and observed result                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Mechanical checks     | Changed-file Oxlint, oxfmt and UI-pattern checks pass. The prescribed affected-workspace type-check reports zero errors. Fallow reports zero introduced findings.                                                                                                                                                                                                                                          |
| 1. Revert check          | Each of the seven extracted modules has direct behavioural tests, alongside the original facade and diagnostic tests. Tests assert exact retrieval and generation arguments, combined context, streaming callbacks, returned IDs, image framing and failure propagation. Disconnecting a module fails its direct tests or facade tests; reverting the complete refactor intentionally preserves behaviour. |
| 2. Sibling sweep         | Checked chat and both structured/fallback creation paths; linked and unlinked message visualization; manual, reviewed and composed prompts; default/Gemini, custom and Cloudflare providers. Tests cover Guest and Demo context suppression, Guest entity visibility, explicit pins, query expansion and conversation rekeying.                                                                            |
| 3. Output guards         | No validation or model-output contract changed. Metadata tests cover absent, null, primitive, empty and malformed usage values, unsupported transports and zero token counts. Image tests preserve the formatted missing-key prompt and prevent provider invocation without a required key.                                                                                                                |
| 4. Heuristics            | Compared the art-direction, draw-command and category regexes with staging; their semantics are unchanged. Counterexamples include unheaded prose, section dividers, a bare draw command, unknown categories, multiline content and overlong subjects. Parent cycles, missing links and arbitrary connected characters do not supply an inherited look.                                                    |
| 5. Async and persistence | Retrieval and Adventure Play resolution still start concurrently. Retrieval, expansion, adventure getter, distillation, text generation and image-provider failures propagate. Diagnostic callbacks cannot mask generation results or errors. No new writes, timers, requests or cancellation contract were introduced; existing chat and visualization executor tests cover their downstream actions.     |
| 6. Budgets               | Art-direction traversal retains its four-ancestor limit and cycle guard, with boundary tests at the fourth and fifth ancestors. Message subjects remain capped at 180 characters and their retrieval queries at 100 characters. Shared context composition and category collection add no scans beyond staging; history, lore and candidate processing retain their existing algorithms.                   |
| 7. Claims                | The net diff is an internal decomposition with focused tests. Public exports and callers retain their contracts. There is no new user workflow, storage format, discovery page, help requirement or changelog highlight. The worker imports the unchanged drafting engine and types directly; its RPC methods and bundle dependencies are unchanged.                                                       |
| 8. Re-review             | Rechecked all extracted modules, both generation fallbacks, every image-provider branch and the facade after validation. No implementation correction was required. This recovery commit records the review; stamp the final HEAD after committing it.                                                                                                                                                     |

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passes changed-file
  Oxlint, oxfmt and UI-pattern checks.
- `bun scripts/test-changed.mjs --base origin/staging`: 126 tests pass across
  eight affected test files.
- Focused `bun test --coverage` run: 189 tests pass across 14 files, comprising
  the eight affected test files, `oracle-generator-diagnostics.test.ts`,
  `oracle-executor.test.ts` and the chat, plot, revise and visualization executor
  tests. All seven extracted modules have 100% function and line coverage.
- `bun scripts/typecheck-changed.mjs --base origin/staging`: passes with zero
  errors and 23 warnings in 14 files, using the repository's affected-workspace
  configuration.
- `bunx fallow doctor --format json --quiet`: passes with no warnings or failures.
- `bunx fallow audit --base origin/staging --format json --quiet`: passes with
  zero introduced dead-code, complexity, duplication, styling or diff-risk
  findings.
- `bun test scripts/codex-review-stamp.test.ts`: passes matching, stale and
  missing-stamp assertions.
- `git diff --check origin/staging...HEAD`: passes.

Repository-wide suites, live model calls and a production build were not run.

## Publish recovery

`bun scripts/codex-review-stamp.mjs --check` reproduced the missing or stale stamp
failure for `4410e6103`. The stamp helper records a reviewed commit SHA in Git's
common directory, outside tracked repository files.

Commit this review record first, then run `bun scripts/codex-review-stamp.mjs`
and `bun scripts/codex-review-stamp.mjs --check` against the resulting HEAD.
Verify the configured `.husky/_/pre-push` hook locally with a ref-update line on
stdin and staging as the comparison base. This runs the actual changed-file lint
and stamp checks without contacting the remote or pushing. A subsequent commit
requires a fresh review stamp. No hook bypass, push, pull request or merge is part
of this recovery.
