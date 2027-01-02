# Chat bridge store decomposition review

Reviewed on 2 January 2027 against `origin/staging`, covering implementation
commits `5c598edfd` and `ce9f4258c`. The general code review and Codex review
sweeps 0–8 have no open findings. This publication recovery records the review;
it changes no runtime behaviour.

## Scope and compatibility

`apps/web/src/lib/stores/chat-bridge.svelte.ts` is now a 417-line composition
facade. Its five original exports remain available at the original path.
Sibling modules own dependency contracts, browser defaults, note access,
authorisation, consent history, background sharing, write callbacks, transfers,
image preparation and connection messages. Shared note summary helpers serve
both foreground and inactive sources. No dead code was listed in the supplied
evidence.

## Review sweeps

| Sweep                    | Evidence and result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Mechanical checks     | Changed-file lint and formatting passed for all 15 changed files. The 22 new tests passed. Web type-check passed with zero errors. Fallow passed with zero introduced gate findings.                                                                                                                                                                                                                                                                                                                                                                        |
| 1. Revert check          | `chat-bridge-modules.test.ts` directly exercises extracted defaults, messages, access, consent, commits, background sharing, transfers, note source and image preparation. `chat-bridge-note-summary.test.ts` covers optional field presence, unloaded bodies and description flags. Existing facade tests retain their original imports. Pure moves preserve behaviour when reverted; removing a new module or disconnecting its implementation breaks imports or the behavioural assertions. Dependency types are checked through the affected workspace. |
| 2. Siblings              | Used `git grep` to check original path references, including tests and scripts. Source-reading contract tests read fixture files rather than removed implementation locations. Compared every extracted production module with the base: note, label, alias, move, image and map commits retain their guards, callback arguments and notifications.                                                                                                                                                                                                         |
| 3. Input guards          | No new parser, schema or configuration key. Existing tests cover missing shares, corrupt grants, guest and AI-disabled access, missing entities, invalid uploads, and byte limits. `optionalEntryFields` matches the replaced inline optional metadata projection.                                                                                                                                                                                                                                                                                          |
| 4. Heuristics            | No prose heuristics introduced. Compared `noteSummaryBodyFields` with both original sources: foreground passes only summary/content/lore and its loaded flag; inactive snapshots retain the saved description flag. Shared reference fields preserve omitted values and string-only parents.                                                                                                                                                                                                                                                                |
| 5. Async and persistence | Compared all moved awaits and callbacks against the base. Tests cover share termination while notification permission is pending, stale background loads, newer-tab ownership, failed background startup, client attribution during a save, permission changes during writes, cancellation and vault-switch transfer purging. Existing pause contracts exercise vault event wiring; four-way parity contracts exercise foreground, inactive and background projections. No persistence schema or ownership contract changes.                                |
| 6. Worst-case budgets    | Existing tests assert `maxExamined` stops before reading past-limit entries, `maxBytes` rejects cached and loaded bodies, oversized uploads fail before `arrayBuffer`, converted images retain the 5 MiB cap, and graph pagination retains its read budget. Verification remains serialised across both upload paths and recovers after rejection. Consent history remains capped at ten unique shares. No new collection scans or timers.                                                                                                                  |
| 7. Claims                | Facade size and exports checked against source. No UI, discovery, Help, changelog, telemetry or worker entry-point changes. No new product capabilities claimed.                                                                                                                                                                                                                                                                                                                                                                                            |
| 8. Re-review             | Rechecked extracted helper fallbacks, manager host callbacks, reset paths, optional writers and async guards against the original implementation. This recovery adds only these review notes. Stamp the final HEAD after committing this record.                                                                                                                                                                                                                                                                                                            |

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passed, including Oxlint,
  ESLint, oxfmt and UI pattern checks.
- `bun scripts/test-changed.mjs --base origin/staging`: 22 tests passed in two
  files.
- In `apps/web`, `bunx vitest run src/lib/stores/chat-bridge.test.ts
  src/lib/stores/chat-bridge-*.contract.test.ts
  src/lib/services/chat-bridge-inactive-source.test.ts`: 173 tests passed in
  14 files.
- In `apps/web`, `bunx svelte-check --tsconfig ./tsconfig.svelte-check.json
  --tsgo --threshold error`: zero errors, 47 warnings in 34 files.
- `bunx fallow audit --base origin/staging`: passed; reported inherited
  complexity and duplication findings and existing dynamic-loading glob
  warnings, with zero introduced gate findings.
- `bun test scripts/codex-review-stamp.test.ts`: one test and three assertions
  passed, covering missing, matching and stale review stamps.
- `git diff --check origin/staging...HEAD`: passed.

The review stamp belongs in local Git metadata. After committing, run
`bun scripts/codex-review-stamp.mjs` and verify with
`bun scripts/codex-review-stamp.mjs --check`. Every later commit needs a fresh
stamp. The pre-push hook can be exercised locally without publishing. No hook
bypass or push is required.
