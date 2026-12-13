# Staged conversion decomposition review

Reviewed commits `cc1094719` and `58de1dcfe` against `origin/staging`
(`fec898f7c`) on 12 December 2026. General code review and the local
codex-review sweeps found no introduced defects.

The original path remains a 15-line public facade. Prompts, examples, checkpoint
types, assembly, chunk checks and reconciliation have separate sibling modules.
The reconciler embeds named validation phases in its standalone JavaScript;
both script writers share the same atomic-write source.

## Sweeps 0–8

0. Mechanical validation: changed-file lint and formatting pass. Fallow reports
   zero introduced dead-code, complexity or duplication findings.
1. Revert check: `staged-modules.test.ts` checks facade exports against every
   extracted public module. Existing assembly, checking and reconciliation tests
   import the extracted implementations directly. Phase tests exercise valid,
   non-mutating input and a failing input for every extracted phase. Shared-source
   tests distinguish object-key order from array order and verify exclusive writes,
   rename failures, cleanup failures and suppressed success callbacks.
2. Sibling sweep: checked assembly and reconciliation writers, all five validation
   phases, and the component, guide and guide tests importing the facade. A direct
   comparison with the staging module confirms identical runtime export names and
   all 12 content exports, plus identical success and malformed-input reconciliation
   results. Public type declarations retain their original shapes.
3. Input guards: existing tests exercise empty/null/invalid parts, unsupported fields
   at constrained boundaries, duplicate sections/files/owned IDs, inconsistent
   metadata, unknown shared owners, count mismatches and overlapping/missing pages.
   Failure results retain a null manifest; extraction preserves validation order.
4. Heuristics: no new prose regex or heuristic. Diagnostic tests retain escaped
   control-character coverage.
5. Async and persistence: no new awaits, storage adapters or network calls. Generated
   writers retain exclusive temporary writes, atomic rename and cleanup/rethrow.
   The existing script test verifies an assembly collision preserves the output file.
6. Budgets: page coverage still sorts and scans ranges rather than individual pages.
   Existing huge-page-count tests cover chunk checks and reconciliation. Extraction
   adds no per-entry work, DOM rendering or model calls.
7. Claims: prompt and example content is unchanged in the direct staging comparison.
   No capability, discovery intent, privacy policy or user workflow changes.
8. Re-review: this follow-up adds only this review record. No source fix was needed;
   the missing stamp belongs to local Git metadata and must be written after the
   final commit so it matches the exact reviewed HEAD.

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`
- `bun scripts/test-changed.mjs --base origin/staging`: 85 tests pass.
- Guide integration test `adventure-import.test.ts`: 75 tests pass.
- Web workspace `svelte-check --threshold error`: fails with 44 errors and
  51 warnings in 51 files. Reported cases include missing fields in
  `public-import-handoff.test.ts`, a duplicate mock property in
  `AdventureSurface.world.test.ts`, and inferred empty-array types in unchanged
  bodies of `staged-conversion.test.ts`. That file's branch diff changes imports
  only. The workspace type-check gate remains failing; this review does not claim
  a clean type check or readiness to open a PR.
- `bunx fallow audit --base origin/staging`: no issues in changed files.
- `bun scripts/discovery-audit.mjs`: passes with 18 overlap warnings; no registry
  or public page content was changed.

After committing this record, generate and verify the local stamp with
`bun scripts/codex-review-stamp.mjs` and
`bun scripts/codex-review-stamp.mjs --check`. No push or hook bypass is required.
