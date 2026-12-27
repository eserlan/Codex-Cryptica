# Review Build Target and Public Sourcemaps (#6508) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

`apps/web/vite.config.ts` currently builds with `target: "es2020"` and `sourcemap: true`. Targeting `es2020` forces `esbuild` to downlevel ES2021/ES2022 syntax that modern browsers and the app's Capacitor iOS 15.0 floor already support natively—most visibly compiling Svelte 5 private `#` class fields into `new WeakMap`/`new WeakSet` helpers across 115 chunks. Meanwhile, `sourcemap: true` ships **742 `.js.map` files (~62 MB, ~23% of the 270 MB `apps/web/build/` directory and 2.7× the 23 MB of `.js` assets)** publicly to Cloudflare Pages and into Capacitor mobile builds, alongside `//# sourceMappingURL=` comments (~27.8 KB raw across 742 `.js` files).

Removing sourcemaps naively is unsafe: `apps/web/scripts/check-entry-graph.mjs` reads `${file}.map` from `apps/web/build/` to inspect `sources` for denylisted modules, and treats a missing `.map` file as `sources: []`, which would **silently disable** module denylist enforcement. Setting `sourcemap: "hidden"` alone is also insufficient because Vite still emits all `.js.map` files into `apps/web/build/`, where every deploy workflow publishes them.

### Scope & Boundaries

- **In Scope**:
  - Update `build.target` in `apps/web/vite.config.ts` from `"es2020"` to `["es2022", "safari15"]` so ES2021/ES2022 features supported on iOS 15.0+ are emitted natively while class static initialisation blocks (`static { ... }`, Safari 16.4+) remain downlevelled.
  - Update `build.sourcemap` in `apps/web/vite.config.ts` from `true` to `"hidden"` so no `//# sourceMappingURL=` comments are emitted in client, worker, or service-worker bundles.
  - Add a focused post-check script `apps/web/scripts/strip-sourcemaps.mjs` (with DI-friendly pure helpers and unit tests) wired into `apps/web/package.json`'s `build` script immediately after `bun scripts/check-entry-graph.mjs`. It removes all `*.map` files from `apps/web/build/` and verifies zero `*.map` files and zero `^//# sourceMappingURL=` directives remain in `apps/web/build/`.
  - Add two narrow safeguards in `apps/web/scripts/check-entry-graph.mjs` (with unit tests): (a) fall back to `apps/web/.svelte-kit/output/client/` when reading `.map` files if absent from `build/` so standalone post-build runs keep working, and (b) fail loudly when a route graph has JS chunks (`seenJs.size > 0`) but zero `.js.map` files are found, preventing silent denylist bypass if `sourcemap: false` is ever configured.
  - Measure before/after static route gzip totals and `apps/web/build/` size during implementation; record results in the PR description (only tighten `ROUTE_GZIP_BUDGETS_KB` if intentional and justified).
- **Out of Scope**:
  - Uploading sourcemaps to an external error tracker (no Sentry, Bugsnag, Rollbar, or Datadog integration exists in this repository).
  - Changing `build.minify: "esbuild"` to Oxc/Rolldown defaults (Vite 8.3.8 still supports `minify: "esbuild"` via `buildEsbuildPlugin()`; switching minifiers deserves its own benchmark PR).
  - Changing `apps/web/tsconfig.json`'s `"sourceMap": true` (TypeScript tooling only; does not affect production bundles).
  - Modifying `apps/web/ios/App/App.xcodeproj/project.pbxproj` (`IPHONEOS_DEPLOYMENT_TARGET = 15.0`), `apps/web/ios/App/CapApp-SPM/Package.swift` (`platforms: [.iOS(.v15)]`), or `apps/web/android/variables.gradle` (`minSdkVersion = 24`).
  - Re-bundling or transforming prebuilt vendor asset `pdfjs-dist` (`build/_app/immutable/assets/pdf.worker.min.*.mjs`), which already ships `static{...}` independently of `build.target`.
  - Editing `.github/workflows/*.yml`, root `package.json`, `apps/web/static/_routes.json`, or `apps/web/src/lib/seo/pages-routing.test.ts` (see Key Technical Decisions).
  - Changes to `apps/web/static/_headers` or runtime service-worker logic (`apps/web/src/service-worker.ts`).

### Acceptance Criteria

- [ ] `apps/web/vite.config.ts` sets `build.target: ["es2022", "safari15"]` and `build.sourcemap: "hidden"`.
- [ ] `bun run --filter web build` runs `check-entry-graph.mjs` against the emitted `.js.map` files, passes all denylist and gzip budget checks, and then runs `strip-sourcemaps.mjs` so `apps/web/build/` contains **0** `*.map` files (including `_app/immutable/**/*.map` and `service-worker.js.map`).
- [ ] After `bun run --filter web build`, **0** `.js` files in `apps/web/build/` (including `service-worker.js`, `workers/*.js`, and `workers/chunks/*.js`) contain a `//# sourceMappingURL=` directive.
- [ ] `apps/web/.svelte-kit/output/client/` retains its `.js.map` files, and re-running `bun scripts/check-entry-graph.mjs` standalone inside `apps/web` after `build` succeeds with denylist inspection active.
- [ ] Unit tests cover both success and failure paths for `strip-sourcemaps.mjs` and the missing-sourcemaps guard + `.svelte-kit/output/client/` fallback in `check-entry-graph.mjs`.
- [ ] `build/` output size drops by ~62 MB (~23% reduction from the 270 MB baseline), and all five deploy workflows plus `build:mobile` ship zero `.map` files with no workflow edits required.
- [ ] Verification confirms `static{` blocks are not introduced by Vite-transformed app/dependency chunks (downlevelled for Safari 15.0 / iOS 15.0).
- [ ] Before/after gzip totals from `check-entry-graph.mjs` and `apps/web/build` JS/total sizes are recorded in the PR description.

---

## 2. Technical Plan (How & Where)

### Verified Codebase Facts & Measurements

1. **Current build baseline (`apps/web/build/` on disk)**:
   - Total build directory: `270M` (`.js`: `23M` across 755 files; `.css`: `840K`; `*.map`: **`62M` across 742 `.js.map` files**).
   - Map breakdown: `640` in `_app/immutable/chunks/`, `89` in `_app/immutable/nodes/`, `9` in `_app/immutable/workers/`, `3` in `_app/immutable/entry/`, `1` at `service-worker.js.map` (`21,792` bytes).
   - `13` tiny helper `.js` chunks emit no `.js.map` (matching the existing comment in `check-entry-graph.mjs:280`).
   - All `742` mapped `.js` files contain a `^//# sourceMappingURL=` directive (`27,826` bytes raw total).
   - `apps/web/static/` contains **0** `.map` files, so stripping `*.map` from `apps/web/build/` cannot delete any hand-authored static asset.
   - `apps/web/.svelte-kit/output/client/` currently contains an **exact 1:1 copy** of all `742` `.js.map` files (`diff` is empty).
2. **All consumers of `apps/web/build/` (why stripping in `apps/web/package.json` beats editing workflows)**:
   - `.github/workflows/deploy.yml`: runs `bun run --filter web build`, uploads `apps/web/build/` as `dist` and `staging-dist`, deploys `dist`.
   - `.github/workflows/promote-to-prod.yml`: downloads `staging-dist`, deploys `dist` to production (`main`).
   - `.github/workflows/coverage-deploy.yml`: downloads `staging-dist`, copies `apps/web/coverage` into `dist/coverage`, deploys `dist` to `staging`.
   - `.github/workflows/deploy-blog-content.yml`: runs `bun run build`, deploys `apps/web/build` directly to `main`.
   - Root `package.json:64` (`deploy:pages`): runs `bun run build && wrangler pages deploy apps/web/build ...`.
   - `apps/web/package.json:31` (`build:mobile`): runs `bun run build && cap sync` (shipping `build/` directly into iOS/Android packages).
   - Stripping in `apps/web/package.json`'s `build` script protects **all six paths** from a single source of truth.
3. **Other scripts in `apps/web/package.json:9`**:
   - `emit-route-cluster-map.ts`, `check-compiled-runes.js`, `critical-css.mjs`, and `inject-shell-og.mjs` do **not** read `.map` files. Only `check-entry-graph.mjs` reads `${file}.map`.
   - `apps/web/static/_routes.json` lists `"/service-worker.js.map"` (16 of 100 allowed rules), verified by `apps/web/src/lib/seo/pages-routing.test.ts:240,253`. Keeping that exclusion avoids unnecessary `functions/_middleware.ts` invocations on stray DevTools/scanner requests for `/service-worker.js.map`.
4. **Toolchain & browser/Capacitor target matrix**:
   - Installed toolchain: Vite `8.3.8`, `esbuild` `0.28.2`, SvelteKit `3.4.0`.
   - Vite 8's default `"baseline-widely-available"` target resolves to `["chrome111", "edge111", "firefox114", "safari16.4", "ios16.4"]` (which **drops** iOS 15.0–16.3!).
   - Shipped Capacitor native floors:
     - iOS: `IPHONEOS_DEPLOYMENT_TARGET = 15.0` (`apps/web/ios/App/App.xcodeproj/project.pbxproj`) and `platforms: [.iOS(.v15)]` (`apps/web/ios/App/CapApp-SPM/Package.swift`, Capacitor `8.5.0`).
     - Android: `minSdkVersion = 24`, `compileSdkVersion = 36`, `targetSdkVersion = 36`, `androidxWebkitVersion = '1.14.0'` (`apps/web/android/variables.gradle`). Android System WebView updates independently of API level 24 (the existing `es2020` target already requires Chrome 80+ for optional chaining / nullish coalescing / `BigInt`).
   - Verified `esbuild 0.28.2` feature transforms:
     | Feature                                    | `es2020`                           | `es2022`            | `["es2022", "safari15"]` | Safari support |
     | ------------------------------------------ | ---------------------------------- | ------------------- | ------------------------ | -------------- |
     | Logical assignment (`??=`, `\|\|=`, `&&=`) | downlevelled                       | native              | native                   | 14.0+          |
     | Public/static class fields                 | downlevelled (`defineProperty`)    | native              | native                   | 14.1 / 14.5+   |
     | Private fields & methods (`#x`, `#m()`)    | downlevelled (`WeakMap`/`WeakSet`) | native              | native                   | 14.1 / 15.0+   |
     | Private brand checks (`#x in obj`)         | downlevelled (`WeakMap`)           | native              | native                   | 15.0+          |
     | RegExp `d` (`hasIndices`) flag             | `new RegExp("a","d")`              | `/a/d`              | `/a/d`                   | 15.0+          |
     | Top-level `await`                          | build error                        | native              | native                   | 15.0+          |
     | Class static blocks (`static { ... }`)     | downlevelled                       | **native (unsafe)** | **downlevelled (safe)**  | **16.4+**      |
   - Current build helper footprint under `es2020`: `2,180` occurrences of `new WeakMap` and `140` of `new WeakSet` across `115` files (`=new WeakMap`), largely driven by Svelte 5 compiling `$state` class fields into private `#` fields (observed directly in `nodes/35.BYyBjOWh.js` and `nodes/84.DCsr0OUJ.js`). Switching to `["es2022", "safari15"]` removes that downlevelling without breaking iOS 15.0–16.3.
   - Source check: `apps/web/src` and `packages/` currently contain `0` `static { ... }` blocks, `13` private field declarations, and `1` static class field declaration (plus Svelte-generated private fields). Note: `pdf.worker.min.*.mjs` is copied prebuilt from `pdfjs-dist` 6.5.438 and already contains `static{...}` regardless of Vite's target (flagged as out of scope).
5. **No error-tracking consumer**: Repository search found no Sentry, Bugsnag, Rollbar, Datadog, or sourcemap-upload step in `apps/web/`, `package.json`, or `.github/`.

### Architecture & Touchpoints

- **Affected Packages / Files** (6 files total — well inside the 15–20 file PR slice budget; 1 build/tooling surface, zero UI or persistence changes):
  - `apps/web/vite.config.ts` (lines 306–311): change `sourcemap: true` → `sourcemap: "hidden"` and `target: "es2020"` → `target: ["es2022", "safari15"]`.
  - `apps/web/scripts/strip-sourcemaps.mjs` _(new)_: pure, DI-friendly functions (exporting `stripSourcemaps({ buildDir, readdir, stat, read, unlink })` and `findSourceMappingDirectives(code)` or equivalent) plus a thin CLI guard matching the convention in `check-entry-graph.mjs` and `inject-shell-og.mjs`. Walks `buildDir` recursively, deletes every file ending in `.map`, asserts zero `.map` files remain, and scans every `.js`/`.mjs` file for `^//# sourceMappingURL=` (skipping unrelated prebuilt vendor URLs if any exist—verified during Task 3; note `pdf.worker.min.*.mjs` should be checked). Prints a one-line summary (`Removed N sourcemap file(s) (X.XX MB) from build/`).
  - `apps/web/scripts/strip-sourcemaps.test.js` _(new)_: Vitest unit tests (matching `NODE_TEST_PREFIXES: "scripts/**"`) covering success and failure paths.
  - `apps/web/scripts/check-entry-graph.mjs`: currently **484 lines** (just below Constitution XIV's 500-line trigger). Keep the diff strictly minimal (~12 lines):
    1. In `checkEntryGraph`, resolve `${file}.map` from `buildDir` first, falling back to `join(appDir, ".svelte-kit/output/client", file)` when missing from `buildDir` (preserves standalone post-build runs).
    2. In `analyzeRouteEntryGraph`, count found `.js.map` files; if `seenJs.size > 0 && foundMaps === 0`, throw an error (`No sourcemaps found for ${routePath} (${seenJs.size} JS chunks); refusing to skip module denylist checks.`). Note this keeps the existing single-missing-map test in `check-entry-graph.test.js:176-181` passing because the other chunks in that fixture still have maps.
    - If edits would push `check-entry-graph.mjs` past 500 lines, keep the fallback helper concise (inline 3 lines) or extract route-budget formatting in a follow-up—do **not** silently let it drift past Constitution XIV without noting the count.
  - `apps/web/scripts/check-entry-graph.test.js`: add tests for (a) failing loudly when zero `.js.map` files exist for a non-empty chunk graph, and (b) falling back to `.svelte-kit/output/client/` when `.map` files are absent from `build/`.
  - `apps/web/package.json` (line 9): insert `&& bun scripts/strip-sourcemaps.mjs` immediately after `bun scripts/check-entry-graph.mjs` so stripping fails fast before `critical-css.mjs` (~45 s) if anything goes wrong:
    ```json
    "build": "vite build && bun scripts/emit-route-cluster-map.ts && bun scripts/check-entry-graph.mjs && bun scripts/strip-sourcemaps.mjs && touch build/.nojekyll && node scripts/check-compiled-runes.js && node scripts/critical-css.mjs && node scripts/inject-shell-og.mjs && cp build/index.html build/404.html"
    ```
- **Data Contracts & State Flow**:
  - None. No runtime state, Svelte 5 Runes, stores, IndexedDB, OPFS, `localStorage`, or schema migrations are touched.
- **UI Conventions**:
  - Not applicable (build tooling only).
- **Blast-Radius Caller Check**:
  - Callers of `checkEntryGraph` / `analyzeRouteEntryGraph`: only `apps/web/scripts/check-entry-graph.test.js` and `apps/web/package.json:9`.
  - No other workspace in `packages/` or `apps/` imports `apps/web/scripts/check-entry-graph.mjs` or `apps/web/vite.config.ts`.
  - `apps/web/src/lib/seo/pages-routing.test.ts` continues to pass unchanged because `_routes.json` retains `"/service-worker.js.map"`.

### Key Technical Decisions & Tradeoffs

- **`target: ["es2022", "safari15"]` instead of bare `"es2022"` or Vite 8's `"baseline-widely-available"`**: Bare `"es2022"` leaves `static { ... }` blocks untransformed, and `"baseline-widely-available"` jumps all the way to `safari16.4`/`ios16.4`, conflicting with the repo's explicit iOS 15.0 Capacitor deployment target. `["es2022", "safari15"]` captures the real ES2021/ES2022 size wins (especially Svelte 5's private `#` fields) while keeping `static { ... }` safe for iOS 15.0–16.3.
- **`sourcemap: "hidden"` + post-check strip in `apps/web/package.json` instead of `sourcemap: false`**: `sourcemap: false` silently neuters `check-entry-graph.mjs` (returns `sources: []` for every chunk). `sourcemap: "hidden"` strips `//# sourceMappingURL=` comments and still emits `.js.map` files for build-time inspection; `strip-sourcemaps.mjs` deletes them from `apps/web/build/` right after `check-entry-graph.mjs` runs, protecting every deploy workflow and `build:mobile` from one place.
- **Fail-loudly guard when `foundMaps === 0` (rather than failing on any single missing `.map`)**: Rollup legitimately omits `.map` files for 13 tiny helper chunks (covered by `check-entry-graph.test.js:176-181`). Failing only when zero maps are found across a non-empty chunk list avoids false positives while catching `sourcemap: false` or a stripped build without `.svelte-kit/output/client/`.
- **Keep `.svelte-kit/output/client/**/*.map` untouched**: `.svelte-kit/` is never deployed, stays in CI build cache (`deploy.yml:366`), lets standalone `bun scripts/check-entry-graph.mjs` work post-build, and keeps maps available locally if needed for debugging.
- **Keep `"/service-worker.js.map"` in `apps/web/static/_routes.json`**: Costs 1 rule out of 100 (total 16) and ensures stray probes for `/service-worker.js.map` return static 404 without invoking `functions/_middleware.ts`.
- **Keep `strip-sourcemaps.mjs` separate rather than extending `check-entry-graph.mjs`**: Keeps `check-entry-graph.mjs` read-only ("Reads an existing build, builds nothing", line 16) and respects Constitution XIV's 500-line trigger.
- **Check SvelteKit's `service-worker.js` build behaviour**: Confirm during build verification that `build.sourcemap: "hidden"` also strips `//# sourceMappingURL=service-worker.js.map` from `build/service-worker.js`. If SvelteKit ignores `build.sourcemap: "hidden"` for `service-worker.js`, `strip-sourcemaps.mjs`'s directive scan will catch it loudly so we handle that single file explicitly rather than shipping a dangling directive.
- **PR slice budget**: Single PR (6 files, build-tooling surface only; well under 15–20 files).

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: `vite build` emits `.js` chunks without `//# sourceMappingURL=` and `.js.map` files into both `.svelte-kit/output/client/` and `build/`; `check-entry-graph.mjs` validates all route denylists and budgets; `strip-sourcemaps.mjs` deletes all `*.map` files from `build/`, confirms 0 remain and 0 `//# sourceMappingURL=` directives remain in `build/**/*.js`, and exits 0. Re-running `bun scripts/check-entry-graph.mjs` post-build reads maps from `.svelte-kit/output/client/` and passes.
- **Negative / Error Path**:
  - `strip-sourcemaps.mjs` receives a non-existent `buildDir` → fails loudly with exit code 1 and clear error message.
  - `strip-sourcemaps.mjs` encounters an `unlink` failure or leftover `.map` file or residual `^//# sourceMappingURL=` directive in a built `.js` file (for example if a bundler emits an inline/hidden mismatch in `service-worker.js` or a worker) → fails loudly with exit code 1 listing the offending path(s).
  - `check-entry-graph.mjs` sees `seenJs.size > 0` with `0` `.js.map` files found (e.g. `sourcemap: false` or missing `.svelte-kit/output/client/` after stripping) → returns an error and exits 1 rather than silently passing with empty `sources`.
- **Edge Case**:
  - Tiny helper chunks with no `.map` file (13 chunks in the baseline build) still pass `check-entry-graph.mjs` because other chunks in the graph have maps.
  - Running `strip-sourcemaps.mjs` twice (idempotency): second run finds 0 `.map` files and 0 directives and exits 0 cleanly (does not fail just because maps were already stripped—missing `buildDir` is the error, not zero maps).
  - Nested directories (`_app/immutable/workers/chunks/`, `service-worker.js.map` at root) are all walked recursively.
  - `apps/web/build/_app/immutable/assets/pdf.worker.min.*.mjs`: prebuilt vendor file; verify whether it carries a `//# sourceMappingURL=` comment and leave unrelated vendor comments untouched only if explicitly confirmed benign (otherwise flag).

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (6 files total, build/tooling surface only).

- [ ] **Task 1: Tests first** — Add failing tests before changing production scripts/config:
  - Create `apps/web/scripts/strip-sourcemaps.test.js` covering: strips nested `.js.map`/`.css.map` files while preserving `.js`, `.css`, `.html`, and `route-clusters.json`; idempotent when 0 `.map` files remain; fails when `buildDir` does not exist; fails when an `unlink` throws or a residual `.map` remains; fails when a `.js` file contains `^//# sourceMappingURL=`; allows normal strings mentioning `sourceMappingURL` inside comments/code that are not directives (avoid false positives on vendor code).
  - Extend `apps/web/scripts/check-entry-graph.test.js` covering: fails loudly when `seenJs.size > 0` and 0 `.js.map` files exist across the route graph; falls back to `.svelte-kit/output/client/` when `.map` is absent from `build/`; keeps the existing single-missing-map test (`a.js.map` null) green.
- [ ] **Task 2: Update `check-entry-graph.mjs` and add `strip-sourcemaps.mjs`** — Implement the minimal fallback + zero-map guard in `apps/web/scripts/check-entry-graph.mjs` (keeping it concise and noting line count vs Constitution XIV's 500-line trigger), and create `apps/web/scripts/strip-sourcemaps.mjs` with constructor/argument DI matching repo script style.
- [ ] **Task 3: Wire Vite config and build script** — Change `apps/web/vite.config.ts` (`sourcemap: "hidden"`, `target: ["es2022", "safari15"]`) and add `&& bun scripts/strip-sourcemaps.mjs` immediately after `bun scripts/check-entry-graph.mjs` in `apps/web/package.json:9`.
- [ ] **Task 4: Full web build & edge-case checks** — Run `SKIP_CRITICAL_CSS=1 bun run --filter web build` (or full build if checking final numbers) and verify:
  - `find apps/web/build -name '*.map' | wc -l` is `0`.
  - `rg -l '^//# sourceMappingURL=' apps/web/build/ -g '*.js' -g '*.mjs'` is empty (specifically checking `service-worker.js`, `workers/*.js`, `workers/chunks/*.js`, and `pdf.worker.min.*.mjs`).
  - `find apps/web/.svelte-kit/output/client -name '*.map' | wc -l` still matches the expected chunk/worker/SW map count, and running `bun scripts/check-entry-graph.mjs` standalone inside `apps/web` exits `0`.
  - `rg -n 'static\{' apps/web/build/_app/immutable/ -g '*.js'` returns empty (confirming `static { ... }` remains downlevelled for iOS 15.0; only the prebuilt `pdf.worker.min.*.mjs` is exempt).
  - Record before/after `du -sh apps/web/build`, JS raw size, and `check-entry-graph.mjs` route gzip totals (plus `new WeakMap` count delta) for the PR description.
  - Note: if SvelteKit still emits `//# sourceMappingURL=service-worker.js.map` on `service-worker.js` under `sourcemap: "hidden"`, either strip the trailing directive explicitly in `strip-sourcemaps.mjs` or note the SvelteKit option before proceeding.
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run the impacted-only commands in Section 4 (plus `bun run --filter web build` verification from Task 4).

---

## 4. Verification Gate

```bash
# Impacted-only unit tests (includes check-entry-graph.test.js and strip-sourcemaps.test.js)
bun run test:changed
# Explicit safety check for the unchanged _routes.json routing contract
bun run --filter web test -- src/lib/seo/pages-routing.test.ts

# Impacted-only lint & scoped type-check
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error

# Fallow audit gate
bun run fallow:audit

# Build verification (runs vite build -> emit-route-cluster-map -> check-entry-graph -> strip-sourcemaps -> ...)
bun run --filter web build
test "$(find apps/web/build -name '*.map' | wc -l)" -eq 0
! rg -q '^//# sourceMappingURL=' apps/web/build/ -g '*.js' -g '*.mjs'
cd apps/web && bun scripts/check-entry-graph.mjs

# Pre-PR review & stamp
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
