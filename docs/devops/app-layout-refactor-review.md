# Application layout decomposition review

Reviewed `c6e1fbe90` against `origin/staging` (`d4df23219`) on
17 December 2026 using the general code-review and codex-review skills.
No introduced defects found. The original layout path remains the route entry
point and is 219 lines, below the requested 435-line limit.

## Sweeps 0–8

0. Mechanical checks: changed-file lint, ESLint, Oxlint, UI patterns and oxfmt
   pass. All 43 tests in the three affected test files pass. Fallow reports
   no issues in the changed files.
1. Revert check: `layout.route.test.ts` exercises the extracted header's visible
   and hidden branches, workspace children and overlay suppression, viewport
   updates and listener removal, modal focus/inert handling, bootstrap ordering
   and service-worker teardown, and Help hash execution/cancellation.
   `layout-map.svelte.test.ts` checks map/guest loading, unrelated-route exclusion
   and import failure. `layout-vault-state.svelte.test.ts` checks restoration,
   persistence, absent/deleted references, legacy tabs, malformed JSON, write
   failure and initialization gating. These exercise the extracted implementations;
   moving equivalent code back inline would intentionally preserve behaviour.
2. Sibling sweep: compared both header branches, the route-content and reader
   overlay branches, map session/lightbox imports, and all five lifecycle helpers
   with the original layout. Reactive values cross module boundaries through
   getters/callbacks; bindable DOM references still reach the browser helper.
   Lifecycle helpers are initialized by the persistent route layout.
3. Guards: the extracted vault reader retains entity-existence checks and legacy
   tab normalization. Tests cover missing references, absent storage and malformed
   JSON. No new parser, validation policy or model-output boundary is introduced.
4. Heuristics: no new prose regex or generated-output heuristic. Existing route
   classification expressions remain in the layout.
5. Async and persistence: compared each moved await and cleanup with the original.
   Theme prompting still rechecks the active vault and prompt gates after lookup;
   Shelf loading retains its disposal guard. Help navigation cancellation and
   service-worker teardown are tested. The local storage key and saved fields
   are unchanged; quota failure remains contained. No new storage or network sink.
6. Budgets: workspace preloading still resolves exactly two routes. The browser
   helper reads DOM dimensions without scanning vault records. The UI extraction
   introduces no list, per-frame loop or per-record allocation. Fallow reports
   zero dead-code, complexity or duplication findings in the audit scope.
7. Claims and UI: user-facing copy, DOM classes, chrome colour pairs, theme
   tokens and modal placement are unchanged from staging. No new contrast pair,
   workflow, privacy claim or discovery page is introduced. No browser visual
   comparison was run; UI behaviour was checked through the route tests.
8. Re-review: this follow-up adds only this review record. The missing review
   stamp is local Git metadata, not a source defect. Write the stamp after this
   record is committed so it identifies the final reviewed HEAD.

## Validation

- `bun run lint:changed`: passes.
- `bun scripts/test-changed.mjs --base origin/staging`: 43 tests pass.
- Web workspace `bunx svelte-check --tsconfig ./tsconfig.json --threshold error`:
  fails with 119 errors and 47 warnings in 68 files. Reported failures include
  missing `PendingImportResult` fields in `public-import-handoff.test.ts`,
  incompatible `auditFailed` mocks in `ArtworkCuration.test.ts`, and inferred
  empty-array types in `staged-conversion.test.ts`; these files are unchanged
  by this branch. The workspace type-check gate remains failing; this record
  does not claim a clean workspace type check or readiness to open a PR.
- `bunx fallow audit --base origin/staging`: passes, no issues in changed files.

After committing, run `bun scripts/codex-review-stamp.mjs` and verify with
`bun scripts/codex-review-stamp.mjs --check`. Neither command pushes or bypasses
hooks. A subsequent commit requires a new review stamp.
