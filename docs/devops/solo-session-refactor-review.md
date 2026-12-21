# Solo adventure session decomposition review

Reviewed implementation commit `8df49e4fd` against `origin/staging`
(`b5946fa54`) on 21 December 2026. General code review and local codex-review
sweeps 0–8 found no introduced defects.

The original import path is a 103-line compatibility facade. The largest sibling
module is the 385-line reactive runtime. All 82 original public members remain
available. Prototype composition preserves constructor identity, method receivers
and non-enumerable method descriptors. No dead code was listed in the task evidence.

## Sweeps 0–8

0. Mechanical checks: changed-file lint and formatting pass. Fallow reports no
   introduced dead code, complexity or duplication findings.
1. Revert check: `solo-session-modules.test.ts` exercises each extracted behaviour
   module through the composed controller, plus adapter helpers, recovery handler
   binding and constructor/prototype compatibility. It covers successful writes,
   rejected writes, resolved write failures, cancelled starts and stale package
   checks. Moving unchanged code back cannot cause a behavioural test to fail;
   removing an extracted implementation breaks the corresponding contract.
2. Sibling sweep: compared original method bodies with extracted functions using
   the TypeScript parser, then reviewed changed bodies and their named helpers.
   Checked all original importers with `git grep`, including source-reading tests.
   The facade retains the original constructor, recovery handler and type exports.
   Recovery, custom/surprise starts and package-opening retries retain their guards.
3. Model-output guards: parsing and schema boundaries are unchanged. Existing
   launch contracts cover invalid URLs, unavailable packages and missing pinned
   packages; no new model-output validator or persistence schema was introduced.
4. Heuristics: the missing-session regex and phase classification are unchanged.
   Focused helper tests distinguish missing sessions, unrelated failures and null.
5. Async and persistence: checked request/token guards and abort propagation across
   opening, reload, launch, turn submission, cancellation and destruction. Existing
   contracts exercise interrupted streams, concurrent revisions, guest activation,
   delayed package cleanup, cancellation during opening-save commit and rapid
   restart. Repository writes still report both thrown and resolved failures.
   Cancellation preserves committed sessions and removes uncommitted openings.
6. Budgets: the player view retains its `$derived` cache; library page size, cursor
   handling, scan limit and duplicate filtering remain unchanged. No new network
   request, user-data scan or rendered list was added. Shared package-opening
   finalisation replaces the duplicated initial/retry commit block.
7. Claims: no user-facing feature, discovery page, consent requirement, storage
   layout or privacy contract changed. Existing session contracts cover spoiler
   guards for Play, Ask GM, package reveals and cold reload. No Help or changelog
   change is needed for this internal decomposition. No worker or markup changed,
   so worker-build and visual contrast checks do not apply.
8. Re-review: this follow-up records review evidence only. The publish failure
   requires a local Git metadata stamp, generated after committing this record so
   it matches the final HEAD. Hooks remain enabled; no push is needed.

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passes, including Oxlint,
  ESLint, oxfmt and UI-pattern checks.
- `bun scripts/test-changed.mjs --base origin/staging`: 21 tests pass.
- Existing controller/UI contracts: 55 tests pass across nine files: session,
  start, continuity, full GM switch, session view, reader, launch, journal and
  completion. These exercise the original public import path.
- `bunx fallow audit --base origin/staging`: passes with no introduced findings;
  two existing dynamically-loaded glob configuration warnings.
- Web production type check, `bunx svelte-check --tsconfig
  ./tsconfig.svelte-check.json --tsgo --threshold error`: passes with zero errors
  and 48 warnings in 35 files. This uses the configuration selected by the
  repository's `typecheck-changed.mjs` and web `lint:types` scripts.
- The broader example command, `bunx svelte-check --tsconfig ./tsconfig.json
  --threshold error`, fails with 234 errors and 48 warnings in 90 files,
  including unchanged test fixtures and scripts. It includes tests excluded by
  the configured production check; it is not reported as passing.

After the final commit, generate and verify the stamp using
`bun scripts/codex-review-stamp.mjs` and
`bun scripts/codex-review-stamp.mjs --check`. The stamp is local Git metadata and
cannot be delivered as a tracked source-file change.
