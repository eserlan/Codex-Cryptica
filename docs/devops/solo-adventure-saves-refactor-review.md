# Solo adventure saves decomposition review

Reviewed implementation commit `7130a125d` against its staging base `90e13eb96`
on 23 December 2026. General code review and local codex-review sweeps 0–8
found no introduced defects.

The original path is a 24-line compatibility module. Eight sibling modules own
the model, index codec, persistence, browser adapters, library queries, save
lifecycle, backups and last-played display. The largest is the 368-line library.
Existing public exports and constructor injection remain available.

The supplied dead-code findings are stale: `solo-session-launch-intake.svelte.ts`
calls both launch-token getters and `solo-session-package-start.svelte.ts` calls
`recordLaunchedToken`. Deleting them would break launch continuity; the extracted
store retains all three, covered by `solo-save-store.test.ts`.

## Sweeps 0–8

0. Mechanical checks: changed-file lint and formatting pass. The Fallow audit
   passes with zero introduced dead-code, complexity or duplication findings.
   Its three suppression warnings preserve unused public type re-exports; two
   configuration warnings concern existing dynamically-loaded globs.
1. Revert check: each extracted module has a focused test file. Removing its
   implementation fails those tests. Moving unchanged implementation back cannot
   fail a behavioural test; the original facade tests establish compatibility.
   Tests cover unsafe IDs, malformed indexes, missing storage roots, failed
   writes, durable recovery, guest rejection, package-query cancellation, delayed
   URL revocation and invalid timestamps alongside successful operations.
2. Sibling sweep: compared the extracted functions with their original bodies
   and checked repository references to the original path and launch-token
   methods. Shared library-item mapping, permission classification, empty
   listings and vault ordering preserve each caller's previous results. No
   source-reading test references the original implementation body.
3. Input guards: index version, safe identifiers, pending-vault validation,
   launch-token filtering and the ten-token retention cap retain their previous
   semantics. The codec tests cover invalid JSON, null, arrays, unknown versions,
   duplicate vaults, unsafe IDs, missing membership and overflow tokens. No new
   schema, storage key or model-output parser was introduced.
4. Heuristics: safe-ID and backup-filename patterns are unchanged. Tests cover
   traversal, oversized identifiers and filename punctuation. No prose heuristic
   was added.
5. Async and persistence: durable writes still close or abort through the browser
   adapter. Local writes retain read-back verification; either successful sink
   satisfies provisioning. Failed provisioning-index persistence retains the
   pending vault for retry. Existing facade tests exercise silent drops, thrown
   writes, retries and cold durable recovery. Guest checks and registered-vault
   checks remain before their original sinks; no remote data flow was added.
6. Budgets: pagination still caps each vault request at 20 entries and each page
   at 25 vault probes by default. Existing tests traverse 55 populated vaults,
   80 sparse vaults and multiple pages within one vault, asserting call counts,
   cursors and unique results. Package matching retains its cancellation check
   between vaults and cached repository listing. No new asymptotic work was added.
7. Claims: this is internal decomposition with no product, discovery, Help,
   consent, storage-layout or secrecy-contract change. No markup or worker was
   changed; visual contrast and worker-build checks do not apply.
8. Re-review: the follow-up changes only this review record. The missing review
   stamp belongs in local Git metadata and must be generated after the final
   commit, then checked with `bun scripts/codex-review-stamp.mjs --check`.
   Hooks remain enabled and no push is performed.

## Validation

- `bun run lint:changed`: passes for all 17 changed source and test files.
- `bun scripts/test-changed.mjs --base origin/staging`: 34 tests pass across nine
  files, including the original facade suite and all eight extracted modules.
- Six additional launch, reader, journal, completion and full-GM-switch suites:
  27 tests pass through the unchanged public import path.
- Configured web type check, `bunx svelte-check --tsconfig
  ./tsconfig.svelte-check.json --tsgo --threshold error`: zero errors and 48
  warnings in 35 files. This is the production configuration selected by
  `scripts/typecheck-changed.mjs`.
- `bunx fallow audit --base origin/staging`: passes with the warnings noted above.
- The broader example, `bunx svelte-check --tsconfig ./tsconfig.json --threshold
  error`, fails with 248 errors and 48 warnings in 92 files, including test
  fixtures excluded by the configured production check. It is not reported as
  passing; unrelated test and script diagnostics were not changed in this review.
