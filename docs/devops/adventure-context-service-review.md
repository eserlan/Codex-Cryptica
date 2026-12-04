# Adventure context service decomposition review

Reviewed on 4 December 2026 against `origin/staging`, including implementation
commits `4b49238f1`, `a63216659` and `acc1efb07`. The general code review and the
local Codex review sweeps 0–8 have no open findings.

## Scope and compatibility

`adventure-context-service.ts` is now a 228-line composition module. Record
contracts, source projection, temporal hydration, source search, required anchors,
relationships and scenario/world-entry retrieval live in focused sibling modules.
Search diagnostics live in the existing diagnostics module. The original import
path still exports the three public types, service class and singleton.

The reported unused `setResolver` method is live: `configureAdventureSurfaceRuntime`
in `adventure-surface-runtime.ts` calls it to configure the singleton's Vault
adapter. Removing it would break runtime setup. It remains covered by
`uses a replacement resolver when the adventure surface is configured` and the
surface runtime tests.

## Review sweeps

| Sweep                    | Concrete evidence and observed result                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Mechanical checks     | Changed-file Oxlint, oxfmt and UI-pattern checks pass. The web workspace type check reports 0 errors and 48 warnings across 35 files.                                                                                                                                                                                                                                                                                                                         |
| 1. Revert check          | Each moved responsibility has direct behavioural tests listed below, plus the original service tests. Compared the moved implementations with the base version: ordering, limits, optional adapter arguments, error propagation and excerpt object shapes are preserved. Reverting the entire refactor would intentionally preserve service behaviour; deleting or disconnecting an extracted module fails its direct tests or the facade integration checks. |
| 2. Siblings              | Traced required anchors, primary search, scenario backfill/anchors, relationship expansion and dated/undated world entry. Shared record budgeting, source-size metadata and last-value/first-position deduplication retain the original semantics.                                                                                                                                                                                                            |
| 3. Model-output guards   | No parser or model-output contract changes. Missing bodies, missing snapshot configuration, overfull required selections and all five period classifications have direct assertions.                                                                                                                                                                                                                                                                          |
| 4. Heuristics            | No prose regex or heuristic changes. Source projection preserves the original hidden-record marker and dated lore policy.                                                                                                                                                                                                                                                                                                                                     |
| 5. Async and persistence | Every extracted await still propagates adapter failures. Player-safe relationship traversal reuses hydrated bodies and refuses missing, hidden and future intermediaries. Grounding cancellation and Vault-switch checks remain in the existing callers; grounding and runtime integration tests pass. No writes or new network requests are introduced.                                                                                                      |
| 6. Worst-case budgets    | Search stops at 2,048 candidates. The existing 10,000-record Vault fixture passes with 28 body reads, 14 unique bodies and 14 excerpts, below its asserted read/selection and latency limits. Cyclic graph retrieval remains bounded.                                                                                                                                                                                                                         |
| 7. Claims                | No user-facing workflow, help, discovery or changelog changes. The responsibility split and preserved exports above match the branch diff.                                                                                                                                                                                                                                                                                                                    |
| 8. Re-review             | Rechecked all moved loops, awaits, fallbacks and source projections against the base. The grounding, continuity, evaluation, runtime and GM-secrecy integration tests pass. This handoff adds review evidence only; production code is unchanged.                                                                                                                                                                                                             |

## Focused coverage

All test files below are under `apps/web/src/lib/services/adventure/`.

| Module                            | Discriminating coverage in its matching test file                                                                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `adventure-context-records`       | Duplicate excerpts keep the last value and first position; canonical roots count once; overfull required selections leave zero capacity; diagnostics expose lengths only.                                    |
| `adventure-source-projection`     | Restored metadata overrides indexed values without mutation; hidden content stays in GM lore; dated sessions require configuration; all five applicability classes are tested for play and player questions. |
| `adventure-temporal-retrieval`    | Hydration stays within the initial selection; restored visibility is reclassified; newly linked candidates wait; missing configuration and read failures propagate.                                          |
| `adventure-source-search`         | Three-, four- and five-argument adapter calls are preserved; ranked-hit counts drive widening; exhausted and 2,048-result windows stop; search failures mark diagnostics and propagate.                      |
| `adventure-anchor-sources`        | Required character deduplication and long text survive; missing sources fail resolution and verification; oversized selections fail before reading; read failures propagate.                                 |
| `adventure-relationship-sources`  | Query matches precede supplemental neighbours; selected sources are excluded; player-safe hydration is reused; missing, hidden and future intermediaries prevent traversal.                                  |
| `adventure-scenario-sources`      | Search terms retain order; anchor IDs deduplicate before limiting; missing anchors do not backfill; spent budgets prevent reads; player questions exclude GM terms.                                          |
| `adventure-world-entry-sources`   | Current committed location drives dated retrieval; undated previews and missing bodies retain diagnostics; hidden restored prose stays in lore; missing adapters/budget skip lookup; read errors propagate.  |
| `adventure-retrieval-diagnostics` | Ranked candidates remain separate from hydrated bodies; filtered and unavailable outcomes differ; explicit empty rankings stay empty; source text is absent from diagnostics.                                |

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passed.
- `bun scripts/test-changed.mjs --base origin/staging`: 87 tests passed in 10 files.
- Web workspace `bunx svelte-check --tsconfig ./tsconfig.json --threshold error`:
  0 errors, 48 warnings in 35 files.
- Focused Vitest integration run covering grounding, continuity, evaluation,
  multi-scenario gates, surface runtime and both GM-secrecy suites: 77 tests passed,
  1 existing todo, in 7 files.
- `bun test packages/adventure-engine/tests/evaluations.test.ts
  packages/adventure-engine/tests/living-settlement-long-run.test.ts`: 19 tests passed.
- `bunx fallow audit --base origin/staging --format json --quiet`: passed with
  zero introduced findings. Its one inherited duplication group is the unchanged
  `filtered`/`unavailable` candidate lookup in the diagnostics class.
- `git diff --check origin/staging...HEAD`: passed.

## Publish recovery

The publish attempt for `849be5955` failed because its local Codex review stamp
was missing or stale. Repeated the general review and sweeps 0–8, changed-file
lint/format and tests, web type check, integration and engine gates, and Fallow
audit for this recovery. The results above still apply; there are no open
findings. The stamp helper's focused test also passes all three assertions for
matching, stale and missing stamps.

The review stamp is Git metadata rather than a tracked file. Commit the review
record first, then run `bun scripts/codex-review-stamp.mjs` and
`bun scripts/codex-review-stamp.mjs --check` against the final `HEAD`. Verify the
actual pre-push hook locally with a ref-update line on stdin, without performing
a push. A subsequent commit requires a new review stamp. No hook bypass is needed.
