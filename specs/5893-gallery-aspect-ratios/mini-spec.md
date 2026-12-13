# Preserve Original Image Aspect Ratios in Gallery Thumbnails (#5893) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

The public Asset Ledger at `https://assets.codexcryptica.com/gallery` (served by `apps/workers/oracle-proxy/src/asset-gallery.ts`) forces all raster thumbnails into a fixed `4:3` box with `object-fit: cover`. This crops `3:4` portrait artwork (such as NPC portraits) vertically by 43.75%—often cutting off faces and heads—and crops `16:9` landscapes horizontally by 25%. Thumbnails should display the complete image at its original aspect ratio without cropping or distortion, while keeping silhouette tiles unchanged.

### Scope & Boundaries

- **In Scope**:
  - Remove the forced `4 / 3` aspect ratio and `object-fit: cover` cropping on raster thumbnails in `apps/workers/oracle-proxy/src/asset-gallery.ts`.
  - Preserve existing `1 / 1` + `object-fit: contain` rendering for silhouette tiles (`.silhouette-grid`).
  - Populate known thumbnail `width` and `height` attributes on `GalleryItem` / `<img>` from `@codex/adventure-artwork-engine/seed` (`seedArtwork`) keyed by exact URL, reserving space before image load to prevent layout shifts.
  - Provide safe intrinsic-ratio fallback and sensible display bounds for unregistered/legacy assets and extremely tall or wide images (without cropping or stretching).
  - Use a compact, responsive card layout with consistent column widths and variable card heights (preserving DOM, sorting, filtering, keyboard navigation, and lightbox order).
  - Spot-check served preview/display dimensions of representative portrait and landscape assets to confirm no malformed derivatives.
  - Check related in-app artwork pickers (if any) and document findings; only modify them if equivalent unintended cropping is verified.
- **Out of Scope**:
  - Regenerating or modifying original R2 artwork files (unless a separate derivative defect is discovered during spot-check).
  - Adding third-party masonry libraries or per-object R2 fetches/image decoding on gallery requests.
  - Inferring aspect ratio from filenames or categories.
  - Changing lightbox behaviour, preview/display pairing, allowlist, escaping, lazy loading, or the 5-minute edge cache.

### Acceptance Criteria

- [ ] Portrait (`2:3`, `3:4`, `9:16`), square (`1:1`), and landscape (`3:2`, `16:9`) raster artwork renders at its original aspect ratio without cropping or stretching.
- [ ] NPC faces visible in source portrait artwork remain visible in gallery thumbnails.
- [ ] Existing landscape artwork remains landscape; portrait and landscape assets coexist cleanly in the same group.
- [ ] Silhouette tiles retain their `1:1` padded `object-fit: contain` presentation.
- [ ] Known adventure artwork items emit `width` and `height` attributes on `<img>` from exact-URL metadata, preventing material layout shift during loading.
- [ ] Unregistered/legacy assets without known dimensions still render at their intrinsic aspect ratio without broken layout.
- [ ] Extremely tall or wide images remain usable within bounded display height/width without cropping or stretching.
- [ ] Desktop and mobile layouts maintain consistent column widths, readable metadata below each image, and visual order matching DOM/keyboard/sort order.
- [ ] Existing search filtering, sorting, jumplist, lazy loading, and lightbox preview continue to work unchanged.
- [ ] Unit and rendered-output regression tests cover mixed-aspect-ratio items, missing dimensions, silhouette preservation, and responsive CSS rules.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `apps/workers/oracle-proxy/src/asset-gallery-dimensions.ts` _(new, keeps `asset-gallery.ts` within bounded responsibility — Constitution XIV)_: Builds a static `Map<string, { width: number; height: number }>` from `seedArtwork` (`@codex/adventure-artwork-engine/seed`) mapping exact preview/display URLs to their recorded pixel dimensions, with a pure lookup helper `lookupKnownAssetDimensions(url: string)`.
  - `apps/workers/oracle-proxy/src/asset-gallery.ts`:
    - Extend `GalleryItem` with optional `width?: number` and `height?: number` (populated from `lookupKnownAssetDimensions(thumbUrl ?? url)`).
    - Update raster CSS: remove `aspect-ratio: 4 / 3` on `.thumb-wrap` and replace `.thumb-wrap img` `height: 100%; object-fit: cover;` with `width: 100%; height: auto; max-height: 360px; object-fit: contain;` (preserving `.silhouette-grid .thumb-wrap` `aspect-ratio: 1 / 1` and `object-fit: contain`).
    - Align grid items to `align-items: start` on `.grid` so variable-height cards sit naturally without stretching adjacent shorter cards (preserving strict left-to-right reading, sort, and keyboard focus order; avoids CSS `columns` vertical-first reordering).
    - Update `tile()` in the inline script to emit `width="${item.width}" height="${item.height}"` when present (numeric validation before interpolation).
  - `apps/workers/oracle-proxy/src/asset-gallery.test.ts`: Extend existing handler/mobile/preview-pair tests with mixed-aspect-ratio dimension lookup, HTML `width`/`height` emission, missing-dimension fallback, and CSS assertions (no forced raster `4 / 3` or `object-fit: cover`, silhouette `1 / 1` preserved).
- **Data Contracts & State Flow**:
  - `GalleryItem` gains optional `width?: number; height?: number;`.
  - Dimension lookup is pure, synchronous, and O(1) against a module-level `Map` built from `seedArtwork`—zero R2 reads, zero network calls, zero runtime decoding.
- **UI & Design Tokens**:
  - `asset-gallery.ts` is a standalone HTML/CSS Worker response using its own CSS custom properties (`--parchment-deep`, `--parchment-flat`, `--rule-soft`, etc.) rather than Svelte/Tailwind. Preserve all existing theme tokens and dark/light styling.

### Key Technical Decisions & Tradeoffs

- **CSS Grid with `align-items: start` over CSS `column-count` or JS masonry**:
  - CSS `column-count` flows items top-to-bottom per column, which breaks visual alignment with A–Z / newest-first sorting and keyboard tab order.
  - Keeping `display: grid` with `align-items: start` and natural card heights preserves exact sort/keyboard order, requires zero JS layout thrashing or dependencies, and works identically on desktop and mobile.
- **Exact-URL dimension lookup via `seedArtwork`**:
  - `apps/workers/oracle-proxy` already imports `seedArtwork` from `@codex/adventure-artwork-engine/seed`. Keying by exact URL avoids brittle filename/category heuristics while giving instant `width`/`height` reservation for all registered adventure artwork.
- **Extracting `asset-gallery-dimensions.ts`**:
  - `asset-gallery.ts` is already 745 lines. Keeping the seed-dimension index in a small focused module avoids growing a review-trigger file further.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Registered portrait (`240×320`) and landscape (`320×180`) adventure previews emit matching `width`/`height` attributes, reserve their exact aspect ratio before load, and render uncropped with metadata underneath.
- **Negative / Error Path**: Unregistered or legacy R2 assets (not in `seedArtwork`) omit `width`/`height` and fall back cleanly to intrinsic browser sizing (`width: 100%; height: auto;`). Invalid/non-positive dimensions in metadata are ignored rather than emitting `width="0"`.
- **Edge Case**: Exceptionally tall or wide images are bounded by `max-height` + `object-fit: contain` inside `.thumb-wrap` so they never dominate the viewport or crop/stretch; silhouette SVGs keep their `1:1` padded swatch.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Spot-Check & Picker Audit** — Verify served preview/display dimensions for representative portrait and landscape assets, and confirm whether any in-app artwork picker has equivalent unintended cropping.
- [ ] **Task 2: Tests (TDD)** — Add failing tests in `apps/workers/oracle-proxy/src/asset-gallery.test.ts` (and a small unit test for `asset-gallery-dimensions.ts`) covering:
  - Mixed portrait (`3:4`) and landscape (`16:9`) dimension lookup by exact URL.
  - Missing/unregistered URL returning `undefined` (no bogus dimensions emitted).
  - Non-positive/invalid dimension rejection.
  - Rendered HTML/CSS: no raster `aspect-ratio: 4 / 3` or `object-fit: cover`, silhouette `aspect-ratio: 1 / 1` + `object-fit: contain` preserved, `width`/`height` emitted when known and omitted when unknown.
- [ ] **Task 3: Dimension Lookup Helper** — Create `apps/workers/oracle-proxy/src/asset-gallery-dimensions.ts` indexing `seedArtwork` preview/display URLs.
- [ ] **Task 4: Gallery Layout & Tile Markup** — Update `apps/workers/oracle-proxy/src/asset-gallery.ts` to attach known dimensions to `GalleryItem`, emit `width`/`height` in `tile()`, and update raster `.grid` / `.thumb-wrap` CSS while preserving silhouette rules.
- [ ] **Task 5: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 6: Verification Gate** — Run impacted-only tests, lint, type-check, and Fallow audit.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bun scripts/affected-workspaces.mjs --base origin/staging
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
