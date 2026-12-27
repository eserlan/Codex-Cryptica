# Perf: Split Render-Blocking Global CSS and Icon Data URIs (#6505) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Issue #6505 reports that `app.*.css` is ~664 KB raw / 71 KB gzip, contains ~395 Iconify SVG rules (~150 KB of inline data URIs), and loads on every page including marketing routes. On the current build at `08b7338` (`apps/web/build/_app/immutable/assets/app.cOYKT22r.css`), the stylesheet is **654,609 B raw / 70,494 B gzip / 52,593 B brotli** (note: an earlier `app.MtpJVEuF.css` build on disk measured 667,330 B raw / 72,042 B gzip / 53,887 B brotli).

Two nuances matter before choosing an implementation:

1. **Production render-blocking status**: [`apps/web/scripts/critical-css.mjs`](../../apps/web/scripts/critical-css.mjs) already runs `critters` with `preload: "media"` (`<link rel="stylesheet" media="print" onload="this.media='all'">`) on prerendered pages with `<head>` during non-PR builds (pushes to `staging`/`main`). PR builds skip it via `SKIP_CRITICAL_CSS=1` ([`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml), lines 318, 395, 404), and the local `apps/web/build/` currently on disk also has no inlined `<style>` tags in `index.html`, `blog.html`, `features.html`, or `generators.html`. Even in production, every marketing page still downloads, parses, and matches the full 655 KB stylesheet asynchronously, and `critters` has to scan it across 1,346 prerendered pages.
2. **Actual byte composition & Tailwind 4 constraints**:
   - **Iconify rules (`@iconify/tailwind4` v1.2.3)**: 397 CSS rules covering **400 class selectors** (3 comma-merged Lucide alias pairs: `grid-3x3`/`grid`, `loader-2`/`loader-circle`, `wand-2`/`wand-sparkles`) = **288,833 B raw (44.1% of the bundle; 288,754 B without the 79 B of alias selectors) / 23,200 B gzip standalone** (full-bundle removal delta: **-24,139 B gzip / -18,646 B brotli**).
     - Inline `url("data:image/svg+xml,...")` payloads: **150,164 B raw** (397 URIs; 0 non-Iconify SVG or other data URIs).
     - Repeated per-rule mask boilerplate (`display:inline-block;width:1em;height:1em;background-color:currentColor;-webkit-mask-*:...;mask-*:...`): **124,658 B raw** (exact savings when deduplicated via `override-only: true` plus one shared rule).
     - Breakdown by set: `lucide` (374 rules, ~269 KB raw), `heroicons` (13 rules, ~9.9 KB raw — **0 used on marketing**), `mdi` (9 rules, ~8.2 KB raw — only `mdi--patreon` used on marketing; `mdi--account-group` is **test-only** from `src/lib/utils/icon.test.ts`), `game-icons` (1 rule, ~1.4 KB raw — `game-icons--western-hat`, used on `(marketing)/generators/+page.svelte`).
   - **Non-icon `@layer utilities` rules**: 327,429 B raw total (`@media`/`@supports` 152,625 B across 494 blocks, including 447 `@supports color-mix` blocks / 69,804 B, `@media (hover:hover)` 38,800 B, `@media min-width` 30,929 B; plain + arbitrary utilities 144,307 B / 2,023 rules; `@tailwindcss/typography` `.prose`/`.not-prose` 30,479 B / 202 rules — used by 57 marketing-reachable files so it cannot leave marketing).
   - **Remaining top-level blocks**: `@layer base` 17,358 B (preflight 6,236 B, `[data-theme=...]` 5,344 B, `.chrome-shield` 2,576 B, `:root`/mobile type scale 2,490 B, other 699 B), `@layer theme` 9,865 B, `@property` (74 rules) 4,713 B, `@layer properties` 3,921 B, unlayered `.prose`/`.seo-md`/`@supports`/mobile input 2,105 B, `@keyframes` (4) 300 B, banner 65 B, `@layer components` 18 B.

#### Exact Byte Breakdown (`app.cOYKT22r.css`, `08b7338`)

| Segment                                                      |       Rules / Count |     Raw (B) | % of Raw |    Standalone Gzip (B) |
| ------------------------------------------------------------ | ------------------: | ----------: | -------: | ---------------------: |
| `@layer utilities` — Iconify rules (`icon-[...]`)            | 397 (400 selectors) |     288,833 |    44.1% |                 23,200 |
| ↳ SVG `data:image/svg+xml` mask URIs                         |                 397 |     150,164 |    22.9% |                      — |
| ↳ Repeated mask/size boilerplate (deduplicatable)            |                 397 |     124,658 |    19.0% |                      — |
| ↳ Selectors, `--svg:` key, braces                            |                 397 |     ~14,011 |     2.1% |                      — |
| `@layer utilities` — `@media` / `@supports` blocks           |                 494 |     152,625 |    23.3% |                 15,475 |
| `@layer utilities` — Plain & arbitrary utilities             |               2,023 |     144,307 |    22.0% |                 19,580 |
| `@layer utilities` — `@tailwindcss/typography` (`.prose`)    |                 202 |      30,479 |     4.7% |                  3,265 |
| `@layer base` (preflight, themes, `.chrome-shield`, `:root`) |                 126 |      17,358 |     2.7% |                  4,410 |
| `@layer theme` (tokens)                                      |                   1 |       9,865 |     1.5% |                  3,028 |
| `@property` declarations                                     |                  74 |       4,713 |     0.7% |                    589 |
| `@layer properties`                                          |                   1 |       3,921 |     0.6% |                    618 |
| Unlayered `.prose`, `.seo-md`, `@supports`, mobile input     |                  15 |       2,105 |     0.3% |                   ~839 |
| `@keyframes`, banner comment, `@layer components`            |                   6 |         383 |     0.1% |                   ~301 |
| **Total (`app.cOYKT22r.css`)**                               |                   — | **654,609** | **100%** | **70,494** (52,593 br) |

_(Note: top-level blocks sum to 654,607 B; remaining 2 B are whitespace/delimiters.)_

### Scope & Boundaries

- **In Scope**:
  - **PR 1 (Low-risk Tailwind 4 + `@iconify/tailwind4` config cleanup)**:
    - Enable `override-only: true` on `@plugin "@iconify/tailwind4"` and add one shared base icon rule in `@layer components` targeting `[class^="icon-["], [class*=" icon-["]`.
    - Switch `@import "tailwindcss"` to `@import "tailwindcss" source(none);` with explicit `@source` and `@source not` exclusions so test files (`*.test.ts`, `*.spec.ts`, `tests/`, `test-utils/` — 1,716 files inside `apps/web/src/`) stop leaking classes such as `mdi--account-group` into production CSS.
    - Remove the dead `@source "../../packages/*/src/**/*.{svelte,ts}";` line (from `apps/web/src/app.css` it resolves to non-existent `apps/packages/*/src/`).
    - Add regression tests verifying `override-only`, shared rule cascade layering, and exclusion of test-only icons.
  - **PR 2 (Post-build / Vite-plugin icon-only CSS split)**:
    - Keep a **single** Tailwind 4 compile (zero duplicated utilities, theme tokens, preflight, or typography).
    - Add a small Vite `generateBundle` plugin under `apps/web/scripts/` (or `apps/web/src/lib/styles/`) that partitions emitted `.icon-[...]` CSS rules (preserving comma-separated alias selectors!) into:
      - **shared/marketing icons** (staying in `app.*.css`): 234 icons found in the `(marketing)` + root `+layout.svelte` + `+error.svelte` closure **union** all icons found across the 1,346 prerendered HTML files (which catches `lucide--git-fork` and `lucide--user-x` re-exported from `seo-features.ts` via `seo-pages.ts`).
      - **app-only icons** (moved to an emitted `app-icons.<hash>.css`): 163 icons (including all 13 `heroicons--*`, 8 of 9 `mdi--*`, and 142 `lucide--*`), loaded statically by `(app)/+layout.svelte` and `(solo)/+layout.svelte`.
    - Fail safe: if a rule cannot be parsed cleanly or an icon is referenced dynamically/outside the marketing-only exclusion proof, keep it in the shared stylesheet rather than risking a missing icon.
    - Add unit tests covering alias-selector preservation, marketing+prerendered union classification, dynamic/unknown-icon fail-safe retention, and malformed CSS error handling.
- **Out of Scope**:
  - Splitting Tailwind's non-icon utilities, `@layer base`, `@layer theme`, or `@tailwindcss/typography` into separate `marketing.css` and `app.css` bundles (see **Deferred Slice 3** under Key Technical Decisions — high complexity, duplicates ~35–40 KB gzip of shared utilities on marketing→app navigation, and touches 21 `@reference` files + 5 test contracts for only ~10–18 KB estimated gzip delta).
  - Refactoring `apps/web/src/lib/config/help-feature-hints.ts` (all 75 icons are actively referenced by `feature-groups.ts` on `/features`).
  - Migrating markup from `icon-[lucide--name]` to `@iconify/tailwind4` preparsed mode (`iconify lucide--name`), which would touch hundreds of templates and violate the repository's documented Iconify convention (`class="icon-[lucide--name] h-4 w-4"`).
  - Changing `apps/web/scripts/critical-css.mjs` `critters` behaviour or CI `SKIP_CRITICAL_CSS` policy.
  - Modifying `apps/web/src/lib/stores/theme.svelte.ts`, `theme-dom.ts`, or any visual styling/theme contrast values.

### Acceptance Criteria

- [ ] **PR 1**: Built `app.*.css` drops repeated Iconify mask boilerplate via `override-only: true` plus one `@layer components` rule, reducing raw CSS by **~124 KB** (~1.7 KB gzip / ~0.8 KB brotli) with zero icon rendering regressions (sizes `w-4 h-4`, colours `text-theme-primary`, display utilities `block`/`hidden` still override defaults).
- [ ] **PR 1**: `app.*.css` no longer contains test-only `mdi--account-group` (from `apps/web/src/lib/utils/icon.test.ts`), and the dead `../../packages/*/src/...` `@source` directive is removed.
- [ ] **PR 1**: All 5 existing `app.css` contract tests and all 21 `@reference ".../app.css"` consumers pass unchanged.
- [ ] **PR 2**: Marketing routes download zero app-only icon rules (`heroicons--*`, `mdi--dice-*`, etc.), saving an additional **~66.7 KB raw / ~8.7 KB gzip / ~6.5 KB brotli** on top of PR 1 (**total vs baseline: ~191 KB raw / -29.2%, ~10.3 KB gzip / -14.7%, ~7.3 KB brotli / -13.9%**).
- [ ] **PR 2**: Navigating to `(app)` or `(solo)` loads `app-icons.*.css` with all 163 app-only icons (including comma-merged Lucide aliases such as `grid-3x3`/`grid`, `loader-2`/`loader-circle`, `wand-2`/`wand-sparkles`) intact.
- [ ] **PR 2**: Navigating from `(marketing)` to `(app)` incurs **zero** duplicate Tailwind utilities, theme tokens, or preflight CSS.
- [ ] **PR 2**: `apps/web/scripts/check-entry-graph.mjs` passes (no regressions on any route gzip budget; `/(marketing)/*` budgets show measured reduction).
- [ ] Both PRs cover success and negative/failure paths in unit tests and pass all impacted-only gates.

---

## 2. Technical Plan (How & Where)

### Realistic Byte Savings Summary (`app.cOYKT22r.css` Baseline: 654,609 B Raw / 70,494 B Gzip / 52,593 B Brotli)

| Strategy                                                        | Marketing CSS Raw |               Raw Delta | Marketing Gzip |             Gzip Delta |          Brotli Delta | App-Only Extra CSS                                  |
| --------------------------------------------------------------- | ----------------: | ----------------------: | -------------: | ---------------------: | --------------------: | --------------------------------------------------- |
| Baseline (current `app.cOYKT22r.css`)                           |         654,609 B |                       — |       70,494 B |                      — |                     — | —                                                   |
| **PR 1**: `override-only: true` + dedup rule                    |         530,193 B | **-124,416 B (-19.0%)** |       68,813 B |   **-1,681 B (-2.4%)** |    **-821 B (-1.6%)** | None (single file)                                  |
| **PR 1 + test `@source not`** (also drops `mdi--account-group`) |        ~529,187 B |             ~-125,422 B |      ~68,600 B |              ~-1,900 B |               ~-900 B | None (single file)                                  |
| Split icons only (no `override-only`) _(reference)_             |         536,750 B |     -117,859 B (-18.0%) |       61,473 B |      -9,021 B (-12.8%) |     -6,895 B (-13.1%) | 117,859 B raw / 10,103 B gz / 8,410 B br            |
| **PR 1 + PR 2**: Split icons + `override-only`                  |     **463,535 B** | **-191,074 B (-29.2%)** |   **60,154 B** | **-10,340 B (-14.7%)** | **-7,300 B (-13.9%)** | 66,677 B raw / 9,346 B gz / 8,082 B br              |
| _Deferred Slice 3_: Full utility split (heuristic upper bound)  |           ~399 KB |                ~-255 KB |         ~50 KB | ~-20 KB _(est. total)_ |                     — | Duplicates ~35–40 KB gz shared utilities on mkt→app |

_(Gzip/brotli deltas above are measured against the full compiled stylesheet, not just isolated icon snippets, except the deferred Slice 3 heuristic. Note: `mdi--account-group` is counted in the 163 non-marketing icons in PR 2, so PR 1+2 combined removes it entirely from both marketing and app CSS.)_

### Architecture & Touchpoints

- **PR 1 — Affected Files (2–3 files)**:
  - `apps/web/src/app.css` (currently 885 lines — exceeds the 500-line review trigger, so changes stay strictly surgical: lines 1–5 `@import`/`@source`/`@plugin` and one shared `@layer components` block, ~12 net lines added):
    - Replace line 1 `@import "tailwindcss";` with `@import "tailwindcss" source(none);`.
    - Keep `@source "./**/*.{svelte,ts,html}";` (relative to `apps/web/src/app.css`), remove dead `@source "../../packages/*/src/**/*.{svelte,ts}";`, and add:
      - `@source not "./**/*.{test,spec}.{ts,js}";`
      - `@source not "./**/tests/**";`
      - `@source not "./**/test-utils/**";`
        _(Verified via Tailwind 4.3.5 `compile()`: `source(none)` + `@source` + `@source not` is supported natively and prevents auto-detection from re-including negated test files. Note: the 10 hex-crawl terrain icons from `packages/hex-crawl-engine` are already safelisted in `apps/web/src/lib/components/map/hex-crawl/hex-crawl-view.ts` lines 15–17; verify no other `packages/*/src` file holds unsafelisted `icon-[...]` tokens — current scan found 0.)_
    - Replace `@plugin "@iconify/tailwind4";` with `@plugin "@iconify/tailwind4" { override-only: true; }`.
    - Add one `@layer components` rule so Tailwind utilities (`w-4`, `h-4`, `block`, `hidden`, `bg-theme-primary`) always override defaults:
      ```css
      @layer components {
        [class^="icon-["],
        [class*=" icon-["] {
          display: inline-block;
          width: 1em;
          height: 1em;
          background-color: currentColor;
          -webkit-mask-image: var(--svg);
          mask-image: var(--svg);
          -webkit-mask-repeat: no-repeat;
          mask-repeat: no-repeat;
          -webkit-mask-size: 100% 100%;
          mask-size: 100% 100%;
        }
      }
      ```
      _(Wait to verify in PR 1 whether `[class^="icon-["], [class*=" icon-["]` needs no conflict with existing line 667 `[class^="icon-"], [class*=" icon-"] { transition: color 0.3s ease; }` — they compose cleanly, and `icon-[` avoids matching unrelated `icon-custom-*` classes.)_
  - `apps/web/src/app.css.test.ts`: Add assertions covering `source(none)`, `@source not` test exclusions, absence of dead `../../packages`, `override-only: true`, and `@layer components` placement (not `@layer utilities` or unlayered).
  - _(Optional check)_ `apps/web/src/lib/utils/icon.test.ts`: Keep unchanged — verify after `bun run build` that `mdi--account-group` is no longer emitted in `app.*.css`.

- **PR 2 — Affected Files (~6–8 files)**:
  - `apps/web/scripts/split-icon-css.mjs` (new, pure helper module + unit tests):
    - Parses balanced CSS rules inside `@layer utilities` (handling CSS backslash escapes and quoted `data:image/svg+xml` URIs — never a naive `[^}]*` regex, which mishandles comma-separated Lucide alias rules).
    - Classifies each icon selector against a **marketing/shared icon allowlist** built from:
      1. Static + dynamic import closure of `src/routes/+layout.svelte`, `src/routes/+error.svelte`, and all non-test files under `src/routes/(marketing)/` (resolving `#lib/*`, `$lib/*`, relative `.js`→`.ts` ESM imports, and `export { ... } from` re-exports such as `seo-pages.ts` → `seo-features.ts`).
      2. Optional cross-check union with `build/` prerendered HTML icons when present, OR a small checked-in safelist/contract test verifying all prerendered HTML `icon-[...]` tokens are in the marketing/shared CSS!
      3. Any icon referenced in `admin/`, `cif/`, `test/` (currently **0** `icon-[` matches), `NotificationToast.svelte`, `FeedbackHost.svelte`, or `FeedbackDialog.svelte` stays in shared.
      4. Rules with comma-separated alias selectors (e.g. `.icon-\[lucide--grid-3x3\],.icon-\[lucide--grid\]`) stay in shared if **any** selector in the group is shared/marketing; otherwise the entire intact rule moves to app-only.
    - Returns `{ sharedCss, appIconsCss, movedCount, keptCount, warnings }`.
  - `apps/web/scripts/split-icon-css.test.js` (new): Tests single-selector split, comma-merged alias rule preservation (both all-app and mixed shared+app cases), quoted SVG data URIs with special characters, fail-safe retention when a rule cannot be classified, and error/empty-input handling.
  - `apps/web/scripts/vite-plugin-icon-split.mjs` (new, thin Vite plugin):
    - Hooks Vite `generateBundle` on **production client builds only** (`apply: "build"` so `dev` HMR and `vitest` are untouched).
    - Strips app-only icon rules from the emitted `app.*.css` asset and emits `app-icons.<hash>.css` via `this.emitFile` — OR writes `app-icons.css` linked directly by a virtual import (`virtual:codex-app-icons`) from `apps/web/src/routes/(app)/+layout.svelte` and `apps/web/src/routes/(solo)/+layout.svelte` so SvelteKit automatically injects the `<link rel="stylesheet">` and manifest entry on `(app)` and `(solo)` routes (and never on `(marketing)`).
    - **Implementation detail to verify during PR 2**: Vite runs `generateBundle` after CSS extraction; emitting a new asset without SvelteKit manifest wiring will not auto-load it. The clean SvelteKit-native pattern is either:
      - **(Preferred)** Pre-compute/generate `apps/web/src/routes/(app)/+layout.svelte` & `(solo)/+layout.svelte`'s virtual/generated CSS module during `buildStart` / `transform` (wait: Tailwind output isn't ready until after `@tailwindcss/vite` transforms `app.css`), OR
      - **Post-CSS-transform hook / Vite `transform` on `virtual:codex-app-icons.css`** using `@iconify/utils`'s `getIconsCSSData` (already installed in `node_modules` via `@iconify/tailwind4`) for the app-only icons, paired with a build-time check ensuring `@iconify/tailwind4` in `app.css` only emits marketing/shared icons (no! Remember Test 1/2/3 below — Tailwind 4 cannot scope `@iconify/tailwind4` separately from utilities!).
      - **Therefore, the cleanest zero-duplication wiring in SvelteKit is**: keep an empty marker import `import "virtual:codex-app-icons.css";` in `(app)/+layout.svelte` and `(solo)/+layout.svelte` (so Vite creates a real CSS chunk wired into SvelteKit's manifest for `(app)` and `(solo)`), then in `generateBundle` move the app-only icon rules from `app.*.css` into that emitted CSS asset! Verify hash/manifest integrity and `check-entry-graph.mjs` (plus `critical-css.mjs` handling of 2 `<link rel="stylesheet">` tags on app routes if applicable) during PR 2!
  - `apps/web/vite.config.ts`: Register the Vite plugin (gated off when `process.env.VITEST` is set, matching line 106 `tailwindcss()`).
  - `apps/web/src/routes/(app)/+layout.svelte` & `apps/web/src/routes/(solo)/+layout.svelte`: Import `virtual:codex-app-icons.css` (1 line each).
  - `apps/web/scripts/check-entry-graph.mjs`: Update `ROUTE_GZIP_BUDGETS_KB` comments/values only if tightened intentionally after measuring the build.
  - `apps/web/src/routes/admin/**`, `cif/**`, `test/**`: Confirmed to contain 0 `icon-[` references today; add a guard note/test so future icons added there either stay in shared or import `virtual:codex-app-icons.css`.

- **Blast-Radius Caller Check (Mandatory Overlay Guardrail #11)**:
  - **Direct `src/app.css` readers in tests** (all 5 must stay green):
    1. `apps/web/src/app.css.test.ts` (checks `.prose` after `@layer utilities`, mobile type tokens, `--chrome-accent` contrast, `--chrome-danger`, `@theme` token sources)
    2. `apps/web/src/lib/styles/chrome-shield.test.ts` (checks `.chrome-shield` selector & `!important` fonts)
    3. `apps/web/src/lib/theme/first-paint-contract.test.ts` (checks 7 `--chrome-*` vars in `neutral-light` / `neutral-dark` blocks)
    4. `apps/web/src/lib/stores/theme.test.ts` (checks `.marketing-layer` wash opacity)
    5. `apps/web/src/lib/components/map/hex-crawl/HexJourneyControls.test.ts` (reads CSS rule selector from `src/app.css`)
  - **21 `@reference ".../app.css"` Svelte consumers** (untouched because `app.css` remains the single `@theme` source):
    - Routes: `(marketing)/responsible-ai-worldbuilding/+page.svelte`, `(marketing)/blog/[slug]/+page.svelte`, `(marketing)/blog/+page.svelte`, `(marketing)/changelog/+page.svelte`, `(app)/dice/+page.svelte`, `(app)/import/+page.svelte`
    - Components: `quicknote/SessionJournalView.svelte`, `vtt/VTTChatCard.svelte`, `random/{SourceHeading,ResolutionChain,DeckUseView,TableUseView,ExportDialog,SourceResultMessage,DeckView,SourceIdentityFields,TableEditor,CardEditor,TableRoller}.svelte`, `search/SearchModal.svelte`, `dice/PlayToolsVault.svelte`
  - **Build & CI scripts**:
    - `apps/web/scripts/check-entry-graph.mjs` (reads static CSS files in `.svelte-kit/output/client/.vite/manifest.json` — compatible with multi-CSS entries, and checks `ROUTE_GZIP_BUDGETS_KB`).
    - `apps/web/scripts/critical-css.mjs` (operates on all `<link rel="stylesheet">` tags via `critters`; verify `app-icons.*.css` is never emitted onto marketing HTML, and check `index.html` when both exist — wait: `index.html` is `/(app)` so it legitimately needs both `app.*.css` and `app-icons.*.css`).
    - `apps/web/src/lib/utils/icon.ts` and `apps/web/src/lib/utils/icons.ts` (dynamic `icon-[${...}]` helpers — verify callers still find their CSS rules in either shared or app-only sheet; `getIconClass` has 0 static literal `prefix:name` calls in source, meaning icons come from runtime strings/data/frontmatter such as category icons in `CategorySettings.svelte` or `help-feature-hints.ts`).
  - **Root & group layouts importing `app.css`**:
    - `apps/web/src/routes/+layout.svelte`, `(marketing)/+layout.svelte`, `(app)/+layout.svelte`, `(solo)/+layout.svelte`.

- **Data Contracts & State Flow**:
  - Pure build-time CSS transformation. Zero runtime state, zero Svelte 5 Runes changes, zero IndexedDB/OPFS/`localStorage` persistence, zero schema or migration changes, zero Oracle store changes.
- **UI Conventions**:
  - Preserves `class="icon-[lucide--name] h-4 w-4"` across every component (Constitution / `AGENTS.md` icon rule).
  - Preserves all Tailwind 4 semantic tokens (`text-theme-primary`, `bg-theme-surface`, `--chrome-*`).
  - `override-only` base rule sits in `@layer components`, lower than `@layer utilities`, so utility overrides keep identical behaviour.

### Key Technical Decisions & Tradeoffs

1. **What Tailwind 4 + `@iconify/tailwind4` ACTUALLY allow (verified empirically against Tailwind 4.3.5 `compile()`)**:
   - **No plugin-only CSS entry without duplicating utilities**: `@plugin "@iconify/tailwind4";` without `@import "tailwindcss/utilities"` or `@tailwind utilities` emits **0 rules (66 B comment only)** because `@iconify/tailwind4` uses `matchComponents`, which materialises only when utilities are emitted. Adding `@tailwind utilities` in a second CSS entry duplicates every shared utility in that `@source` scope.
   - **No simple folder-based `@source` split**: Static import tracing shows **1,477 marketing-reachable files** vs **2,485 app-reachable files**, with **923 shared files** (62.5% of marketing's module graph). `help-feature-hints.ts` (75 icons, all 75 referenced in `feature-groups.ts`), `generator-catalogue.ts` (48 icons), `explore-sections.ts` (26 icons), and `seo-features.ts` (re-exported via `seo-pages.ts`) are genuinely used on marketing routes. Consequently, **234 of 397 icons** (58.9%) belong on marketing and only **163** are app-only.
   - **`override-only: true` works cleanly in Tailwind 4.3.5**: Verified via `compile()` — emits only `.icon-\[set--name\] { --svg: url("data:image/svg+xml,..."); }`, cutting **124,416 B raw (-19.0%)** with zero markup changes (unlike `preparsed` mode, which requires changing every element to `iconify lucide--name`).
   - **`@import "tailwindcss" source(none);` + `@source not` works cleanly in Tailwind 4.3.5**: Prevents Tailwind's automatic repo scan from re-including negated test files.
2. **Why PR 1 is recommended first, PR 2 second, and Slice 3 (full utility split) is deferred**:
   - PR 1 is a ~15-line surgical change to `app.css` + tests: removes 19% of raw CSS and eliminates test-file leakage with virtually zero maintenance cost.
   - PR 2 recovers the remaining **~8.7 KB gzip / ~6.5 KB brotli** of app-only icon data on marketing with **zero** utility duplication, at the cost of a small, well-tested Vite build plugin (`generateBundle`) and a static marketing-icon closure scan (plus keeping a fail-safe for dynamic `getIconClass` strings). Given #6505's **Low–Medium** impact rating, implementers may ship PR 1 alone if the extra ~8.7 KB gzip does not justify maintaining the Vite plugin (Constitution III: Simplicity & YAGNI).
   - **Deferred Slice 3 (full utility split into `marketing.css` + `app.css`)**: A rough upper-bound heuristic found ~880 plain/arbitrary non-icon utility rules (~64.7 KB raw / ~9.7 KB gzip standalone, excluding overlapping `@media`/`@supports` blocks) appearing only in the app module graph. Splitting them via separate Tailwind entrypoints forces downloading ~35–40 KB gzip of shared utilities/preflight/typography twice on marketing→app navigation and risks breaking 21 `@reference` files and 5 contract tests. Revisit only if real in-browser LCP profiling after PR 1+2 shows CSS parsing/transfer is still a bottleneck.
3. **Why Constitution XIV (Bounded Responsibility) matters here**:
   - `apps/web/src/app.css` is already 885 lines and `apps/web/scripts/check-entry-graph.mjs` is 496 lines. PR 2 puts all parsing and classification in a dedicated `split-icon-css.mjs` helper and thin `vite-plugin-icon-split.mjs`, keeping existing files bounded.
4. **Why we do NOT duplicate `app.css` without checking `vite` manifest hashing**:
   - Mutating `app.*.css` in `generateBundle` changes its byte content; verify whether the asset filename hash needs renaming (or prefer mutating before final hashing if feasible) so immutable caching (`/_app/immutable/assets/`) never serves stale CSS bytes under an old hash after a split-rule change. If mutating post-hash in `generateBundle`, re-check whether `manifest.json`, JS/CSS references, and HTML `<link>` tags still match the final filename (or emit fresh hashed assets and update references consistently — better: test this explicitly against a real `bun run build` and `critical-css.mjs`!).

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - PR 1: Every `icon-[...]` element renders with identical dimensions, colour inheritance, mask positioning, and utility overrides (`w-*`, `h-*`, `bg-*`, `block`, `hidden`, `animate-spin`). `mdi--account-group` is absent from built CSS.
  - PR 2: Marketing prerendered HTML pages render all 234 marketing/shared icons (including `lucide--git-fork`, `lucide--user-x`, `game-icons--western-hat`, `mdi--patreon`) while omitting the 163 app-only icons (`heroicons--*`, `mdi--dice-*`, etc.). App routes (`/(app)`, `/(solo)`) receive both `app.*.css` and `app-icons.*.css`.
- **Negative / Error Path**:
  - **Malformed / unparseable CSS rule inside `@layer utilities`**: `split-icon-css.mjs` must never emit truncated CSS or drop unrecognised declarations; it logs a warning and leaves the rule in `sharedCss` (or throws on unbalanced braces in strict unit-test mode so CI catches corruption).
  - **Missing `virtual:codex-app-icons.css` placeholder asset during `generateBundle`**: Plugin fails the build with an explicit error rather than silently dropping the 163 app-only icons.
  - **Icon-name hash/cache mismatch**: Build test verifies immutable asset contents differ cleanly and HTML references point to the emitted hashed files (no 404 or stale hash).
  - **Missing dynamic icon (`getIconClass(...)` at runtime)**: Custom/stored entity icons in `(app)` live in `app-icons.*.css`; on `(marketing)` routes, if any dynamic icon ever originates from CMS/content data outside the static graph, the prerendered-HTML audit test fails loudly so the icon is added to the shared allowlist.
- **Cancellation / Edge Cases**:
  - **Comma-merged Lucide alias rules** (3 confirmed: `grid-3x3`/`grid`, `loader-2`/`loader-circle`, `wand-2`/`wand-sparkles`): Move atomically as a complete rule; if _any_ selector in the comma list is marketing/shared, keep the entire rule in `sharedCss`.
  - **Quoted `data:image/svg+xml` containing special characters** (`;`, `:`, `{`, `}`, `'`, `\`) and CSS escapes (`\.icon-\[...\]`): Lexer must respect backslash escapes _outside_ quotes as well as inside quotes.
  - **Empty app-only icon set** (e.g. test fixture where all icons are shared): Emit an empty CSS comment (or skip injection cleanly) without crashing.
  - **`dev` / `vitest` modes**: Plugin sets `apply: "build"` and is skipped when `process.env.VITEST` is truthy, so local HMR and unit tests see all icons immediately without split rebuild lag.
  - **Test-file exclusions vs. `packages/`**: Verify `packages/hex-crawl-engine` icons (all 10) remain emitted via `hex-crawl-view.ts` comment safelist after removing the dead `../../packages/*/src/...` `@source` line.
  - **Route groups without `+layout.svelte` (`admin/`, `cif/`, `test/`)**: Currently 0 `icon-[` occurrences; if an icon is added later, the build guard flags it unless it is either in shared CSS or the route imports `virtual:codex-app-icons.css`.

---

## 3. Tasks & Execution Sequence (When)

### PR 1: Deduplicate Iconify Boilerplate & Exclude Test Sources (`<= 3` files)

- [ ] **Task 1.1: Tests first** — Extend `apps/web/src/app.css.test.ts` with failing tests asserting:
  - `@import "tailwindcss" source(none);` and `@source not` test exclusions are present, and dead `../../packages/*/src/` is absent;
  - `@plugin "@iconify/tailwind4"` sets `override-only: true`;
  - `[class^="icon-["], [class*=" icon-["]` common mask rule sits inside `@layer components` (not unlayered, not `@layer utilities`);
  - negative check: test fails if the shared mask rule is placed in `@layer utilities` or omits `mask-image: var(--svg)`.
- [ ] **Task 1.2: Implement `app.css` update** — Update lines 1–5 and add the `@layer components` base icon rule in `apps/web/src/app.css`.
- [ ] **Task 1.3: Build verification & visual sanity check** — Run `cd apps/web && bun run build` (with `SKIP_CRITICAL_CSS=1` to check raw CSS quickly, plus inspect `app.*.css` confirming: ~125 KB raw reduction, `mdi--account-group` absent, all 10 `hex-crawl-view.ts` icons present, and icon `w-4 h-4` / `text-theme-primary` override correctly in browser or component smoke check).
- [ ] **Task 1.4: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and run `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 1.5: Verification gate** — Run the commands in Section 4.

### PR 2: Post-Build Marketing vs. App Icon-Only CSS Split (`~7` files, optional after reviewing PR 1 ROI)

- [ ] **Task 2.1: Tests first** — Add `apps/web/scripts/split-icon-css.test.js` covering:
  - happy path: marketing icons stay in `sharedCss`, app-only icons move to `appIconsCss`, preserving exact bytes;
  - comma-merged alias rule preservation (all-app moves together; mixed shared+app stays in shared);
  - SVG data URIs containing escaped characters and quotes;
  - negative/failure paths: unbalanced CSS braces throw/fail safely, unknown/unclassified rule stays in `sharedCss`, empty app-only set returns valid empty output, missing virtual placeholder asset errors the build plugin;
  - static closure helper resolves `export { ... } from` re-exports (regression test for `seo-pages.ts` → `seo-features.ts`).
- [ ] **Task 2.2: Implement `split-icon-css.mjs`** — Pure parser, import-graph + re-export scanner (with prerendered-HTML icon check), and CSS splitter in `apps/web/scripts/split-icon-css.mjs`.
- [ ] **Task 2.3: Implement `vite-plugin-icon-split.mjs` & wire layouts** — Thin `apply: "build"` plugin wired in `apps/web/vite.config.ts` (skipped under `VITEST`), plus `import "virtual:codex-app-icons.css";` in `apps/web/src/routes/(app)/+layout.svelte` and `apps/web/src/routes/(solo)/+layout.svelte`. Verify immutable content-hash correctness across HTML `<link>` tags and SvelteKit's `.vite/manifest.json`!
- [ ] **Task 2.4: Build-time prerendered HTML guard** — Verify after full `bun run build` (including `check-entry-graph.mjs` and `critical-css.mjs` on a sample run) that:
  - 100% of `icon-[...]` tokens in `apps/web/build/**/*.html` (outside `_app/`) exist in `app.*.css`;
  - `app-icons.*.css` is never linked from marketing HTML and IS linked from `(app)` / `(solo)` routes;
  - `admin/`, `cif/`, and `test/` contain 0 app-only icon references;
  - marketing gzip total drops by ~10.3 KB vs baseline (~8.7 KB vs PR 1).
- [ ] **Task 2.5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and run `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 2.6: Verification gate** — Run the commands in Section 4.

---

## 4. Verification Gate

```bash
bun run test:changed
# Impacted app.css consumer tests (run explicitly if not auto-selected by test:changed):
cd apps/web && bunx vitest run \
  src/app.css.test.ts \
  src/lib/styles/chrome-shield.test.ts \
  src/lib/theme/first-paint-contract.test.ts \
  src/lib/stores/theme.test.ts \
  src/lib/components/map/hex-crawl/HexJourneyControls.test.ts
# For PR 2, also run the new splitter tests and build check:
# cd apps/web && bunx vitest run scripts/split-icon-css.test.js && bun run build
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
