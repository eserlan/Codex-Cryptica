# Automating Performance Regression Checks in CI Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Recent performance fixes (immutable asset caching in `#6496`, sourcemap stripping in `#6508`, icon CSS splitting in `#6505`, package `sideEffects` in `#6503`, streaming/editor/detector/cache optimisations in `#6497`–`#6504`) are currently protected only by local tests and `test:changed`, which skips unrelated contract tests on pull requests. Meanwhile, staging and production smoke tests check route status codes and `X-Robots-Tag` headers, but do not verify live CDN cache headers, absent `.js.map` files, or split icon CSS, and no scheduled workflow tracks Core Web Vitals on public routes.

This mini-spec splits CI performance automation into two small, independently mergeable PR slices: (1) live CDN delivery assertions plus a fast PR perf-contract gate, and (2) a report-only Lighthouse Core Web Vitals workflow.

### Scope & Boundaries

- **In Scope**:
  - **PR Slice 1**:
    - A shared, unit-tested script (`scripts/verify-cdn-perf-headers.mjs` + `scripts/verify-cdn-perf-headers.test.ts`) runnable with `bun` against any `--base-url`.
    - Wiring that script into both `.github/workflows/deploy.yml` (`Staging Smoke Test`, `https://staging.codexcryptica.com`) and `.github/workflows/promote-to-prod.yml` (`promote`, `https://codexcryptica.com`).
    - Adding a fast PR perf-contract step to the `Test` job in `.github/workflows/deploy.yml` covering the 6 `apps/web` Vitest perf contracts and root `scripts/package-side-effects.test.ts`.
    - Extending `scripts/deploy-workflow.test.ts` and `scripts/promote-workflow.test.ts` to lock in the workflow wiring.
  - **PR Slice 2**:
    - Adding `.github/workflows/lighthouse-perf.yml` (report-only initially) running Lighthouse against 4 representative live routes, writing a Markdown table to `$GITHUB_STEP_SUMMARY`, and uploading JSON reports as workflow artifacts.
    - Adding `scripts/lighthouse-summary.mjs` (+ unit tests), `apps/web/tests/performance/budgets/lighthouse.v1.json`, and `scripts/lighthouse-workflow.test.ts`.
- **Out of Scope**:
  - Enforcing hard-fail Lighthouse budgets on PRs or blocking deploys (Slice 2 starts report-only until baseline variance is observed).
  - Replacing or changing `.github/workflows/large-vault-performance.yml`.
  - Adding `@lhci/cli` or `lighthouse` to `package.json` / `bun.lock` (avoids lockfile churn; Slice 2 invokes a pinned `bunx lighthouse` version).
  - Editing `apps/web/static/_headers`, `apps/web/static/_redirects`, `apps/web/static/_routes.json`, `apps/web/vite.config.ts`, or any application/UI code.
  - Modifying Cloudflare zone settings (Browser Cache TTL, WAF rules, or Pages redirects).
  - Real-user monitoring (RUM) or field CrUX/INP telemetry collection.

### Acceptance Criteria

#### PR Slice 1

- [ ] `bun scripts/verify-cdn-perf-headers.mjs --base-url <url>` extracts a `/_app/immutable/chunks/*.js` URL from `/` (failing loudly if none is found), fetches it, and asserts HTTP `200` with `cache-control` containing both `max-age=31536000` and `immutable`.
- [ ] For `<chunk>.js.map`, the script performs a `GET` and fails if the response leaks a sourcemap (HTTP `200` with non-HTML `content-type`, or JSON body containing `"mappings"` / `"version": 3`, or HTTP `>= 500`), while accepting Cloudflare Pages' `404 text/html` (`build/404.html`) and any `200 text/html` SPA fallback.
- [ ] The script fetches `/_app/version.json` and asserts HTTP `200` with `cache-control` containing `no-cache` and **not** containing `immutable`.
- [ ] The script fetches `/generators/heist` and `/answers/how-do-you-run-a-heist-in-a-tabletop-rpg`, asserts HTTP `200`, and asserts neither HTML body references `app-icons.`.
- [ ] `deploy.yml` (`smoke-test`) checks out the repo, sets up Bun `1.4.3`, and runs `verify-cdn-perf-headers.mjs --base-url https://staging.codexcryptica.com`.
- [ ] `promote-to-prod.yml` (`promote`) runs `verify-cdn-perf-headers.mjs --base-url https://codexcryptica.com` **after** `Verify production serves the promoted build` so it tests the newly promoted build rather than stale edge output.
- [ ] `deploy.yml` (`test`) runs `bun test scripts/package-side-effects.test.ts` when any workspace is affected, and runs the 6 `apps/web` perf-contract Vitest files on PRs when `web` is affected and `full != 'true'` (full runs already execute all `apps/web` tests).
- [ ] Unit tests cover both passing and failing paths of `verify-cdn-perf-headers.mjs`, plus workflow contract assertions in `scripts/deploy-workflow.test.ts` and `scripts/promote-workflow.test.ts`.

#### PR Slice 2

- [ ] `.github/workflows/lighthouse-perf.yml` supports `workflow_dispatch` (with `base_url` defaulting to `https://staging.codexcryptica.com`), weekday `schedule`, and `workflow_run` on successful `push` runs of `Deploy to Cloudflare Pages` on `staging`.
- [ ] Lighthouse runs against `/`, `/generators/npc`, `/answers/how-do-you-run-a-heist-in-a-tabletop-rpg`, and `/for/fantasy-worldbuilding` using Playwright-installed Chromium (matching `large-vault-performance.yml`).
- [ ] `scripts/lighthouse-summary.mjs` evaluates Core Web Vitals (`largest-contentful-paint`, `cumulative-layout-shift`, `total-blocking-time`, `first-contentful-paint`, and Performance score) against `apps/web/tests/performance/budgets/lighthouse.v1.json`, appends a Markdown summary table to `$GITHUB_STEP_SUMMARY`, and stays report-only (exit `0` on budget warnings) unless `--enforce` is passed or a report is missing/malformed.
- [ ] JSON Lighthouse reports and the budget manifest are uploaded via `actions/upload-artifact@v7` with `retention-days: 30`.
- [ ] Unit tests cover `scripts/lighthouse-summary.mjs` (pass, budget breach in report-only vs `--enforce`, missing/invalid JSON) and workflow structure in `scripts/lighthouse-workflow.test.ts`.

---

## 2. Technical Plan (How & Where)

### Verified Codebase & Live CDN Findings

Checked directly against the repository and live endpoints on 2026-12-27:

1. **Cloudflare Pages `.js.map` fallback behaviour (critical catch)**:
   - Although `apps/web/static/_redirects` has `/* /index.html 200` and `apps/web/static/_routes.json` excludes `/_app/*`, Cloudflare Pages ignores the self-referential `/* /index.html 200` rewrite and serves `build/404.html` (a copy of `build/index.html` made by `apps/web/package.json:9`), matching commit `3f2d282` (`#6392`, where `/vault` also returns `404`).
   - Live probe results for both missing `/_app/immutable/chunks/does-not-exist-perf-check.js.map` and real `<chunk>.js.map`:
     - `https://staging.codexcryptica.com`: `HTTP/2 404`, `content-type: text/html; charset=utf-8`, `cache-control: no-store`.
     - `https://codexcryptica.com`: `HTTP/2 404`, `content-type: text/html; charset=utf-8`, `cache-control: no-store`.
   - Because future redirect changes could turn that into `200 text/html`, asserting `status === 404` alone would be brittle, and asserting `status !== 200` alone could break on an SPA rewrite. Checking both status and content/body (`!isSourcemapResponse`) handles both behaviours safely while catching any leaked `.map` file.
2. **Live `/_app/immutable/chunks/*.js` and `/_app/version.json` headers**:
   - Staging (`https://staging.codexcryptica.com`):
     - `/_app/immutable/chunks/DWzqetf1.js`: `HTTP/2 200`, `cache-control: public, max-age=31536000, immutable`.
     - `/_app/version.json`: `HTTP/2 200`, `cache-control: no-cache, must-revalidate`.
     - `/generators/heist` and `/answers/how-do-you-run-a-heist-in-a-tabletop-rpg`: zero `app-icons.` references.
   - Production (`https://codexcryptica.com`, prior to promoting `#6511` / commit `51e54d8`):
     - `/_app/immutable/chunks/DWzqetf1.js`: `HTTP/2 200`, `cache-control: public, max-age=14400, must-revalidate`.
     - `/_app/version.json`: `HTTP/2 200`, `cache-control: no-cache, must-revalidate`.
     - `/generators/heist` and `/answers/how-do-you-run-a-heist-in-a-tabletop-rpg`: zero `app-icons.` references.
   - Placing the check after `Verify production serves the promoted build` ensures `promote-to-prod.yml` only fails if the newly promoted build fails to apply `_headers` (e.g. if a Cloudflare zone Browser Cache TTL rule overrides `max-age=31536000`).
3. **Representative `/for` route slug**:
   - `/for/worldbuilding` does **not** exist in `apps/web/src/lib/content/for/packs/index.ts` and returns `HTTP/2 404` on both staging and production.
   - `/for/fantasy-worldbuilding` returns `HTTP/2 200` on both staging and production (alongside `/for/solo-worldbuilding` and 26 other packs). `/generators/npc` also returns `HTTP/2 200` on both.
4. **Measured perf-contract test runtimes**:
   - `bun test scripts/package-side-effects.test.ts`: **3.48 s** (8 pass).
   - `bunx vitest run` (inside `apps/web`) for the 6 web perf-contract files: **18.43 s** wall-clock (transform 59%, environment 16%, import 13%, tests 12%; individual test execution sums to ~4.0 s, 89 pass).
5. **Workflow prerequisites**:
   - `deploy.yml` `smoke-test` (lines 554–624) currently has **no** `actions/checkout` or `oven-sh/setup-bun` step; Slice 1 must add both (Bun `1.4.3`, matching the rest of `deploy.yml`).
   - `promote-to-prod.yml` `promote` (lines 84–257) already has `actions/checkout@v7` and `oven-sh/setup-bun@v2`.
   - `scripts/affected-workspaces.mjs` lines 65–66 force `full=true` on PRs touching `.github/` or `scripts/`, which is expected for both PR slices.

### Architecture & Touchpoints

#### PR Slice 1 — Live CDN delivery assertions + fast PR perf-contract gate (6 files)

- `scripts/verify-cdn-perf-headers.mjs` _(new)_: Pure, dependency-injected helpers (`extractImmutableChunkUrl`, `isSourcemapResponse`, `verifyCdnPerfHeaders({ baseUrl, fetchFn, timeoutMs })`) plus a thin `import.meta.main` CLI wrapper parsing `--base-url <url>` (and optional `--timeout-ms`). Follows the DI and CLI style of `apps/web/scripts/strip-sourcemaps.mjs` and `scripts/crawler-access-check.mjs`. Uses `AbortSignal.timeout(timeoutMs)` and short retry/backoff for transient edge propagation or `5xx` errors only.
- `scripts/verify-cdn-perf-headers.test.ts` _(new)_: `bun:test` suite with injected stub `fetchFn` covering success and failure paths (see below).
- `.github/workflows/deploy.yml` _(modified)_:
  - In `test`: add a `Run perf contract tests` step:
    - Runs `bun test scripts/package-side-effects.test.ts` whenever `needs.select-validation.outputs.affected != ''` (root test is not covered by `bun run --filter "$workspace" test` even when `FULL == 'true'`).
    - Runs the 6 `apps/web` Vitest contracts inside `apps/web` when `needs.select-validation.outputs.web == 'true'` and `needs.select-validation.outputs.full != 'true'`:
      - `src/lib/utils/entity-mention-detector.test.ts`
      - `src/lib/components/MarkdownEditor.sync.test.ts`
      - `src/lib/components/oracle/OracleChat.streaming-perf.test.ts`
      - `src/lib/stores/vault/vault-load-cache.contract.test.ts`
      - `src/lib/seo/pages-routing.test.ts`
      - `scripts/split-icon-css.test.js`
  - In `smoke-test`: add `actions/checkout@v7` and `oven-sh/setup-bun@v2` (`bun-version: 1.4.3`), then run `bun scripts/verify-cdn-perf-headers.mjs --base-url https://staging.codexcryptica.com`.
- `.github/workflows/promote-to-prod.yml` _(modified)_:
  - In `promote`, immediately after `Verify production serves the promoted build`, add a step running `bun scripts/verify-cdn-perf-headers.mjs --base-url https://codexcryptica.com`.
- `scripts/deploy-workflow.test.ts` _(modified)_: Assert `smoke-test` checks out, sets up Bun, and calls `verify-cdn-perf-headers.mjs --base-url https://staging.codexcryptica.com`, and `test` runs the perf-contract step (without regressing existing critical-path assertions).
- `scripts/promote-workflow.test.ts` _(modified)_: Assert `promote` runs `verify-cdn-perf-headers.mjs --base-url https://codexcryptica.com` after `Verify production serves the promoted build`.

#### PR Slice 2 — Lighthouse Core Web Vitals CI workflow (5 files)

- `.github/workflows/lighthouse-perf.yml` _(new)_: Mirrors `.github/workflows/large-vault-performance.yml` (`permissions: contents: read`, `timeout-minutes: 15`, `actions/checkout@v7`, `oven-sh/setup-bun@v2` pinned to `1.4.3`, `bun install --frozen-lockfile`, `bunx playwright install --with-deps chromium`). Triggers:
  - `workflow_dispatch` with optional `base_url` input (default `https://staging.codexcryptica.com`) and `enforce` boolean input (default `false`).
  - `schedule`: `cron: "30 4 * * 1-5"` (staggered between `large-vault-performance.yml` at `0 4 * * 1-5` and `crawler-access.yml` at `0 5 * * *`).
  - `workflow_run`: `workflows: ["Deploy to Cloudflare Pages"]`, `types: [completed]`, `branches: [staging]`, guarded by `github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push'`.
  - Resolves `CHROME_PATH` from Playwright's `chromium.executablePath()`, runs pinned `bunx lighthouse@<version>` (JSON output, mobile preset, `--chrome-flags="--headless=new --no-sandbox"`) against:
    - `/`
    - `/generators/npc`
    - `/answers/how-do-you-run-a-heist-in-a-tabletop-rpg`
    - `/for/fantasy-worldbuilding`
  - Invokes `bun scripts/lighthouse-summary.mjs` to append the report-only table to `$GITHUB_STEP_SUMMARY`, then uploads `lighthouse-results/` and `apps/web/tests/performance/budgets/lighthouse.v1.json` via `actions/upload-artifact@v7` (`retention-days: 30`, `if: always()`).
- `apps/web/tests/performance/budgets/lighthouse.v1.json` _(new)_: Initial report-only Core Web Vitals thresholds (LCP, CLS, TBT as lab proxy for INP, FCP, Performance score) co-located beside `large-vault.v1.json`. Note: Accessibility, Best Practices, and SEO scores are printed as informational columns only because staging emits `X-Robots-Tag: noindex, nofollow`.
- `scripts/lighthouse-summary.mjs` _(new)_: Pure, DI-friendly parser and Markdown formatter (`summarizeLighthouseReports`, `evaluateLighthouseBudgets`) plus CLI wrapper supporting `--budget`, `--enforce`, and `GITHUB_STEP_SUMMARY`.
- `scripts/lighthouse-summary.test.ts` _(new)_: `bun:test` tests for passing reports, budget breach returning exit `0` in report-only mode vs non-zero with `--enforce`, and missing/malformed JSON handling.
- `scripts/lighthouse-workflow.test.ts` _(new)_: Static workflow contract test matching `scripts/coverage-deploy-workflow.test.ts` (triggers, guards, routes, pinned Bun, `retention-days: 30`, `permissions: contents: read`).

### Data Contracts & State Flow

- No runtime application code, Svelte 5 Runes, stores, IndexedDB, OPFS, `localStorage`, or schema migrations are involved.
- **CLI / report contract (Slice 1)**: `verify-cdn-perf-headers.mjs --base-url <origin>` returns exit `0` with one summary line per check on pass, or exit `1` listing every failed check on failure.
- **Budget manifest contract (Slice 2)**: `lighthouse.v1.json` (`schemaVersion: 1`, `preset: "mobile"`, `routes: [...]`, `thresholds: { performanceScoreMin, lcpMsMax, clsMax, tbtMsMax, fcpMsMax }`, optional per-route overrides). No migration needed.

### UI Conventions

- Not applicable (CI workflows and CLI verification scripts only).

### Blast-Radius Caller Check

- Neither slice edits any shared library, `packages/*` export, or `apps/web/src/*` module.
- Existing workflow tests checked:
  - `scripts/deploy-workflow.test.ts` (existing assertions on `build:` not serialised behind validation, no `test:coverage` in `deploy.yml`, no `index, follow` `VITE_ROBOTS_DIRECTIVE` — all preserved).
  - `scripts/promote-workflow.test.ts` (existing assertions on `release-comms`, `IndexNow`, and `find-staging-build` — all preserved).
- `apps/web/src/lib/seo/pages-routing.test.ts` is invoked by the new perf-contract step and remains unmodified.

### Key Technical Decisions & Tradeoffs

- **Content-aware `.js.map` assertion instead of blind `status === 404`**: Matches today's live `404 text/html` (`build/404.html`) behaviour while staying resilient if `_redirects` ever switches to `200 text/html` SPA fallback. Still rejects any `200` non-HTML response or JSON body containing `"mappings"` / `"version": 3`, which catches leaked sourcemaps directly.
- **Shared Bun script over duplicated Bash in two workflows**: Avoids drifting `curl`/`awk` logic between `deploy.yml` and `promote-to-prod.yml`, makes every check unit-testable with an injected `fetchFn`, and follows repo rules (`bun` for all repo scripts).
- **Run `verify-cdn-perf-headers.mjs` after `Verify production serves the promoted build`**: Production currently serves `max-age=14400, must-revalidate` prior to promoting `#6511`. Running after version verification guarantees the check inspects the freshly promoted deployment. (Action item when Slice 1 is first promoted: confirm Cloudflare's zone Browser Cache TTL does not override `max-age=31536000` on `codexcryptica.com`.)
- **Conditional execution of the 6 Vitest contracts vs root `package-side-effects.test.ts`**: Avoids running the 6 Vitest files twice during `full_validation=true` dispatches while keeping `package-side-effects.test.ts` (root `bun test`, ~3.5 s) running whenever any workspace is affected. On normal PRs touching `web`, the combined perf-contract step adds ~22 s cold wall-clock (~18.4 s Vitest + ~3.5 s Bun) rather than `~5 s`.
- **No new npm/Bun dependency for Lighthouse**: Invoking a pinned `bunx lighthouse@<version>` with Playwright's Chromium avoids modifying `package.json`/`bun.lock` and mirrors `large-vault-performance.yml`.
- **`workflow_run` default-branch caveat**: GitHub Actions only fires `workflow_run` triggers for workflow files present on the repository's default branch. Until Slice 2 is promoted to the default branch, `workflow_dispatch` (and `schedule` once on default branch) verify it.
- **Staging `noindex` SEO caveat**: Because staging emits `X-Robots-Tag: noindex, nofollow`, Slice 2 records Lighthouse SEO score as informational only rather than flagging `is-crawlable`.
- **Constitution alignment**: Satisfies Constitution II (TDD with positive and negative paths), DI for scripts, and XIV (each new script is well under 500 lines). Constitution XIII (discovery audit) is not triggered because no public route is added or repositioned.
- **PR slice budget**: Slice 1 = 6 files; Slice 2 = 5 files (both well inside `<= 15–20` non-mechanical files).

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - Slice 1: All 4 live CDN checks pass with exit `0`; all 7 perf-contract tests pass on PRs.
  - Slice 2: All 4 routes produce valid Lighthouse JSON reports; `lighthouse-summary.mjs` writes the comparison table to `$GITHUB_STEP_SUMMARY` and exits `0`; artifacts upload cleanly.
- **Negative / Error Path**:
  - Slice 1: `/` contains no `/_app/immutable/chunks/*.js` URL; chunk returns non-`200` or lacks `max-age=31536000` / `immutable` (e.g. `max-age=14400, must-revalidate`); `.js.map` returns `200 application/json` or valid sourcemap JSON with `"mappings"`; `/_app/version.json` returns `immutable`, omits `no-cache`, or returns non-`200`; `/generators/heist` or the answer page HTML references `app-icons.`; invalid/missing `--base-url` exits `1`.
  - Slice 2: Missing/corrupt Lighthouse JSON causes `lighthouse-summary.mjs` to exit `1`; Chromium/Lighthouse failure on one route still uploads partial artifacts (`if: always()`); budget breach logs a clear warning in report-only mode (exit `0`) and fails loudly (exit `1`) when `--enforce` is set.
- **Cancellation / Edge Case**:
  - Slice 1: Request timeout via `AbortSignal.timeout(timeoutMs)` cancels hung requests cleanly; trailing slash on `--base-url` is normalised (`https://example.com/` → `https://example.com`); query string or non-`text/html` edge `5xx` retries briefly before failing; `200 text/html` SPA fallback on `.js.map` passes only when body is not JSON containing `"mappings"`.
  - Slice 2: `concurrency` prevents overlapping runs for the same ref (`cancel-in-progress: false` for scheduled/dispatch runs, matching `large-vault-performance.yml`); missing `GITHUB_STEP_SUMMARY` env var falls back to `stdout` (matching `large-vault-summary.ts`).

---

## 3. Tasks & Execution Sequence (When)

### PR Slice 1: Live CDN delivery assertions + fast PR perf-contract gate (6 files)

- [ ] **Task 1: Tests first** — Create `scripts/verify-cdn-perf-headers.test.ts` covering:
  - Happy path (immutable chunk `200` + `max-age=31536000, immutable`; `.js.map` `404 text/html` and `200 text/html` SPA fallback; `/_app/version.json` `200` + `no-cache` without `immutable`; both HTML pages free of `app-icons.`).
  - Failure paths (missing chunk URL in `/`, `max-age=14400` without `immutable`, leaked `.js.map` returning `200 application/json` with `"mappings"`, `200 text/plain` `.js.map`, `/_app/version.json` returning `immutable` or lacking `no-cache`, `app-icons.` found in `/generators/heist` or the answer page, `5xx`/timeout abort, missing `--base-url`).
  - Extend `scripts/deploy-workflow.test.ts` and `scripts/promote-workflow.test.ts` for the new steps and ordering.
- [ ] **Task 2: Implement `scripts/verify-cdn-perf-headers.mjs`** — Pure DI helpers + thin CLI wrapper with retry on transient network/`5xx`, trailing-slash normalisation, and clear per-check stdout/stderr reporting.
- [ ] **Task 3: Wire workflows** — Update `.github/workflows/deploy.yml` (`test` perf-contract step + `smoke-test` checkout/Bun/`verify-cdn-perf-headers.mjs`) and `.github/workflows/promote-to-prod.yml` (`promote` step immediately after `Verify production serves the promoted build`).
- [ ] **Task 4: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 5: Verification gate** — Run the Slice 1 commands in Section 4 (plus dry-run `bun scripts/verify-cdn-perf-headers.mjs --base-url https://staging.codexcryptica.com` if network is available).

### PR Slice 2: Lighthouse Core Web Vitals CI workflow (5 files)

- [ ] **Task 6: Tests first** — Create `scripts/lighthouse-summary.test.ts` (pass, budget warning in report-only mode exiting `0`, budget failure with `--enforce` exiting `1`, missing/malformed JSON exiting `1`, `GITHUB_STEP_SUMMARY` vs `stdout` fallback) and `scripts/lighthouse-workflow.test.ts`.
- [ ] **Task 7: Budget manifest & summary script** — Add `apps/web/tests/performance/budgets/lighthouse.v1.json` and `scripts/lighthouse-summary.mjs` (DI-friendly, well under 500 lines).
- [ ] **Task 8: Add `.github/workflows/lighthouse-perf.yml`** — Configure `workflow_dispatch`, weekday `schedule` (`30 4 * * 1-5`), and `workflow_run` on successful staging pushes of `Deploy to Cloudflare Pages`; run pinned `bunx lighthouse` against the 4 verified routes; write summary and upload artifacts (`retention-days: 30`, `if: always()`).
- [ ] **Task 9: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 10: Verification gate** — Run the Slice 2 commands in Section 4, then trigger a manual `workflow_dispatch` against `https://staging.codexcryptica.com` after merge to record the initial baseline and tune `lighthouse.v1.json`.

---

## 4. Verification Gate

```bash
# Impacted-only checks (both slices)
bun run test:changed
bun run lint:changed
bun run fallow:audit

# Slice 1 explicit checks (workflow & CDN contract tests + live staging probe)
bun test scripts/verify-cdn-perf-headers.test.ts scripts/deploy-workflow.test.ts scripts/promote-workflow.test.ts scripts/package-side-effects.test.ts
bun scripts/verify-cdn-perf-headers.mjs --base-url https://staging.codexcryptica.com

# Slice 1 explicit check of the 6 apps/web perf contracts (inside apps/web)
bunx vitest run \
  src/lib/utils/entity-mention-detector.test.ts \
  src/lib/components/MarkdownEditor.sync.test.ts \
  src/lib/components/oracle/OracleChat.streaming-perf.test.ts \
  src/lib/stores/vault/vault-load-cache.contract.test.ts \
  src/lib/seo/pages-routing.test.ts \
  scripts/split-icon-css.test.js

# Slice 2 explicit checks
bun test scripts/lighthouse-summary.test.ts scripts/lighthouse-workflow.test.ts

# Note: neither slice changes TypeScript app code in apps/web; if any TS consumer
# changes are introduced during implementation, also run inside apps/web:
# bunx svelte-check --tsconfig ./tsconfig.json --threshold error

# Pre-PR review & stamp (each slice)
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
