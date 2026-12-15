# SEO import handler decomposition review

Reviewed implementation HEAD `dfc767214` against `origin/staging`
(`54011a315`) on 15 December 2026 using the general code-review and
codex-review skills. No introduced defects were found.

`import-handler.ts` is 310 lines, below the requested 437-line limit. It
composes draft parsing, link analysis, progress journalling, vault selection,
entity creation, attachments, connection wiring and browser handoff modules.
All nine public exports retain their original import path. No dead code was
listed in the task evidence.

## Sweeps 0–8

0. Mechanical checks: changed-file lint, formatting and UI-pattern checks pass.
   Fallow reports zero introduced dead-code, complexity or duplication findings.
1. Revert check: the eight new module test files exercise each extracted
   implementation directly. `import-draft.test.ts` checks public schema identity
   and invalid input. Entity, attachment, connection, progress, vault and handoff
   tests assert both successful operations and failure or recovery paths.
   Restoring the monolith would preserve behaviour by design; removing an
   extracted implementation breaks its direct tests. Existing handler tests
   continue to verify composition through the original public API.
2. Siblings: compared each extracted method with the original implementation.
   Relationship, reference, wiki-link and parent handling preserve traversal
   order, deduplication and case folding. Map and embedded-asset paths retain
   best-effort failures. Destination selection covers zero, one, multiple and
   explicitly selected vaults. Direct importer regressions pass.
3. Input guards: the Zod schema and single/batch parsing contract are unchanged.
   The new parser tests reject null, malformed JSON, empty batches, invalid kinds
   and empty titles. No new parser rules, limits or configuration were added.
4. Heuristics: wiki-link and remote-image regexes are unchanged. Connection tests
   cover self and unresolved links; entity tests distinguish remote Markdown
   images from local images and verify transient hints are not persisted.
5. Async and persistence: claim ownership, renewal, release and shared in-flight
   promise remain in the facade. The real entity-write adapter returns an ID on
   success and throws on failed durable creation. Handler regressions cover
   partial creation failure and retry, stale claims, concurrent calls and marker
   cleanup failure. Handoff tests verify payload deletion failure retains recovery
   records and blocks claim clearing/broadcast. Payload consumption still precedes
   best-effort marker cleanup. No persistence contract or await order changed.
6. Budgets: root/link indexing and marker recovery keep the existing Map/Set
   lookups. The shared reference iterator preserves order without adding a scan.
   The existing 26-entry failure/retry test checks bounded progress storage
   (under 200 characters) and recovery without duplicate creation. No new DOM,
   frame work, network calls, caps or per-entry storage growth were introduced.
7. Claims: this is an internal refactor; public behaviour, privacy boundaries,
   stored keys, schemas and discovery surfaces are unchanged. No user-facing
   Help or changelog update is needed.
8. Re-review: this follow-up adds only this review record. The rejected push
   requires a local Git metadata stamp, generated after committing this record
   so it identifies the final HEAD. No hook bypass or push is needed.

## Validation

- `bun scripts/lint-changed.mjs --base origin/staging`: passes.
- `bun scripts/test-changed.mjs --base origin/staging`: 72 tests pass in nine files.
- Direct importer regressions: 59 tests pass in five files (`generator-save-flow`,
  `magic-evaluator.svelte`, `page.import.route`, `pending-delve-transfer` and
  `public-import-handoff`).
- `bunx fallow audit --base origin/staging`: passes with no introduced findings;
  two existing dynamically-loaded glob configuration warnings.
- `git diff --check origin/staging...HEAD`: passes.
- Web `bunx svelte-check --tsconfig ./tsconfig.json --threshold error`: fails
  with 82 errors and 47 warnings in 64 files. Diagnostics include unchanged
  import-result test fixtures missing the already-required `sourceGeneratorType`
  and `isFirstRunVault` fields, unrelated test mocks and Worker environment types.
  The original and extracted import-result contracts require the same fields;
  this refactor does not introduce that fixture mismatch. The workspace
  type-check gate remains failing; this record does not claim a passing check
  or readiness to open a PR.

After committing, generate and verify the local review stamp using
`bun scripts/codex-review-stamp.mjs` and
`bun scripts/codex-review-stamp.mjs --check`. The stamp belongs in local Git
metadata, not in the repository or its hooks.
