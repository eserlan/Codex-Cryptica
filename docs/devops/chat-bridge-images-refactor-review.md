# Chat bridge images decomposition review

Reviewed on 29 December 2026 against `origin/staging`, including implementation
commit `5de42454c`. General code review and Codex review sweeps 0–8 have no open
findings. This record addresses the missing local review stamp reported during
publication; it introduces no runtime changes.

## Scope and compatibility

`apps/web/src/lib/stores/chat-bridge-images.ts` is a 49-line composition and
re-export module. All 13 original public exports retain their names and import
path. Fourteen focused sibling modules hold contracts, state comparison,
attachments, provenance, preparation, storage, outcomes, conditional transactions,
add, update preparation, update, detach, undo patches and undo execution. Each
production module is below 500 lines; the largest is 392 lines.

No dead code was listed in the supplied evidence. The duplicate editable-target
checks now share `resolveEditableTarget`; the two attachment comparators share
`sameAttachmentMetadata`. Compared these helpers and the decomposed provenance,
cover ordering, update preparation, replacement-media and undo-storage functions
with the original implementation.

## Review sweeps

| Sweep                    | Evidence and result                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Mechanical checks     | Changed-file lint and formatting pass; 42 impacted tests pass in two files. Fallow reports zero dead-code, complexity or duplication findings. Web workspace type-check results are recorded below.                                                                                                                                                                                                                                                                                          |
| 1. Revert check          | Direct module tests exercise state scalar comparison, provenance retention/reset, optional attachment fields, duplicate-path promotion, storage limits/failure, preparation cancellation, outcome mapping, conditional commits, each mutation handler and undo guards. Original facade tests still import the original path. Reverting a pure move preserves behaviour; removing an extracted module or disconnecting a handler fails its imports or behavioural assertions.                 |
| 2. Siblings              | Searched tracked repository references with `git grep`; the store consumer and existing tests still use the facade. Checked add/update/detach and all three undo paths, including metadata-only, byte replacement, legacy virtual images and duplicate image paths. No imports require migration.                                                                                                                                                                                            |
| 3. Model-output guards   | No parser or schema changes. Existing tests exercise stale revisions, missing attachments, nullable metadata and the 30/31 gallery boundary. Metadata construction preserves existing defaults and omission semantics.                                                                                                                                                                                                                                                                       |
| 4. Heuristics            | No prose heuristics introduced. Storage path splitting and record serialisation are unchanged extractions.                                                                                                                                                                                                                                                                                                                                                                                   |
| 5. Async and persistence | Traced conditional commits through the real `EntityPersistenceService.persistEntityConditionally` used by the original integration tests. Vault switches during handle lookup abort; switches after disk writes preserve files and return unknown; disk failures delete only newly written files. Concurrent entity changes and edits reject writes. Undo retains files and refuses superseded attachment or primary fields. The existing integration tests assert these sinks and outcomes. |
| 6. Worst-case budgets    | Existing gallery-cap and 5 MiB stored-image boundary tests pass. Comparison is over a fixed scalar-key list; extracted ordering and lookup loops retain the original bounded gallery work. No new requests, timers or unbounded collections are introduced.                                                                                                                                                                                                                                  |
| 7. Claims                | No user-facing workflow, help, discovery or changelog changes. The decomposition, line counts and preserved public exports above match the branch. No new storage, telemetry, worker or UI boundary is introduced.                                                                                                                                                                                                                                                                           |
| 8. Re-review             | Rechecked shared helpers, fallbacks, awaits and undo callbacks against the base implementation. This recovery adds only review evidence. Stamp the final commit after committing this record, then verify the stamp and actual pre-push hook locally without pushing.                                                                                                                                                                                                                        |

## Validation and publication recovery

- `bun run lint:changed`: passed (Oxlint, oxfmt and UI patterns).
- `bun run test:changed`: 42 tests passed in two files, including real conditional
  persistence integration and focused tests for each extracted behavioural module.
- `bunx fallow audit --base origin/staging`: passed with zero findings; emitted
  existing configuration warnings about one-level dynamic-loading globs.
- `bun scripts/typecheck-changed.mjs --base origin/staging`: passed; the web
  workspace check reported 0 errors and 23 warnings in 14 files. This is the
  current repository gate, using `tsconfig.svelte-check.json` and incremental tsgo.
- The older example command, `bunx svelte-check --tsconfig ./tsconfig.json
  --threshold error` in `apps/web`, failed with 661 errors and 47 warnings across
  114 files. That configuration includes tests; the current gate excludes them.
  This review does not claim that the older configuration passes.
- `bun test scripts/codex-review-stamp.test.ts`: passed (one test, three assertions
  covering missing, matching and stale stamps).
- `git diff --check origin/staging...HEAD`: passed.

The review stamp is local Git metadata, not a tracked source file. Run
`bun scripts/codex-review-stamp.mjs` after committing this record, followed by
`bun scripts/codex-review-stamp.mjs --check`. Any later commit requires a fresh
review stamp. Hook bypasses are unnecessary.
