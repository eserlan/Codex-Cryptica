# Play scenario map decomposition review

Reviewed implementation HEAD `bef0d9a71` against `origin/staging`
(`f3b69a734`) on 28 December 2026. General code review and local codex-review
sweeps 0–8 found no introduced defects. This follow-up records the review needed
to repair the missing local review stamp; it changes no implementation.

The compatibility module is 189 lines. Seven siblings separate types, extension
parsing, location lookup, progress resolution, route collection, edge metadata
and node projection; the largest is 284 lines. Travel wording is shared through
`@codex/runtime`, with the generator's existing exports preserved.

## Sweeps 0–8

0. Mechanical checks: changed-file lint and formatting pass. Fallow reports no
   introduced issues; its eight inherited duplication findings and existing
   topology-parser complexity warning do not fail the audit.
1. Revert check: six extracted behaviour modules have focused success and
   negative-path tests. Extension tests reject malformed objects and non-finite
   costs; location tests reject ambiguous names and hidden scene links; progress
   tests distinguish superseded events, legacy records and empty event logs;
   route tests cover unresolved endpoints, reciprocal merging and hidden
   connections; edge tests cover unmatched gates and disallowed costs; node
   tests cover frontier direction, visited entry selection and mixed lock states.
   Original projection tests exercise the public compatibility path. Mechanical
   moves alone cannot fail behavioural tests; removing an extracted operation
   breaks its corresponding contract. The types module retains declarations.
2. Sibling sweep: TypeScript printer comparison finds 55 original function
   declarations unchanged after removing export modifiers and comments. Reviewed
   the changed node builder and public entry point, the shared projection
   composer, and the extracted GM node construction against the original player
   and GM branches. Both modes retain ordering, optional-field omission and
   visibility policy. `git grep` confirms the package index and original tests
   still import the compatibility module. Shared runtime wording preserves the
   original implementations and generator re-exports.
3. Model-output guards: no new model call, validator or schema contract. Existing
   extension parsing guards and positive-finite checks are unchanged and have
   direct malformed-input assertions.
4. Heuristics: travel-condition regexes, clue matching and name normalisation are
   unchanged. Tests exercise unknown conditions, zero/negative travel costs,
   accented clue text, short unmatched gate names and ambiguous location names.
5. Async and persistence: projections remain synchronous; no timer, request,
   storage write or schema migration is introduced. Found-clue and shortcut
   metadata still use the player visibility and visited-location gates.
6. Budgets: the same maps, sets, route loops and per-node edge scans remain;
   there is no new asymptotic cost or output cap. A temporary differential harness
   compared 256 fixture combinations in both player and GM modes (512 deep-equal
   comparisons), varying hidden names/connections, hidden scene links, progress,
   route summaries, event/time clocks and missing connections. All matched the
   staging implementation. Temporary baseline source was removed afterwards.
7. Claims: this is an internal refactor with no new public discovery page,
   workflow, persistence contract or telemetry. No UI markup, contrast pair,
   runes or worker entry point changes. Help, changelog, visual checks and a
   worker build are not applicable.
8. Re-review: this follow-up only adds these review notes. Commit them before
   stamping, so the stamp identifies the final HEAD rather than its parent.
   No push or hook bypass is needed.

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passes Oxlint, oxfmt
  and UI-pattern checks for the 20 implementation/test files.
- `bun scripts/test-changed.mjs --base origin/staging`: all 47 tests pass in
  nine files (28 adventure-engine, 12 generator-engine, seven runtime).
- `bunx fallow audit --base origin/staging`: passes with no introduced issues;
  reports two existing dynamically-loaded glob configuration warnings.
- `git diff --check origin/staging...HEAD`: passes.
- `bunx tsc --noEmit -p packages/runtime/tsconfig.json`: passes.
- `bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold
  error` in `apps/web`: zero errors, 47 warnings in 34 files.
- `bun scripts/typecheck-changed.mjs --base origin/staging`: runtime's configured
  type check passes, then the dependent search-orchestrator check fails on
  unchanged vault-engine rune globals, nullable `nextEntities` and
  `FileSystemDirectoryHandle.queryPermission` declarations. Later workspaces are
  not checked by this short-circuiting command.
- The broader `apps/web` example check using `./tsconfig.json` reports 306
  errors and 47 warnings, including unchanged test fixtures. The standalone
  generator-engine tsconfig also reports errors in unchanged test fixtures,
  dice-engine crypto types and oracle-engine rune globals. These checks are
  not reported as passing; unrelated fixes are outside this refactor.

After committing these notes, run `bun scripts/codex-review-stamp.mjs` and
`bun scripts/codex-review-stamp.mjs --check`. The stamp belongs in local Git
metadata, not in tracked source, and must be recreated after any later commit.
