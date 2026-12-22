# Solo player view decomposition review

Reviewed implementation HEAD `89a39b23e` against `origin/staging`
(`744d846a4`) on 22 December 2026. General code review and local codex-review
sweeps 0–8 found no introduced defects.

The original path remains a 123-line composer, preserving `deriveSoloPlayerView`
and all 15 public types. Eight sibling modules separate types, text filtering,
package guards, cached session projection, conversation, knowledge, artwork and
progress. The largest sibling is 252 lines. No dead code was listed in the task
evidence.

## Sweeps 0–8

0. Mechanical checks: changed-file lint and formatting pass; Fallow reports no
   introduced dead code, complexity or duplication findings.
1. Revert check: each behaviour module has focused success and negative-path
   tests. Conversation tests distinguish blank, safe and hidden narration, all
   OOC statuses and safe error messages. Knowledge, artwork and progress tests
   exercise visibility filtering. Text tests cover shared helpers. Package and
   session tests exercise missing collections, reuse, invalidation, append,
   replacement, truncation and missing required packages. A mechanical move back
   cannot fail a behavioural test; removing the extracted implementation breaks
   its corresponding contract. Types retain their original declarations.
2. Sibling sweep: compared declarations with the TypeScript parser: 60 of 69
   declarations are identical after ignoring formatting, comments and export
   modifiers. Reviewed the nine changed functions and their extracted helpers:
   nullish collection defaults, safe text list filtering, shared narration/answer
   redaction and artwork item construction preserve the original operations.
   `git grep` finds all original importers still using the compatibility path,
   including journal, completion, runtime, selectors and the session view.
3. Model-output guards: no parser, model call or persisted schema changed. Missing
   required source packages still return the fail-closed guard. Package tests
   cover absent and null legacy collections without mutating their input.
4. Heuristics: token matching and secret matching are unchanged. Text tests cover
   Unicode boundaries, literal regex punctuation, partial-token rejection and
   blank input. Existing view tests cover short secrets and scene read-aloud
   authorisation. Shared redaction distinguishes whitespace from hidden text.
5. Async and persistence: all extracted functions are synchronous projections;
   no await, timer, storage write, worker boundary or request was added. Session
   tests verify cache invalidation on hidden-state changes and replacement or
   truncation of turns. Existing GM-secrecy contracts exercise player outputs and
   playthroughs against the real engine boundary with a stubbed model.
6. Budgets: cache bounds, prefix reuse, compiled matchers and corpus construction
   are unchanged. Existing view tests pass for 500 turns with dense hidden state,
   200 long secrets across 501 turns, and 40 incremental updates without rereading
   historical turn suggestions or package GM notes; each asserts a 500 ms budget.
7. Claims: this is an internal decomposition with no new user workflow, discovery
   route, storage contract or outbound telemetry. Help and changelog changes are
   unnecessary. No markup, theme pair, runes or worker bundle changed, so visual
   contrast and worker-build checks do not apply.
8. Re-review: this follow-up records review evidence only. The publish failure is
   resolved by stamping the final HEAD in local Git metadata after this document
   is committed. No hook bypass or push is needed.

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passes, including changed
  file Oxlint, oxfmt and UI-pattern checks.
- `bun scripts/test-changed.mjs --base origin/staging`: 33 tests pass in eight
  files, covering all seven extracted behaviour modules and the original view.
- Focused journal, completion, GM-secrecy outputs and GM-secrecy playthrough
  contracts: 41 tests pass in four files; one existing todo.
- `bunx fallow audit --base origin/staging`: passes with zero introduced findings;
  two existing dynamically-loaded glob configuration warnings.
- Configured web production type check, `bunx svelte-check --tsconfig
  ./tsconfig.svelte-check.json --tsgo --threshold error`: zero errors and 48
  warnings in 35 files. This uses the configuration selected by the repository's
  `typecheck-changed.mjs` and web `lint:types` scripts.
- The broader example command, `bunx svelte-check --tsconfig ./tsconfig.json
  --threshold error`, reports 235 errors and 48 warnings in 90 files. Its machine
  diagnostics contain zero errors in branch-changed files; errors include
  unchanged test fixtures and scripts excluded from the production check. This
  broader command is not reported as passing.

The review stamp is local Git metadata, not a tracked source file. After the final
commit, create and verify it with `bun scripts/codex-review-stamp.mjs` and
`bun scripts/codex-review-stamp.mjs --check`.
