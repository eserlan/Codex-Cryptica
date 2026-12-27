# Immutable Caching for `/_app/immutable/*` and Cloudflare Pages `_routes.json` Mini-Spec

> Issue: [#6496](https://github.com/eserlan/Codex-Cryptica/issues/6496) (`Perf: Immutable caching for /_app/immutable and exclude assets from Pages middleware`)
> Branch target: feature branch from `staging` (PR base: `staging`). Configuration and tests only; no application runtime code, no UI, no storage change, no new dependency.

## 1. Specification (What & Why)

### Problem Statement

Every page load fetches roughly 150–280 content-hashed SvelteKit chunks under `/_app/immutable/*`. Today `apps/web/static/_headers` has no `Cache-Control` rule for `/_app/immutable/*`, so repeat visits revalidate those immutable files. In addition, there is no `_routes.json` in the Cloudflare Pages output directory, so the root Pages middleware (`functions/_middleware.ts`) runs on every chunk and static-asset request, adding latency and unnecessary Function invocations.

### Scope & Boundaries

- **In Scope**:
  - Add `Cache-Control: public, max-age=31536000, immutable` for `/_app/immutable/*` in `apps/web/static/_headers` without altering `/_app/version.json`, `/service-worker.js`, `/_internal/*`, `/llms*.txt` or workspace `X-Robots-Tag` rules.
  - Add `apps/web/static/_routes.json` so Cloudflare Pages excludes confirmed non-HTML static asset paths from `functions/_middleware.ts` while continuing to run middleware on all HTML routes, dynamic share routes (`/shares`, `/share/*`), workspace SPA routes, crawlable discovery files, and `/coverage/*`.
  - Add unit/contract tests validating both `_headers` and `_routes.json` (including negative/failure paths) against Cloudflare Pages limits, `sitemap.xml`, `apps/web/static/`, and known HTML/dynamic/discovery route families.
  - Add a `/_app/immutable/*` assertion alongside the existing `/_app/version.json` and `/service-worker.js` assertions in `apps/web/src/lib/service-worker/lifecycle.test.ts` (and verify `workspace-robots-policy.test.ts` passes unchanged).
- **Out of Scope**:
  - No changes to `functions/_middleware.ts`, `functions/_robots.ts`, `functions/shares.ts`, or `functions/share/[shareId].ts`.
  - No immutable caching for unhashed static files (`/images/*`, `/themes/*`, `/blog/assets/*`, `/screenshots/*`, `/favicon.png`, `/logo.png`, `/og-image.png`, `/service-worker.js`, `/_app/version.json`).
  - No changes to `apps/web/vite.config.ts`, `apps/web/package.json` build scripts, `wrangler.toml`, or CI deploy workflows (`@sveltejs/adapter-static` copies `static/` verbatim into `build/`, which all four deploy workflows ship).
  - No changes to `apps/web/static/_redirects` or service-worker runtime logic (`apps/web/src/service-worker.ts`).
  - No exclusion of `/coverage/*`, `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/llms-full.txt`, `feed.xml`, `prompt.txt`, `/.well-known/*`, `/PRIVACY.md`, `/TERMS.md`, or `/851cae8bbfd20e8381ba0b4e0260326c.txt` (deliberately kept behind middleware — see Key Technical Decisions).
  - No post-deploy Cloudflare dashboard or Analytics Engine schema changes.

### Acceptance Criteria

- [ ] `apps/web/static/_headers` contains a standalone `/_app/immutable/*` block setting `Cache-Control: public, max-age=31536000, immutable`, separated by blank lines so `/_app/version.json` remains `Cache-Control: no-cache, must-revalidate` and `/service-worker.js` remains `Cache-Control: no-cache, must-revalidate`.
- [ ] `apps/web/static/_routes.json` is valid JSON (`version: 1`, `include: ["/*"]`, `exclude: [...]`) complying with Cloudflare Pages limits (`include.length >= 1`, `include.length + exclude.length <= 100`, every rule `<= 100` characters, starts with `/`, no suffix wildcards such as `/*.png`).
- [ ] Every excluded rule maps exclusively to non-HTML static asset paths; zero paths in `sitemap.xml`, zero prerendered HTML directories (notably `/blog/*` stays included while only `/blog/assets/*` is excluded), zero workspace SPA routes, and neither `/shares` nor `/share/*` are matched by any exclude rule.
- [ ] `bun run --filter web build` produces both `apps/web/build/_headers` and `apps/web/build/_routes.json` byte-identical to `apps/web/static/_headers` and `apps/web/static/_routes.json`, and every file under `apps/web/build/_app/immutable/` carries a content hash.
- [ ] New and updated tests cover both valid configuration (success path) and malformed/unsafe rules (failure paths: rule-limit overflow, missing include, broad HTML exclusion such as `/blog/*`, immutable header leaking onto `/_app/version.json` or `/service-worker.js`, and duplicate/malformed rules).
- [ ] After a staging deploy, `curl -sI` confirms `Cache-Control: public, max-age=31536000, immutable` on a hashed `/_app/immutable/*` file, `Cache-Control: no-cache, must-revalidate` on `/_app/version.json` and `/service-worker.js`, and `X-Robots-Tag: noindex, nofollow` still present on staging HTML pages (`/`, `/blog/...`, `/shares`, `/share/...`, `/generators/star-system`, `/coverage/`).

---

## 2. Technical Plan (How & Where)

### Verified Codebase Facts & Build/Deploy Flow

1. **Middleware location**: The Cloudflare Pages middleware lives at the repository root: `functions/_middleware.ts` (not `apps/web/functions/_middleware.ts`), with companion files `functions/_robots.ts`, `functions/shares.ts`, and `functions/share/[shareId].ts`.
2. **What `functions/_middleware.ts` actually does** (both responsibilities matter when choosing excludes):
   - Runs `applyHostRobotsPolicy(request.url, response)` (`functions/_robots.ts`) on every request, enforcing `X-Robots-Tag: noindex, nofollow` on non-apex hosts (`staging.codexcryptica.com`, `*.codex-cryptica.pages.dev`, `www.codexcryptica.com`).
   - Runs `collectCrawlerTelemetry(...)` asynchronously via `waitUntil` for potential AI agents, lazily reading `/_internal/route-clusters.json` via `env.ASSETS.fetch(...)` (which bypasses Pages Functions routing and serves the static asset directly).
3. **`@sveltejs/adapter-static` and `_routes.json`**: `apps/web/vite.config.ts` uses `@sveltejs/adapter-static` (`^4.0.1`) with `adapter({ fallback: "index.html", strict: false })`. Inspecting `node_modules/@sveltejs/adapter-static/index.js` confirms it does **not** generate `_routes.json`; it calls `builder.writeClient(assets)` which copies `apps/web/static/` verbatim into `apps/web/build/`. (Cloudflare Pages reads `_routes.json` directly from the root of the deploy output directory and skips auto-generating one when present.)
4. **All four deploy workflows ship `apps/web/build/` (with hidden files / root config files)**:
   - `.github/workflows/deploy.yml`: uploads `apps/web/build/` (`include-hidden-files: true`) as `dist` / `staging-dist`, deploys `dist`.
   - `.github/workflows/promote-to-prod.yml`: downloads `staging-dist` into `dist/`, deploys `dist`.
   - `.github/workflows/coverage-deploy.yml`: downloads `staging-dist`, copies `apps/web/coverage` into `dist/coverage`, deploys `dist`.
   - `.github/workflows/deploy-blog-content.yml`: runs `bun run build`, deploys `apps/web/build`.
   - `wrangler.toml`: `pages_build_output_dir = "dist"`.
   - Placing `_routes.json` in `apps/web/static/_routes.json` therefore ships it across staging, PR previews, production, coverage re-deploys, and blog deploys without touching any workflow or build script.
5. **Audit of `apps/web/build/_app/immutable/`**:
   - `apps/web/build/_app/` contains only `immutable/` and `version.json`.
   - All 2,227 files under `apps/web/build/_app/immutable/` (`assets/`, `chunks/`, `entry/`, `nodes/`, `workers/`) match an 8-character content-hash pattern (including `pdf.worker.min.CIqJB0yW.mjs` and `*.js.map` source maps). No unhashed files live there.
6. **Audit of `apps/web/static/` and `apps/web/build/` non-HTML files**:
   - Note: the current local `apps/web/build/` directory has no `_internal/` directory (it appears not to have run `emit-route-cluster-map.ts`, which runs after `vite build` in `apps/web/package.json` `build` and writes `build/_internal/route-clusters.json`). Verify `/_internal/route-clusters.json` exists after a full `bun run --filter web build`.
   - Non-HTML files co-located inside HTML route directories: `/blog/assets/canvas-announcement.png`, `/blog/feed.xml`, `/answers/feed.xml`, `/adventure-import/prompt.txt`, `/cif-import/prompt.txt`. Using `/blog/*` would wrongly exclude all blog HTML pages! Only `/blog/assets/*` is asset-only.
   - Pure asset directories: `/_app/*`, `/_internal/*`, `/blog/assets/*`, `/images/*`, `/schemas/*`, `/screenshots/*`, `/themes/*`, `/vault-samples/*`.
   - Root static asset/plumbing files: `/favicon.png`, `/logo.png`, `/og-image.png`, `/manifest.webmanifest`, `/service-worker.js`, `/service-worker.js.map`, `/sitemap.xsl`.
   - Crawlable text/XML/Markdown/discovery files kept on middleware: `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/llms-full.txt`, `/feed.xml`, `/blog/feed.xml`, `/answers/feed.xml`, `/adventure-import/prompt.txt`, `/cif-import/prompt.txt`, `/.well-known/*` (`ai-plugin.json`, `openapi.yaml`), `/PRIVACY.md`, `/TERMS.md`, `/851cae8bbfd20e8381ba0b4e0260326c.txt`.
   - Staging/preview-only coverage report: `/coverage/*` (no `_headers` `noindex` rule exists).
   - Legacy GitHub Pages files: `/CNAME`, `/.nojekyll`.
7. **Service worker interaction**: `apps/web/src/service-worker.ts` does not import `$service-worker`'s `files` list, so adding `apps/web/static/_routes.json` does not expand any service-worker precache. `apps/web/src/lib/service-worker/fetch-handler.ts` already handles version-skew HTML fallbacks for `/_app/immutable/*`.

### Exact Rules

#### `apps/web/static/_headers` (addition only)

Add a standalone block separated by blank lines immediately after `/_app/version.json`:

```text
/_app/version.json
  Cache-Control: no-cache, must-revalidate

/_app/immutable/*
  Cache-Control: public, max-age=31536000, immutable
```

Blank lines are mandatory: `apps/web/src/lib/service-worker/lifecycle.test.ts` parses `/_app/version.json` with `/\/_app\/version\.json\s+([^\n]+)(?=\n\n|$)/`, so placing `/_app/immutable/*` directly underneath without `\n\n` would break that test (and Cloudflare's block parsing).

#### `apps/web/static/_routes.json` (new file)

```json
{
  "version": 1,
  "include": ["/*"],
  "exclude": [
    "/_app/*",
    "/_internal/*",
    "/blog/assets/*",
    "/images/*",
    "/schemas/*",
    "/screenshots/*",
    "/themes/*",
    "/vault-samples/*",
    "/favicon.png",
    "/logo.png",
    "/og-image.png",
    "/manifest.webmanifest",
    "/service-worker.js",
    "/service-worker.js.map",
    "/sitemap.xsl"
  ]
}
```

Rule count: 1 include + 15 exclude = **16 rules** (Cloudflare Pages limit: 100 combined). Longest rule: `"/service-worker.js.map"` (**22 characters**; limit: 100). Every rule begins with `/` and uses only trailing prefix wildcards (`/*`), matching Cloudflare Pages' documented syntax where `exclude` takes priority over `include`.

### Architecture & Touchpoints

- **Affected Packages / Files** (4 files total; well within the 15–20 file PR slice budget, single config surface):
  - `apps/web/static/_headers`: add the `/_app/immutable/*` `Cache-Control` rule (1 block, 2 lines + blank separator).
  - `apps/web/static/_routes.json` (new): Cloudflare Pages Function invocation routing config with the exact JSON above.
  - `apps/web/src/lib/service-worker/lifecycle.test.ts`: add test coverage for `/_app/immutable/*` having `public, max-age=31536000, immutable` while keeping existing `/_app/version.json` and `/service-worker.js` negative assertions.
  - `apps/web/src/lib/seo/pages-routing.test.ts` (new, pure validator + contract test; auto-included in vitest `node` project via `"src/lib/seo/**"` in `apps/web/vite.config.ts`): export pure helper `validatePagesRoutesConfig(config)` and `matchesPagesRouteRule(rule, path)` (or reuse the existing matching logic if extracted cleanly — see note below), and validate the shipped `apps/web/static/_routes.json` (resolved via `fileURLToPath` matching `redirects.test.ts`) against Cloudflare limits, `sitemap.xml` paths (reusing `GET` from `routes/sitemap.xml/+server`), `apps/web/static/` entries, HTML/SPA/dynamic route families, and `apps/web/static/_headers` compatibility.
- **Blast-Radius Caller Check** (existing readers of `apps/web/static/_headers`):
  - `apps/web/src/lib/seo/workspace-robots-policy.test.ts`: splits `static/_headers` by `/^(?=\/)/m` and filters blocks containing `X-Robots-Tag:.*noindex`. Unaffected by `/_app/immutable/*` (no `X-Robots-Tag` header on that block). Not auto-selected by `scripts/test-changed.mjs` because only `static/_headers` changes, so list it explicitly in the Verification Gate.
  - `apps/web/src/lib/service-worker/lifecycle.test.ts`: reads `static/_headers` for `/service-worker.js` and `/_app/version.json`. Updated in this PR, so `test:changed` selects it automatically.
  - No code in `apps/`, `packages/`, or `functions/` reads `static/_routes.json` today (verified via `rg`).
  - Shared-helper note (Constitution III): `workspace-robots-policy.test.ts` defines a 7-line `matches(rule, path)` helper for `_headers`. Keep `pages-routing.test.ts` self-contained rather than refactoring `workspace-robots-policy.test.ts` unnecessarily (surgical change; only 2 places).
- **Data Contracts & State Flow**:
  - Static host configuration files copied verbatim into `apps/web/build/` by `@sveltejs/adapter-static`. No Svelte 5 Runes, no store managers, no IndexedDB/OPFS/`localStorage` state, no schema migration.
- **UI Conventions**: Not applicable (no UI changes).

### Key Technical Decisions & Tradeoffs

- **Commit `apps/web/static/_routes.json` rather than generating it post-build**: Unlike `_internal/route-clusters.json` (derived from the discovery registry), the excluded static asset directories are stable, small (15 rules), and auditable in git diff. `adapter-static` copies `static/` verbatim without touching `_routes.json`, and `service-worker.ts` does not precache `$service-worker` `files`.
- **Exclude `/_app/*` instead of listing `/_app/immutable/*` and `/_app/version.json` separately**: Saves a rule and avoids running middleware on app update polls; `/_app/version.json` still gets `Cache-Control: no-cache, must-revalidate` from `_headers`.
- **Exclude `/_internal/*`**: External hits to `/_internal/route-clusters.json` skip the middleware while keeping `X-Robots-Tag: noindex, nofollow` and `Cache-Control: public, max-age=300, must-revalidate` from `_headers`. Internal reads by `functions/_middleware.ts` use `env.ASSETS.fetch(...)`, which is unaffected by `_routes.json`.
- **Exclude `/blog/assets/*`, never `/blog/*`**: `apps/web/build/blog/` mixes prerendered HTML blog posts, `feed.xml`, and `assets/canvas-announcement.png`. Excluding `/blog/*` would silently disable both non-prod `noindex` enforcement and AI crawler telemetry across the entire blog.
- **Keep crawlable text/XML/MD files and `/.well-known/*` on middleware**: `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/llms-full.txt`, `feed.xml`, `prompt.txt`, `PRIVACY.md`, `TERMS.md`, `/.well-known/*`, and the IndexNow key file receive low request volume compared with 150–280 JS/CSS chunks per page load, and keeping them on middleware preserves both AI crawler observability (#2864) and host-aware `X-Robots-Tag` (#6377).
- **Keep `/coverage/*` on middleware**: `coverage-deploy.yml` publishes `dist/coverage/` only on staging and PR previews, and `_headers` has no `/coverage*` `noindex` rule. Excluding it would drop `X-Robots-Tag: noindex, nofollow` from staging/preview coverage reports.
- **Non-prod `X-Robots-Tag` and telemetry caveat for excluded asset directories**: Excluding `/images/*`, `/schemas/*`, `/screenshots/*`, `/themes/*`, `/vault-samples/*`, `/favicon.png`, `/logo.png`, `/og-image.png`, `/manifest.webmanifest`, `/service-worker.js(.map)`, and `/sitemap.xsl` stops both AI crawler telemetry and `functions/_robots.ts` `applyHostRobotsPolicy` on those requests. Static `_headers` cannot match by hostname, so non-prod hosts will omit `X-Robots-Tag: noindex, nofollow` on those raw binary/JSON assets (HTML pages referencing them remain `noindex, nofollow`). This is the intended tradeoff from #6496.
- **Do not add immutable caching to unhashed `static/` files**: Only `/_app/immutable/*` is verified content-hashed.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - Hashed chunk under `/_app/immutable/*` bypasses `functions/_middleware.ts` and is served from Cloudflare Pages static storage with `Cache-Control: public, max-age=31536000, immutable`.
  - `/_app/version.json` and `/service-worker.js` bypass `functions/_middleware.ts` and retain `Cache-Control: no-cache, must-revalidate` from `_headers`.
  - HTML pages, `/shares`, `/share/<id>`, workspace routes (`/vault`, `/oracle`, etc.), `/llms.txt`, `/robots.txt`, `/sitemap.xml`, and `/coverage/*` continue invoking `functions/_middleware.ts`, preserving host-aware `X-Robots-Tag` and crawler telemetry.
- **Negative / Error Path**:
  - `validatePagesRoutesConfig` rejects invalid configs: missing/wrong `version` (`!== 1`), empty `include`, combined rules `> 100`, any rule `> 100` characters, rule missing leading `/`, duplicate rules, or suffix wildcard (e.g. `/*.png`).
  - Test asserts no `exclude` rule matches any path in `sitemap.xml`, `/`, `/blog`, `/blog/introducing-the-canvas`, `/answers/how-do-you-run-a-heist-in-a-tabletop-rpg`, `/generators/heist`, `/shares`, `/share/abc`, `/vault`, `/adventure`, `/adventure-import`, `/cif-import`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`, `/coverage/index.html`, or `/.well-known/ai-plugin.json`.
  - Negative `_headers` checks confirm `/_app/version.json` and `/service-worker.js` do not match `/_app/immutable/*` and carry neither `immutable` nor `max-age=`.
- **Edge Cases**:
  - Missing chunk under `/_app/immutable/*` after a deploy: Cloudflare Pages serves static files directly when present; if absent, `_redirects` (`/* /index.html 200`) still returns HTML, and `fetch-handler.ts` (`isVersionSkewResponse`) converts that to a 404 version-skew response (unchanged from today).
  - Rules with leading/trailing whitespace or duplicate entries in `exclude`: caught by validator test.
  - `/_internal/route-clusters.json` on a fresh deploy: external requests still receive `X-Robots-Tag: noindex, nofollow` from `_headers`, while `functions/_middleware.ts` reads it via `env.ASSETS.fetch(...)`.
  - Notice that `_headers` and `_routes.json` are static host files, so Vitest cannot prove Cloudflare's edge parser directly; a staging `curl -sI` smoke check after merge completes end-to-end verification (Task 6).

### Constitution Check

- **I Library-First**: Static Cloudflare Pages config files; no feature logic belongs in `packages/`.
- **II TDD / X Coverage**: Tests added first covering valid config and malformed/over-broad rule rejection.
- **III Simplicity & YAGNI**: 2 config edits, zero new dependencies, zero build-script changes; reuses existing `_headers` parser pattern and `sitemap.xml` route handler in tests.
- **V Privacy**: Reduces middleware invocations; no new data collection or storage.
- **VIII DI**: Pure validator function accepts config object directly; no hidden global state.
- **XI Karpathy Rules**: Minimal, surgical changes strictly scoped to #6496.
- **XIII Discovery Governance**: No public discovery page added or repositioned; `sitemap.xml` routes verified unexcluded.
- **XIV Bounded Responsibility**: All touched/created files stay well under 500 lines (`_headers` ~60 lines, `_routes.json` ~22 lines, `pages-routing.test.ts` ~150 lines).

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (4 files total: 2 config files, 1 new test file, 1 updated test file).

- [ ] **Task 1: Tests first (TDD)**
  - Create `apps/web/src/lib/seo/pages-routing.test.ts` (resolving paths via `fileURLToPath`, matching `redirects.test.ts`) with:
    - Pure `validatePagesRoutesConfig(config)` and `matchesPagesRouteRule(rule, pathname)` helpers.
    - Success tests against `apps/web/static/_routes.json`: `version === 1`, `include` is `["/*"]`, rule count `<= 100`, rule length `<= 100`, leading `/`, no suffix wildcards, no duplicates; excludes include `/_app/*`, `/_internal/*`, `/blog/assets/*`, `/images/*`, `/schemas/*`, `/screenshots/*`, `/themes/*`, `/vault-samples/*`, and the root static files; every excluded directory contains no `.html` files in `apps/web/static/`.
    - Cross-check tests: no exclude rule matches any URL in `sitemap.xml`, key HTML/blog/generator/answer/workspace/dynamic routes (`/`, `/blog`, `/blog/introducing-the-canvas`, `/shares`, `/share/test-id`, `/vault`, `/adventure-import`, `/cif-import`, `/coverage/index.html`), or discovery/metadata routes (`/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/llms-full.txt`, `/feed.xml`, `/blog/feed.xml`, `/answers/feed.xml`, `/.well-known/ai-plugin.json`, `/PRIVACY.md`, `/TERMS.md`).
    - Negative/failure tests on `validatePagesRoutesConfig`: wrong version, empty `include`, `> 100` combined rules, rule `> 100` chars, missing leading `/`, suffix wildcard `/*.png`, duplicate rule, and an unsafe `exclude: ["/blog/*"]` fixture caught by the HTML-route guard.
  - Update `apps/web/src/lib/service-worker/lifecycle.test.ts` to assert `/_app/immutable/*` sets `Cache-Control: public, max-age=31536000, immutable` while keeping existing `/_app/version.json` and `/service-worker.js` assertions intact.
  - Confirm the new assertions fail before editing `_headers` and `_routes.json`.
- [ ] **Task 2: Update `apps/web/static/_headers`** — Add the standalone `/_app/immutable/*` block (`Cache-Control: public, max-age=31536000, immutable`) with blank lines separating it from `/_app/version.json` and `/_internal/*`.
- [ ] **Task 3: Create `apps/web/static/_routes.json`** — Write the exact 16-rule JSON config specified in Section 2.
- [ ] **Task 4: Build artefact check** — Run `bun run --filter web build` and inspect `apps/web/build/_headers`, `apps/web/build/_routes.json`, and `apps/web/build/_internal/route-clusters.json` (plus confirm `apps/web/build/_app/immutable/` contains only hashed filenames).
- [ ] **Task 5: Local review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate & post-merge staging check** — Run the commands in Section 4. After merging to `staging`, confirm via `curl -sI` that a hashed `/_app/immutable/*` asset returns `Cache-Control: public, max-age=31536000, immutable`, `/_app/version.json` and `/service-worker.js` return `no-cache, must-revalidate`, and staging HTML pages (`/`, `/blog/introducing-the-canvas`, `/shares`, `/share/does-not-exist-000000`, `/generators/star-system`, `/coverage/`) still return `X-Robots-Tag: noindex, nofollow`.

---

## 4. Verification Gate

```bash
# Impacted unit tests (pages-routing.test.ts and lifecycle.test.ts)
bun run test:changed

# Unmodified consumer test of static/_headers (not auto-selected by test:changed)
cd apps/web && bunx vitest run src/lib/seo/workspace-robots-policy.test.ts && cd ../..

# Changed-file lint
bun run lint:changed

# Scoped type-check (apps/web)
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error && cd ../..

# Fallow audit
bun run fallow:audit

# Build output check (verifies static/_headers & static/_routes.json copy into build/ and _internal/route-clusters.json is emitted)
bun run --filter web build
diff -u apps/web/static/_headers apps/web/build/_headers
diff -u apps/web/static/_routes.json apps/web/build/_routes.json
test -f apps/web/build/_internal/route-clusters.json

# Pre-PR review stamp (after codex-review Sweeps 0–8 on git diff origin/staging...HEAD)
bun scripts/codex-review-stamp.mjs
```
