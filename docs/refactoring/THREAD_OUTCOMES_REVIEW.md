# Thread outcomes decomposition: local review

Reviewed on 3 December 2026 against `origin/staging`, covering the four
decomposition commits through `f2c0e86ff`. General code-review and codex-review
Sweeps 0–8 found no open findings. This record adds no application behaviour.

## Scope and compatibility

`packages/adventure-engine/src/thread-outcomes.ts` is now a 15-line compatibility
module. Its eight runtime exports and three public types retain their original
names and signatures. All ten extracted modules are at most 201 lines. Existing
callers in `completed-turn.ts`, `continuation-candidates.ts`, and `index.ts` retain
their imports. No dead code was listed for deletion.

Comparing TypeScript function bodies with comments removed found 32 unchanged
functions. The remaining changes reuse the existing `isSameOutcome` predicate
and replace four selection/collection loops with shared generators and named
emergent/scenario builders. Latest-turn selection retains collection order;
explicit handoff sorts by descending sequence and retains stable ties.

## Sweep evidence

0. **Mechanical checks.** `bun scripts/lint-changed.mjs --base origin/staging`
   passed Oxlint, oxfmt, and changed-line UI pattern checks. The affected-workspace
   type-check passed with zero errors and 24 warnings in untouched web files.
   Fallow doctor passed; the audit reported zero introduced findings.
1. **Tests at each extraction seam.** The focused tests below exercise each new
   module directly. Existing `thread-outcomes.test.ts` also exercises the public
   barrel through committed turns, rehydration, prompt generation, and completion
   acknowledgement. The selection tests distinguish latest-turn ordering from
   sequence ordering, so changing the generator ordering fails assertions.
2. **Sibling sweep.** Checked both emergent and scenario builders in latest-turn
   and explicit-handoff modes: absent outcomes, wrong status, missing goals,
   unheard scenarios, exact mirrors, distinct evidence, and acknowledged events.
   Tests assert rejection and selection of the next eligible candidate.
3. **Model-output guards.** Evidence tests reject unknown/private fact references,
   retain valid commitments, deduplicate IDs, cap references at 16, and reject
   ungrounded achieved/failed outcomes. Application tests cover invalid scenario
   event records, closed targets, and the 100-event limit. Boundary schemas and
   the completed-turn hidden-leakage gate are unchanged.
4. **Heuristics.** Legacy inspection still requires linked facts and recent open
   threads, with closed linked scenarios taking precedence. Duplicate-thread
   tests cover Unicode titles, distinct shared IDs, incompatible or punctuation
   goals, and independent cases at the same person/place. No regex changed.
5. **Persistence and retries.** Acknowledgement tests cover stale revisions,
   archived sessions, pending rolls, invalid IDs, repeated IDs, the 32-ID cap,
   and budget rejection without mutating the input. Traced acknowledgement through
   `AdventureScenarios.mutate` to the revision-checked repository save, then
   `AdventureLifecycle.end`/`archiveSession` and `resumeArchived`; the existing
   acknowledgement IDs survive because these paths preserve the session fields.
   Mirrored completion tests prevent the paired scenario from producing a second
   panel. No async or persistence implementation changed.
6. **Budgets.** Session schemas bound emergent threads to 16 and scenarios to 8;
   mirror matching therefore examines at most 128 pairs. Output/evidence limits
   and durable-state validation are unchanged. Tests exercise evidence overflow,
   full event/acknowledgement collections, and state-budget failure. Generators
   stop after the first eligible latest-turn completion and collect at most 24
   candidates for an explicit handoff.
7. **Claims and privacy.** No public discovery content, user-facing workflow,
   schema, dependency, telemetry, or network boundary changed. Summary tests
   reject hidden headings/epilogues and filter hidden consequences; the existing
   secrecy output/playthrough suites pass. This record describes only inspected
   paths and executed checks.
8. **Re-review.** Rechecked all extracted siblings and the three modified function
   bodies against staging. No application fix was required. The missing/stale
   review stamp was reproduced using `bun scripts/codex-review-stamp.mjs --check`.
   After committing this record, stamp the resulting HEAD with
   `bun scripts/codex-review-stamp.mjs` and verify with `--check`. The stamp lives
   in Git metadata; any subsequent commit requires a fresh stamp.

## Focused test coverage

| Module                                    | Test file                                      | Observed cases                                                                            |
| ----------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `duplicate-emergent-threads.ts`           | `duplicate-emergent-threads.test.ts`           | Merge identity/title/evidence bounds; incompatible, closed, and unrelated cases           |
| `thread-outcome-lists.ts`                 | `thread-outcome-lists.test.ts`                 | Ordered unique append; empty, zero-limit, and already-full inputs                         |
| `thread-outcome-evidence.ts`              | `thread-outcome-evidence.test.ts`              | Visible evidence/fallback; private, missing, duplicate, and over-limit references         |
| `thread-outcome-application.ts`           | `thread-outcome-application.test.ts`           | All result mappings; replay/conflict, unheard/cold scenarios, event validation            |
| `thread-outcome-reconciliation.ts`        | `thread-outcome-reconciliation.test.ts`        | Paired targets; legacy IDs, missing targets/evidence, absent proposals                    |
| `legacy-thread-outcomes.ts`               | `legacy-thread-outcomes.test.ts`               | Read-only inspection; recency, candidate cap, remapping, rejected approvals               |
| `adventure-completion-identity.ts`        | `adventure-completion-identity.test.ts`        | Seeded hashes/Unicode; readable 160-character boundary and long-ID distinctions           |
| `adventure-completion-summary.ts`         | `adventure-completion-summary.test.ts`         | Ordered visible impacts; hidden, unsupported, and acknowledged outcomes                   |
| `adventure-completion-selection.ts`       | `adventure-completion-selection.test.ts`       | Latest-turn/handoff ordering; mirrors, distinct outcomes, empty/archived/pending sessions |
| `adventure-completion-acknowledgement.ts` | `adventure-completion-acknowledgement.test.ts` | Immutable acknowledgement; idempotency, invalid transitions, and budget failure           |

`bun scripts/test-changed.mjs --base origin/staging` passed 71 tests across 11
files. A focused coverage run of the ten new test files plus the existing
`thread-outcomes.test.ts` measured 100% function coverage in all extracted modules;
line coverage was 100% except `duplicate-emergent-threads.ts` at 99.43%.

An additional `bun test` invocation passed 47 tests across `thread-outcomes`,
`continuation-candidates`, `emergent-threads`, `evaluations`, and
`living-settlement-long-run`. From `apps/web`, a focused `bunx vitest run` of
`adventure-evaluation-runner`, `adventure-multi-scenario-gates`,
`gm-secrecy-outputs`, and `gm-secrecy-playthrough` passed 48 tests with one existing
TODO. No repository-wide validation was run.
