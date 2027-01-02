# Codex-Cryptica Development Guidelines

Auto-generated from all feature plans. Last updated: 2026-11-11

## Active Technologies

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `hex-crawl-engine` (extended with `region/`), `map-engine` (`getHexNeighbors`, `getHexRange`, `hexDistance`, `hexToPoint`, `getHexCorners`), `zod`, the existing `HexCrawlStore`, `HexTerrainPicker`, Tailwind 4 semantic tokens, Iconify classes. No new third-party dependency. (4659-hex-region-generation)
- One optional additive field, `generated`, on existing hex records in `.codex/maps.json` (synced, backed up and exported with maps; removed from guest exports with the rest of `hexCrawl`). One device-local `localStorage` key, `codex-hex-region:<mapId>`. No IndexedDB, OPFS layout or migration change. (4659-hex-region-generation)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14; Cloudflare Workers runtime for `apps/workers/oracle-proxy` (179-in-app-feedback)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `map-engine` (hex maths; + `parseHexLabel`), `random-source-engine` (offline rolling), `session-journal-engine` (+ `formatHexExplored`), `schema` (`MapSchema` + optional `grid`, `hexCrawl`), `vault-engine` `GuestExporter` (strips `hexCrawl`), `@codex/ai-engine` (`aiClientManager`), `generator-engine` `formatCampaignContextBlock`, the exported `extractJsonObject`, `@codex/events` (`JOURNAL:CAPTURE`), Floating UI, `zod`, Tailwind 4 semantic tokens, Iconify classes. New internal package `packages/hex-crawl-engine`. No new third-party dependency. (178-hex-crawl-mode)
- Optional additive fields on the existing map records in `.codex/maps.json`: `grid` and `hexCrawl`. They are synced, backed up, exported and restored with maps. One new device-local display preference, `showTerrainIcons`, joins the existing per-map display settings. One device-local "AI notice dismissed" hint key. No IndexedDB, OPFS layout or migration change. (178-hex-crawl-mode)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + `packages/generator-engine` (extended with `point-crawl-*` modules), `schema`, `@codex/ai-engine` / `aiGeneratorGateway`, existing `$lib/utils/svg-export.ts`, Tailwind 4 semantic tokens, Lucide Iconify utility classes (`icon-[lucide--*]`). Zero new third-party dependencies. (177-point-crawl-generator)
- Transient client-side reactive state during generation; `localStorage` (`__codex_pending_import` array of `ImportDraft[]` via existing `SeoImportService`) for public-to-vault handoff; OPFS & IndexedDB (via existing `vault.createEntity` and `vault.addConnection`) when saving `Location` entities and the master overview `Note` entity in-app. Zero database migrations required. (177-point-crawl-generator)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `search-orchestrator` (`searchService`) and the Explorer's `entity-search-match`; `schema` (`isEntityVisible`, `Entity`); `@codex/ai-engine` (`DefaultContextRetrievalService.retrieveContext`); `@codex/oracle-engine` (`ChatMessage`, `OracleIntent`, `OracleGenerator.retrieveForQuery`); existing `CommandMenu` placement via Floating UI; `categories` store for type icons. New internal package `packages/entity-mention-engine`. No new third-party dependency. (4052-oracle-entity-mentions)
- Mentions are an optional `mentions` array on the existing persisted `ChatMessage` (chat history already in IndexedDB through `ChatHistoryService`). No new store, OPFS or vault schema change, so no migration. Old messages without the field stay valid. (4052-oracle-entity-mentions)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `onboarding-journey-engine` (extended), `help-engine` (`QUICK_PROMPT_SETS`, `FEATURE_REGISTRY`, `HelpArea`), `JourneyStore` (read-only outcome), `OnboardingStore` (`chosenGoal`, `goalInvitation`), `helpAssistant` and `cifPopout` (open and ask), `isHelpAssistantAvailable`, `helpStore` (tour), `modalUIStore` (dialogs), Floating UI (already a dependency), Tailwind 4 semantic tokens, Iconify classes. No new third-party dependency. (176-cif-contextual-tips)
- `localStorage` through the injected `StorageLike`: `codex-cif-tips` (preference, opt-in answer, tip history; device-wide). `sessionStorage`: `codex-cif-tips-session` (a tip was shown this session). No IndexedDB, OPFS or vault schema change, so no migration. (176-cif-contextual-tips)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `help-engine` (guidance action schema, catalogue, `validateAction`, quick prompts; extended with shell controls and `extraAvailable`), `HelpActionRunner` and `HelpHighlightService`, `onboarding-orchestrator` (extended), `OnboardingStore`, `helpStore` tour, `GettingStartedChecklist`, `vaultEventBus`, `@codex/events` app bus (`JOURNAL:CAPTURE`), `categories` store, `zod`. New internal package `packages/onboarding-journey-engine`. No new third-party dependency. (175-cif-guided-onboarding)
- `localStorage` through the injected `StorageLike`: `codex-onboarding-journey:<vaultId>` (journey progress), `codex_goal_invitation` and `codex_chosen_goal` (device-wide choice). `sessionStorage`: `codex-onboarding-journey-active` (reload rule). No IndexedDB, OPFS or vault schema change, so no migration. (175-cif-guided-onboarding)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `map-engine` (hex maths, renderer), `session-journal-engine` (capture, promote), `@codex/events` (`JOURNAL:CAPTURE`), `help-engine`, Tailwind 4 semantic tokens. No new third-party dependency. (171-solo-map-play)
- Existing per-map settings in `localStorage` (`soloFog`, `visionRange`; unchanged); existing IndexedDB `session_journals` (one optional field, `captureMapMoves`; no migration). Travel tally in memory only. (171-solo-map-play)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Canvas 2D API, `@codex/spatial-engine`, Tailwind 4 semantic tokens, Lucide Iconify utility classes (170-hex-crawling-maps)
- Browser-local OPFS (for standard 2D map mask WebP/PNG persistence) and `localStorage` / vault settings (for per-map grid settings). Zero new databases or external schemas required. (170-hex-crawling-maps)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + `packages/chronology-engine` (internal framework-free package), Tailwind 4 semantic tokens, Floating UI, `@codex/events`. No new third-party dependency. (3717-calendar-eras)
- Browser-local IndexedDB via existing `calendarStore` configuration persistence. No new database store or migration needed. (3717-calendar-eras)

- TypeScript 6.0.3, Bun 1.3.14 + Svelte 5 Runes, SvelteKit 2, `@codex/generator-engine`, `@codex/search-orchestrator`, `random-source-engine`, `@google/generative-ai` (159-ai-world-aware-tables)
- OPFS (Vault Files) & IndexedDB (via existing vault and random source stores; zero new database stores or schema flags) (159-ai-world-aware-tables)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Svelte 5, Tailwind 4 semantic tokens, Lucide Iconify utility classes, `@codex/search-orchestrator` (1515-table-missing-filters)
- Transient client-side reactive state (persisted preset views deferred to #1518) (1515-table-missing-filters)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Existing `chronology-engine`, Svelte components/stores, Playwright performance harness, Vitest (2147-timeline-agenda-bounded-rendering)
- N/A; deterministic benchmark data is synthetic and transient (2147-timeline-agenda-bounded-rendering)

- TypeScript, Svelte 5 Runes, SvelteKit 2, Cloudflare Workers + Cloudflare Turnstile, Web Crypto API (154-llm-session-ratelimit)
- Cloudflare Rate Limiting binding, client-side `sessionStorage` (154-llm-session-ratelimit)

- TypeScript, Cloudflare Workers runtime (no Node built-ins) + None new — Workers runtime `fetch`/`crypto` globals only, same as today's Gemini forwarding (`apps/workers/oracle-proxy` has no `package.json` of its own; built via Bun workspaces path resolution) (153-llm-model-registry)
- N/A — model registry is static in-code config, no database, no persistence this slice (FR-014) (153-llm-model-registry)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Zod/schema, `@codex/stat-sheet-engine`, existing (150-stat-sheet-marketplace)
- R2 for public listing/package records; IndexedDB vault-scoped (150-stat-sheet-marketplace)

- TypeScript 6.0.3, Bun 1.3.14 + Svelte 5 (Runes), SvelteKit 2, `@codex/generator-engine`, `@google/generative-ai` (148-guided-mode-quickstart)
- OPFS (Vault notes), IndexedDB (via vault stores), `localStorage` (`codex_guided_mode_active` preference) (148-guided-mode-quickstart)
- TypeScript 6.0.3, Bun 1.3.14 + Svelte 5 (Runes), SvelteKit 2 + `@codex/vault-engine`, Svelte 5 runes (`$state`, `$derived`, `$effect`), `diceRollerService`, `vttSessionService` (149-reusable-stat-sheets)
- Entity frontmatter (`statSheet`) via OPFS/IndexedDB in `vault.svelte.ts`; Stat Sheet templates stored in campaign IndexedDB/OPFS registry (149-reusable-stat-sheets)

- TypeScript 6.0.3, Svelte 5 (Runes), Bun 1.3.14 + SvelteKit 2, `@xyflow/svelte` (Spatial Canvas), `@google/generative-ai` (Gemini SDK via `aiClientManager`), `packages/generator-engine` (145-dungeon-structural-builder)
- OPFS & IndexedDB (via Vault Repository storing `.canvas` JSON documents and linked Concept notes) (145-dungeon-structural-builder)

- TypeScript 6.0.3, Bun 1.3.14 + Svelte 5 Runes, SvelteKit, `@google/generative-ai` (141-language-generator)
- OPFS (Vault notes) & IndexedDB (via vault stores) (141-language-generator)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Cloudflare Worker runtime (wrangler), FlexSearch, Svelte 5, Lucide-iconify utility (135-guest-vault-r2)
- Cloudflare R2 bucket (`codex-cryptica-statics`) for hosted files, IndexedDB (`PublishRegistry`) for local host settings (135-guest-vault-r2)
- Cloudflare R2 bucket (`codex-cryptica-statics`) for hosted files, IndexedDB (`PublishRegistry`) for local host settings, `localStorage` (`GuestHistory`) for guest browser history (135-guest-vault-r2)
- TypeScript 6.0.3, Bun 1.3.14 + Svelte 5 (Runes), SvelteKit 2, Tailwind 4, `@codex/events`, `generator-engine` (137-standalone-generator-session-hub)
- Client-side `sessionStorage` (session lifecycle) and `localStorage` (handoff payload `__codex_pending_import` for vault saving) (137-standalone-generator-session-hub)

- TypeScript 6.0.3 + Svelte 5 Runes, SvelteKit, Tailwind 4 (134-entity-navigation-history)
- N/A (In-memory session state) (134-entity-navigation-history)

- TypeScript 6.0.3 + Svelte 5 (Runes), SvelteKit, `@google/generative-ai` (Gemini SDK via `aiClientManager`), `@codex/vault-engine` (129-seo-landing-pages)
- `localStorage` (transient transfer), OPFS & IndexedDB (via vault stores) (129-seo-landing-pages)

- TypeScript 6.0.3 + Svelte 5 Runes + `@google/generative-ai` (Gemini SDK), SvelteKit, Tailwind 4, Zod (128-guest-character-chat)
- OPFS (Host vault file storage) and IndexedDB (Guest client-side chat persistence) (128-guest-character-chat)

- TypeScript 6.0.3 + Svelte 5 Runes, SvelteKit, `@google/generative-ai` (127-context-aware-entity-generator)
- OPFS (Vault Files), IndexedDB (via existing stores/vault.svelte.ts) (127-context-aware-entity-generator)

- TypeScript 6.0.3, Svelte 5 Runes + SvelteKit, `@google/generative-ai` (for category inference and template filling), `zod` (126-propose-entities)

- TypeScript 6.0.3 + Svelte 5 Runes, `@codex/vault-engine` (123-entity-templates)
- OPFS (Vault Files) for custom overrides, IndexedDB for settings if persistent (or local-only UI state as specified) (123-entity-templates)

- TypeScript 6.0.3, Svelte 5 Runes + `zod` (validation), `idb` (IndexedDB wrapper) (122-data-integrity-boundaries)
- IndexedDB (Metadata/Cache), OPFS (Vault Files) (122-data-integrity-boundaries)

- TypeScript 6.0.3 + zod (874-art-direction-clarification)

- TypeScript 6.0.3, Svelte 5 Runes + Svelte 5, Dexie (IndexedDB), Cytoscape.js (109-quicknote-scratchpad)
- IndexedDB (`quick_notes` store) (109-quicknote-scratchpad)

- TypeScript 6.0.3, Svelte 5 Runes + `@google/generative-ai`, `idb` (IndexedDB), `flexsearch`, `comlink` (102-oracle-store-decoupling)
- OPFS (Vault Files), IndexedDB (Chat History, Sync Registry), LocalStorage (UI State) (102-oracle-store-decoupling)

- TypeScript 6.0.3, Svelte 5 Runes + SvelteKit, Vitest, existing VTT managers under `apps/web/src/lib/stores/vtt/`, `VTTSessionService`, P2P host/guest services (099-map-session-decomposition)
- Browser `sessionStorage`/`localStorage` for VTT drafts/popouts, OPFS-backed encounter snapshot persistence via `VTTSessionService` (099-map-session-decomposition)

- TypeScript 5.9.x + `PeerJS`, Svelte 5 (Runes), `@codex/events` (098-p2p-host-service-decoupling)
- OPFS (Vault Files), IndexedDB (Registry) (098-p2p-host-service-decoupling)

- TypeScript 5.9.3, Svelte 5 (Runes) + SvelteKit, Google Identity Services (GIS), Drive REST v3, `@codex/sync-engine`, `idb` (096-gdrive-cloud-sync)
- OPFS (Primary), IndexedDB (Metadata), Google Drive (Cloud Mirror) (096-gdrive-cloud-sync)

- TypeScript 6.0.3 + None (Browser Native APIs only) (094-app-event-bus)
- N/A (Transient/In-memory) (094-app-event-bus)

- TypeScript 5.9.3, Svelte 5 (Runes) + SvelteKit, `@codex/sync-engine`, `@codex/vault-engine`, `idb` (093-directional-vault-sync)
- OPFS (Primary), IndexedDB (Metadata/Cache), Local Filesystem (Mirror via File System Access API) (093-directional-vault-sync)

- IndexedDB/OPFS (via `vault` store) (092-approve-draft-entities)

- TypeScript 5.9.3, Svelte 5 (Runes) + SvelteKit web app, `zod` for schema validation, `flexsearch` via `@codex/search-engine`, `js-yaml` for frontmatter. (090-entity-aliases)
- OPFS (via `VaultRepository`) using YAML frontmatter in Markdown files. (090-entity-aliases)

- TypeScript 5.9.3, Svelte 5 (Runes) + SvelteKit, Tailwind 4 (088-adjustable-sidebars)
- `localStorage` (via existing `uiStore` integration) (088-adjustable-sidebars)

- TypeScript 5.9.3 (Svelte 5 Runes) + `@google/generative-ai` (Gemini SDK), `idb` (IndexedDB), `packages/oracle-engine`, `packages/vault-engine` (087-gen-oracle-content)
- OPFS (Primary Vault), IndexedDB (Registry & Draft Metadata), LocalStorage (Auto-Archive setting) (087-gen-oracle-content)

- TypeScript 5.9.3, Svelte 5 (Runes) + Tailwind CSS 4, Lucide Svelte, Marked (for Markdown rendering if integrated into the web app) (083-style-guide-doc)
- Static Markdown files in the repository (`docs/` and/or `apps/web/src/lib/content/`) (083-style-guide-doc)

- TypeScript 5.9.3, Svelte 5 (Runes) + SvelteKit + Tailwind CSS 4, `@google/generative-ai`, `idb`, `lucide-svelte` (077-vault-front-page)
- OPFS (Vault Files, Local Images), IndexedDB (Metadata, Activity History) (077-vault-front-page)

- TypeScript 5.9.3, Svelte 5 (Runes) + SvelteKit, `@google/generative-ai` (075-free-oracle-use)
- IndexedDB (Settings) (075-free-oracle-use)

- TypeScript 5.9.3, Svelte 5 (Runes) + SvelteKit, Tailwind CSS 4 (074-staging-indicator)
- N/A (Transient UI State) (074-staging-indicator)

- TypeScript 5.9.3 (Svelte 5 Runes) + Svelte, Lucide-Svelte, Tailwind 4 (073-prominent-import)
- OPFS (via Importer package) (073-prominent-import)

- TypeScript 5.9.3 + Svelte 5 (Runes) + SvelteKit 2, FlexSearch, isomorphic-dompurify, Lucide Svelte (069-pop-out-help-window)
- LocalStorage (for help state persistence) (069-pop-out-help-window)

- TypeScript 5.9.3 + Svelte 5 (Runes), IndexedDB (`idb`) (067-oracle-store-refactor)
- IndexedDB (for chat history persistence via `ChatHistoryService`) (067-oracle-store-refactor)

- TypeScript 5.x, Node.js 20+ + Svelte 5 (Runes), `idb` (for history), Web Crypto API (for fair randomization) (066-die-rolling)
- IndexedDB (via `idb`) for session-based roll history (066-die-rolling)

- TypeScript 5.x, Node.js 20+, Svelte 5 (Runes) + SvelteKit, Lucide Svelte, Tailwind 4 (065-move-oracle-sidebar)
- LocalStorage (via `UIStore`) (065-move-oracle-sidebar)

- TypeScript 5.x / Markdown (GitHub Flavored) + `marked`, `marked-gfm-heading-id`, `isomorphic-dompurify` (already in `ArticleRenderer.svelte`) (064-help-blog-post)
- Static Markdown file in `apps/web/src/lib/content/blog/` (064-help-blog-post)

- TypeScript 5.x / Svelte 5 / SvelteKit 2 (routing, pre-rendering), `marked` (for Markdown-to-HTML if not already present or using Svelte components) (062-add-blog-path)
- Static JSON or Markdown files for articles (062-add-blog-path)

- TypeScript 5.x / Node.js 20+ / Svelte 5 (Runes) + `@xyflow/svelte` (for canvas management), `lucide-svelte` (icons), `idb` (metadata management) (061-spatial-canvas)
- OPFS (Origin Private File System) for `.canvas` JSON files; IndexedDB for canvas registry and metadata. (061-spatial-canvas)

- OPFS (Vault Data), IndexedDB via `idb` (Sync Registry metadata)

- TypeScript 5.x + Svelte 5, `idb`, Web File System Access API (059-robust-local-sync)
- IndexedDB (Metadata), OPFS (Internal Files), Local Filesystem (External Mirror) (059-robust-local-sync)

- TypeScript 5.x / Node.js 20+ / Svelte 5 + SvelteKit, `@sveltejs/adapter-static` (055-prerender-marketing)
- N/A (Static files) (055-prerender-marketing)

- TypeScript 5.x, Node.js 20+ + Svelte 5, `@google/generative-ai` (054-lite-no-ai)
- LocalStorage (for persistent setting `aiDisabled`) (054-lite-no-ai)

- IndexedDB (Metadata), OPFS (Files), LocalStorage (UI State/Last Reminded) (052-sync-reminder)

- TypeScript 5.x / Node.js 20+ + Svelte 5 (Runes), Tailwind 4, `idb` (IndexedDB wrapper), Gemini SDK (051-demo-mode)
- Transient (In-memory) for demo session; IndexedDB for conversion (051-demo-mode)

- TypeScript 5.x / Node.js 20+ + Svelte 5 (Runes), `idb` (IndexedDB), Web Crypto API (066-die-rolling)
- IndexedDB (`dice_history` store) (066-die-rolling)

- TypeScript 5.x, Node.js 20+ + Svelte 5 (Runes), Zod (Schema validation) (049-theme-based-jargon)
- N/A (Transient UI state derived from active theme) (049-theme-based-jargon)

- TypeScript 5.x, Node.js 20+ + `idb` (IndexedDB wrapper), Web Crypto API (for hashing), Svelte 5 (Runes) (046-import-state-management)
- IndexedDB (new `import_registry` store) (046-import-state-management)

- IndexedDB (via `idb`) for campaign settings, OPFS for vault metadata (045-campaign-date-picker)

- TypeScript 5.x / Node.js 20+ + Svelte 5 (Runes), `@google/generative-ai` (Gemini SDK), `idb` (IndexedDB), `flexsearch` (Search Engine) (044-oracle-chat-commands)
- OPFS (Vault Files), IndexedDB (Chat History, Search Index) (044-oracle-chat-commands)

- OPFS (Primary content storage), IndexedDB (Metadata & Graph Cache) (041-node-merging)

- TypeScript 5.x / Node.js 20+ + Svelte 5, `idb`, OPFS (Browser Native) (039-multi-campaign-switch)
- OPFS (Files), IndexedDB (Metadata/Registry) (039-multi-campaign-switch)
- TypeScript 5.x / Node.js 20+ + Svelte 5 (Runes), `@google/generative-ai` (Gemini SDK), `idb` (IndexedDB) (040-connections-proposer)
- IndexedDB (New store `proposals`), OPFS (Reading entities) (040-connections-proposer)

- TypeScript 5.x / Node.js 20+ + `@google/generative-ai` (for context), Browser Native `fetch` (for Imagen REST API), `idb` (for metadata) (011-oracle-image-gen)
- OPFS (Origin Private File System) for binary images, Markdown (frontmatter) for entity linkage. (011-oracle-image-gen)
- TypeScript 5.x / Node.js 20+ + Cytoscape.js (Graph Engine), Svelte 5 (UI Framework) (012-minimap)
- N/A (Transient UI state) (012-minimap)
- TypeScript 5.x / Node.js 20+ + Cytoscape.js, Svelte 5 (014-graph-focus-mode)
- N/A (UI-only state) (014-graph-focus-mode)
- OPFS (Vault), IndexedDB (Metadata Store)
- TypeScript 5.x, Node.js 20+ + Svelte 5, Cytoscape.js, `@google/generative-ai` (018-perf-improvements)
- OPFS (Origin Private File System), IndexedDB (via `idb`) (018-perf-improvements)
- TypeScript 5.x / Node.js 20+ + `@google/generative-ai`, FlexSearch, Svelte 5 (019-oracle-rag-improvements)
- IndexedDB (Chat History), Markdown (Vault) (019-oracle-rag-improvements)
- TypeScript 5.x / Node.js 20+ + Svelte 5, FlexSearch, marked (markdown parsing) (020-help-guide-system)
- LocalStorage (progress tracking), Static JSON/Markdown (content) (020-help-guide-system)
- TypeScript 5.x / Node.js 20+ + Svelte 5 (UI Framework), `packages/editor-core` (for content handling logic) (022-oracle-data-parsing)
- OPFS (Markdown files with YAML frontmatter) (022-oracle-data-parsing)
- TypeScript 5.x / Node.js 20+ + Svelte 5, Cytoscape.js, FlexSearch, `editor-core` (024-delete-nodes)
- OPFS (Primary), FSA (Sync) (024-delete-nodes)
- TypeScript 5.x / Node.js 20+ + Svelte 5, Turborepo, Vitest, Playwright (026-world-timeline)
- OPFS (Primary), FSA (Sync) (026-world-timeline)
- TypeScript 5.x / Node.js 20+ + Svelte 5, Cytoscape.js, Tailwind CSS 4.x, `idb` (for settings) (028-styling-templates)
- Vault Metadata (Markdown Frontmatter or `.codex/config.json`) (028-styling-templates)
- OPFS (Origin Private File System) via `editor-core`. (031-import-file-content)
- TypeScript 5.x + `cytoscape` (Core), `svelte` (UI) (032-central-node-orbit)
- N/A (Transient view state) (032-central-node-orbit)
- TypeScript 5.x + `cytoscape` (Graph Visualization), `svelte` (UI), `zod` (Validation) (033-connection-labels)
- Markdown YAML Frontmatter (Local-First) via `vault` store (033-connection-labels)
- TypeScript 5.x / Node.js 20+ + Svelte 5, Cytoscape.js, FlexSearch, `idb` (034-fog-of-war)
- OPFS (Vault Files), IndexedDB (Metadata), LocalStorage (UI State) (034-fog-of-war)

- OPFS (Origin Private File System) / IndexedDB (Metadata)
- FlexSearch (004-fuzzy-search)
- `@sveltejs/adapter-static` (005-gh-pages-deploy)
- IndexedDB Caching (007-scalability-hardening)
- Google Gemini API (008-lore-oracle)
- Tailwind CSS 4.x / Svelte 5 (009-mobile-ux-sync-feedback)

## Project Structure

```text
apps/
  web/          # SvelteKit application
packages/
  editor-core/  # Markdown editing logic
  graph-engine/ # Visualization logic
  schema/       # Shared data models
specs/          # Feature specifications
```

## Commands

bun run test:changed; bun run lint:changed

## Code Style

TypeScript: Follow standard conventions

## Implementation Guardrails (AI Guidelines)

Shared with `AGENTS.md` (read by Claude Code and Codex); keep the two in step.

- **Agent Operational Protocol**: You MUST strictly follow these behavioral rules:
  1.  **Think First**: Before changing code, state the goal, assumptions, and any uncertainty. Do not silently guess when the request is ambiguous.
  2.  **Simple Solutions**: Solve only the requested problem. Do not add extra features, abstractions, or "future-proofing" unless clearly needed (YAGNI).
  3.  **Surgical Changes**: Touch only the files and code required. Do not refactor, reformat, or "clean up" unrelated code.
  4.  **Verify Everything**: Define success criteria upfront. Run relevant tests, builds, and linting. Explicitly state what was and was not verified.
- **Style Guide Adherence**: ALWAYS read and adhere to `@docs/STYLE_GUIDE.md`. All UI components MUST use Svelte 5 Runes and Tailwind 4 semantic tokens (e.g., `text-theme-primary`).
- **Icon Usage**: NEVER use `lucide-svelte` components. ALWAYS use the Iconify utility pattern: `class="icon-[lucide--name] h-4 w-4"`.
- **Cross-layer Contract Test**: A feature that crosses package, worker or proxy boundaries, or touches persisted schemas or GM-only secrecy rules, needs at least one real cross-layer contract test, not only isolated mocked unit tests.
- **Reactive Snapshots**: Use `$state.snapshot(obj)` when passing state to non-reactive logic or async handlers to prevent stale references.
- **Mandatory Testing**: NEVER consider a feature or bug fix complete without corresponding unit tests. For every new logic branch or service method, you MUST add a test case. If an existing test file exists for the module, append to it; otherwise, create a new one. Verification is only complete when `bun run test:changed` passes with your changes.
- **Prefix Unused Vars**: Always prefix unused callback parameters or variables with an underscore (e.g., `_evt`) to satisfy strict `no-unused-vars` linting rules.
- **Svelte 5 Reactivity**: Avoid initializing `$state` directly from props (e.g., `let x = $state(prop)`). Use `$derived` for data that should stay in sync, or ensure the intent of a local-only copy is clear to avoid `state_referenced_locally` warnings.
- **Tailwind 4 Syntax**: Use Tailwind 4's `@reference`, `@theme`, and `@apply` rules correctly in Svelte `<style>` blocks. Ignore standard CSS linter warnings for these specific at-rules.
- **Package Type Safety**: When modifying or creating packages, ensure `node` types are included in `tsconfig.json` if the code uses Node globals (e.g., `Buffer`, `process`, `fs`).
- **Dependency Injection**: Always use constructor-based DI with sensible defaults for all services and stores. Export both the class and a default singleton. Avoid tight singleton coupling to facilitate unit testing.
- **Branching Strategy**: Always create a new branch for code changes, fixes, improvements, or refactoring. Never commit directly to the main branch.
- **No Baseline Tests / Impacted-Only Validation**: NEVER run repository-wide test suites (`bun run test`), repository-wide linters (`bun run lint`), or repository-wide typechecks (`bun run lint:types`) across the entire repository during development or PR verification. ALWAYS validate only the impacted/changed code via `bun run lint:changed` (`bun scripts/lint-changed.mjs`), `bun run test:changed` (`bun scripts/test-changed.mjs`), and scoped type-checking on affected workspaces.
- **Run Repo Scripts with Bun**: ALWAYS execute repository scripts using `bun`, NEVER `node` (e.g., `bun scripts/lint-changed.mjs`, `bun scripts/test-changed.mjs`).
- **Image Asset Storage (R2 / Cloudflare Only)**: NEVER commit generated or uploaded image assets (such as OpenGraph cards, screenshots, blog illustrations, or demo portraits) to the local git repository. All marketing, social share, and content image assets belong exclusively in Cloudflare R2 (`codex-cryptica-statics` bucket served via `https://assets.codexcryptica.com/`). Any local image files created temporarily during generation must be deleted immediately after uploading to R2.
- **PR Quality Gate**: Never create or open a Pull Request unless:
  1. Type-checking for affected workspaces passes with 0 errors (e.g., `bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error` in `apps/web` or affected workspaces via `bun scripts/affected-workspaces.mjs`).
  2. Changed-file lint passes with 0 errors (`bun run lint:changed` or `bun scripts/lint-changed.mjs`).
  3. Impacted tests pass with 0 errors (`bun run test:changed` or `bun scripts/test-changed.mjs`).
  4. Fallow audit passes with 0 introduced findings (`bun run fallow:audit`).
  5. The changes pass an independent read-only reviewer subagent running `codex-review` (Sweeps `0`–`8`; never self-stamped by the implementer), with the structured v1 receipt recorded via `bun scripts/codex-review-stamp.mjs --reviewer subagent:<id> --report-stdin --base origin/staging` (plus `--sweeps 0,1,2,3,4,5,6,7,8` if `REPORT_JSON` omits `sweeps`).
  6. `bun scripts/discovery-audit.mjs` passes, if the PR touches a public discovery page.
- **Pre-PR Invariants Checklist**: Before opening a PR, audit the diff against these recurring review failure modes and include at least one adversarial test for any invariant touched:
  1. **Async & post-`await` state re-checks**: After every `await`, assume active vault, route/component mount state, authorization grants, and queued/pending mutations may have changed. Re-check or bind to a token/epoch before mutating state, clearing queues, or showing errors.
  2. **Early bounds & linear complexity**: Enforce count, edge, byte-size, and DOM-node caps _before or during_ collection/rendering — never after materializing an unbounded snapshot. Avoid O(n²) linear scans inside per-item import/mutation loops; use a lookup map or index.
  3. **Scoping & identity normalization**: Key per-vault caches, queues, and outcome histories by `vaultId` (and identity scope where applicable), clear them on vault switch and permanent vault deletion, and do not over-normalize keys (e.g. `.toLowerCase()`) when case-distinct user labels are visibly distinct.
  4. **GM-only privacy & fail-closed durability**: Never expose hidden/GM-only entities, links, or queued text through player projections, guest exports, duplicate-key merges, or unwarned deletion flows. On multi-owner or storage failures, fail closed and roll back atomically without leaving orphaned local state.
  5. **UI, accessibility & Help hygiene**: Verify contrast on disabled/error states, restore keyboard focus when closing modals whose trigger may unmount, delay `URL.revokeObjectURL` past download start, and update in-app Help copy whenever adding user-facing warnings or workflows.
  6. **PR hygiene**: Never hand-write line-count diff stats in the PR body (they drift after follow-up commits).
  7. **Cross-context critical sections & fail-closed coordination**: Lock the full `read → plan/validate → write` span across every writer to a shared key across `Window ↔ second tab ↔ Service Worker ↔ Web Worker`. When `navigator.locks` or `BroadcastChannel` is unavailable or throws, return `"unknown"` and fail closed (or use a durable cross-tab lock); never fall back to a module-local `Map` or `"not held"` boolean.
  8. **Multi-stage async buffer & capacity lifetimes**: Attach one continuous cancellation, byte-zeroing, and slot-capacity handle from start across every `await` to terminal `finally` (including rejections and early returns), rather than point-fixing individual `await`s.
  9. **Injective storage-path encoding**: Never derive storage keys or filenames solely via lossy character replacement (e.g. stripping punctuation or lowercasing). Append a collision-free hash suffix or use reversible escaping, and include a collision test for two distinct inputs that would collide under lossy replacement.
  10. **Code ↔ Help limit/format parity**: Whenever changing limits, `<` vs `<=` boundaries, MIME types, or refusal reasons, `rg` `apps/web/src/lib/content/help/` and update matching Help copy in the same PR.

## Recent Changes

- 4659-hex-region-generation: Added TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `hex-crawl-engine` (extended with `region/`), `map-engine` (`getHexNeighbors`, `getHexRange`, `hexDistance`, `hexToPoint`, `getHexCorners`), `zod`, the existing `HexCrawlStore`, `HexTerrainPicker`, Tailwind 4 semantic tokens, Iconify classes. No new third-party dependency.

- 180-business-enterprise-generator: Added TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14

- 179-in-app-feedback: Added TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14; Cloudflare Workers runtime for `apps/workers/oracle-proxy`

<!-- MANUAL ADDITIONS START -->

<!-- MANUAL ADDITIONS END -->
