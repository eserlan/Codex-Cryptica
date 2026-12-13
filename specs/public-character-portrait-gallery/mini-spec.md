# Public Character & Monster Portrait Gallery (`/portraits`) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Codex Cryptica already hosts 73+ curated, first-party tabletop RPG character portraits in `seedArtwork` on Cloudflare R2 (`assets.codexcryptica.com`), alongside a public Vector Silhouettes gallery at `/silhouettes`. However, visitors browsing `/explore` have no public way to browse, filter, preview, or download the illustrated character portraits — missing both a useful free tabletop resource and a natural discovery funnel into `/generators/npc` and Codex Cryptica vaults.

### Scope & Boundaries

- **In Scope**:
  - New statically prerendered public marketing route `/portraits` linked from `/explore` (under **Create**, alongside `/silhouettes`) and `/tools`.
  - Shows approved, non-withdrawn assets from `seedArtwork` restricted to `["npc", "monster"]` for v1, structured via an extensible `allowedTypes` configuration so Locations, Scenes, and Atmospheres can be enabled later without rewriting the gallery.
  - Only renders a **Type** filter chip when at least two allowed types have assets (so `monster` appears automatically as soon as the first monster asset is added to `seedArtwork`, without showing an empty `Monsters (0)` tab today).
  - Interactive filtering by **Genre**, **Role / Subject**, **Ancestry** (when present), **Presentation / Age**, and free-text search across `alt`, cues, genres, and ID.
  - Responsive portrait grid preserving each image's natural aspect ratio (`variants.preview.width` / `height`, `loading="lazy"`, `decoding="async"`).
  - Accessible lightbox modal displaying the high-resolution `variants.display.url`, description (`alt`), tags, attribution/usage terms, **Download WebP**, and **Use in Codex Cryptica** / **Generate an NPC** CTAs.
  - Discovery Intent Governance (Constitution XIII): register `tool-portraits` in `apps/web/src/lib/content/discovery/entries/tools.ts`, `governed-routes.ts`, and `sitemap-routes.ts`, and pass `bun scripts/discovery-audit.mjs`.
  - Unit tests for pure filtering/facet/download logic, component tests for `/portraits`, and updated `/explore` route tests.
- **Out of Scope**:
  - Showing `location`, `scene`, or `atmosphere` assets in v1 (supported structurally, disabled by default via `PORTRAIT_GALLERY_TYPES = ["npc", "monster"]`).
  - Dynamic runtime fetching from D1 or Admin vocabulary snapshots (the page is statically prerendered from bundled `seedArtwork` with zero runtime backend dependency).
  - Direct "Save to Vault" OPFS import from the marketing page (v1 uses clear CTAs into the app and `/generators/npc`; direct vault handoff can be a follow-up).
  - Storing any image files in git (all images are served exclusively from Cloudflare R2 via `seedArtwork` URLs).

### Acceptance Criteria

- [ ] `/portraits` renders all approved, non-withdrawn `npc` (and future `monster`) assets from `seedArtwork` with natural aspect ratios and zero forced cropping.
- [ ] Filtering by genre, role, ancestry, demographic cue, and text search narrows results deterministically; clearing filters restores the full set; empty filter states show a clear reset button.
- [ ] Clicking a portrait opens an accessible lightbox (`role="dialog"`, `Escape` / backdrop / close button) showing the `display` variant, `alt` text, tags, attribution, **Download WebP**, and **Use in Codex Cryptica** / **Generate an NPC** links.
- [ ] **Download WebP** downloads `<id>.webp` via Blob URL (revoking the object URL cleanly), and falls back cleanly or surfaces an inline message if the cross-origin fetch fails.
- [ ] `/explore` links to `/portraits` under **Create** alongside `/silhouettes`, and `/tools` includes `/portraits`.
- [ ] `tool-portraits` is registered in the Discovery Intent Registry and `bun scripts/discovery-audit.mjs` passes with 0 errors.
- [ ] Every new/edited Svelte component stays well under 500 lines, uses Svelte 5 Runes, Tailwind 4 semantic tokens, and Iconify classes (`icon-[lucide--*]`, never `lucide-svelte`).

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `apps/web/src/lib/components/portraits/portrait-gallery.ts` _(new)_: Pure, framework-free module:
    - `PORTRAIT_GALLERY_TYPES: readonly ArtworkAssetType[] = ["npc", "monster"]` (extensible entry point).
    - `selectGalleryAssets(assets, allowedTypes)` — filters `!withdrawn && review.status === "approved" && allowedTypes.includes(type)`.
    - `extractGalleryFacets(assets)` — derives available types (only shown if `> 1`), genres, roles (primary cues excluding ancestry), ancestries, and demographic cues sorted by frequency/name.
    - `filterGalleryAssets(assets, filters)` — deterministic multi-facet + text filter.
    - `formatCueLabel(cue)` / `formatGenreLabel(genre)` — plain British English display labels.
    - `downloadPortraitAsset(asset, fetchImpl?)` — DI-friendly Blob download helper with clean error/fallback handling.
  - `apps/web/src/lib/components/portraits/PortraitCard.svelte` _(new)_: Lightweight portrait card using `variants.preview` (`width`, `height`, `loading="lazy"`), genre/role badges, and button trigger for the lightbox.
  - `apps/web/src/lib/components/portraits/PortraitLightbox.svelte` _(new)_: Accessible modal showing `variants.display`, `alt`, cue pills, attribution/usage terms, Download WebP button (with loading/error state), and CTAs to `/generators/npc` and `/app`.
  - `apps/web/src/routes/(marketing)/portraits/+page.svelte` _(new)_: Prerendered marketing page (`export const prerender = true` via `(marketing)` layout) with `SeoHead`, filter bar, usage terms note, responsive grid, empty state, and `PortraitLightbox`.
  - `apps/web/src/lib/components/explore/explore-sections.ts` & `apps/web/src/routes/(marketing)/explore/explore.route.test.ts`: Add **Character Portraits** (`/portraits`) to the **Create** section alongside `/silhouettes`.
  - `apps/web/src/routes/(marketing)/tools/+page.svelte` & `apps/web/src/routes/(marketing)/tools/tools.test.ts`: Add `/portraits` card alongside `/silhouettes`.
  - `apps/web/src/lib/content/discovery/entries/tools.ts`, `apps/web/src/lib/content/discovery/governed-routes.ts`, `apps/web/src/lib/seo/sitemap-routes.ts`: Register `tool-portraits` (`canonicalPath: "/portraits"`, `parentCluster: "visual-assets"`, `userJob: "create"`).
  - `apps/web/src/lib/components/portraits/portrait-gallery.test.ts` _(new)_ & `apps/web/src/routes/(marketing)/portraits/portraits.test.ts` _(new)_: Unit and component tests.

- **Data Contracts & State Flow**:
  - Static read-only data from `seedArtwork` (`@codex/adventure-artwork-engine/seed`).
  - Transient client-side Svelte 5 Rune state (`$state`, `$derived`) for `searchQuery`, `selectedType`, `selectedGenre`, `selectedRole`, `selectedAncestry`, `selectedDemographic`, and `activeAsset`.
  - Zero IndexedDB, OPFS, or backend storage changes.

- **UI & Design Tokens**:
  - Tailwind 4 semantic tokens (`bg-theme-bg`, `bg-theme-surface`, `border-theme-border`, `text-theme-primary`, `text-theme-secondary`, `text-theme-muted`, `bg-theme-accent`).
  - Iconify utilities only (`icon-[lucide--search]`, `icon-[lucide--download]`, `icon-[lucide--x]`, `icon-[lucide--sparkles]`, `icon-[lucide--users]`, `icon-[lucide--rotate-ccw]`).

### Key Technical Decisions & Tradeoffs

- **Dedicated `/portraits` route + extensible `allowedTypes` helper**: Gives character & monster portraits a clear, distinct search intent separate from `/silhouettes` (vector SVGs) and `/generators/npc` (AI generator). Keeping `allowedTypes` parameterised means expanding to `/portraits` with monsters (automatic when monster assets exist) or later adding a broader `/artwork` view reuses the exact same engine and components.
- **Dynamic facets from live `seedArtwork`**: Genres, roles, ancestries, and types are derived from the approved assets rather than hardcoded lists, so adding cyberpunk or monster portraits to `seedArtwork` immediately updates the filter chips with zero UI code edits.
- **Natural aspect ratios**: Every `<img>` emits explicit `width` and `height` from `asset.variants.preview` / `asset.variants.display` with `h-auto w-full` (no `aspect-square` + `object-cover` cropping), matching #5893.
- **Constructor / parameter DI for downloads**: `downloadPortraitAsset(asset, fetchImpl)` accepts an injected `fetch` so unit tests verify both Blob download success and network failure paths without real network calls.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Visitor opens `/portraits`, filters by genre/role/ancestry/search, opens a portrait in `PortraitLightbox`, clicks **Download WebP** → file downloads as `<id>.webp` and object URL is revoked.
- **Negative / Error Path**:
  - Download `fetch` fails (offline, CORS, non-2xx) → inline error message shown in lightbox with a direct "Open image in new tab" fallback link (`target="_blank" rel="noopener noreferrer"`).
  - Withdrawn or non-approved assets in `seedArtwork` → excluded by `selectGalleryAssets` so they never render publicly.
- **Cancellation / Edge Case**:
  - Closing the lightbox (`Escape`, backdrop click, or close button) while a download is in flight clears/resets modal state safely without unhandled promise rejections.
  - Zero matching portraits for a filter combination → displays an empty-state message with a one-click **Reset filters** button.
  - Single active asset type (`npc` only, 0 `monster` assets) → Type filter chip is hidden until a second type has at least 1 approved asset.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Discovery Governance Registration** — Register `tool-portraits` in `entries/tools.ts`, `governed-routes.ts`, and `sitemap-routes.ts`; run `bun scripts/discovery-audit.mjs` to confirm 0 errors/conflicts.
- [ ] **Task 2: Pure Gallery Logic + Tests (TDD)** — Write `portrait-gallery.test.ts` (filtering, facet extraction, `monster` auto-appearance, withdrawn/unapproved exclusion, download success & failure paths) and implement `portrait-gallery.ts`.
- [ ] **Task 3: UI Components & `/portraits` Route** — Build `PortraitCard.svelte`, `PortraitLightbox.svelte`, and `apps/web/src/routes/(marketing)/portraits/+page.svelte` using Svelte 5 Runes, Tailwind 4 semantic tokens, and Iconify classes.
- [ ] **Task 4: Wire `/explore` & `/tools` + Component Tests** — Add `/portraits` to `explore-sections.ts` and `/tools/+page.svelte`; update `explore.route.test.ts` and `tools.test.ts`; add `portraits.test.ts` covering rendering, filtering, empty state, lightbox open/close, and download error fallback.
- [ ] **Task 5: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 6: Verification Gate** — Execute all impacted-only quality gates below.

---

## 4. Verification Gate

```bash
bun scripts/discovery-audit.mjs
bun run test:changed
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --threshold error
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
