# Hidden-state decomposition review

Reviewed implementation commit `2665f8f08` against `origin/staging`
(`b3bbbee0c`) on 13 December 2026. General code review and the local
codex-review sweeps found no introduced defects.

The original path is a 26-line compatibility facade over eight sibling modules.
The largest extracted module is 230 lines. Runtime exports and the two public
type contracts remain unchanged. No dead code was listed in the task evidence.

## Sweeps 0–8

0. Mechanical checks: changed-file lint and formatting pass. Fallow reports no
   introduced dead-code, complexity or duplication findings.
1. Revert check: `hidden-state-modules.test.ts` directly exercises every extracted
   module, including facade export identity, negative matches, unknown reveal IDs,
   absent sources and cache invalidation. Moving unchanged code back would not
   change behaviour; removing an extracted implementation breaks its direct
   contract test. Existing regression tests continue to exercise the facade.
2. Sibling sweep: compared all extracted functions with the original source.
   Checked scenario truth, investigation, pressure and bound GM events; historical
   entity/date/fact/title sources; stored and proposed secrets, threads and causal
   commitments. Source order, IDs, reveal state and duplicate-ID precedence are
   preserved. Completed turns, roll requests, OOC answers and evaluations retain
   their existing imports and secrecy gates.
3. Input guards: no validation contract changed. The improvisation tests reject
   invented reveals, guard partial hidden patches, and check both old and updated
   secret text. Package-progress tests distinguish allowed provenance and explicit
   reveals from hidden IDs and raw IDs in prose.
4. Heuristics: no regex changed. Guard tests distinguish `42` from `1420`, `x`
   from `extra`, and `hidden truth` from `hidden truthful`. Package-progress
   regressions retain uncommon alphabetic ID and plain-word boundary coverage.
5. Async and persistence: extracted modules introduce no awaits, network calls or
   storage writes. Visibility constraints still return a copied proposal rather
   than mutating the input. Long-run regressions cover reload and replay safety.
6. Budgets: cache ownership and matching loops are unchanged. Package-progress
   tests cover large ID sets and reuse of filtered package text and stored progress
   guards, including invalidation after reveals. The extraction adds no per-item
   matcher construction or new scans.
7. Claims: no user-facing capability, schema, privacy, discovery or storage change.
   No changelog or Help update is required for this internal refactor.
8. Re-review: this follow-up adds only the review record. The rejected push needs
   a stamp in local Git metadata, written after the final commit to match HEAD.

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passes.
- `bun scripts/test-changed.mjs --base origin/staging`: 10 tests pass.
- Focused engine regressions: 189 tests pass across 16 files, including
  `evaluations.test.ts`, `living-settlement-long-run.test.ts`, package progress,
  hidden improvisation, historical anchors, scenario projection, rolls and OOC.
- Web adventure evaluation and multi-scenario gates plus GM secrecy outputs and
  playthrough tests: 52 pass, one existing TODO across four files.
- Web `bunx svelte-check --tsconfig ./tsconfig.json --threshold error`: fails
  with 44 errors and 52 warnings in 52 files. Errors are in unchanged web tests,
  including missing import-result fixture fields, incomplete vault mocks and
  inferred empty-array types in staged-conversion tests. No error is reported in
  the extracted modules. The workspace type-check gate remains failing; this
  review does not claim readiness to open a PR.
- `bunx fallow audit --base origin/staging`: no issues in changed files; two
  existing dynamically-loaded glob configuration warnings.

After committing this record, generate and verify the local review stamp with
`bun scripts/codex-review-stamp.mjs` and
`bun scripts/codex-review-stamp.mjs --check`. No push or hook bypass is required.
