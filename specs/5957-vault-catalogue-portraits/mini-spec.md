# In-Vault NPC & Creature Portraits from Artwork Catalogue (#5957) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In-vault NPC and Creature generation currently saves new entities with no local portrait (`entity.image` unset), while `SilhouettePickerModal`’s **Illustrations** tab (`IllustrationGrid.svelte`) only attaches a remote `entity.illustrationId` reference with basic text search rather than snapshotting a local copy into Vault OPFS. As a result, generated characters and creatures fall back to generic silhouettes or remote URLs instead of durable, offline-ready `entity.image` / `entity.thumbnail` WebP assets that render consistently across Entity View, Cytoscape Graph, folder sync, Cloud Backup, and Vault export. This feature adds local catalogue auto-matching on in-vault NPC/Creature generation and an in-vault **Pick portrait** browser in Entity View, reusing `/portraits` filter primitives with zero telemetry.

### Scope & Boundaries

- **In Scope**:
  - Extend `@codex/adventure-artwork-engine` (`selectIllustration` in `src/library.ts` plus structured cue normalisation) so `"creature"` / `"monster"` / `"alien-race"` subjects match approved `type: "monster"` assets alongside `"npc"` (`character` / `npc` / `villain`) subjects, using campaign theme/genre and structured role/ancestry/species/category cues (never private `lore`).
  - Auto-match and snapshot a portrait WebP into Vault OPFS `images/` via `saveEntityImageFile` (`entity.image` + `entity.thumbnail`) when saving an in-vault generated NPC (`npc`, `villain`) or Creature (`creature`, `alien-race`) draft through `CampaignGeneratorSaver`.
  - Respect vault `artworkMode` (`"off"` or `"silhouettes-only"` skips auto-match; `"silhouettes-first"` skips when a specific non-stock silhouette matches), respect `vault.activeVaultId` concurrency guards, and fail closed to a silent no-op if offline (when uncached), fetch fails/times out, or no confident match exists.
  - Add an in-vault **Pick portrait** modal (`PortraitPickerModal.svelte`, opened via `modalUIStore.openPortraitPicker`) in Entity View (`DetailHeader`, `DetailImage`, and `ZenSidebar`) for NPC and Creature entities, reusing `portrait-gallery.ts`, `PortraitFilters.svelte`, and `PortraitCard.svelte` from `/portraits`.
  - Require explicit selection + confirmation in **Pick portrait** before downloading and writing to Vault OPFS `entity.image`, showing a clear replacement notice when `entity.image` already exists so existing images are never accidentally overwritten.
  - Strictly local matching: zero demand or candidate-word telemetry (`generatorDemand`, `GeneratorArtworkReporter`, `ArtworkDemandReporter`, `/api/artwork-demand/*`) emitted from in-vault generators or portrait pickers.
  - Cross-layer contract test verifying local catalogue matching → WebP validation → OPFS `saveEntityImageFile` + `vault.updateEntity` → `entity.image` / `entity.thumbnail` persistence and rendering in Entity View and Cytoscape Graph, plus offline/fetch-failure no-op, no-accidental-overwrite, and zero-telemetry assertions.
- **Out of Scope**:
  - Adding new monster/character raster assets to `seedArtwork` (remote catalogue releases and future asset batches populate `type: "monster"` dynamically via `defaultArtworkCatalogue` and `PortraitFilters`).
  - Auto-snapshotting portraits for multi-entity batch generators (`business`, `faction-roster`) or non-character/creature generators (`settlement`, `magic-item`, etc.).
  - Replacing `SilhouettePickerModal`’s `"Illustrations"` / `"Silhouettes"` / `"My images"` tabs (`illustrationId` flow) for general entities.
  - Emitting any demand or candidate-word telemetry from in-vault surfaces.
  - Changing Solo Adventure Mode’s `adventureArtwork` flag gating or `artworkDemandTelemetry` behaviour.

### Acceptance Criteria

- [ ] Generating an NPC (`npc`, `villain`) or Creature (`creature`, `alien-race`) in-vault locally matches the active runtime catalogue (`defaultArtworkCatalogue.get()`) using campaign theme/genre (`themeStore.worldThemeId` / `options.genre`) and structured role/ancestry/species/category cues, fetches the matched `variants.display` WebP (or reads it from `CacheStorage`), and persists it via `saveEntityImageFile` into Vault OPFS `images/` as `entity.image` and `entity.thumbnail`.
- [ ] Saved `entity.image` / `entity.thumbnail` paths follow `images/img_<entityId>_<ts>.webp` (not `images/artwork_*`), so they render in Entity View (`DetailThumbnail`, `DetailImage`, `ZenSidebar`) and Cytoscape Graph (`createGraphNodeData` + `GraphImageManager`), survive offline reloads, and remain compatible with folder mirror sync, Cloud Backup, and Vault export.
- [ ] In-vault auto-match does not block or fail entity creation and becomes a clean no-op when offline (and uncached), when the image fetch/validation fails or times out, when no confident match exists, when `artworkMode` is `"off"` or `"silhouettes-only"`, or when the active vault changes mid-flight.
- [ ] **Pick portrait** is available in Entity View (`DetailHeader` action menu, `DetailImage` edit/empty states, and `ZenSidebar` image menu) for NPC and Creature entities (`character`, `npc`, `villain`, `creature`, `monster`), even when `discoveryPolicyStore.aiDisabled` is `true` (and hidden in guest mode).
- [ ] **Pick portrait** reuses `selectGalleryAssets`, `extractGalleryFacets`, `filterGalleryAssets`, `reconcileGalleryFilters`, `PortraitFilters.svelte`, and `PortraitCard.svelte`, and applies a portrait to `entity.image` via `saveEntityImageFile` only after explicit selection and confirmation (**Use portrait** / **Replace portrait**), leaving any existing `entity.image` untouched on cancel, close, or fetch failure.
- [ ] Zero network requests are ever made to `/api/artwork-demand/*` (and zero telemetry modules are invoked) during in-vault generation, draft review, saving, or portrait picking.
- [ ] All unit, component, and cross-layer contract tests pass via impacted-only validation with zero `svelte-check`, lint, or Fallow errors.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/adventure-artwork-engine/src/library.ts` & `packages/adventure-artwork-engine/tests/library.test.ts`:
    - Extend `LibrarySubject` with optional `cues?: readonly string[]` (structured generator options/cues passed alongside `labels`).
    - Extend `selectIllustration(assets, subject, theme)` to support `"creature" | "monster" | "alien-race"` subjects via `GENERATOR_FIELD_ALIASES`, `normalizeCreatureCue`, `normalizeArtworkCue` (setting cues), `partitionVisualCues("monster", ...)`, and `matchArtwork(assets, { type: "monster", genre, ... })` when at least one specific creature anchor (`isCreatureAnchor(cue) && cue !== "creature"`) is present; otherwise return `null`.
  - `apps/web/src/lib/services/portraits/vault-portrait-snapshot.ts` _(new)_ & `vault-portrait-snapshot.test.ts` _(new)_:
    - Constructor-injected service (`VaultPortraitSnapshotService`, plus shared `isPortraitEntity(entity)` helper matching `"character" | "npc" | "villain" | "creature" | "monster"`).
    - `fetchValidatedPortraitFile(asset, signal)`: checks `ArtworkCache.load(asset.variants.display, signal)` (which reads `codex-adventure-artwork-v1` `CacheStorage` first for offline hits, enforces `assets.codexcryptica.com/adventure-artwork/*.webp`, RIFF/WEBP header, pixel dimensions, and SHA-256) and skips network fetches when `!isOnline()`. Converts the verified `Blob` into `File([blob], `${asset.id}.webp`, { type: "image/webp" })`.
    - `applyCataloguePortraitToEntity(entityId, asset, deps)`: guards `isOnline` / `CacheStorage`, `canUpdate` (`vault.activeVaultId === expectedVaultId`), and calls `saveEntityImageFile(entityId, file, { canUpdate })`. Returns `{ ok: true, image }` or `{ ok: false, reason }`.
    - `autoAttachGeneratedPortrait(input, deps)`: checks `isPortraitGenerator(sourceGeneratorId, entityType)`, honours `artworkMode` (`"off"` / `"silhouettes-only"` skip; `"silhouettes-first"` skips when a specific non-stock silhouette matches), resolves `defaultArtworkCatalogue.get()`, matches via `selectIllustration(assets, subject, theme)` (using `theme` / `options.genre` + structured `options` + `draft.labels` + `draft.title`, never `draft.lore`), bounds async work with an internal timeout (`3000 ms`), verifies the target entity still has no `image` and `vault.activeVaultId === expectedVaultId`, and snapshots via `applyCataloguePortraitToEntity`. Never throws.
  - `apps/web/src/lib/components/generators/campaign-generation.svelte.ts`, `CampaignGeneratorModal.svelte`, `GeneratorDraftReview.svelte`, & `campaign-generator-save.ts` (+ tests):
    - Retain `lastRunContext: { generatorId, themeId, options }` on `CampaignGeneration` for the active draft (cleared on `reset()` / `configure()`), pass structured option cues (`race`, `role`, `background`, `archetype`, `category`, `size`, `habitat`, `genre`) to `GeneratorDraftReview`’s `<VaultArt>` preview and via `CampaignSaveContext` into `CampaignGeneratorSaver.saveStandard`.
    - After `service.saveDraft(...)` creates the entity skeleton in `saveStandard`, invoke `autoAttachGeneratedPortrait` (catching/ignoring failures so saving never fails or stalls).
  - `apps/web/src/lib/stores/ui/modal-ui.svelte.ts` & `apps/web/src/lib/components/modals/GlobalModalProvider.svelte`:
    - Add `portraitPickerState: { open: boolean; entity: Entity | null; onImageChange?: (path: string) => void }` and `openPortraitPicker` / `closePortraitPicker` (included in `panelDialogOpen`), bumping `KEY` from `__codex_modal_ui_store__v18__` to `__codex_modal_ui_store__v19__`.
    - Lazy-load `PortraitPickerModal.svelte` inside `GlobalModalProvider.svelte`.
  - `apps/web/src/lib/components/modals/PortraitPickerModal.svelte` _(new)_ & `PortraitPickerModal.test.ts` _(new)_:
    - Dedicated modal (`z-[110]`, responsive full-screen on mobile matching `SilhouettePickerModal` over `ZenModeModal`, `< 350` lines) reusing `selectGalleryAssets`, `extractGalleryFacets`, `filterGalleryAssets`, `reconcileGalleryFilters`, `PortraitFilters.svelte`, and `PortraitCard.svelte`.
    - Hydrates `defaultArtworkCatalogue.get()` on open (falling back cleanly to `seedArtwork` if catalogue load fails). Pre-selects `selectedType` to `"npc"` or `"monster"` when `facets.showTypeFilter` is true and defaults to all genres/roles/ancestries so users can freely broaden or narrow filters.
    - Two-step selection → confirmation flow: clicking a `PortraitCard` highlights it and populates a live preview pane (`variants.display.url`, `alt`, cue badges, attribution) plus an explicit footer button (**Use portrait** when `!entity.image`, **Replace portrait** when `entity.image` exists, alongside a clear warning banner: _"This entry already has an image. Applying a portrait will replace it."_).
    - On confirm, downloads & snapshots via `applyCataloguePortraitToEntity` with `AbortController` cleanup on close/entity switch/vault switch; calls `onImageChange?.(result.image)` when launched from edit mode, notifies success/error cleanly, and leaves `entity.image` untouched on error or cancel.
  - `apps/web/src/lib/components/entity-detail/entity-actions.svelte.ts`, `DetailHeader.svelte`, `DetailImage.svelte`, & `apps/web/src/lib/components/zen/ZenSidebar.svelte` (+ tests):
    - Add optional `onPickPortrait?: () => void` to `EntityActionsInput` (`id: "pick-portrait"`, `label: "Pick portrait"`, `icon: "icon-[lucide--images]"`, `testId: "pick-portrait-button"`, menu-only alongside `change-image` and `choose-silhouette`). Wire in `DetailHeader.svelte` when `isPortraitEntity(entity)`.
    - In `DetailImage.svelte`, expose a **Pick portrait** button in edit mode (`isEditing`) and in `<NoImageRow>` when `!vault.isGuest && isPortraitEntity(entity)`, passing `(path) => (editImage = path)` in edit mode.
    - In `ZenSidebar.svelte`, add **Pick portrait** (`testId: "zen-pick-portrait-button"`) to `imageActions` when `isPortraitEntity(entity)`. (Note: update `ZenSidebar.image.test.ts` where `baseEntity` uses `type: "npc"`.)
  - `apps/web/src/lib/services/portraits/vault-portrait-contract.test.ts` _(new)_:
    - Cross-layer integration/contract test exercising `defaultArtworkCatalogue` + `selectIllustration` → `ArtworkCache` / WebP `Blob` → `saveEntityImageFile` (`saveImageToVault` + `vault.updateEntity`) → `DetailThumbnail` / `DetailImage` + `createGraphNodeData` / `GraphImageManager`, plus offline/fetch-failure no-op, existing-image preservation, and `fetch` spy assertion verifying zero calls to `/api/artwork-demand/*`.

- **Data Contracts & State Flow**:
  - **Persistence**: Uses existing `Entity.image` and `Entity.thumbnail` (`images/img_${entityId}_${ts}.webp` and `images/img_${entityId}_${ts}_thumb.webp` in Vault OPFS via `vault.saveImageToVault` + `vault.updateEntity`). Zero `schema`, IndexedDB, or OPFS layout changes; zero migration needed.
  - **Reactivity**: Svelte 5 Runes (`$state`, `$derived`, `$effect`) for `PortraitPickerModal` filter state, selected asset preview, loading/saving state, and `CampaignGeneration.lastRunContext`.
  - **Vault Snapshot Precedence**: Because `saveEntityImageFile` writes `images/img_*`, `isPrivateArtworkSnapshotPath` is `false` — snapshots work offline, display in Entity View and Cytoscape Graph, and flow through folder mirror sync, Cloud Backup, and exports. Once `entity.image` is set, `VaultArt` and `GraphImageManager` automatically yield to the local OPFS image.

- **UI & Design Tokens**:
  - Tailwind 4 semantic tokens throughout: `bg-theme-surface`, `bg-theme-bg`, `text-theme-text`, `border-theme-border`, `bg-theme-primary`, `text-theme-on-primary`, `text-theme-danger`.
  - Iconify utility classes only (`icon-[lucide--images]`, `icon-[lucide--x]`, `icon-[lucide--check]`, `icon-[lucide--loader-2]`, `icon-[lucide--alert-circle]`), never `lucide-svelte`.
  - Plain sentence-case labels per `docs/STYLE_GUIDE.md` (**Pick portrait**, **Use portrait**, **Replace portrait**), minimum 44 px touch targets on mobile.

### Key Technical Decisions & Tradeoffs

- **Dedicated `PortraitPickerModal.svelte` instead of expanding `SilhouettePickerModal.svelte`**: `SilhouettePickerModal.svelte` is already 595 lines (above the Constitution XIV 500-line review trigger) and serves all entity types with `illustrationId` reference selection (`SilhouettePickerModal.test.ts` explicitly tests non-copying `illustrationId` behaviour). A dedicated `PortraitPickerModal` keeps every component well under 500 lines, avoids regressions on non-character entities, and directly reuses `PortraitFilters.svelte` + `PortraitCard.svelte`.
- **Snapshot via `saveEntityImageFile` (`images/img_*.webp`) rather than `entity.illustrationId` or `images/artwork_*`**: Storing real WebP + `_thumb.webp` files via `saveEntityImageFile` guarantees offline availability, fast Cytoscape thumbnail rendering (`GraphImageManager` -> `vault.resolveThumbnailUrl`), folder mirror sync, and Cloud Backup without depending on remote CDN availability after creation.
- **Flag & Policy Independence (`adventureArtwork` & `discoveryPolicyStore.aiDisabled`)**: `defaultArtworkCatalogue` and `/portraits` are already unflagged for all vaults (`featureFlags.isEnabled("adventureArtwork")` gates only Solo Adventure Mode scene/atmosphere reveals and adventure-artwork Cloud Backup). Local catalogue matching and **Pick portrait** remain active regardless of `adventureArtwork` and regardless of `discoveryPolicyStore.aiDisabled` (which disables AI generation/prompts, not local curated assets). Only vault-level `artworkMode` (`"off"` / `"silhouettes-only"`) opts a vault out of automatic portrait matching.
- **Reuse `ArtworkCache` for WebP downloads**: `ArtworkCache.load(asset.variants.display, signal)` already checks `CacheStorage` first (supporting cached offline snapshots), restricts URLs to `https://assets.codexcryptica.com/adventure-artwork/*.webp`, enforces byte/dimension caps, verifies RIFF/WEBP magic bytes + SHA-256 digests, and uses `credentials: "omit"` + `referrerPolicy: "no-referrer"`.
- **Strict Zero-Telemetry Boundary**: Neither `vault-portrait-snapshot.ts`, `CampaignGeneratorSaver`, nor `PortraitPickerModal` imports `@codex/adventure-artwork-engine/demand`, `generatorDemand`, `artworkDemandReporter`, or `generator-artwork-report.ts`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - Generating an NPC/Creature in-vault saves the entity, matches a catalogue portrait from campaign genre + structured cues, downloads (or reads from `CacheStorage`) the WebP, saves `images/img_<id>_<ts>.webp` + `_thumb.webp` into OPFS, sets `entity.image` / `entity.thumbnail`, and renders immediately in Entity View and Cytoscape Graph.
  - Opening **Pick portrait** on an existing NPC/Creature lets the user filter/search, preview a portrait, and click **Use portrait** (or **Replace portrait**), persisting the WebP to OPFS `entity.image`.
- **Negative / Error Path**:
  - Offline (with uncached asset), DNS/network failure, timeout (`3000 ms` on auto-match), corrupt bytes, or SHA-256 mismatch: auto-match silently no-ops and leaves the newly saved entity intact without `entity.image`; **Pick portrait** shows an inline `role="alert"` message (`"Could not download this portrait. Check your connection and try again."`) and preserves any existing `entity.image`.
  - No confident match (`selectIllustration` returns `null`, e.g. unrepresented ancestry like `"dragonborn"` or `"creature"` without matching monster assets): auto-match no-ops cleanly; silhouette/glyph fallback continues working as before.
- **Cancellation / Edge Case**:
  - Vault switched mid-download (`expectedVaultId !== vault.activeVaultId`): `AbortController` cancels in-flight fetch and `canUpdate` blocks `vault.updateEntity`.
  - User closes **Pick portrait** (`Escape`, backdrop click, Close button) or switches entities while saving: `AbortController` aborts the download and skips state/entity writes.
  - Existing `entity.image` on target entity: auto-match never overwrites an existing image; **Pick portrait** displays an explicit replacement notice and only writes upon explicit **Replace portrait** confirmation.
  - Edit mode (`DetailImage` with `isEditing === true`): `onImageChange(result.image)` updates `editImage` so clicking **Save** does not revert `entity.image`.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Engine & Gallery Matching Support (TDD)** — Add failing tests in `packages/adventure-artwork-engine/tests/library.test.ts` for `"creature"` / `"monster"` matching (including `GENERATOR_FIELD_ALIASES`, genre matching, and abstention when no anchor/asset exists) and structured `cues` on `LibrarySubject`; implement in `packages/adventure-artwork-engine/src/library.ts`.
- [ ] **Task 2: Vault Portrait Snapshot Service & Tests (TDD)** — Write `apps/web/src/lib/services/portraits/vault-portrait-snapshot.test.ts` covering happy-path matching + WebP validation + `saveEntityImageFile`, `artworkMode` opt-out (`"off"`, `"silhouettes-only"`), offline/timeout/fetch-failure graceful no-op, vault-switch abort, existing-image guard, and zero-telemetry verification; implement `vault-portrait-snapshot.ts` with constructor DI.
- [ ] **Task 3: Wire In-Vault Generator Auto-Match** — Retain active generation options/theme in `CampaignGeneration` (`campaign-generation.svelte.ts`), pass cues to `GeneratorDraftReview.svelte` and `CampaignGeneratorSaver.saveStandard` (`campaign-generator-save.ts`), and trigger `autoAttachGeneratedPortrait` after `saveDraft`; update `campaign-generator-save.test.ts` and `CampaignGeneratorModal.test.ts`.
- [ ] **Task 4: `PortraitPickerModal` & Entity View Entry Points (TDD)** — Add `portraitPickerState` to `modal-ui.svelte.ts` (bumping store `KEY`), wire lazy loading in `GlobalModalProvider.svelte`, build `PortraitPickerModal.svelte` reusing `portrait-gallery.ts`, `PortraitFilters.svelte`, and `PortraitCard.svelte`, and expose **Pick portrait** in `entity-actions.svelte.ts`, `DetailHeader.svelte`, `DetailImage.svelte`, and `ZenSidebar.svelte`; add/update component tests (`PortraitPickerModal.test.ts`, `entity-actions.test.ts`, `DetailHeader.actions.test.ts`, `DetailImage.test.ts`, `ZenSidebar.image.test.ts`).
- [ ] **Task 5: Cross-Layer Contract Test** — Add `apps/web/src/lib/services/portraits/vault-portrait-contract.test.ts` testing local runtime catalogue matching → OPFS `saveImageToVault` / `saveEntityImageFile` + `vault.updateEntity` → `DetailThumbnail` & `createGraphNodeData` / `GraphImageManager` resolution, offline no-op, explicit overwrite guard, and zero `/api/artwork-demand/*` telemetry calls.
- [ ] **Task 6: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 7: Verification Gate** — Execute all impacted-only quality gates.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
