# Enable Tree-Shaking Across Packages (`#6503`) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

None of the **41** workspace packages under `packages/*/package.json` (nor `apps/web/package.json`) declare `"sideEffects"`, and zero `/* @__PURE__ */` annotations exist anywhere in `packages/`. Note that issue #6503 originally mentioned 40 packages; one additional package now exists in the monorepo, bringing the audited total to 41.

Because `packages/schema`, `@codex/adventure-artwork-engine`, and `generator-engine` expose wide barrel `src/index.ts` files (`43` `export *`, `19` `export *`, and `124` exports / `7` `export *` respectively) without `"sideEffects": false`, Vite 8.3.8 / Rolldown must treat every re-exported module as potentially side-effecting:

- On `/(marketing)/answers/[slug]` (**244.84 KiB gzip**) and `/(marketing)/for/[slug]` (**263.94 KiB gzip**), only `src/lib/theme/theme-dom.ts` and `src/lib/stores/public-theme.svelte.ts` import from `schema` (solely theme constants and `DEFAULT_JARGON`), yet chunk `BTmt3A2v.js` (**52.03 KiB gzip / 172.16 KiB raw**) retains **49** `packages/schema/src/*` modules (`355.09 KiB` TS source, including `art-direction-catalogue.ts`, `silhouettes/catalogue/*`, `visibility.ts`, `stat-sheet.ts`, `entity.ts`, `game-system.ts`, `migrations.ts`, `publishing-*`, and `admin-*`). Only **45.71 KiB** (12.9%) of that TS source is `theme.ts`, `jargon.ts`, and `theme-templates.ts`.
- On `/(marketing)/tools/idea-developer` (**460.59 KiB gzip**), `/(marketing)/tools/session-prep-builder` (**471.84 KiB gzip**), and `/(marketing)/generators/[slug=generator_slug]` (**681.56 KiB gzip**), `src/lib/components/seo/generator-adventure-cover.ts` imports `normalizeArtworkCue` and `sanitizePublicGeneratorCues` from the `@codex/adventure-artwork-engine` barrel, dragging chunk `BwiqD9yK.js` (**17.81 KiB gzip / 49.66 KiB raw**, 19 modules including `catalogue.ts`, `matching*.ts`, `selection.ts`, `npc-identity-vocabulary.ts`, and `library.ts`) into the static entry graph.
- `generator-engine` still has **37 non-test** bare-barrel importers in `apps/web/src`, even though `#6498` already removed `packages/generator-engine/src/index.ts` from the static closure of the checked marketing/app routes.

### Scope & Boundaries

- **In Scope**:
  - Declare `"sideEffects": false` in the **37** AST-verified pure `packages/*/package.json` manifests.
  - Declare explicit `"sideEffects": [...]` arrays in the **4** packages that have real module-evaluation side effects (`ai-engine`, `gdrive-sync`, `graph-engine`, `stat-sheet-engine`).
  - Add targeted subpath exports for `@codex/adventure-artwork-engine` (`./public-generator-cues`) and `schema` (`./theme`, `./theme-templates`, `./jargon`) plus matching prefix-safe aliases in `apps/web/vite.config.ts` where needed.
  - Switch the marketing/generator barrel callers that only need narrow helpers (`theme-dom.ts`, `public-theme.svelte.ts`, `generator-adventure-cover.ts`, `generator-artwork-cue-projection.ts`, `generator-artwork-subjects.ts`) to narrow subpaths if PR 1 alone leaves any unnecessary modules retained.
  - Add `/* @__PURE__ */` annotations on verified-pure top-level factory/Zod calls inside entered modules in `packages/schema/src/theme.ts`, `packages/schema/src/game-system.ts`, and (only where measurably beneficial) `packages/generator-engine/src/`.
  - Add automated tests covering both success (manifest declarations present, unused heavy modules absent from route closures) and failure/negative paths (missing/invalid `"sideEffects"`, the 4 side-effecting packages retain their explicit lists, no denylisted modules/workers or broken worker registrations).
  - Tighten `ROUTE_GZIP_BUDGETS_KB` in `apps/web/scripts/check-entry-graph.mjs` based on measured post-build numbers.

- **Out of Scope**:
  - Adding `"sideEffects": false` to `apps/web/package.json` (unsafe: global CSS imports, startup listeners, service worker registration, and Svelte components).
  - Removing `zod` chunk `DvfRBgT7.js` (**27.60 KiB gzip / 96.87 KiB raw**) from `/(marketing)/answers/[slug]` or `/(marketing)/for/[slug]`. Even after tree-shaking `schema`, `zod` remains statically imported by `apps/web/src/lib/content/labels.ts`, `packages/feedback-engine/src/contract.ts`, and (on `/for/[slug]`) `apps/web/src/lib/content/for/schema.ts`. Decoupling those callers from Zod requires a separate issue.
  - Refactoring `packages/generator-engine/src/index.ts` (1,194 lines, 124 exports) into separate packages or converting all 37 non-test app-side barrel callers (`apps/web/src/lib/components/canvas/*`, `random/*`, `services/generators/*`).
  - Splitting `packages/generator-engine/src/public-npc-constants.ts` or dungeon genre data chunks (`CbY7nLWN.js`, 54.56 KiB gzip), which are live generator data on `/generators/[slug]`.
  - Refactoring the 4 side-effecting packages to eliminate their top-level side effects (we preserve exact runtime behaviour via explicit `"sideEffects"` arrays).
  - Any public discovery page change (Constitution XIII / `discovery-audit.mjs` is not triggered).

### Acceptance Criteria

- [ ] All **41** `packages/*/package.json` files declare `"sideEffects"`: `false` for the 37 verified-pure packages, and explicit file arrays for `ai-engine`, `gdrive-sync`, `graph-engine`, and `stat-sheet-engine`. `apps/web/package.json` remains without `"sideEffects"`.
- [ ] A contract/audit test fails if any `packages/*/package.json` omits `"sideEffects"`, if any of the 4 unsafe packages switches to bare `false` without removing its module-eval side effect, or if a package contains an unwhitelisted top-level expression statement while declaring `false`.
- [ ] Built `apps/web` production output passes `apps/web/scripts/check-entry-graph.mjs` with zero denylisted modules or workers on all checked routes.
- [ ] `/(marketing)/answers/[slug]` and `/(marketing)/for/[slug]` no longer include `packages/schema/src/art-direction-catalogue.ts`, `packages/schema/src/silhouettes/`, `packages/schema/src/game-system.ts`, or `packages/schema/src/stat-sheet.ts` in their static client closures.
- [ ] `/(marketing)/tools/idea-developer` and `/(marketing)/tools/session-prep-builder` no longer include `packages/adventure-artwork-engine/src/catalogue.ts` or `packages/adventure-artwork-engine/src/matching.ts` in their static client closures (and `/(marketing)/generators/[slug=generator_slug]` is checked and tightened where `generator-artwork-report.ts` is absent from static closure).
- [ ] Worker side effects (`layout.worker.ts` calling `Cytoscape.use(fcose)` and binding `self.onmessage`, `gdrive-sync.worker.ts` calling `expose(...)`) and `ai-engine/src/interaction-session.ts` (`interactionSessions.registerInvalidation()`) remain present and functional after bundling.
- [ ] `ROUTE_GZIP_BUDGETS_KB` in `apps/web/scripts/check-entry-graph.mjs` reflects the measured post-PR gzip totals (with normal ~15–17% headroom), and all impacted-only quality gates pass.

---

## 2. Technical Plan (How & Where)

### Baseline Audit & Measurements

Measured against the current production build in `apps/web/.svelte-kit/output/client/.vite/manifest.json` (Vite `8.3.8`, Rolldown bundler):

| Route                                                             | Total gzip |  JS gzip (files) | CSS gzip (files) |     Budget | Notable retained packages                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------- | ---------: | ---------------: | ---------------: | ---------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/(app)`                                                          | 577.31 KiB | 506.48 KiB (135) |    70.83 KiB (4) | 615.00 KiB | `schema` (51), `vault-engine` (23), `sync-engine` (15), `search-orchestrator` (6), `session-journal-engine` (6), `map-engine` (5), `family-engine` (4), `entity-template-engine` (4), `events` (3), `performance-observability` (3), `feedback-engine` (3), `canvas-engine` (2), `runtime` (1), `spatial-engine` (1), `onboarding-journey-engine` (1), `ai-engine` (1) |
| `/(marketing)/for/[slug]`                                         | 263.94 KiB |  193.59 KiB (50) |    70.35 KiB (1) | 290.00 KiB | `schema` (49 files / 52.03 KiB gz in `BTmt3A2v.js`), `zod` (19 / 27.60 KiB gz in `DvfRBgT7.js`), `feedback-engine` (3 / 2.78 KiB gz), `runtime` (1)                                                                                                                                                                                                                    |
| `/(marketing)/answers/[slug]`                                     | 244.84 KiB |  174.48 KiB (59) |    70.35 KiB (1) | 285.00 KiB | `schema` (49 files / 52.03 KiB gz in `BTmt3A2v.js`), `zod` (19 / 27.60 KiB gz in `DvfRBgT7.js`), `feedback-engine` (3 / 2.78 KiB gz), `runtime` (1)                                                                                                                                                                                                                    |
| `/(marketing)/generators/[slug=generator_slug]`                   | 681.56 KiB | 610.39 KiB (142) |    71.17 KiB (3) | 725.00 KiB | `generator-engine` (77 / 209.64 KiB gz + 2.31 KiB mixed zod), `schema` (51 / 52.03 KiB + 1.29 KiB), `adventure-artwork-engine` (37 / 37.33 KiB gz), `zod` (27.60 KiB), `feedback-engine` (2.78 KiB), `runtime` (0.90 KiB), `ai-engine` (0.66 KiB)                                                                                                                      |
| `/(marketing)/generators/[theme=theme_hub]/[slug=generator_slug]` | 681.57 KiB | 610.40 KiB (142) |    71.17 KiB (3) | 725.00 KiB | Same as `/generators/[slug]`                                                                                                                                                                                                                                                                                                                                           |
| `/(marketing)/tools/session-prep-builder`                         | 471.84 KiB | 400.68 KiB (109) |    71.17 KiB (3) | 485.00 KiB | `schema` (51 / 52.03 KiB + 1.29 KiB), `generator-engine` (35 / 52.71 KiB + 2.31 KiB), `adventure-artwork-engine` (34 / 33.54 KiB gz), `zod` (27.60 KiB), `feedback-engine` (2.78 KiB), `runtime` (0.90 KiB), `ai-engine` (0.66 KiB)                                                                                                                                    |
| `/(marketing)/tools/idea-developer`                               | 460.59 KiB | 389.42 KiB (108) |    71.17 KiB (3) | 475.00 KiB | `schema` (51 / 52.03 KiB + 1.29 KiB), `adventure-artwork-engine` (34 / 33.54 KiB gz), `generator-engine` (31 / 35.84 KiB + 2.31 KiB), `zod` (27.60 KiB), `feedback-engine` (2.78 KiB), `runtime` (0.90 KiB), `ai-engine` (0.66 KiB)                                                                                                                                    |

#### In-memory bundle comparison (no repo edits)

- `packages/schema/src/index.ts` (excl. Zod): `205.98 KiB` raw / `63.10 KiB` gzip (actual Vite chunk `BTmt3A2v.js` incl. `zod/v4/classic/compat.js` is `172.16 KiB` raw / `52.03 KiB` gzip).
- `packages/schema/src/{theme,jargon,theme-templates}.ts` (excl. Zod): **`32.85 KiB` raw / `8.71 KiB` gzip** (`theme-templates.ts` alone is `30.77 KiB` raw / `8.25 KiB` gzip).
- `apps/web/src/lib/theme/theme-dom.ts` (excl. Zod): `155.19 KiB` raw / `43.23 KiB` gzip via barrel vs **`39.08 KiB` raw / `10.57 KiB` gzip** via theme-only `schema` (**−116.11 KiB raw / −32.66 KiB gzip** in isolation; against actual Vite `BTmt3A2v.js`, expect **~−41 to −43 KiB gzip** on `/answers/[slug]` and `/for/[slug]`).
- `packages/adventure-artwork-engine/src/index.ts` (excl. Zod/schema): `86.34 KiB` raw / `29.35 KiB` gzip vs `public-generator-cues.ts` (13 files): **`32.69 KiB` raw / `12.15 KiB` gzip** (**−17.20 KiB gzip**; matches chunk `BwiqD9yK.js` at `17.81 KiB` gzip on `/tools/idea-developer` and `/tools/session-prep-builder`).

#### Expected route gzip savings

| Route                                                   |   Baseline | Expected post-PR 1+2 |                     Estimated saving | Confidence / Caveat                                                                                                                                                                            |
| ------------------------------------------------------- | ---------: | -------------------: | -----------------------------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/(marketing)/answers/[slug]`                           | 244.84 KiB |         ~202–204 KiB |       **~−41 to −43 KiB gz** (~−17%) | High. `zod` (`27.60 KiB`) stays due to `labels.ts` and `feedback-engine/src/contract.ts`.                                                                                                      |
| `/(marketing)/for/[slug]`                               | 263.94 KiB |         ~221–223 KiB |       **~−41 to −43 KiB gz** (~−16%) | High. `zod` (`27.60 KiB`) stays due to `for/schema.ts`, `labels.ts`, and `feedback-engine/src/contract.ts`.                                                                                    |
| `/(marketing)/tools/idea-developer`                     | 460.59 KiB |         ~435–446 KiB |  **~−14 to −25 KiB gz** (~−3 to −5%) | Medium-high. Driven by dropping `adventure-artwork-engine` `BwiqD9yK.js` (`catalogue.ts`, `matching*.ts`, etc.) plus unused `schema` modules (`admin-*`, `publishing-*`, `game-system`, etc.). |
| `/(marketing)/tools/session-prep-builder`               | 471.84 KiB |         ~447–458 KiB |  **~−14 to −25 KiB gz** (~−3 to −5%) | Medium-high. Same mechanism as `/tools/idea-developer`.                                                                                                                                        |
| `/(marketing)/generators/[slug]` (and `[theme]/[slug]`) | 681.56 KiB |         ~660–679 KiB | **~−2 to −20 KiB gz** (~−0.3 to −3%) | Medium. Depends on whether `generator-artwork-report.ts` (`matchArtworkWithEvidence`) is statically imported on the route; `generator-engine/src/index.ts` is already absent after `#6498`.    |
| `/(app)`                                                | 577.31 KiB |         ~570–577 KiB |     **~−0 to −7 KiB gz** (~0 to −1%) | Low-medium. Most `schema`, `vault-engine`, and `sync-engine` code on `/(app)` is live; gains come only from unused sibling exports in entered barrels.                                         |

### Full Audit of All 41 Packages (`sideEffects` Classification)

Every non-test file in `packages/*/src/` was scanned via the TypeScript compiler AST for CSS imports, bare side-effect imports, top-level expression statements, top-level control-flow blocks (`if`/`try`/`for`/`while`/`switch`), static class blocks, top-level module-eval globals (`window`, `document`, `globalThis`, `self`, `localStorage`, `sessionStorage`, `indexedDB`, `navigator`, `console`, `fetch`, timers, observers, listeners), rune initialisers, and top-level `new Class()` constructors. Every singleton constructor was read manually.

#### Unsafe for `"sideEffects": false` — MUST use explicit array (4 packages)

| Package                    | Required `sideEffects` value                                                        | Reason (verified file & line)                                                                                                                                                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@codex/ai-engine`         | `["./src/interaction-session.ts"]`                                                  | `src/interaction-session.ts:150` executes `interactionSessions.registerInvalidation()` at module scope, subscribing to `"vault:*"` on `appEventBus`.                                                                                               |
| `@codex/gdrive-sync`       | `["./src/gdrive-sync.worker.ts", "./src/gdrive-auth.ts"]`                           | `src/gdrive-sync.worker.ts:107` calls `expose(new GDriveSyncWorker())` at module scope (Comlink worker binding). `src/gdrive-auth.ts:117-121` calls `console.warn(...)` in `new GDriveAuthService()` (line 272) when `browser && !this.CLIENT_ID`. |
| `graph-engine`             | `["./src/layout.worker.ts"]`                                                        | `src/layout.worker.ts:7` executes `Cytoscape.use(fcose)` (mutates Cytoscape global plugin registry) and line `176` assigns `self.onmessage = ...` (Web Worker listener).                                                                           |
| `@codex/stat-sheet-engine` | `["./src/rules-sources/esser-manifest.ts", "./src/rules-sources/bfrd-manifest.ts"]` | `src/rules-sources/esser-manifest.ts:33` and `src/rules-sources/bfrd-manifest.ts:37` execute `RulesSourceManifestSchema.parse(...)` at module scope (throws if manifest is invalid).                                                               |

#### Excluded app (NOT a package)

- `apps/web/package.json` — **do NOT add `"sideEffects": false`**. Global CSS (`app.css`), Svelte components, startup listeners, and service-worker initialisation have real module-eval side effects.

#### Verified safe for `"sideEffects": false` (37 packages)

| Package                            | Files / Size   | Barrel `index.ts`             | Module-scope note (verified safe)                                                                                                                                           |
| ---------------------------------- | -------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@codex/adventure-artwork-engine`  | 47 / 583 KB    | 23L, 21 exp, 19 `export *`    | `npc-identity-extraction.ts:472` `new NpcIdentityExtractor()` (pure default instance).                                                                                      |
| `@codex/adventure-engine`          | 202 / 1,340 KB | 68L, 59 exp, 58 `export *`    | Pure (only Zod schemas and immutable constants).                                                                                                                            |
| `@codex/audio-engine`              | 3 / 15 KB      | 8L, 2 exp, 0 `export *`       | `SoundBiteService.svelte.ts:486` `new SoundBiteService()` (reactive `$state` fields only; `initAudioEngine` is explicit).                                                   |
| `biome-engine`                     | 27 / 87 KB     | 11L, 10 exp, 10 `export *`    | `format.ts:4` `new Intl.NumberFormat("en-GB", ...)` (pure formatter).                                                                                                       |
| `@codex/canvas-engine`             | 3 / 9 KB       | 3L, 2 exp, 2 `export *`       | Only Zod `.extend(...)` calls (`types.ts:157,162,167`).                                                                                                                     |
| `chat-bridge-engine`               | 6 / 24 KB      | 15L, 3 exp, 0 `export *`      | Pure.                                                                                                                                                                       |
| `chronology-engine`                | 7 / 38 KB      | 7L, 6 exp, 6 `export *`       | `engine.ts:473` `new CalendarEngine()` (stateless engine).                                                                                                                  |
| `@codex/cloud-backup-sync`         | 22 / 81 KB     | 13L, 12 exp, 10 `export *`    | Pure.                                                                                                                                                                       |
| `@codex/content-packs`             | 37 / 377 KB    | 4L, 3 exp, 0 `export *`       | Pure static data packs.                                                                                                                                                     |
| `dice-engine`                      | 4 / 8 KB       | 4L, 3 exp, 3 `export *`       | `new DiceParser()` / `new DiceEngine()` (lazy `globalThis.crypto` lookup inside `getCrypto()`).                                                                             |
| `editor-core`                      | 7 / 22 KB      | 6L, 5 exp, 5 `export *`       | Pure.                                                                                                                                                                       |
| `entity-mention-engine`            | 8 / 16 KB      | 18L, 9 exp, 0 `export *`      | Pure.                                                                                                                                                                       |
| `entity-report-engine`             | 14 / 18 KB     | 15L, 11 exp, 2 `export *`     | Pure.                                                                                                                                                                       |
| `@codex/entity-shelf`              | 9 / 56 KB      | 153L, 9 exp, 2 `export *`     | Pure.                                                                                                                                                                       |
| `entity-template-engine`           | 5 / 6 KB       | 10L, 4 exp, 1 `export *`      | Pure.                                                                                                                                                                       |
| `@codex/events`                    | 5 / 11 KB      | 5L, 4 exp, 4 `export *`       | `AppEventBus.ts:197` `new AppEventBus()` only allocates empty `Set`/`Map` fields. Still retained whenever any module imports `appEventBus`.                                 |
| `@codex/family-engine`             | 8 / 40 KB      | 42L, 6 exp, 0 `export *`      | Pure.                                                                                                                                                                       |
| `feedback-engine`                  | 9 / 11 KB      | 9L, 8 exp, 8 `export *`       | `metric.ts:40` `console.log` is a default parameter inside a function signature (lazy).                                                                                     |
| `generator-engine`                 | 433 / 5,111 KB | 1,194L, 124 exp, 7 `export *` | `campaign-generator-service.ts:17` `new CampaignGeneratorService()`. Already has 15 `exports` entries incl. `./*`.                                                          |
| `help-engine`                      | 62 / 172 KB    | 9L, 8 exp, 8 `export *`       | Only Zod `.extend(...)` calls (`actions/types.ts:70-75`).                                                                                                                   |
| `hex-crawl-engine`                 | 27 / 124 KB    | 25L, 24 exp, 24 `export *`    | Pure.                                                                                                                                                                       |
| `@codex/importer`                  | 40 / 198 KB    | 12L, 11 exp, 11 `export *`    | Pure.                                                                                                                                                                       |
| `map-engine`                       | 20 / 94 KB     | 14L, 13 exp, 12 `export *`    | Pure.                                                                                                                                                                       |
| `onboarding-journey-engine`        | 11 / 29 KB     | 8L, 7 exp, 7 `export *`       | Pure.                                                                                                                                                                       |
| `@codex/oracle-engine`             | 48 / 263 KB    | 19L, 18 exp, 17 `export *`    | `drafting-engine.ts:461` `new DraftingEngine()`. `OracleSettingsService` creates a `BroadcastChannel` in its constructor, but is not instantiated at module scope.          |
| `@codex/performance-observability` | 5 / 17 KB      | 5L, 4 exp, 4 `export *`       | `recorder.ts:167,247` noop handle and disabled-by-default recorder (no listeners/timers).                                                                                   |
| `@codex/proposer`                  | 4 / 28 KB      | 4L, 3 exp, 3 `export *`       | Pure.                                                                                                                                                                       |
| `random-source-engine`             | 16 / 75 KB     | 16L, 15 exp, 15 `export *`    | `engine.ts:329` `new RandomSourceEngine()`.                                                                                                                                 |
| `@codex/runtime`                   | 2 / 5 KB       | 91L, 9 exp, 0 `export *`      | Pure (lazy ambient defaults).                                                                                                                                               |
| `schema`                           | 80 / 507 KB    | 47L, 44 exp, 43 `export *`    | `game-system.ts:209` `new GameSystemRegistry()` only parses 3 static default profiles into an instance `Map` (no global mutation). Only Zod `.extend(...)` calls elsewhere. |
| `@codex/search-engine`             | 2 / 32 KB      | 752L, 10 exp, 0 `export *`    | `Comlink.expose(engine)` is inside exported function `exposeSearchEngine(engine)` (`index.ts:750`), not top-level.                                                          |
| `@codex/search-orchestrator`       | 8 / 56 KB      | 8L, 6 exp, 6 `export *`       | `search.svelte.ts:354` `new SearchService()` only reads `globalThis.__debugStore__`, `window`, and `document` references; attaches no listeners or timers.                  |
| `session-journal-engine`           | 9 / 37 KB      | 9L, 8 exp, 8 `export *`       | Pure.                                                                                                                                                                       |
| `solo-session-engine`              | 7 / 28 KB      | 7L, 6 exp, 6 `export *`       | Pure.                                                                                                                                                                       |
| `@codex/spatial-engine`            | 2 / 4 KB       | 2L, 1 exp, 1 `export *`       | Pure.                                                                                                                                                                       |
| `@codex/sync-engine`               | 22 / 99 KB     | 19L, 18 exp, 18 `export *`    | Pure.                                                                                                                                                                       |
| `@codex/vault-engine`              | 27 / 136 KB    | 18L, 16 exp, 16 `export *`    | `WorldService.ts:443`, `ActivityService.ts:132`, `migrations/store.ts:69` (`openDB` is lazy inside `getDB()`).                                                              |

### Architecture & Touchpoints

- **PR 1 — Mechanical `sideEffects` declarations + contract test**
  - `packages/*/package.json` (all 41 manifests; one-field mechanical addition per file).
  - `scripts/package-side-effects.test.ts` (new): asserts all `packages/*/package.json` declare `sideEffects`, the 4 unsafe packages retain their explicit file arrays covering the side-effecting files, `apps/web/package.json` does not set `sideEffects: false`, and fails on negative cases (missing field, bare `false` on a package with a top-level `expose(`/`Cytoscape.use(`/`registerInvalidation(`/`Schema.parse(` statement, or non-existent path inside an explicit `sideEffects` array).
  - `apps/web/scripts/check-entry-graph.mjs`: update `ROUTE_GZIP_BUDGETS_KB` only if PR 1 build output confirms the drops (note: Vite `8.3.8`'s `vite:resolve` calls `pkg.hasSideEffects(resolved)` at `node_modules/vite/dist/node/chunks/node.js:29467`, including for aliased workspace paths, so PR 1 alone should trigger the bulk of the `schema` drop!).

- **PR 2 — Targeted subpath exports, `/* @__PURE__ */` annotations, and marketing/generator barrel decoupling (~10–12 non-mechanical files)**
  - `packages/schema/package.json`: add `"exports"` (`"."`, `"./theme"`, `"./theme-templates"`, `"./jargon"`).
  - `apps/web/vite.config.ts`: add `"schema/theme"`, `"schema/theme-templates"`, and `"schema/jargon"` alias entries **before** `"schema"` (line 275), matching the existing pattern for `@codex/adventure-engine/oracle-play-context` (line 146) and `generator-engine/adventure-scenario-map` (line 257). Without this, Vite's string prefix alias rewrites `"schema/theme"` to `packages/schema/src/index.ts/theme`.
  - `packages/schema/src/theme.ts`: annotate the 4 top-level schema calls (`ThemeTokensSchema`, `GraphStyleConfigSchema`, `JargonMapSchema`, `StylingTemplateSchema`) with `/* @__PURE__ */` (prepares `zod` elimination when `labels.ts` and `feedback-engine` are decoupled later).
  - `packages/schema/src/game-system.ts`: annotate `/* @__PURE__ */ new GameSystemRegistry()` (line 209).
  - `apps/web/src/lib/theme/theme-dom.ts` and `apps/web/src/lib/stores/public-theme.svelte.ts`: switch imports to `schema/theme` and `schema/theme-templates` (only if PR 1 build still leaks any barrel module or to lock in dev/SSR hygiene).
  - `packages/adventure-artwork-engine/package.json`: add `"./public-generator-cues": "./src/public-generator-cues.ts"`.
  - `apps/web/src/lib/components/seo/generator-adventure-cover.ts`: import `normalizeArtworkCue` from `@codex/adventure-artwork-engine/cues` and `sanitizePublicGeneratorCues` from `@codex/adventure-artwork-engine/public-generator-cues`.
  - `apps/web/src/lib/components/seo/generator-artwork-cue-projection.ts` and `apps/web/src/lib/components/seo/generator-artwork-subjects.ts`: switch value imports to `@codex/adventure-artwork-engine/cues` and `@codex/adventure-artwork-engine/public-generator-cues` (type-only imports remain erased at compile time).
  - `apps/web/scripts/check-entry-graph.mjs` & `apps/web/scripts/check-entry-graph.test.js`: tighten `ROUTE_GZIP_BUDGETS_KB` to measured post-PR baselines; add denylist/regression assertions preventing `packages/schema/src/art-direction-catalogue.ts`, `packages/schema/src/silhouettes/`, and `packages/schema/src/game-system.ts` from returning to `ANSWER_DETAIL_ROUTE_DENYLIST` / `/(marketing)/for/[slug]` (keep `MARKETING_ROUTE_DENYLIST` clean if `/generators/[slug]` still uses silhouettes — use a light-route denylist constant if needed), and preventing `packages/adventure-artwork-engine/src/catalogue.ts` from returning to `/tools/idea-developer` and `/tools/session-prep-builder`.

- **Data Contracts & State Flow**:
  - Zero runtime schema, IndexedDB, OPFS, `localStorage`, or Svelte 5 rune changes. No migrations needed.
  - Pure module-resolution / bundler-metadata change (`package.json` `"sideEffects"` and `"exports"`, Vite alias ordering, `/* @__PURE__ */` comments, and narrow import specifiers).

- **Blast-Radius Caller & Test Check** (per `.skillagen/mini-spec.md` guardrail 11):
  - Impacted `apps/web` consumer tests to run explicitly alongside `test:changed` in PR 2 (because `test-changed.mjs` only auto-selects tests for edited paths):
    - `apps/web/src/lib/theme/theme-dom.test.ts`
    - `apps/web/src/lib/theme/theme-bootstrap.test.ts`
    - `apps/web/src/lib/theme/first-paint-contract.test.ts`
    - `apps/web/src/lib/stores/public-theme.test.ts`
    - `apps/web/src/lib/components/seo/generator-adventure-cover.test.ts`
    - `apps/web/src/lib/components/seo/generator-artwork-subjects.test.ts`
    - `apps/web/src/lib/components/seo/generator-artwork-gap.contract.test.ts`
    - `apps/web/scripts/check-entry-graph.test.js`
  - Also run `apps/web/src/lib/components/seo/generator-artwork-report.test.ts` if `generator-artwork-cue-projection.ts` changes affect downstream formatting.
  - Any `packages/schema` subpath exports must also remain resolvable from Bun (`bun test`), TypeScript (`tsc --noEmit` / `svelte-check`), and Cloudflare Workers (`apps/workers/oracle-proxy` if it imports `schema` — note: check `apps/workers/oracle-proxy` imports before merging PR 2; exact `"."` export stays identical to `"main"`).

- **UI Conventions**: Not applicable (no UI components modified).

### Key Technical Decisions & Tradeoffs

- **Keep explicit `"sideEffects"` arrays for the 4 unsafe packages instead of refactoring them**: Moving `registerInvalidation()`, `Cytoscape.use(fcose)`, `expose(...)`, or manifest `.parse()` calls changes module initialisation semantics and widens blast radius. Declaring explicit file lists achieves the same tree-shaking on every other module in those 4 packages with zero runtime risk.
- **Keep `/* @__PURE__ */` annotations minimal and targeted**: Annotating all ~2,000+ Zod calls across `schema` and `adventure-engine` creates huge noisy diffs with no route-level benefit for modules already omitted by `"sideEffects": false`. Annotate only entered modules where an unused constant retains Zod or a class instance (`theme.ts`, `game-system.ts`).
- **Two PR slices instead of one mega-PR**: Separating mechanical `package.json` `"sideEffects"` declarations (PR 1) from subpath exports + Vite aliases + `/* @__PURE__ */` + caller updates (PR 2) isolates any bundler/worker side-effect regression immediately, verifies how much Rolldown already drops from PR 1 alone, and keeps PR 2 well under the `<= 15–20` non-mechanical file budget.
- **Do not touch `apps/web/package.json`**: Even though issue #6503 mentioned `"(or apps/web)"`, setting `"sideEffects": false` on the SvelteKit app risks dropping CSS (`app.css`) and startup listener modules.
- **Explicit alias ordering in `apps/web/vite.config.ts`**: Because Vite matches string alias keys as prefixes, `"schema/theme"`, `"schema/theme-templates"`, and `"schema/jargon"` must precede `"schema"` to avoid rewriting `"schema/theme"` to `.../packages/schema/src/index.ts/theme`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Rolldown reads `"sideEffects": false` from each workspace `package.json` via `vite:resolve`, drops unreferenced re-exported modules from `schema` and `@codex/adventure-artwork-engine` on light marketing routes, shrinks `/answers/[slug]` and `/for/[slug]` by ~41–43 KiB gzip and `/tools/*` by ~14–25 KiB gzip, and keeps every used singleton and worker intact.
- **Negative / Error Path**:
  - A future PR adds a top-level side effect (e.g. `window.addEventListener`, `Cytoscape.use`, `expose(`, `.registerInvalidation(`) to a package marked `"sideEffects": false` → caught by `scripts/package-side-effects.test.ts`.
  - A package's explicit `sideEffects` array lists a stale/renamed file path → caught by `scripts/package-side-effects.test.ts` existence assertion.
  - Adding `"exports"` to `packages/schema/package.json` breaks a bare subpath import in Vite due to prefix alias shadowing → caught immediately by `cd apps/web && bun run build` and `svelte-check`.
  - Missing `"sideEffects"` in a newly added package → caught by `scripts/package-side-effects.test.ts`.
- **Edge Case / Cancellation**:
  - `apps/web` uses `vite build` with Rolldown; dev mode (`vite dev`) skips production tree-shaking, so subpath imports in PR 2 also avoid unnecessary graph expansion during dev/SSR.
  - Note: `@codex/search-engine/src/index.ts:750` calls `Comlink.expose(engine)` inside exported function `exposeSearchEngine(engine)` — NOT at module scope — so the test's top-level AST check must distinguish function bodies from module-scope statements to avoid false positives.
  - `packages/events/src/AppEventBus.ts` exports singleton `appEventBus`; because `"sideEffects": false` only drops _unused_ modules (never live imports), `appEventBus` continues to be shared as one singleton across all importing modules.

---

## 3. Tasks & Execution Sequence (When)

### PR Slice 1: Mechanical `sideEffects` Declarations & Guard Test (41 manifests + 1 test + optional budget update)

- [ ] **Task 1.1: Tests first** — Add `scripts/package-side-effects.test.ts` checking all `packages/*/package.json` manifests (success: all 41 declare `sideEffects`, explicit arrays resolve to existing files, `apps/web/package.json` stays unmarked; negative: rejects missing `sideEffects`, rejects bare `false` on a fixture/package with a top-level side-effect statement, rejects non-existent explicit `sideEffects` entry). Run and confirm it fails before manifest edits.
- [ ] **Task 1.2: Apply `sideEffects` declarations** — Add `"sideEffects": false` to the 37 verified-pure `packages/*/package.json` files and explicit `"sideEffects": [...]` arrays to `ai-engine`, `gdrive-sync`, `graph-engine`, and `stat-sheet-engine`.
- [ ] **Task 1.3: Build & measure cross-layer contract** — Run `cd apps/web && bun run build` (which runs `check-entry-graph.mjs`). Record actual per-route gzip deltas across all 7 checked routes. Verify in built chunks that `layout.worker` still retains `Cytoscape.use` / `onmessage`, `gdrive-sync.worker` still retains `expose(...)`, and `interaction-session` still retains `registerInvalidation()`. Tighten `ROUTE_GZIP_BUDGETS_KB` where justified.
- [ ] **Task 1.4: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 1.5: Verification gate** — Run PR 1 commands in Section 4.

### PR Slice 2: Targeted Subpath Exports, `/* @__PURE__ */` Annotations & Narrow Caller Imports (~10–12 non-mechanical files)

- [ ] **Task 2.1: Tests first** — Extend `apps/web/scripts/check-entry-graph.test.js` with success and failure cases for a light-route `schema` denylist (`art-direction-catalogue.ts`, `silhouettes/`, `game-system.ts`, `stat-sheet.ts` kept off `/answers/[slug]` and `/for/[slug]`) and `adventure-artwork-engine/src/catalogue.ts` kept off `/tools/idea-developer` and `/tools/session-prep-builder`.
- [ ] **Task 2.2: Subpath exports & Vite aliases** — Add `"exports"` (`"."`, `"./theme"`, `"./theme-templates"`, `"./jargon"`) to `packages/schema/package.json` with matching alias entries placed **before** `"schema"` in `apps/web/vite.config.ts`. Add `"./public-generator-cues": "./src/public-generator-cues.ts"` to `packages/adventure-artwork-engine/package.json`.
- [ ] **Task 2.3: Targeted `/* @__PURE__ */` annotations** — Annotate the 4 top-level `z.*` schema constants in `packages/schema/src/theme.ts` and `new GameSystemRegistry()` in `packages/schema/src/game-system.ts`.
- [ ] **Task 2.4: Switch narrow callers** — Update `apps/web/src/lib/theme/theme-dom.ts`, `apps/web/src/lib/stores/public-theme.svelte.ts`, `apps/web/src/lib/components/seo/generator-adventure-cover.ts`, `generator-artwork-cue-projection.ts`, and `generator-artwork-subjects.ts` to use the narrow subpaths. (Skip `theme-dom.ts` / `public-theme.svelte.ts` if PR 1 already eliminated all unused `schema` modules on `/answers/[slug]` and `/for/[slug]` and subpath aliases aren't needed for dev hygiene.)
- [ ] **Task 2.5: Measure, enforce denylists & tighten budgets** — Run `cd apps/web && bun run build`, confirm zero violations, update `ROUTE_GZIP_BUDGETS_KB` and route denylists in `apps/web/scripts/check-entry-graph.mjs`, and document measured before/after gzip savings.
- [ ] **Task 2.6: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 2.7: Verification gate** — Run PR 2 commands in Section 4.

---

## 4. Verification Gate

```bash
# Impacted-only checks (never run repo-wide bun run test / lint / lint:types)
bun run test:changed
bun test scripts/package-side-effects.test.ts

# PR 2 explicit cross-workspace consumer tests (not always auto-selected by test:changed)
cd apps/web && bunx vitest run \
  src/lib/theme/theme-dom.test.ts \
  src/lib/theme/theme-bootstrap.test.ts \
  src/lib/theme/first-paint-contract.test.ts \
  src/lib/stores/public-theme.test.ts \
  src/lib/components/seo/generator-adventure-cover.test.ts \
  src/lib/components/seo/generator-artwork-subjects.test.ts \
  src/lib/components/seo/generator-artwork-gap.contract.test.ts \
  src/lib/components/seo/generator-artwork-report.test.ts \
  scripts/check-entry-graph.test.js

# Scoped build + entry-graph contract check (from apps/web)
cd apps/web && bun run build

# Lint, scoped type-check, Fallow audit
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit

# Pre-PR review & stamp
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
