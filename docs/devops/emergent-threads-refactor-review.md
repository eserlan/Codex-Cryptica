# Emergent threads refactor review

Reviewed on 5 December 2026 against `origin/staging`. Implementation commits:
`e97bedee7`, `13da483df`, and `69ac60067`.

The general code-review pass and the Codex-Cryptica specialist review have no
open findings. The publication failure was a missing local review stamp; the
stamp must be recorded for the final commit after this review record is committed.
`scripts/codex-review-stamp.mjs` stores it in Git's common directory, outside
versioned files. No hook or validation requirement was changed.

## Scope and compatibility

`packages/adventure-engine/src/emergent-threads.ts` is a 12-line compatibility
entry point retaining all nine original exports. Eleven sibling modules own
collections, matching, titles, controls, OOC synchronisation, player projection,
selection, evidence collection, history recovery, record updates and turn
coordination. The largest extracted module is 184 lines.

The staging implementation was compared with every extracted function. Matching
weights and tie order, continuation precedence, title precedence, ID allocation,
historical turn order, provenance, collection caps and player projection fields
retain their existing behaviour. Repeated fact collection, established OOC
matching and thread construction use shared helpers.

## Review sweeps

| Sweep                    | Concrete evidence and result                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0: Mechanical checks     | Changed-file Oxlint, oxfmt and UI-pattern checks pass. Affected-workspace type-checking reports zero errors. Fallow reports zero introduced findings.                                                                                                                                                                                                                                  |
| 1: Revert check          | Every extracted module is directly imported by its matching `emergent-thread-*.test.ts` suite. Assertions cover ordering, caps, immutability and meaningful negative paths. `emergent-threads-api.test.ts` checks the exact nine exports and their identity through the package entry point.                                                                                           |
| 2: Sibling sweep         | Checked both turn creation paths, objective/contact/report continuation, action/reload selection and OOC linking. Tests reject ambiguous bridges, unrelated clues, missing IDs, closed cases, unrelated chatter and stale reload selection. Existing completed-turn, OOC, session-tool, Director and duplicate-thread caller tests pass.                                               |
| 3: Output guards         | No schema or parser contract changed. Empty or legacy sessions preserve their existing results. Unknown scenario/thread IDs leave sessions unchanged; missing commitments add no GM development. At capacity a matching thread updates, while an unrelated seventeenth case is refused without allocating an ID.                                                                       |
| 4: Heuristics            | Regex literals were compared with staging and retain their existing semantics. Tests exercise imperative/narration/ellipsis titles, a meaningful title, casual price chatter versus clue-backed investigation, literal person-name punctuation versus near misses, and exploration pivots.                                                                                             |
| 5: Async and persistence | Extracted operations remain synchronous and immutable, with no new awaits, timers, network calls or persistence adapters. History tests preserve historical places and turn identities; existing reload tests preserve the ongoing case. Player projection removes GM developments, commitment IDs and private outcome evidence, including the no-outcome path.                        |
| 6: Budgets               | Existing limits remain: 16 threads, 16 topic tokens, 24 person/place/commitment IDs, 32 facts, 8 questions, 12 consequences and 8 GM developments. History recovery considers the previous 12 turns; recurrence considers the previous 8. Overflow and out-of-window tests pass; Director prompt-budget tests pass. No additional full-session scan or unbounded retry was introduced. |
| 7: Claims                | Source inspection verifies the module sizes, export inventory and unchanged behaviour described here. This is an internal decomposition with no new user workflow, storage contract, public discovery page or changelog entry.                                                                                                                                                         |
| 8: Re-review             | Rechecked every extracted module and its immediate callers after validation. No implementation correction was required. This follow-up adds review evidence only; the final HEAD must be stamped after committing it.                                                                                                                                                                  |

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passes for the changed files.
- `bun scripts/test-changed.mjs --base origin/staging`: 67 tests pass in 13 files.
- Focused coverage run of those same 13 files: all 11 extracted modules have
  100% function coverage; line coverage is 100% except titles at 98.35%.
- `bun scripts/typecheck-changed.mjs --base origin/staging`: affected web
  workspace passes with zero errors and 24 warnings in 15 files.
- `bunx fallow doctor --format json --quiet`: passes, with no warnings or failures.
- `bunx fallow audit --base origin/staging --format json --quiet --explain`:
  passes with zero introduced dead-code, complexity, duplication or styling findings.
- Focused existing caller and evaluation tests: 91 tests pass across
  `duplicate-emergent-threads`, `completed-turn`, `ooc`, `session-tools`,
  `gm-director-brief`, `gm-director-brief-budget`, `evaluations` and
  `living-settlement-long-run` test files.
- Web adventure evaluation and secrecy gates: 48 tests pass, with one todo,
  across `adventure-evaluation-runner`, `adventure-multi-scenario-gates`,
  `gm-secrecy-outputs` and `gm-secrecy-playthrough` test files. Vite emits a
  configuration-loader warning about an existing extensionless import.

Repository-wide suites and a production build were not run. No push, pull
request, merge or hook bypass is part of this repair.
