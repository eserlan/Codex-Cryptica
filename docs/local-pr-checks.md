# Local PR checks

PR review (dev-agents "Luna") kept finding the same few defect classes after
our local gates had passed. The checks below catch the mechanical ones before a
push. Judgement calls stay in the `codex-review` skill sweeps.

## What runs where

| Check                                      | Runs in                                         | Catches                                                                                                                               |
| ------------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/check-ui-patterns.mjs`            | `bun run lint:changed`                          | Low theme contrast, remote Markdown images, split visual/keyboard order, timers never cleared, root paths without `resolve()`         |
| `scripts/check-concurrency-patterns.mjs`   | `bun run lint:changed`                          | `lock-map-fallback`, `locks-fail-open`, `broadcast-channel-fail-open` in changed production files (and untracked files via `--files`) |
| `scripts/test-changed.mjs`                 | `bun run test:changed`                          | Co-located unit tests, Help corpus tests (`packages/help-engine/tests/*`), co-located `*.contract.test.*`, sitemap check              |
| `sitemap-discovery.test.ts`                | `bun run test:changed`                          | A live, indexable discovery registry entry that is missing from the sitemap                                                           |
| `scripts/discovery-audit.mjs`, answer mesh | `bun run lint:changed` (discovery content only) | Duplicate intents, broken reciprocal links                                                                                            |
| `scripts/codex-review-stamp.mjs --check`   | `.husky/pre-push`                               | Missing, stale, self-stamped, or incomplete v1 review receipt in `<git-dir>/codex-review-stamp`                                       |

## UI pattern rules

Only lines changed against the base (`merge-base HEAD origin/staging`, or
`--base <ref>`) are reported, so existing code never blocks unrelated work. New,
untracked files are checked in full.

- **contrast**: each `text-theme-*` class (including `danger`/`warning`, `/NN`
  opacity, and ternary branches) is measured against its `bg-theme-*` class on
  the same element (or against the page background and surface when there is
  none) in every theme template, light and dark, with the `app.css` per-theme
  overrides applied. The threshold is 4.5:1 for text and 3:1 for icons and large
  bold text. The checker cannot see a parent element's background, so a tinted
  parent can still hide a failure.
- **state-contrast**: checks interactive state contrast for `hover:text-theme-*`
  / `hover:bg-theme-*`, `disabled:text-theme-*` / `disabled:opacity-NN`, and 3:1
  non-text contrast on `focus:` / `focus-visible:` ring and outline tokens.
- **border-contrast**: checks 3:1 non-text contrast on outlined interactive
  controls (`<button>`, `<input>`, `<select>`, `<textarea>`) using
  `border-theme-*` without a solid primary/accent fill.
- **modal-focus**: flags raw `aria-modal="true"` or `role="dialog"` in `.svelte`
  files that do not use `use:focusTrap` or `ModalShell` (or explicit `Tab`
  trapping with focus restoration).
- **remote-images**: `renderMarkdown(...)` without `allowImages: false`. Model
  output and imported content must not fetch remote images (Constitution IV).
- **visual-order**: a base `order-N` with a different `sm:`/`md:`/`lg:`/`xl:`
  order. Visual order then differs from DOM order, so keyboard and screen
  reader order no longer match what people see.
- **timer-cleanup**: a `.svelte` `setTimeout` whose stored ID is not cleared in
  an `onDestroy` handler or `$effect` cleanup.
- **base-path**: a string literal starting with `/` passed to `goto`,
  `pushState`, `replaceState`, `preloadData`, `preloadCode`, `redirect` or
  `serviceWorker.register`. Build it with `resolve()` from `$app/paths` so
  base-path deployments keep working (PR #4412). Applies to `.ts` files too.

These rules match source text, not a syntax tree, so a pass is not proof:
spreads, comments and shadowed names can hide a problem. Ambiguous shapes are
flagged rather than guessed.

When a flagged line is right as it is, add a `ui-check-ignore: <reason>`
comment on that line or the line above.

```sh
bun scripts/check-ui-patterns.mjs                 # changed lines vs origin/staging
bun scripts/check-ui-patterns.mjs --files a.svelte  # only these files
bun test scripts/check-ui-patterns.test.ts
```

## Concurrency pattern rules

`scripts/check-concurrency-patterns.mjs` runs on changed production files during
`bun run lint:changed`, and scans untracked files in full **only** when passed
explicitly via `--files <path>` (because `scripts/lint-changed.mjs` skips `??`
entries). It calls `ts.createSourceFile` (using AST helpers in
`scripts/check-concurrency-ast.mjs`) across `.ts`, `.js`, `.mjs`, `.cjs`, and
`.svelte` production files under `apps/` and `packages/` (excluding `*.test.*`,
`*.spec.*`, `*.mock.*`, `/tests/`, `/test/`, `/__tests__/`, and `/mocks/`):

- **lock-map-fallback**: flags a variable or class property `new Map(...)` whose
  name matches `fallback*Lock*` / `inMemory*Lock*` / `*Lock*(Fallback|Map)`
  (case-insensitive), or a Promise-typed `Map` whose name matches
  `lock|mutex|queue`, in any file that references `navigator.locks`
  (`globalThis`/`window`/`self` prefixes included), `locks.request`, or
  `withWebLock`. In-tab maps do not serialise `Window ↔ second tab ↔ Service Worker ↔ Web Worker`.
- **locks-fail-open**: flags a `navigator.locks` / `locks.request`
  unavailability guard, `catch` block, or `.request().catch()` handler that calls
  `operation()` / `fn()` / `callback()` directly unlocked or returns `false` /
  `"free"` / `"not-held"` instead of failing closed (`throw`, `Promise.reject`,
  `"unknown"`, or a durable cross-tab lock such as `withIndexedDbLock`).
- **broadcast-channel-fail-open**: flags a `BroadcastChannel` unavailability
  guard or `catch` block that returns `false`, `"free"`, `"not-held"`, or
  `{ held: false }` instead of `"unknown"` or throwing/rejecting. Notification-only
  `BroadcastChannel` handlers returning `null`, `() => undefined`, or `void` are
  intentionally ignored.

Static AST checks cannot follow aliases across files or external imports, so a
pass is not proof; ambiguous shapes in the same guard block are flagged
conservatively. For verified single-tab cases, annotate the flagged line or the
line immediately above with a non-empty reason:

- `// cross-context-fallback-ok: <reason>`
- `// ui-check-ignore: <reason>`

```sh
bun scripts/check-concurrency-patterns.mjs                 # changed lines vs origin/staging
bun scripts/check-concurrency-patterns.mjs --files a.ts    # only these files (including untracked)
bun test scripts/check-concurrency-patterns.test.ts
```

## Impacted test mapping (`scripts/test-changed.mjs`)

In addition to co-located unit tests and SvelteKit route tests,
`scripts/test-changed.mjs` fans out to cross-cutting suites:

- **Help corpus & registry**: editing any file under
  `apps/web/src/lib/content/help/` automatically runs every `*.test.ts` inside
  `packages/help-engine/tests/` plus
  `apps/web/src/lib/content/help-registry.test.ts`, mirroring the test jobs in
  `.github/workflows/help-coverage.yml` (the CI `bun run --cwd packages/help-engine bundle`
  metadata validation step still runs in CI).
- **Co-located contract tests**: editing a production `.js`, `.ts`, or `.mjs`
  file directly inside `apps/workers/mcp-relay/` runs all `*.contract.test.{js,ts}`
  files in that directory; editing a `chat-bridge*` or `cloud-backup*`
  production module under `apps/` or `packages/` runs same-family
  `*.contract.test.{ts,js}` files in the same directory.

## Pre-push review receipts (`codex-review-stamp.mjs`)

`.husky/pre-push` runs `bun scripts/codex-review-stamp.mjs --check`, which
verifies a v1 JSON receipt stored per worktree at `<git-dir>/codex-review-stamp`
(outside the working tree). Legacy bare-SHA stamps, stale SHAs, dirty tracked
working trees (on write), `"findings"` verdicts, missing sweeps, and self-stamp
reviewer IDs (`self`, `implementer`, `author`) are rejected.

1. Commit your changes so `git status --porcelain --untracked-files=no` is clean.
2. Spawn an **independent read-only reviewer subagent** to run `codex-review`
   (Sweeps `0`–`8`) against `git diff origin/staging...HEAD` and emit the
   `DEV_AGENTS_REVIEW_REPORT_BEGIN` … `REPORT_JSON: {...}` … `DEV_AGENTS_REVIEW_REPORT_END`
   block.
3. Pipe the clean report into `codex-review-stamp.mjs` and verify with `--check`:

```sh
bun scripts/codex-review-stamp.mjs \
  --reviewer subagent:codex-reviewer \
  --report-stdin \
  --sweeps 0,1,2,3,4,5,6,7,8 \
  --base origin/staging
bun scripts/codex-review-stamp.mjs --check
```

Other supported write flags: `--report-json <path>` or explicit human sign-off
`--reviewer human:<id> --verdict clean --sweeps 0,1,2,3,4,5,6,7,8 --categories <csv> [--validation <csv>]`.
For human WIP pushes only, bypass with `SKIP_CODEX_REVIEW=1 git push`.

## Reusable safety & test helpers

- `apps/web/src/lib/components/ui/PaginatedList.svelte`: reusable, accessible
  paginated list with theme-compliant contrast and bounded DOM rendering for
  imported or user-supplied collections.
- `packages/adventure-engine/src/adventure-json/creature-proposals.ts`
  (`escapeEntryText`, exported from `@codex/adventure-engine`): escapes
  Markdown/HTML control characters, `https?://`, and `www.` so imported or
  user text stays literal prose without remote images or autolinked URLs.
- `apps/web/src/lib/services/vault-scoped-batch.ts` (`runVaultScopedBatch`):
  reusable async per-item runner for multi-write Vault workflows. Captures the
  active Vault ID at start, checks Vault identity and optional `AbortSignal`
  before/after each item, and reports `{ processed, total, interrupted, cancelled }`.
- `apps/web/src/lib/test-utils/pr-guardrails.ts`: shared Vitest assertions for
  recurring PR review defects—`assertNoRemoteResourceFetches(html)`,
  `assertNoActiveLinks(html)`, and `assertBoundedPerformance(label, fn, maxMs)`.
