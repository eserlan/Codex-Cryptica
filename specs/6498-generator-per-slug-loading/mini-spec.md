# Per-Slug Loading for Public Generator Pages (#6498) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Every `/generators/[slug]` and `/generators/[theme]/[slug]` page eagerly bundles the metadata, guides, sample drafts, form components, default form states, and `generator-engine` configs for **all 52 generator slugs** at once. On `staging` (`7bfe41e`), `check-entry-graph.mjs` budgets both routes at **1,615 KB gzip** (measured **1,603.39 / 1,603.52 KB gzip** across 209 chunks, ~4.48 MB raw JS). Open PR #6510 (`#6495`) decouples `vault.svelte.ts` from generator handoffs, lowering those routes to **1,446.54 / 1,446.67 KB gzip** (budget **1,465 KB**).

The remaining ~1.45 MB gzip is dominated by two things:

1. All-slug static data modules in the client graph (`generator-page-meta.ts`, `generator-page-guides.ts`, `generator-page-drafts*.ts` — **446.3 KB raw / 132.9 KB gz** source) plus `generatePointCrawlLocal(...)` running at module evaluation (`generator-page-drafts.ts:1,528`, pulling `public-point-crawl`: **230.0 KB raw / 80.4 KB gz** across 28 files).
2. The `generator-config.ts` barrel (**3,320.2 KB raw / 1,121.4 KB gz** source across 229 `generator-engine` files) and hidden shared-helper imports (`public-dungeon`, `public-faction`, `public-quest`, `public-one-shot`, `public-names`) that keep **1,551.6 KB raw / 522.3 KB gz** (106 files) of `generator-engine` pinned on every generator page even without the form components.

Moving per-slug editorial/initial data into prerendered `+page.server.ts` loads, extracting the tiny shared constants/helpers out of heavy `generator-engine` modules, and lazily loading per-slug form fields and defaults (mirroring `generator-page-local-generation.ts`) should bring each generator page down to roughly **~350–500 KB gzip**.

### Scope & Boundaries

- **In Scope**:
  - Moving per-slug `meta`, `guide`, `initialDraft` (with lazy `point-crawl` draft construction), and `themeBootstrapConfig` into prerendered `+page.server.ts` loads for both `/generators/[slug=generator_slug]` and `/generators/[theme=theme_hub]/[slug=generator_slug]`.
  - Extracting three tiny, dependency-free shared helpers/constants from heavy `generator-engine` modules (`collectSessionNames` / `collectSessionTraits`, `FACTION_THEMES`, `themeToQuestGenre`) with re-exports for backwards compatibility, plus breaking `public-faction-constants.ts`'s import of `NAME_BAN_PROMPT` from `./public-npc` (pointing it at `./naming-policy`).
  - Lazy-loading `QuickNamesPanel.svelte` only on `"names"` / `"fantasy-names"`, and pointing `quick-names.ts` at `public-names-constants.ts`.
  - Switching all 48 leaf `*FormFields.svelte` components (and the 15 unit tests mocking `generator-config.js`) from the `generator-config.ts` barrel to direct per-slug `generator-engine/public-<slug>[-constants]` imports.
  - Replacing eager imports of the 5 form-field group components and 3 defaults modules in `GeneratorPageFormFields.svelte` and `GeneratorPageContent.svelte` with keyed per-slug dynamic loaders (following `generator-page-local-generation.ts`) and server-seeded initial defaults.
  - Tightening `apps/web/scripts/check-entry-graph.mjs` budgets and denylist rules to prevent cross-slug/barrel regressions.
- **Out of Scope**:
  - Altering public URLs, discovery registry entries, canonical paths, or SEO copy (Constitution XIII: no new/repositioned discovery pages).
  - Refactoring `apps/web/src/lib/content/labels/aggregate.ts` (`/explore`), `apps/web/src/lib/seo/llms-generators.ts`, or `apps/web/src/routes/sitemap.xml/+server.ts` (non-generator callers of `slugMeta`).
  - Changing generator output schemas, prompts, local generation logic, or `apps/web/src/lib/services/seo/generator-config.ts` itself (kept intact for any remaining test callers such as `first-paint-contract.test.ts`).
  - Enabling package-wide `sideEffects: false` / barrel tree-shaking (tracked separately in `#6503`).
  - Splitting `public-*-constants.ts` for generators that do not already have one (unless needed in a later follow-up once measured build output shows an unexpectedly large single-slug module).
  - In-app campaign generator UI (`campaign-generator-registry`), `/tools/*` routes (confirmed not to render `GeneratorPageContent`), or `/answers/[slug]` (`#6499`).

### Acceptance Criteria

- [ ] Both `/generators/[slug]` and `/generators/[theme]/[slug]` render identical SSR HTML (`pageTitle`, `metaDescription`, `ogImage`, `introTitle`, FAQs, guide, initial draft, and pre-paint theme bootstrap script) with zero hydration mismatch and zero flash of unstyled/wrong theme.
- [ ] `generator-page-meta.ts`, `generator-page-guides.ts`, and `generator-page-drafts*.ts` are absent from the client static entry closure of both generator routes (`check-entry-graph.mjs` denylist enforced).
- [ ] Importing `generator-page-drafts.ts` does not execute `generatePointCrawlLocal(...)` at module evaluation time; requesting `"point-crawl"` via `getSlugDraft("point-crawl")` still produces the same draft and caches it.
- [ ] `generator-config.ts` and unrelated generators' `public-*` modules (`public-adventure.ts`, `public-one-shot.ts`, `public-dungeon.ts`, `public-faction.ts`, `public-quest.ts`, `public-names.ts`, `public-point-crawl.ts`, etc.) are absent from the static entry closure of both generator routes (`check-entry-graph.mjs` denylist enforced).
- [ ] Navigating client-side between slugs on the same route (e.g. `/generators/npc` → `/generators/settlement`, `/generators/names` → `/generators/fantasy-names`) loads the target slug's form fields and defaults, discards stale in-flight loads, and preserves existing handoff/recovery/remix behaviour.
- [ ] If a dynamic form-field or defaults chunk fails to load, the user sees a clear inline fallback with a retry action (and failed promises are evicted from the cache so retry actually re-fetches, matching `preloadLocalGenerator`).
- [ ] `ROUTE_GZIP_BUDGETS_KB` in `apps/web/scripts/check-entry-graph.mjs` is lowered after each bundle-reducing slice to lock in the measured savings (target after Slice 3: **≤ ~520 KB gzip**, measured ~350–500 KB gzip + headroom).
- [ ] Every slice passes impacted-only validation, `vite build && bun scripts/check-entry-graph.mjs`, Fallow audit, and `codex-review`.

---

## 2. Technical Plan (How & Where)

### Measured Baseline & Attribution

> **Measurement note**: Source raw/gzip sizes below were measured directly with Bun on checkout `7bfe41e` (pre-PR #6510). Transitive `generator-engine` closures follow static value `import`/`export ... from` edges inside `packages/generator-engine/src/`. Minified Rollup bundle gzip is typically ~65–85% of raw source gzip, and shared utility files overlap across closures, so exact per-PR deltas must be confirmed by `cd apps/web && bunx vite build && bun scripts/check-entry-graph.mjs` after each slice. No in-browser profiling or production build was run for this mini-spec.

| Metric                                                                                                | Value                                                                                                                                                                                                                                                                   | Source                                 |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `/(marketing)/generators/[slug=generator_slug]` on `staging`                                          | **1,603.39 KB gz** (209 chunks; budget **1,615 KB**)                                                                                                                                                                                                                    | PR #6510 & `check-entry-graph.mjs:109` |
| `/(marketing)/generators/[theme=theme_hub]/[slug=generator_slug]` on `staging`                        | **1,603.52 KB gz** (budget **1,615 KB**)                                                                                                                                                                                                                                | PR #6510 & `check-entry-graph.mjs:110` |
| Both routes after open PR #6510 (`#6495`, `vault.svelte.ts` decoupled)                                | **1,446.54 / 1,446.67 KB gz** (183 chunks; new budget **1,465 KB**)                                                                                                                                                                                                     | PR #6510 body                          |
| `generator-page-meta.ts` (2,725 L)                                                                    | 148.3 KB raw / 36.9 KB gz src (avg **2.85 KB raw / 0.71 KB gz** per slug)                                                                                                                                                                                               | Direct measurement                     |
| `generator-page-guides.ts` (1,954 L)                                                                  | 109.5 KB raw / 33.1 KB gz src (avg **2.11 KB raw / 0.64 KB gz** per slug)                                                                                                                                                                                               | Direct measurement                     |
| `generator-page-drafts*.ts` (11 files)                                                                | 188.5 KB raw / 62.9 KB gz src                                                                                                                                                                                                                                           | Direct measurement                     |
| `public-point-crawl` (module-eval draft at `drafts.ts:1,528`)                                         | 230.0 KB raw / 80.4 KB gz src (28 files)                                                                                                                                                                                                                                | Transitive closure                     |
| `generator-config.ts` full value closure (all 51 configs)                                             | **3,320.2 KB raw / 1,121.4 KB gz** src (229 files)                                                                                                                                                                                                                      | Transitive closure                     |
| Shared non-form/non-defaults closure (`hub-state` + `mount` + `content` + `theme-maps` + `local-gen`) | **1,551.6 KB raw / 522.3 KB gz** src (106 files)                                                                                                                                                                                                                        | Transitive closure                     |
| 48 leaf `*FormFields.svelte` components (+ 6 dispatcher/group files)                                  | 286.6 KB raw / 82.6 KB gz src (avg ~5.3 KB raw / ~1.5 KB gz per file)                                                                                                                                                                                                   | Direct measurement                     |
| Key hidden shared-path blockers:                                                                      |                                                                                                                                                                                                                                                                         |                                        |
| — `public-one-shot.ts` (via `hub-state.ts` for `oneShotConfig.genres`)                                | 585.5 KB raw / 203.1 KB gz (58 files)                                                                                                                                                                                                                                   | Transitive closure                     |
| — `public-dungeon.ts` (via `local-gen.ts` & `generation.ts` for 2 regex helpers)                      | 544.2 KB raw / 197.2 KB gz (43 files)                                                                                                                                                                                                                                   | Transitive closure                     |
| — `public-faction.ts` (via `theme-maps.ts`, `hub-state.ts`, `mount.ts`, `Content`)                    | 416.9 KB raw / 131.8 KB gz (25 files)                                                                                                                                                                                                                                   | Transitive closure                     |
| — `public-settlement.ts` (via `hub-state.ts` for `createSettlementFields`)                            | 382.8 KB raw / 125.7 KB gz (27 files)                                                                                                                                                                                                                                   | Transitive closure                     |
| — `public-quest.ts` (via `hub-state.ts` & `Content` for `themeToQuestGenre`)                          | 305.0 KB raw / 105.8 KB gz (34 files)                                                                                                                                                                                                                                   | Transitive closure                     |
| — `public-names.ts` (via unconditional `QuickNamesPanel.svelte` import)                               | 258.5 KB raw / 87.8 KB gz (24 files)                                                                                                                                                                                                                                    | Transitive closure                     |
| Existing lightweight engine constant modules                                                          | 15 `public-*-constants.ts` / `public-social-hub-config.ts` (e.g. `theme-id-labels.ts`: 3.0 KB raw / 0.9 KB gz; `public-social-hub-config.ts`: 7.8 KB raw / 2.8 KB gz; `public-names-constants.ts`: 12.2 KB raw / 2.9 KB gz; `naming-policy.ts`: 12.7 KB raw, 0 imports) | Direct measurement                     |

### Estimated Savings per PR Slice (post-PR #6510 baseline: ~1,447 KB gz)

| Slice                                  | What leaves the static entry graph                                                                                                                                                                                                                                                                                                                                                                      | Estimated gz delta (min)                                      | Expected route gz      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------- |
| **PR Slice 1**                         | `generator-page-meta.ts`, `generator-page-guides.ts`, `generator-page-drafts*.ts` (~133 KB gz src), eager `generatePointCrawlLocal` (partial overlap with `generator-config.ts` until Slice 3)                                                                                                                                                                                                          | **-110 to -160 KB gz**                                        | **~1,285–1,335 KB gz** |
| **PR Slice 2**                         | `session-diversity`, `FACTION_THEMES`, `themeToQuestGenre`, `NAME_BAN_PROMPT` cycle, server-side `themeBootstrapConfig`, lazy `QuickNamesPanel`. Removes the **1,551.6 KB raw / 522.3 KB gz** shared engine blocker. Direct drop is modest until Slice 3 removes the last `generator-config.ts` barrel imports from defaults & leaf forms (mainly `public-names` / `public-point-crawl` if not shared). | **-0 to -100 KB gz** _(unblocks Slice 3)_                     | **~1,185–1,335 KB gz** |
| **PR Slice 3**                         | Remaining `generator-config.ts` barrel (3,320.2 KB raw / 1,121.4 KB gz src), 47 unused leaf `*FormFields.svelte` (~80 KB gz src), 3 all-slug defaults modules                                                                                                                                                                                                                                           | **-700 to -900 KB gz**                                        | **~350–500 KB gz**     |
| **Total vs post-#6510 (vs `staging`)** |                                                                                                                                                                                                                                                                                                                                                                                                         | **-945 to -1,100 KB gz** (_-1,100 to -1,250 KB vs `staging`_) | **~350–500 KB gz**     |

### Architecture & Touchpoints

#### Affected Packages / Files

**PR Slice 1 — Server-loaded `meta`, `guides`, `drafts` + lazy point-crawl draft (15 files, non-mechanical)**

- `apps/web/src/lib/components/seo/generator-page-drafts.ts` (538 L — do not widen): remove top-level `generatePointCrawlLocal` import and line 528 eager execution; add `getSlugDraft(slug: ValidSlug): GeneratorOutput | null` that caches and lazily invokes `generatePointCrawlLocal(...)` only when `slug === "point-crawl"`. Keep `slugDrafts` exported (without eager point-crawl evaluation) so existing tests keep working; wait to confirm whether any test accesses `slugDrafts["point-crawl"]` (grep found none in `generator-page-meta.test.ts` or `generator-save*.test.ts`).
- `apps/web/src/lib/components/seo/generator-page-server-data.ts` (new): shared server-only helper `loadGeneratorPageData(slug: ValidSlug)` returning `{ meta, guide, initialDraft }` (JSON-serialisable plain objects; verified zero functions in `slugMeta` and `SLUG_GUIDES`).
- `apps/web/src/lib/components/seo/generator-page-server-data.test.ts` (new): unit tests covering valid slug, lazy point-crawl evaluation (not called on import, cached on repeat), unknown slug handling, and `slugDrafts` non-point-crawl compatibility.
- `apps/web/src/routes/(marketing)/generators/[slug=generator_slug]/+page.server.ts` (replaces `+page.ts`): owns `prerender = true`, `entries`, and `load` returning `{ slug, meta, guide, initialDraft }`.
- `apps/web/src/routes/(marketing)/generators/[slug=generator_slug]/+page.ts`: removed.
- `apps/web/src/routes/(marketing)/generators/[slug=generator_slug]/+page.svelte`: forwards `data.meta`, `data.guide`, `data.initialDraft` to `GeneratorPageContent`.
- `apps/web/src/routes/(marketing)/generators/[slug=generator_slug]/generators.test.ts`: switch import from `./+page` to `./+page.server`.
- `apps/web/src/routes/(marketing)/generators/[theme=theme_hub]/[slug=generator_slug]/+page.server.ts` (replaces `+page.ts`): same `prerender = true`, `entries`, and `load` returning `{ theme, slug, meta, guide, initialDraft }`.
- `apps/web/src/routes/(marketing)/generators/[theme=theme_hub]/[slug=generator_slug]/+page.ts`: removed.
- `apps/web/src/routes/(marketing)/generators/[theme=theme_hub]/[slug=generator_slug]/+page.svelte`: forwards `data.meta`, `data.guide`, `data.initialDraft` and `urlHubTheme={data.theme}`.
- `apps/web/src/routes/(marketing)/generators/[theme=theme_hub]/[slug=generator_slug]/page.test.ts`: switch imports from `./+page` to `./+page.server`.
- `apps/web/src/lib/components/seo/GeneratorPageContent.svelte` (645 L — shrinks): remove static imports of `slugMeta`, `slugDrafts`, `getGeneratorGuide`; accept optional `meta`, `guide`, `initialDraft` props (merged with `metaOverrides` / `initialDraftOverride` as today).
- `apps/web/src/lib/components/seo/GeneratorPageContent.test.ts`: pass a minimal `meta`/`guide` fixture matching the route contract.
- `apps/web/scripts/check-entry-graph.mjs`: add `generator-page-meta.ts`, `generator-page-guides.ts`, and `generator-page-drafts` to `MARKETING_ROUTE_DENYLIST` (or a dedicated `GENERATOR_SLUG_DENYLIST` for the two `[slug]` routes if `/answers/[slug]` or other routes ever reference them), and lower `ROUTE_GZIP_BUDGETS_KB` for both generator routes.
- `apps/web/scripts/check-entry-graph.test.js`: regression test rejecting `generator-page-meta.ts`, `generator-page-guides.ts`, and `generator-page-drafts.ts` on `[slug]` routes.

**PR Slice 2 — Decouple shared `generator-engine` entry blockers + lazy `QuickNamesPanel` (18 files, non-mechanical)**

- `packages/generator-engine/src/session-diversity.ts` (new): move `collectSessionNames` and `collectSessionTraits` (41 lines of pure regex, zero imports) from `public-dungeon.ts:767-807`; re-export them from `public-dungeon.ts`.
- `packages/generator-engine/src/public-faction-themes.ts` (new): move `FACTION_THEMES` (16-string array) from `public-faction-constants.ts:115-132`; reuse in `public-faction-constants.ts` and `public-one-shot.ts`. Also change `public-faction-constants.ts:2` from `import { NAME_BAN_PROMPT } from "./public-npc"` to `"./naming-policy"` (12.7 KB, zero imports — breaks the 231 KB cycle!).
- `packages/generator-engine/src/quest-theme-map.ts` (new): move `themeToQuestGenre` (20 lines) from `public-quest.ts:24-43`; re-export from `public-quest.ts`.
- `packages/generator-engine/src/session-diversity.test.ts` (new): unit tests for `collectSessionNames` / `collectSessionTraits` (success + empty/malformed inputs).
- `packages/generator-engine/package.json`: verify wildcard `"./*": "./src/*.ts"` already covers the three new subpaths (it does at line 24 — no edit needed unless explicit export listing is desired).
- `apps/web/src/lib/components/seo/generator-page-local-generation.ts` (518 L — no growth): switch `collectSessionNames` / `collectSessionTraits` import from `generator-engine/public-dungeon` to `generator-engine/session-diversity`.
- `apps/web/src/lib/components/seo/generator-page-generation.ts`: switch `collectSessionNames` / `collectSessionTraits` import to `generator-engine/session-diversity`.
- `apps/web/src/lib/components/seo/generator-theme-maps.ts`: switch `factionConfig.themes` to `FACTION_THEMES` from `generator-engine/public-faction-themes`.
- `apps/web/src/lib/components/seo/generator-page-mount.ts`: switch `themeIdToLabel` from `generator-config.js` to `generator-engine/theme-id-labels`.
- `apps/web/src/lib/components/seo/quick-names.ts`: switch `nameGeneratorConfig` from `generator-config.js` to `generator-engine/public-names-constants` (12.2 KB raw / 2.9 KB gz, zero deps).
- `apps/web/src/lib/components/seo/generator-page-bootstrap.ts` (new, server-only): extract `resolveGeneratorBootstrapConfig` and its simulation helpers from `generator-page-hub-state.ts:343-579` (resolves Constitution XIV trigger on 580-line `hub-state.ts`!), invoked from `generator-page-server-data.ts`.
- `apps/web/src/lib/components/seo/generator-page-hub-state.ts` (shrinks from 580 L to ~340 L): replace heavy `generator-config.js` imports with `themeIdToLabel`, `FACTION_THEMES`, `themeToQuestGenre`, `socialHubConfig` (`public-social-hub-config`), `shipConfig` (`public-ship-constants`), `alienRaceConfig` (`public-alien-race-constants`), `pantheonConfig` (`public-pantheon-constants`), `settlementConfig` (`public-settlement-constants`), and minimal genre-list constants for `nation`, `language`, `newsSheet`, `starSystem`, `oneShot`. (Zero generator logic pulled.)
- `apps/web/src/lib/components/seo/generator-page-form-theme.ts`: replace `personalityConfig`, `businessConfig`, `magicSystemConfig`, `rumourConfig`, `puzzleConfig` imports from `generator-config.js` with minimal genre-list constants (or accept `knownGenres` passed by the active slug's form callback).
- `apps/web/src/lib/components/seo/generator-page-server-data.ts` + both `+page.server.ts` + `+page.svelte`: include `themeBootstrapConfig` in server load data and pass to `GeneratorPageContent`.
- `apps/web/src/lib/components/seo/GeneratorPageContent.svelte`: accept optional `themeBootstrapConfig` prop (falling back to `{ mode: "none" }` or simple fallback in isolated tests), switch `factionConfig.themes[0]` → `FACTION_THEMES[0]`, `themeToQuestGenre` → `quest-theme-map`, `nameGeneratorConfig` → `public-names-constants`, `oneShotConfig.genres` → `FACTION_THEMES`, and lazily import `QuickNamesPanel.svelte` only when `isNamesPage` is true (`{#await import("./QuickNamesPanel.svelte")}`).
- `apps/web/scripts/check-entry-graph.mjs` (+ `.test.js`): add `public-dungeon.ts`, `public-faction.ts`, `public-quest.ts`, `public-names.ts`, and `public-point-crawl.ts` to the `[slug]` route denylist (and lower budgets if measured gzip dropped).

**PR Slice 3 — Per-slug dynamic form-field loader, direct leaf imports & lazy per-slug defaults**
_(Sub-slice option: the 48 mechanical 1-line leaf import swaps + 15 matching test mock updates can ship as a tiny mechanical prep PR **3a** immediately before **3b** if reviewers prefer smaller diffs. Total non-mechanical files in 3b: ~14.)_

- **Mechanical leaf import swap (48 files + 15 test mocks)**:
  - All 48 leaf `*FormFields.svelte` files under `apps/web/src/lib/components/seo/` (47 directly in `seo/` plus `fields/BusinessFormFields.svelte`): replace `#lib/services/seo/generator-config.js` with direct imports from `generator-engine/public-<slug>-constants` (where one of the 15 existing constants modules exists, e.g. `public-adventure-constants`, `public-alien-race-constants`, `public-council-vote-constants`, `public-creature-constants`, `public-dungeon-constants`, `public-faction-constants`, `public-magic-system-constants`, `public-names-constants`, `public-npc-constants`, `public-pantheon-constants`, `public-rumour-constants`, `public-settlement-constants`, `public-ship-constants`, `public-social-hub-config`, `public-tome-constants`), `generator-engine/public-<slug>` (remaining slugs), `generator-engine/public-faction-themes`, and `#lib/services/seo/generator-helpers.js` (`pickFrom` / `getRandomItems`).
  - Update the 15 leaf unit tests that `vi.mock("#lib/services/seo/generator-config.js", ...)` to mock the new direct module path.
- **Per-slug dynamic form loader & defaults (~14 non-mechanical files)**:
  - `apps/web/src/lib/components/seo/generator-page-form-loader.ts` (new): keyed `Record<ValidSlug, () => Promise<Component>>` map directly importing each leaf `*FormFields.svelte` (mirroring `generator-page-local-generation.ts`'s `loaded` `Map` + cache eviction on rejection). The 5 intermediate group components (`Generator{Core,Social,Identity,Story,World}FormFields.svelte`) stay intact for `GeneratorFormGroups.test.ts` OR can be replaced cleanly if unused — keeping them preserves existing tests with zero churn, and leaving them unreferenced by `GeneratorPageFormFields.svelte` keeps them off the production entry graph. _(Check `generator-page-form-fields.test.ts` lines 77–81, which assert `<GeneratorCoreFormFields` in source — update that test to verify the per-slug loader covers all 52 valid slugs.)_
  - `apps/web/src/lib/components/seo/GeneratorPageFormFields.svelte`: replace static imports of the 5 group components with async per-slug loading via `generator-page-form-loader.ts` (with a stale-request token so rapid client navigation never renders the previous slug's form, an inline loading placeholder, and an error/retry state using Tailwind 4 semantic tokens and `icon-[lucide--*]` classes). Bindings and callbacks keep the exact `GeneratorPageFormProps` contract (`expectTypeOf` check in `GeneratorFormGroups.test.ts:111`).
  - `apps/web/src/lib/components/seo/generator-page-defaults-loader.ts` (new): per-slug defaults factory (server-callable for initial render via `generator-page-server-data.ts`, plus lazy client `import()` map for client-side navigation between slugs so `GeneratorPageContent.svelte` never statically imports all 3 defaults files).
  - `apps/web/src/lib/components/seo/generator-page-server-data.ts` + both `+page.server.ts` + `+page.svelte`: include `initialFormDefaults` for the initial slug (computed using `initialHubGenre = resolveHubGeneratorGenre(theme ?? null)` and default empty handoff; client `initializeHandoffState` patches handoff fields on mount as today).
  - `apps/web/src/lib/components/seo/GeneratorPageContent.svelte`: remove static imports of `createCharacterDefaults`, `createSettingDefaults`, and `createAdventureDefaults`; initialise `forms` from `initialFormDefaults` (with empty safe objects for inactive form slices so `GeneratorPageContent` effects never crash on `undefined`), and lazily load the target slug's defaults slice when `slug` changes client-side (guarded by request counter).
  - `apps/web/src/lib/components/seo/generator-page-form-loader.test.ts` & `generator-page-defaults-loader.test.ts` (new): success path for every slug + negative/rejection path (cache eviction + retry succeeds + stale response discarded).
  - `apps/web/src/lib/components/seo/generator-page-form-fields.test.ts`: update static-source assertions to verify per-slug lazy dispatch for all slugs.
  - `apps/web/scripts/check-entry-graph.mjs` & `.test.js`: add `services/seo/generator-config.ts`, `generator-page-character-defaults.ts`, `generator-page-setting-defaults.ts`, `generator-page-adventure-defaults.ts`, `public-adventure.ts`, `public-one-shot.ts`, and `public-business.ts` to the `[slug]` route denylist, and lower `ROUTE_GZIP_BUDGETS_KB` to the measured post-build value (~350–500 KB + ~10–15% headroom).

#### Blast-Radius Caller Check (outside or across edited modules)

- **`slugMeta` callers** (kept working — `generator-page-meta.ts` itself stays exported unchanged):
  - `apps/web/src/lib/content/labels/aggregate.ts` (used by `/explore`) — unaffected.
  - `apps/web/src/lib/seo/llms-generators.ts` — unaffected.
  - `apps/web/src/routes/sitemap.xml/+server.ts` — unaffected.
  - Tests: `generator-page-meta.test.ts`, `generator-catalogue.test.ts`, `magic-system-editorial.test.ts`, `generator-url-family.test.ts`, `issue-2851-clusters.test.ts`, `point-crawl-cross-links.test.ts`.
- **`SLUG_GUIDES` / `getGeneratorGuide` callers**: only `GeneratorPageContent.svelte` (value) plus `import type` in `GeneratorGuideLinks.svelte`, `GeneratorGuideSection.svelte`, `SEOGeneratorLayout.svelte`, `generator-types.ts`, and 9 editorial/guide unit tests (all unaffected).
- **`slugDrafts` / `extendedSlugDrafts` callers**: only `GeneratorPageContent.svelte` (value) plus 20+ test files (all unaffected as long as `slugDrafts` stays exported without eager `generatePointCrawlLocal()`). `generator-page-drafts-extended.test.ts` checks SHA-256 hashes and iteration order — untouched.
- **`collectSessionNames` / `collectSessionTraits`, `factionConfig.themes`, `themeToQuestGenre` callers**: re-exported from their original modules (`public-dungeon.ts`, `public-faction-constants.ts`, `public-quest.ts`), so cross-workspace consumers in `packages/generator-engine` and `apps/web` keep working untouched. Re-run `packages/generator-engine` tests for `public-dungeon`, `public-faction`, `public-quest`, `theme-genre`, and `loading-messages`.
- **`vi.mock("#lib/services/seo/generator-config.js", ...)` tests impacted in Slice 3** (all 15 must be updated alongside the leaf component import swap):
  - `CreatureFormFields.test.ts`, `PlotTwistFormFields.test.ts`, `PersonalityFormFields.test.ts`, `PuzzleFormFields.test.ts`, `AlienRaceFormFields.test.ts`, `WorldFormFields.test.ts`, `DungeonFormFields.test.ts`, `StarSystemFormFields.test.ts`, `SettlementFormFields.test.ts`, `FactionFormFields.test.ts`, `LanguageFormFields.test.ts`, `MagicItemFormFields.test.ts`, `RumourFormFields.test.ts`, `ShipFormFields.test.ts`, `MysteryInvestigationFormFields.test.ts`.
- **`generator-page-form-fields.test.ts`**, **`GeneratorFormGroups.test.ts`**, **`GeneratorPageContent.test.ts`**, and **`apps/web/src/lib/theme/first-paint-contract.test.ts`**: explicitly verify and run in the Slice 2/3 gates.

#### Data Contracts & State Flow

- **SvelteKit prerendered route data**: Both routes (`52` canonical + `16 × 52 = 832` themed = **884** prerendered pages, well inside Cloudflare Pages' 20,000-file limit) emit per-slug `__data.json` containing `{ slug, theme?, meta, guide, initialDraft, themeBootstrapConfig, initialFormDefaults }` (all plain JSON).
- **Svelte 5 Runes**: `GeneratorPageContent.svelte` uses `$derived` for `meta`, `guide`, `relatedLinks`, and `initialDraft` from `$props()`, avoiding `$state(prop)` mirroring. `forms` remains a reactive `$state` object initialised with the active slug's defaults (plus safe empty records for inactive keys only where cross-slug effects reference them), using `$state.snapshot(forms)` when passing snapshots to demand observers and async handlers.
- **Persistence**: No IndexedDB, OPFS, `localStorage`, or schema migration changes. Existing `UIPersistence` DI prop, session recovery (`saveGeneratorSetupState`), reload output (`consumeGeneratorOutputAfterReload`), and remix (`?remix=...`) contracts are unchanged.
- **Constitution Check**:
  - I (Library-First): tiny shared helpers extracted into `packages/generator-engine/src/`.
  - II (TDD): failing tests first for every slice (success + failure/stale-request paths).
  - V (Privacy): 100% prerendered/local client-side; zero new remote storage or tracking.
  - VIII (DI): preserves `UIPersistence` constructor injection.
  - XIII (Discovery): zero URL or intent changes.
  - XIV (Bounded Responsibility): shrinks `GeneratorPageContent.svelte` (645 L) and splits `generator-page-hub-state.ts` (580 L → ~340 L); `generator-page-meta.ts` / `guides.ts` are pure data catalogues exempt under XIV.4.

#### UI Conventions

- Any inline loading/error fallback while fetching a lazy form-field chunk uses Svelte 5 Runes, Tailwind 4 semantic tokens (`bg-theme-surface`, `text-theme-primary`, `text-theme-secondary`, `border-theme-border`), and Iconify utility classes (`class="icon-[lucide--loader-2] h-4 w-4 animate-spin"`, `class="icon-[lucide--alert-triangle] h-4 w-4"`). Never import from `lucide-svelte`.

### Key Technical Decisions & Tradeoffs

- **Prerendered `+page.server.ts` over client dynamic imports for `meta`, `guides`, `drafts`, `themeBootstrapConfig`, and initial `formDefaults`**: Zero extra JS chunks, zero client waterfall on first paint, full SSR HTML preserved, and SvelteKit automatically fetches only the target slug's tiny `__data.json` (~3–8 KB) on client navigation. Tradeoff: slightly larger static build output (~884 tiny `__data.json` files), well below Cloudflare Pages limits.
- **Per-slug leaf form loader over 5 group-level loaders**: Group chunks still bundle huge unrelated engines (e.g. Story group contains `adventure` 826 KB + `one-shot` 585 KB + `business` 381 KB + `point-crawl` 230 KB). A keyed per-slug dynamic import map (matching `generator-page-local-generation.ts`) isolates each page to its own single leaf form component (~3–11 KB raw) and single engine module/constants file.
- **Keep `generator-page-drafts.ts`, `generator-config.ts`, and original engine re-exports intact**: Avoids touching 20+ existing editorial tests and non-generator callers while eliminating them completely from generator route entry graphs (verified by `check-entry-graph.mjs`).
- **Slice 2 extracts shared `generator-engine` blockers before Slice 3 removes barrel imports**: Eliminates the 1.55 MB hidden closure cleanly so Slice 3 delivers the headline drop (~1.3 MB → ~350–500 KB gz) without bloated diffs or surprise blockers.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Initial load receives `meta`, `guide`, `initialDraft`, `themeBootstrapConfig`, and `initialFormDefaults` synchronously from prerendered `data`; the active slug's leaf `*FormFields.svelte` chunk resolves immediately (and is preloaded/cached in a module `Map`). Client-side navigation fetches the next slug's `__data.json` plus its form/defaults chunk.
- **Negative / Error Path**:
  - Invalid slug or theme in `+page.server.ts` throws SvelteKit `error(404, ...)` exactly as today.
  - Dynamic import failure (offline/deploy skew) for a form-field chunk, defaults chunk, or `QuickNamesPanel` evicts the rejected promise from the cache `Map` (matching `preloadLocalGenerator`), logs nothing sensitive, and renders an inline error banner with a Retry button (which re-invokes the loader).
  - Setup recovery (`saveGeneratorSetupState` / `consumeGeneratorSetupState`) safely merges only objects whose keys exist in the active slug's form state.
- **Cancellation / Edge Case**:
  - Rapid client navigation (e.g. `npc` → `settlement` → `quest` before `settlement`'s chunk settles): monotonic request token (`++formLoadRequest`) discards out-of-order resolutions so the previous slug's form or defaults never overwrite the active slug.
  - Direct component mounting in tests without route server data (`GeneratorPageContent.test.ts`): optional props fall back cleanly without statically importing `slugMeta`, `SLUG_GUIDES`, `slugDrafts`, or `generator-config.ts`.
  - `names` ↔ `fantasy-names` navigation: preserves `{#key slug}` disclosure reset and fixed `FANTASY_NAME_THEME` behaviour, and avoids loading `QuickNamesPanel.svelte` on the other 50 slugs.
  - Optional form states (`tome`, `magicSystem`, `pointCrawl`, `business`): remain guarded against `undefined` during async load or test omission.
  - `point-crawl` draft: `getSlugDraft("point-crawl")` lazily generates and caches the draft only when requested; repeated calls return the identical cached object without re-running generation.

---

## 3. Tasks & Execution Sequence (When)

> **Prerequisite**: Rebase or branch from `staging` after open PR #6510 (`#6495`) merges so budget reductions build cleanly on `1,446.54 KB` / `1,465 KB` budget (if started earlier, keep PR #6510's denylist entries intact during rebase).

### PR Slice 1: Per-slug `meta`, `guides`, `drafts` via `+page.server.ts` + lazy point-crawl draft (15 files)

- [ ] **Task 1.1 (Tests first)**: Add `generator-page-server-data.test.ts` (valid slug, lazy `point-crawl` draft not evaluated on import + cached, invalid/missing slug handling) and add denylist regression test in `apps/web/scripts/check-entry-graph.test.js`. Update `generators.test.ts` and `[theme]/[slug]/page.test.ts` to import from `./+page.server`.
- [ ] **Task 1.2 (Lazy point-crawl + server helper)**: Add `getSlugDraft(slug)` in `generator-page-drafts.ts` removing top-level `generatePointCrawlLocal(...)` execution; create `generator-page-server-data.ts`.
- [ ] **Task 1.3 (Route & component wiring)**: Replace both `+page.ts` files with `+page.server.ts`, forward `{ meta, guide, initialDraft }` through both `+page.svelte` wrappers, and drop static `slugMeta` / `slugDrafts` / `getGeneratorGuide` imports from `GeneratorPageContent.svelte` (update `GeneratorPageContent.test.ts`).
- [ ] **Task 1.4 (Entry-graph guard)**: Update `apps/web/scripts/check-entry-graph.mjs` denylist + lower `ROUTE_GZIP_BUDGETS_KB` to measured post-build value (~1,285–1,335 KB gz + headroom).
- [ ] **Task 1.5 (Local review)**: Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and record `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 1.6 (Verification gate)**: Run Section 4 commands (including `vite build && bun scripts/check-entry-graph.mjs`).

### PR Slice 2: Shared `generator-engine` entry blockers + server `themeBootstrapConfig` + lazy `QuickNamesPanel` (18 files)

- [ ] **Task 2.1 (Tests first)**: Add `packages/generator-engine/src/session-diversity.test.ts` (success + empty/malformed inputs), tests for `generator-page-bootstrap.ts` (force/fallback/none modes + invalid theme fallback), and `check-entry-graph.test.js` assertions denying `public-dungeon.ts`, `public-faction.ts`, `public-quest.ts`, `public-names.ts`, and `public-point-crawl.ts` on `[slug]` routes.
- [ ] **Task 2.2 (Engine extractions)**: Extract `session-diversity.ts`, `public-faction-themes.ts`, and `quest-theme-map.ts` with backwards-compatible re-exports; point `public-faction-constants.ts:2` at `./naming-policy`.
- [ ] **Task 2.3 (SEO helper decoupling + server bootstrap)**: Extract `generator-page-bootstrap.ts` out of `generator-page-hub-state.ts`, wire `themeBootstrapConfig` through `generator-page-server-data.ts` and both `+page.server.ts` / `+page.svelte` files, switch `generator-page-local-generation.ts`, `generator-page-generation.ts`, `generator-theme-maps.ts`, `generator-page-mount.ts`, `generator-page-form-theme.ts`, `generator-page-hub-state.ts`, and `quick-names.ts` off heavy barrels, and lazy-load `QuickNamesPanel.svelte` in `GeneratorPageContent.svelte`.
- [ ] **Task 2.4 (Entry-graph guard)**: Enforce denylist entries and lower budgets if measured build size decreased.
- [ ] **Task 2.5 (Local review)**: Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and record `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 2.6 (Verification gate)**: Run Section 4 commands (including affected `packages/generator-engine` tests and `first-paint-contract.test.ts`).

### PR Slice 3: Leaf direct imports + per-slug dynamic form-field loader + lazy defaults (~14 non-mechanical files + 48 mechanical leaf swaps / 15 mock swaps)

_(Optional split: ship Task 3.2 as a standalone mechanical PR **3a** before Tasks 3.1/3.3–3.7 in PR **3b**.)_

- [ ] **Task 3.1 (Tests first)**: Add `generator-page-form-loader.test.ts` and `generator-page-defaults-loader.test.ts` covering all 52 valid slugs, cache reuse, rejected-import eviction + retry, and stale-request cancellation on rapid slug switch.
- [ ] **Task 3.2 (Mechanical leaf decoupling)**: Swap `#lib/services/seo/generator-config.js` → direct `generator-engine/public-<slug>[-constants]` (+ `public-faction-themes` / `generator-helpers`) in all 48 leaf `*FormFields.svelte` files, and update the 15 `vi.mock("#lib/services/seo/generator-config.js", ...)` unit tests listed in Section 2.
- [ ] **Task 3.3 (Dynamic loaders)**: Create `generator-page-form-loader.ts` and `generator-page-defaults-loader.ts` mirroring `generator-page-local-generation.ts`.
- [ ] **Task 3.4 (Component & route wiring)**: Update `GeneratorPageFormFields.svelte` (async per-slug dispatch, stale-request guard, semantic-token loading/error-retry states using Iconify classes), `generator-page-server-data.ts` + both routes (`initialFormDefaults`), and `GeneratorPageContent.svelte` (drop all 3 static defaults imports; lazy-load on client slug navigation).
- [ ] **Task 3.5 (Update structural test & entry-graph guard)**: Update `generator-page-form-fields.test.ts` to assert per-slug loader dispatch; add `generator-config.ts`, `generator-page-*-defaults.ts`, and unrelated `public-*` modules (`public-adventure.ts`, `public-one-shot.ts`, `public-business.ts`) to `apps/web/scripts/check-entry-graph.mjs` denylist; lower `ROUTE_GZIP_BUDGETS_KB` to measured post-build value + headroom (target ~350–500 KB gz).
- [ ] **Task 3.6 (Local review)**: Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and record `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 3.7 (Verification gate)**: Run Section 4 commands and verify manual smoke check of initial render + client-side slug switching + offline/failed-chunk retry.

---

## 4. Verification Gate

Run at the end of each PR slice (impacted-only; never full-repo `bun run test` / `lint` / `lint:types`):

```bash
bun run test:changed
bun run lint:changed

# Scoped type-check (in apps/web)
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error

# Production build & entry-graph verification (in apps/web)
cd apps/web && bunx vite build && bun scripts/check-entry-graph.mjs

# Cross-workspace / blast-radius consumer tests not always auto-selected by test:changed:
# (Slice 1)
cd apps/web && bunx vitest run src/lib/components/seo/generator-page-meta.test.ts src/lib/components/seo/generator-page-drafts-extended.test.ts src/lib/components/seo/generator-page-guides.test.ts src/lib/content/generator-catalogue.test.ts
# (Slice 2)
cd packages/generator-engine && bun test src/session-diversity.test.ts src/theme-genre.test.ts src/loading-messages.test.ts
cd apps/web && bunx vitest run src/lib/theme/first-paint-contract.test.ts src/lib/components/seo/generator-page-hub-state.test.ts src/lib/components/seo/generator-page-mount.test.ts
# (Slice 3)
cd apps/web && bunx vitest run src/lib/components/seo/GeneratorFormGroups.test.ts src/lib/components/seo/GeneratorPageContent.test.ts src/lib/components/seo/generator-page-form-fields.test.ts

# Static analysis gate & pre-PR review stamp
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
