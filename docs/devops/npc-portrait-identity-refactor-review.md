# NPC portrait identity decomposition review

Reviewed `cfc7d75e5` and `64a46217d` against `origin/staging` on 16 December 2026. General code review and the local codex-review sweeps found no introduced
defects. The original validation path is a 70-line composition module retaining
both public exports.

## Sweeps 0–8

0. Mechanical checks: changed-file Oxlint, oxfmt and UI pattern checks pass.
   Fallow doctor passes; the audit reports no introduced dead code, complexity
   or duplication findings.
1. Revert check: the new module tests import each extracted responsibility
   directly. Removing an extraction breaks those imports. Assertions cover
   issue ordering, field labels, input non-mutation, valid input and rejection.
   Existing `npc-portrait-identity.test.ts` exercises the public facade, including
   explicit appearance constraints and preserved identity consistency.
2. Siblings: reviewed visual identity, prompt format, source requirements,
   composition, appearance and consistency against the original implementation.
   Shared appearance checks retain separate field labels and issue ordering for
   prompt prose and structured identity. The hair-colour search retains the
   first conflicting requested value; preserved presentation and hair checks
   retain their original order. Worker callers continue using the public facade.
3. Guards: normalization still copies the input, drops empty species traits,
   and uses the existing Zod schema. Tests reject arrays, empty identities,
   null enrichment and non-string prompts; prompt limits and error messages
   remain unchanged. No schema or persistence contract changes.
4. Heuristics: regex patterns retain their original expressions. Existing tests
   cover young ages versus inanimate old props, orc pointed versus elven ears,
   punctuation, cue dumps and framing. Module tests cover bearded weapons,
   ambiguous hair, mixed requested colours and explicit baldness exceptions.
5. Async and persistence: the extracted functions remain synchronous and have
   no storage, network, timer or asynchronous lifecycle changes.
6. Budgets: no new scans over user collections. Hair pattern scans retain their
   fixed pattern tables and early exits; prompt cue matching retains its
   existing algorithm. No rendering or model call changes.
7. Claims: no public content, discovery pages, user workflows, privacy claims
   or capabilities change. The diff contains the decomposition and focused tests.
8. Re-review: this follow-up adds only the review record. The missing review
   stamp is local Git metadata; write it after committing this record so it
   matches the final HEAD.

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passes.
- `bun scripts/test-changed.mjs --base origin/staging`: 10 tests pass.
- `bun test packages/schema/src/npc-portrait-identity.test.ts packages/schema/src/npc-portrait-identity-validation-modules.test.ts`:
  23 tests pass, 166 assertions.
- Direct strict TypeScript check of the composition module, its transitive
  imports and the new test file passes using `tsc --noEmit --strict --target
  ESNext --module ESNext --moduleResolution bundler --esModuleInterop
  --skipLibCheck`.
- `bunx tsc --noEmit -p packages/schema/tsconfig.json`: fails in untouched tests,
  including missing Node/Bun declarations and invalid schema test fixtures.
- `bun scripts/typecheck-changed.mjs --base origin/staging`: passes entity-shelf,
  then stops in search-orchestrator because untouched vault-engine files lack
  `$state` declarations (`repository.svelte.ts:41,43`) and
  `FileSystemDirectoryHandle.queryPermission` (`sync-coordinator.ts:106,318`).
  The affected-workspace gate remains failing; no clean workspace type-check
  or PR readiness is claimed.
- `bunx fallow audit --base origin/staging --format json --quiet`: passes with
  zero introduced findings.

After the final commit, run `bun scripts/codex-review-stamp.mjs` and verify with
`bun scripts/codex-review-stamp.mjs --check`. No push or hook bypass is required.
