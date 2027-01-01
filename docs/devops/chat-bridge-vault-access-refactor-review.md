# Chat bridge vault access decomposition review

Reviewed on 1 January 2027 against `origin/staging`, covering implementation
commits `0912d5c5e` and `d27291183`. The general code review and Codex review
sweeps 0–8 have no open findings. This publication recovery records the review
and regenerates the local review stamp after committing this record.

## Scope and compatibility

`apps/web/src/lib/services/chat-bridge-vault-access.ts` is now a 21-line
compatibility entry point preserving all 14 public exports. Focused sibling
modules own contracts, budgets, entity mapping, storage access, reads, listing,
persistence, mutations and creation. The largest extracted production module is
417 lines. No dead code was listed in the supplied evidence.

Compared the extracted parsing, cache fallback, bounded walking, mirror queue,
creation and mutation functions with the base implementation. Shared helpers
retain optional-field omission, move validation order, lock/access checks,
revision verification and operation-specific failure results. The extraction
adds no schema, storage, consent, UI or network behaviour.

## Review sweeps

0. **Mechanical checks:** changed-file lint passes for all 19 implementation
   files. The 98 impacted tests pass, both affected workspaces type-check without
   errors, and Fallow reports no introduced issues. Details appear below.
1. **Revert check:** `chat-bridge-vault-modules.test.ts` directly imports the
   extracted modules and covers UTF-8 limits, malformed metadata, directory caps,
   bodyless listing, failed file writes, alias overflow, cancellation, stale
   revisions and duplicate creations. `vault-projections.test.ts` covers optional
   metadata presence and move destination constraints. The original facade tests
   still exercise the unchanged public import path. Reverting a pure move alone
   preserves behaviour; disconnecting an extracted implementation fails its
   imports or behavioural assertions.
2. **Sibling sweep:** `git grep` confirms the inactive source and original tests
   retain facade imports. Reviewed note, labels, aliases and move commits through
   the shared mutation helper, both creation branches, and all three consumers
   of optional metadata. Type-only facade references introduce no runtime cycle.
3. **Input guards:** malformed connection objects and non-string titles/types
   retain the original filtering and fallback behaviour. Wrong-vault edits,
   missing parents, self-parenting, cycles and stale revisions retain their
   existing refusal results. No new model-output parser or validator is added.
4. **Heuristics:** no prose heuristic is introduced. Markdown extension checks,
   path parsing, identifier normalisation and parent derivation are preserved.
5. **Async and persistence:** the original integration test serializes a real
   `EntityPersistenceService` write with an inactive write. Deletion while
   waiting for the lock aborts. Direct tests confirm cancellation after access
   validation, no cache update/notification after a file-write failure, and
   successful scoped OPFS/cache writes. Mirror-pending integration coverage
   still passes. No await or persistence ordering change was found.
6. **Budgets:** existing tests reject cumulative OPFS byte and connection
   overflows before over-budget data is loaded/projected. Bounded reads retain
   the no-scan fallback, and direct tests reject directory/entity cap overflow.
   The extraction adds no loop or allocation proportional to vault size.
7. **Claims:** line counts and exports match the branch. This is a behaviour-
   preserving refactor with no user-facing help, discovery or changelog change.
8. **Re-review:** rechecked shared-helper fallback and failure results against
   the base, including no-op metadata writes and move-specific missing/stale
   outcomes. This recovery changes only this review record; the final HEAD must
   be stamped after the commit, then checked through the actual pre-push hook.

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passed (Oxlint,
  repository-standard oxfmt and UI pattern checks).
- `bun scripts/test-changed.mjs --base origin/staging`: passed; 47 web tests
  and 51 engine tests across six files.
- Web: `bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo
  --threshold error`: 0 errors, 47 warnings in 34 files.
- Engine: `bunx tsgo --noEmit -p packages/chat-bridge-engine/tsconfig.json`:
  passed.
- `bunx fallow audit --base origin/staging`: passed, no introduced issues;
  12 inherited findings excluded by the gate. Existing dynamic-loading glob
  configuration warnings remain.
- `bun test scripts/codex-review-stamp.test.ts`: passed; missing, matching and
  stale stamps covered by three assertions.
- `git diff --check origin/staging...HEAD`: passed.
- Optional Prettier check disagrees with the repository's required oxfmt on
  existing union declarations in `chat-bridge-write.ts` and `move-edits.ts`.
  Retained the oxfmt formatting required by the hook; no formatting bypass or
  unrelated source change was made.

The review stamp lives in Git metadata and cannot be committed. After committing
this record, run `bun scripts/codex-review-stamp.mjs` and verify it with
`bun scripts/codex-review-stamp.mjs --check`. Any subsequent commit needs a fresh
stamp. No push or hook bypass is required.
