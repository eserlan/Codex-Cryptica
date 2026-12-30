# Serve Answers Metadata via Server Load (`#6499`) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

On every prerendered `/answers/[slug]` page, `apps/web/src/lib/content/answers/discover-metadata.vite.ts` eagerly globs all 218 `pages/metadata/*.ts` modules via `import.meta.glob(..., { eager: true })`, producing **218 metadata chunks (305.91 KiB gzip)** plus a **7.40 KiB gzip** `metadata-registry` hub chunk (`BJN0VlsG.js`) inside the route's **570.88 KiB gzip / 279-chunk** client entry graph (budget: **575 KiB**). Because `apps/web/src/routes/(marketing)/answers/[slug]/+page.ts` is a universal load, the browser also receives `loader.ts` (218 `dynamicImports` entries) and runs `AnswerConfigSchema.parse` via Zod during client hydration/navigation, even though all 218 answer pages are statically prerendered at build time.

Moving the load function into `+page.server.ts` is necessary, **but not sufficient on its own**: two client-side imports on `/answers/[slug]` (`+page.svelte` line 6 and `json-ld.ts` line 4) still import the 3-line pure helper `answerPath` from `metadata-registry.ts`, which statically pulls in all 218 metadata chunks regardless. Decoupling `answerPath` into a runtime-import-free `path.ts` module is required for the eager glob to actually drop out of the `/answers/[slug]` client bundle.

### Scope & Boundaries

- **In Scope**:
  - Replace `apps/web/src/routes/(marketing)/answers/[slug]/+page.ts` with `+page.server.ts`, preserving `export const prerender = true`, `entries()`, and `load`.
  - Extract `answerPath` into a zero-runtime-import module `apps/web/src/lib/content/answers/path.ts`, re-export it from `metadata-registry.ts` for backwards compatibility, and switch `json-ld.ts` and `answers/[slug]/+page.svelte` to import it from `path.ts`.
  - Add server-load unit tests covering valid slugs, `entries()` parity, unknown-slug `404`, and schema-invalid / mismatched-slug failure paths.
  - Add a `/answers/[slug]` route-specific denylist in `apps/web/scripts/check-entry-graph.mjs` (plus tests in `check-entry-graph.test.js`) blocking `discover-metadata.vite.ts`, `answers/pages/metadata`, `answers/metadata-registry.ts`, `answers/pages/related.ts`, and `answers/loader.ts`.
  - Measure the rebuilt `/(marketing)/answers/[slug]` gzip total and chunk count, and lower `ROUTE_GZIP_BUDGETS_KB["/(marketing)/answers/[slug]"]` accordingly (~17% headroom above the measured baseline).
  - Verify prerendered HTML, SvelteKit `__data.json` output, and `bun scripts/discovery-audit.mjs` remain clean.
- **Out of Scope**:
  - Moving `/(marketing)/answers` (`node33`: 545.17 KiB gzip / 265 chunks, 218 metadata chunks) to `+page.server.ts` and decoupling `answers/+page.svelte` (`getAnswerSummary`) and `categories.ts` (`answerSummaries`). Documented below as Follow-up A.
  - Decoupling `/(marketing)/my-stuff` (`node55`: 551.25 KiB gzip / 268 chunks) and `/(marketing)/explore` (`node42`: 847.86 KiB gzip / 283 chunks) from `metadata-registry.ts` / `pages/metadata`. Documented below as Follow-up B.
  - Deleting `discover-metadata.vite.ts` or removing the `#answers-metadata` Vite alias (still required by `/answers`, `/my-stuff`, and `/explore`).
  - Removing the remaining **78.70 KiB gzip** Zod/`packages/schema` chunks (`BNAMMV29.js` 51.10 KiB + `DvfRBgT7.js` 27.60 KiB) pulled into `/answers/[slug]` independently by `public-theme.svelte.ts` (`import { THEMES } from "schema"`) and `labels.ts` (`import { z } from "zod"`). Documented below as Follow-up C.
  - Changing `ShareButton.svelte` / `GeneratorShareModal.svelte` (`to05ZLUT.js`, 3.27 KiB gzip).
  - Modifying `scripts/sync-answers.ts`, `scripts/generate-sitemap.mjs`, `scripts/discovery-audit.mjs`, `apps/web/src/routes/sitemap.xml/+server.ts`, `apps/web/src/lib/seo/editorial-feed.ts`, `apps/web/src/lib/content/discovery/*`, or any individual answer page/metadata content file.
  - Any schema, storage, persistence, URL path, SEO metadata, or JSON-LD output changes.

### Acceptance Criteria

- [ ] `apps/web/src/routes/(marketing)/answers/[slug]/+page.ts` is removed and replaced by `+page.server.ts` exporting `prerender = true`, `entries`, and `load`.
- [ ] All 218 answer HTML pages continue to prerender under `apps/web/build/answers/*.html`, along with SvelteKit's prerendered `__data.json` payloads for client-side navigation.
- [ ] In the production client manifest for `/(marketing)/answers/[slug]`, there are **0** references to `answers/pages/metadata/*`, `discover-metadata.vite.ts`, `metadata-registry.ts`, `pages/related.ts`, or `loader.ts` (and `node34.dynamicImports` no longer lists the 218 full answer body modules).
- [ ] Measured compressed size for `/(marketing)/answers/[slug]` drops by ~313 KiB gzip (from **570.88 KiB / 279 chunks** to roughly **~250–258 KiB / ~60 chunks**), and `ROUTE_GZIP_BUDGETS_KB["/(marketing)/answers/[slug]"]` is lowered from `575` to `ceil(measured_KiB * 1.17)` rounded cleanly.
- [ ] `check-entry-graph.mjs` fails if any answer metadata registry, Vite glob, `pages/related.ts`, or `loader.ts` module re-enters the static closure of `/(marketing)/answers/[slug]`.
- [ ] `answerPath` continues to work identically for all existing callers importing from `metadata-registry.ts`, and `json-ld.ts` / `answers/[slug]/+page.svelte` produce identical canonical URLs and JSON-LD.
- [ ] Unit tests cover both success paths (`entries()`, valid slug `load()`, `answerPath`) and failure paths (unknown slug `404`, mismatched/missing export in loader, invalid answer schema rejecting loudly).
- [ ] `bun scripts/discovery-audit.mjs` exits `0` with no new findings.

---

## 2. Technical Plan (How & Where)

### Baseline Measurements (Current Production Build in `apps/web/build`)

Measured directly from `.svelte-kit/output/client/.vite/manifest.json` and `apps/web/build`:

| Route                                            | Total gzip | JS gzip / chunks | CSS gzip / files | `pages/metadata/*` chunks | `pages/metadata/*` gzip |  Budget |
| :----------------------------------------------- | ---------: | ---------------: | ---------------: | ------------------------: | ----------------------: | ------: |
| `/(marketing)/answers/[slug]` (`node34`)         | 570.88 KiB | 500.92 KiB / 279 |    69.96 KiB / 1 |                       218 |              305.91 KiB | 575 KiB |
| `/(marketing)/answers` (`node33`, out of scope)  | 545.17 KiB | 475.21 KiB / 265 |    69.96 KiB / 1 |                       218 |              305.91 KiB |    none |
| `/(marketing)/my-stuff` (`node55`, out of scope) | 551.25 KiB | 481.28 KiB / 268 |    69.96 KiB / 1 |                       218 |              305.91 KiB |    none |
| `/(marketing)/explore` (`node42`, out of scope)  | 847.86 KiB | 777.90 KiB / 283 |    69.96 KiB / 1 |                       218 |              305.91 KiB |    none |

Exact static import edges on `/(marketing)/answers/[slug]` (`node34`) leading to the eager glob (`_BJN0VlsG.js`, **7.40 KiB gzip**, which statically imports all 218 metadata chunks = **305.91 KiB gzip**):

1. `answers/[slug]/+page.ts` → `metadata-registry.ts` (`getAllAnswerSlugs`, `getRelatedAnswerSummaries`) → `pages/metadata.ts` & `pages/related.ts` → `#answers-metadata` (`discover-metadata.vite.ts`). Also imports `loader.ts` → `pages/related.ts` → `#answers-metadata`, plus `218` `dynamicImports` entries and `schema.ts`.
2. `answers/[slug]/+page.svelte:6` → `metadata-registry.ts` (`answerPath`) → `#answers-metadata`.
3. `answers/json-ld.ts:4` → `metadata-registry.ts` (`answerPath`) → `#answers-metadata` (currently Rollup co-locates `json-ld.ts` and `community-aggregates.ts` into shared chunk `CN5kbjpA.js`, so both `node33` and `node34` hit `BJN0VlsG.js` via `CN5kbjpA.js`).

Every other component imported by `answers/[slug]/+page.svelte` was traced and does **not** import answer metadata: `AnswerAsideNav.svelte` (type-only `AnswerConfig`), `PublicLabelChip.svelte` (`labels.ts` + `base-path.ts`), `ShareButton.svelte` (`generator-share-flow.svelte.ts` + `GeneratorShareModal.svelte`), `UsefulnessFeedback.svelte` (`UIPersistence` + `community-aggregates.ts`), `PointCrawlWorkedExampleDiagram.svelte`, `inline-links.ts`, `SeoHead.svelte`, `PublicPageContainer.svelte`, `marketing-shell.ts`, `public-theme.svelte.ts`, `theme-bootstrap.ts`, and analytics helpers.

Note on Zod: `node34` currently imports `BNAMMV29.js` (**51.10 KiB gzip**, `zod/v4/classic/compat.js` + `packages/schema/src/*`) and `DvfRBgT7.js` (**27.60 KiB gzip**, `zod/v4/core/*`) via **three** direct edges: `loader.ts`/`schema.ts` (removed by this PR), `public-theme.svelte.ts` (`import { THEMES } from "schema"`), and `labels.ts` (`import { z } from "zod"`). Removing `+page.ts` eliminates `AnswerConfigSchema.parse` execution and `schema.ts` on the client, **not** those two shared Zod chunks (see Follow-up C).

### Architecture & Touchpoints

- **Affected Files (PR 1 — 8–9 files, single surface)**:
  - `apps/web/src/lib/content/answers/path.ts` (**new**): Exports `answerPath(answer: Pick<AnswerSummary, "slug" | "seo">): string` using `import type { AnswerSummary } from "./schema"` (zero runtime imports).
  - `apps/web/src/lib/content/answers/metadata-registry.ts`: Replace the inline `answerPath` definition with `export { answerPath } from "./path";` so every existing caller keeps working unchanged.
  - `apps/web/src/lib/content/answers/json-ld.ts`: Change line 4 from `import { answerPath } from "./metadata-registry";` to `import { answerPath } from "./path";`.
  - `apps/web/src/routes/(marketing)/answers/[slug]/+page.svelte`: Change line 6 from `import { answerPath } from "#lib/content/answers/metadata-registry.js";` to `import { answerPath } from "#lib/content/answers/path.js";`. (File is 733 lines — do not grow it; this is a single-line import swap, respecting Constitution XIV.)
  - `apps/web/src/routes/(marketing)/answers/[slug]/+page.server.ts` (**new**): Replaces `+page.ts` with `PageServerLoad` / `EntryGenerator`, keeping `export const prerender = true`, `entries()`, and `load`.
  - `apps/web/src/routes/(marketing)/answers/[slug]/+page.ts` (**delete**).
  - `apps/web/src/routes/(marketing)/answers/[slug]/page.server.test.ts` (**new**): Tests `prerender`, `entries()`, valid `load()`, unknown-slug `404`, and `loadAnswer` failure paths (invalid schema / mismatched slug / missing export).
  - `apps/web/scripts/check-entry-graph.mjs`: Add `ANSWER_DETAIL_ROUTE_DENYLIST` (extending `MARKETING_ROUTE_DENYLIST` with `"discover-metadata.vite.ts"`, `"answers/pages/metadata"`, `"answers/metadata-registry.ts"`, `"answers/pages/related.ts"`, and `"answers/loader.ts"`), apply it only to `"/(marketing)/answers/[slug]"` in `MARKETING_ROUTE_CHECKS`, and lower `ROUTE_GZIP_BUDGETS_KB["/(marketing)/answers/[slug]"]` from `575` based on the measured post-build output.
  - `apps/web/scripts/check-entry-graph.test.js`: Verify `ANSWER_DETAIL_ROUTE_DENYLIST` catches each forbidden module when statically imported and passes on a clean `/answers/[slug]` graph.

### Blast-Radius Caller Check

All callers across `apps/`, `packages/`, and `scripts/` were checked via `rg`:

- **Unaffected callers of `metadata-registry.ts` (`answerPath` preserved via re-export; other exports untouched)**:
  - `apps/web/src/routes/(marketing)/answers/+page.ts` (`getIndexableAnswerSummaries`) and `+page.svelte` (`getAnswerSummary`).
  - `apps/web/src/routes/sitemap.xml/+server.ts` (`getIndexableAnswerSummaries`, `answerPath`).
  - `apps/web/src/lib/seo/editorial-feed.ts` (`getAllAnswerSummaries`, `answerPath`).
  - `apps/web/src/lib/content/discovery/governed-routes.ts` (`getAllAnswerSlugs`).
  - `apps/web/src/lib/content/labels/aggregate.ts` (`getAllAnswerSummaries`, `answerPath`).
  - `apps/web/src/lib/services/my-stuff/my-stuff-service.ts` (`getAnswerSummary`).
  - `apps/web/src/routes/(marketing)/resources/magic-system-evaluation-worksheet/page.route.test.ts` (`getAnswerSummary`).
  - `apps/web/src/lib/content/answers/metadata-registry.test.ts` (tests `answerPath`, `getAllAnswerSlugs`, `getAnswerSummary`, `getRelatedAnswerSummaries`, `getIndexableAnswerSummaries`, `loadAnswer`).
- **Unaffected callers of `answers/pages/metadata`, `answers/pages/related`, `answers/registry.ts`, `#answers-metadata`, and `scripts/*`**:
  - `apps/web/src/lib/content/answers/categories.ts`, `apps/web/src/lib/content/answers/pages/metadata.test.ts`, `apps/web/src/lib/content/discovery/entries/answers.ts`.
  - `scripts/sync-answers.ts`, `scripts/generate-sitemap.mjs`, `scripts/discovery-audit.mjs`, `scripts/export-answer-slugs.mjs`, `scripts/check-answer-editorial.ts`, `scripts/check-answer-mesh.ts`.
  - `apps/web/vite.config.ts` (`#answers-metadata` alias remains for `/answers`, `/my-stuff`, `/explore`) and `apps/web/package.json` (`#answers-metadata` Node import map remains unchanged).
- **Existing tests referencing `answers/[slug]/+page.svelte`**:
  - `apps/web/src/routes/(marketing)/answers/[slug]/page.route.test.ts` imports `./+page.svelte` (not `./+page.ts`) and passes `{ data: { answer, related } as never }`. Unaffected.
  - `apps/web/src/lib/styles/chrome-shield.test.ts` checks `+page.svelte` path string only. Unaffected.
- **Cross-workspace callers**: None outside `apps/web` (`packages/*` and `apps/workers/oracle-proxy` do not import `answers/metadata-registry.ts`, `json-ld.ts`, or `answers/[slug]/+page.ts`). Because `metadata-registry.test.ts` and `answers/[slug]/page.route.test.ts` are not auto-selected if only `json-ld.ts` or `path.ts` changes, include them explicitly in the verification gate.

### Data Contracts & State Flow

```text
Build / Prerender (Node / Vite SSR only):
  apps/web/src/routes/(marketing)/answers/[slug]/+page.server.ts
    ├─ entries() ──► getAllAnswerSlugs() ──► metadata-registry.ts ──► #answers-metadata (node / SSR glob)
    └─ load({ params })
         ├─ await loadAnswer(params.slug) ──► lazy per-slug ./pages/<slug>.ts + AnswerConfigSchema.parse() + answerRelatedSlugs
         ├─ !answer ──► throw error(404, { message: "Answer not found" })
         └─ return { answer, related: getRelatedAnswerSummaries(answer) }
              │
              ▼  (serialised JSON — all fields in AnswerConfig & AnswerSummary are plain JSON primitives/arrays/objects)
Browser (hydration & client navigation):
  apps/web/build/answers/<slug>.html  (+ SvelteKit prerendered __data.json for client-side navigation)
    └─ answers/[slug]/+page.svelte (data: PageData)
         ├─ answerPath(answer) ──► answers/path.ts (zero runtime imports)
         └─ buildAnswerFaqJsonLd / buildAnswerBreadcrumbJsonLd ──► answers/json-ld.ts ──► answers/path.ts
```

- **Svelte 5 Runes**: No changes needed; `+page.svelte` already reads `let { data }: { data: PageData } = $props()` and derives `answer`, `related`, and `canonical`.
- **Persistence / Migrations**: None. Transient prerendered page data only.
- **Static Hosting Compatibility**: `apps/web/vite.config.ts` uses `@sveltejs/adapter-static` (`fallback: "index.html", strict: false`) with `prerender.entries: [...PRERENDER_ENTRIES]`, and `apps/web/static/_redirects` has `/* /index.html 200` (Cloudflare Pages serves existing static files such as `/answers/<slug>.html` and `/answers/<slug>/__data.json` before applying SPA fallback rewrites). `apps/web/static/_headers` does not restrict `/answers/*`.
- **Discovery Governance (Constitution XIII)**: No route, canonical URL, `robots` directive, or discovery intent entry is added, removed, or changed. `bun scripts/discovery-audit.mjs` must still pass in `prebuild`.
- **Constitution Alignment**: Aligns with II (TDD: success + failure tests), III (reuses existing `loadAnswer`, `metadata-registry.ts`, and `check-entry-graph.mjs`), VI (impacted-only validation), XI (surgical PR scope), XIII (discovery audit clean), and XIV (does not grow the 733-line `+page.svelte`).

### Key Technical Decisions & Tradeoffs

- **`+page.server.ts` over a lazy per-slug client metadata glob**: All 218 answer pages are prerendered via `adapter-static`. Server load removes the metadata request entirely on initial load (already in HTML) and uses a single small `__data.json` fetch on client-side navigation instead of shipping a 218-entry manifest + Zod validation to every visitor.
- **Keep `loadAnswer` unchanged on the server**: `loader.ts` already uses lazy per-slug `import.meta.glob("./pages/*.ts")` (which Vite supports in SSR builds) and validates each answer once with `AnswerConfigSchema.parse`. Once `+page.ts` is replaced by `+page.server.ts`, `loader.ts` leaves the client graph automatically.
- **Extract `answerPath` into `path.ts` (and re-export from `metadata-registry.ts`)**: Smallest surgical fix that breaks both remaining client edges (`+page.svelte` and `json-ld.ts`) without touching any other caller of `metadata-registry.ts`.
- **Do not fix `/answers`, `/my-stuff`, `/explore`, or `public-theme.svelte.ts`/`labels.ts` Zod imports in this PR**: Keeps PR 1 tightly scoped to `#6499` (`/(marketing)/answers/[slug]`, 9 files, 1 route surface). Those independent leaks are catalogued below as follow-ups:
  - **Follow-up A (`/(marketing)/answers` index)**: Move `answers/+page.ts` → `+page.server.ts`, resolve `toCommunityFavourite` from `data.answers` instead of `getAnswerSummary`, and decouple `categories.ts` from `pages/metadata.ts` (passing `data.answers` or keeping `CATEGORY_DEFINITIONS` / `groupAnswersByCategory` free of `answerSummaries`). Add `/(marketing)/answers` to `MARKETING_ROUTE_CHECKS` and `ROUTE_GZIP_BUDGETS_KB`.
  - **Follow-up B (`/(marketing)/my-stuff` and `/(marketing)/explore`)**: Replace client-side `metadata-registry.ts` / `pages/metadata` imports in `my-stuff-service.ts`, `labels/aggregate.ts`, and `discovery/entries/answers.ts` with a prerendered JSON endpoint or server load so `discover-metadata.vite.ts` can eventually be deleted completely.
  - **Follow-up C (remaining ~78.70 KiB gzip Zod/`packages/schema` on marketing routes)**: Split `THEMES` (plain metadata constant) from the Zod barrel in `packages/schema` for `public-theme.svelte.ts`, and split `labelHref` out of `apps/web/src/lib/content/labels.ts` (which imports `zod` for `PublicLabelSchema`) so `PublicLabelChip.svelte` does not pull Zod into content pages.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - `entries()` returns `{ slug }` for every registered answer slug (currently 218).
  - `load({ params: { slug } })` returns `{ answer, related }` where `answer` is a validated, JSON-serialisable `AnswerConfig` (matching `answers[slug]`) and `related` is an array of lightweight `AnswerSummary` objects (no `sections`).
  - `answerPath` returns `answer.seo.canonical` when set, otherwise `/answers/${answer.slug}`.
  - Client-side navigation between `/answers/a` and `/answers/b` fetches SvelteKit's prerendered `__data.json`, updates `data.answer` / `data.related`, and preserves `seenAnswer` analytics de-duplication and theme updates.
- **Negative / Error Path**:
  - `load({ params: { slug: "this-answer-slug-does-not-exist" } })` throws SvelteKit HTTP `404` (`{ status: 404, body: { message: "Answer not found" } }`).
  - If a loader module exists for a slug but exports no object matching `slug`, `loadAnswer` returns `undefined` and `+page.server.ts` throws `404`.
  - If an answer module violates `AnswerConfigSchema` (e.g. missing `shortAnswer` or bad `publishedAt`), `loadAnswer` throws a `ZodError` which propagates out of `+page.server.ts` so `vite build` / prerender fails loudly instead of publishing broken HTML.
  - `check-entry-graph.mjs` fails with a clear module + chunk violation message if any of the 5 denied answer-metadata/loader patterns re-enters the static closure of `/(marketing)/answers/[slug]`.
- **Edge Cases**:
  - Answers with `noindex: true` remain in `entries()` and render HTTP 200 (with `noindex, follow` meta tag), matching current behaviour.
  - Answers with custom `seo.canonical` resolve via `answerPath` identically in both `+page.svelte` and `json-ld.ts`.
  - Answers with empty `relatedAnswers` return `related: []` (no aside rail rendered).

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (9 files, 1 route surface):

- [ ] **Task 1: Tests first** — Create `apps/web/src/routes/(marketing)/answers/[slug]/page.server.test.ts` testing `prerender === true`, `entries()` parity with `getAllAnswerSlugs()`, valid slug `load()` returning JSON-serialisable `{ answer, related }`, unknown slug throwing `404`, and `loadAnswer` schema-invalid / mismatched-slug failures. Add `ANSWER_DETAIL_ROUTE_DENYLIST` tests (failing + clean graph) to `apps/web/scripts/check-entry-graph.test.js`.
- [ ] **Task 2: Extract `answerPath` and decouple client imports** — Create `apps/web/src/lib/content/answers/path.ts` (type-only import), re-export from `metadata-registry.ts`, and update imports in `apps/web/src/lib/content/answers/json-ld.ts` and `apps/web/src/routes/(marketing)/answers/[slug]/+page.svelte`.
- [ ] **Task 3: Move route load to server** — Create `apps/web/src/routes/(marketing)/answers/[slug]/+page.server.ts` (`PageServerLoad`, `EntryGenerator`, `prerender = true`) and delete `apps/web/src/routes/(marketing)/answers/[slug]/+page.ts`.
- [ ] **Task 4: Build, inspect graph, and tighten budget** — Run `cd apps/web && bun run build`, verify `apps/web/build/answers/*.html` count (218), verify SvelteKit emitted prerendered `__data.json` files for client-side navigation, confirm 0 `answers/pages/metadata/*`, `discover-metadata.vite.ts`, `metadata-registry.ts`, `pages/related.ts`, or `loader.ts` modules in `node34`'s static closure and 0 full answer modules in `node34.dynamicImports`, and update `ANSWER_DETAIL_ROUTE_DENYLIST` and `ROUTE_GZIP_BUDGETS_KB["/(marketing)/answers/[slug]"]` in `apps/web/scripts/check-entry-graph.mjs` (measured KiB + ~17% headroom).
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run every command in Section 4 and verify client-side `/answers/a` → `/answers/b` navigation works against the built output.

---

## 4. Verification Gate

```bash
# Impacted unit tests + explicit consumer tests not always auto-selected by test:changed
bun run test:changed
cd apps/web && bunx vitest run \
  src/routes/\(marketing\)/answers/\[slug\]/page.server.test.ts \
  src/routes/\(marketing\)/answers/\[slug\]/page.route.test.ts \
  src/lib/content/answers/metadata-registry.test.ts \
  src/lib/content/answers/registry.test.ts \
  scripts/check-entry-graph.test.js

# Build + entry graph check + discovery audit (from repo root, except build in apps/web)
bun scripts/discovery-audit.mjs
cd apps/web && bun run build
# Note: `bun run build` runs `check-entry-graph.mjs`; also confirm:
# - `find apps/web/build/answers -maxdepth 1 -name '*.html' | wc -l` matches metadata count (218)
# - prerendered `__data.json` exists for `/answers/<slug>` (check `find apps/web/build/answers -name '__data.json' | head`)
# - `/(marketing)/answers/[slug]` static closure has 0 `answers/pages/metadata/*`, `discover-metadata.vite.ts`, `metadata-registry.ts`, `pages/related.ts`, or `loader.ts`

# Impacted lint, scoped type-check, Fallow audit, and review stamp
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
