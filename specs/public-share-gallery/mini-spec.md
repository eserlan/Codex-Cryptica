# Opt-In Public Share Gallery Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Generator shares (`generator_shares` in D1) are currently accessible only via direct link (`/share/[shareId]`), the creator's browser-local `/my-stuff` list, and the operator **Shared Results** moderation tab (`/admin/vaults`). Adding an opt-in public gallery lets creators choose to list finished generator results on a browseable, filterable public page while keeping all shares **unlisted (link-only) by default** (`is_public = 0`).

### Scope & Boundaries

- **In Scope**:
  - **D1 schema & migration (`0018_generator_shares_public_gallery.sql`)**: additive visibility, moderation, and curation columns (`is_public`, `moderation_status`, `featured`, `moderated_at`) plus partial indexes on `generator_shares` for paginated public listing and `generator_id` / `theme` filtering.
  - **Shared Zod contracts (`packages/schema`)**: optional `isPublic` opt-in on create/read share schemas, `PATCH /api/generator-shares/:shareId` visibility payload, metadata-only public gallery query/item/response schemas, and extended admin share moderation schemas + audit actions.
  - **Worker endpoints (`apps/workers/oracle-proxy`)**:
    - `POST /api/generator-shares`: accepts opt-in `isPublic` (default `false`).
    - `PATCH /api/generator-shares/:shareId`: creator toggles `isPublic` using the Bearer `managementToken`.
    - `GET /api/generator-shares/public`: paginated, filterable, metadata-only public gallery listing (never exposes `management_token_hash`, `content`, revoked shares, unlisted shares, or unapproved/hidden shares).
    - `GET /api/admin/shares` & `PATCH /api/admin/shares/{shareId}`: operator visibility filtering and **Approve / Hide / Feature / Unfeature** actions with metadata-only audit entries.
  - **Web UI & services (`apps/web`)**:
    - Opt-in checkbox (unchecked by default) in `GeneratorShareModal.svelte` wired through `generator-share-flow.svelte.ts`, `use-generator-sharing.svelte.ts`, `generator-page-sharing.ts`, and `GeneratorShareService.ts`.
    - Visibility badge and **Make public / Make unlisted** toggle in `/my-stuff` (extracted card component to respect Constitution XIV's 500-line trigger) and optional toggle on `/share/[shareId]`.
    - Operator visibility filter, status badges, and moderation controls in `SharedResultsView.svelte` and `AdminAuditLog.svelte`.
    - Public gallery page at `/shares` (`apps/web/src/routes/(marketing)/shares/+page.svelte` + `+page.ts`) with generator and theme filters, card artwork (`portraitUrl` / `imageUrl` / `LibraryPicture` / `SilhouetteGlyph`), links to `/share/[shareId]`, `noindex, follow` SEO posture, and Discovery Intent Governance compliance.
    - Unit, component, and cross-layer SQLite/CORS contract tests covering success, rejection, revocation, and failure paths.
- **Out of Scope**:
  - Backfilling or exposing legacy R2-only `generator-shares/*.json` objects in the public gallery (D1 shares only).
  - User accounts, creator profiles, comments, likes, or remixes counter on the public gallery.
  - Turning `/shares` into an indexable editorial showcase competing with `/examples` (unless explicitly reversed via Discovery Intent Governance registration).

### Acceptance Criteria

- [ ] **D1 migration & backfill**: `0018_generator_shares_public_gallery.sql` adds `is_public` (default `0`), `moderation_status` (default `'none'`), `featured` (default `0`), and `moderated_at`, backfills existing non-revoked rows (`UPDATE generator_shares SET is_public = 1, moderation_status = 'approved' WHERE revoked_at IS NULL;`), and future shares created without `isPublic` (or with `isPublic: false`) persist `is_public = 0` and `moderation_status = 'none'`, remaining accessible at `/share/[shareId]` by direct link and absent from `GET /api/generator-shares/public`.
- [ ] Creating a share via `POST /api/generator-shares` with `isPublic: true` persists `is_public = 1` and `moderation_status = 'approved'` immediately (immediate-on-opt-in).
- [ ] In `GeneratorShareModal.svelte`, the **List in the public community gallery** checkbox starts **unchecked** every time the modal opens, and its state is passed explicitly into `GeneratorShareService.create({ ..., isPublic })`.
- [ ] `PATCH /api/generator-shares/:shareId` verifies the Bearer `managementToken` in constant time (`401` on missing/invalid token, `404` on missing or revoked D1 share), updates `is_public` (setting `moderation_status = 'approved'` when `isPublic: true` unless already `'hidden'`, and `'none'` when `isPublic: false` unless already `'hidden'`), preserves operator `'hidden'` status when toggled off and back on, and never exposes `management_token_hash`.
- [ ] `GET /api/generator-shares/public` enforces `revoked_at IS NULL AND is_public = 1 AND moderation_status = 'approved'`, supports `generatorId`, `theme` (matching both canonical theme IDs and historical display labels), `q`, composite `cursor`, and `limit` (`1..50`, default `24`), omits `content` and `management_token_hash`, and is routed strictly before `:shareId` matching.
- [ ] `PATCH /api/admin/shares/{shareId}` requires `CLOUD_BACKUP_ADMIN_TOKEN` (`404` otherwise), rejects revoked shares (`409`), updates `moderation_status` (`'approved' | 'hidden'`) and/or `featured`, records metadata-only audit entries (`share.approve`, `share.hide`, `share.feature`, `share.unfeature`), and surfaces `auditFailed: true` on audit failure.
- [ ] `/my-stuff` (Shared Results tab) persists/hydrates descriptive share metadata (`recordSharedGenerator` + live metadata sync), displays a clear visibility badge (`Unlisted` / `Public gallery` / `Pending review` / `Hidden`), and lets the creator toggle visibility from this device with inline error feedback on failure.
- [ ] `SharedResultsView.svelte` displays visibility/moderation badges and working filter + **Approve / Hide / Feature** actions while locking tab switches while a mutation is in flight.
- [ ] `/shares` renders filterable cards (`generatorId`, `theme`) linking to `/share/[shareId]`, renders validated artwork (`portraitUrl`, `imageUrl`, `LibraryPicture`, or `SilhouetteGlyph` fallback), sets `robots="noindex, follow"`, is omitted from `sitemap.xml`, and passes `bun scripts/discovery-audit.mjs` with zero errors.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

#### 1. D1 Schema & Migration (`apps/workers/oracle-proxy/migrations/0018_generator_shares_public_gallery.sql`)

Latest migration in `apps/workers/oracle-proxy/migrations/` is `0017_artwork_gap_cue_categories.sql`. Add `0018_generator_shares_public_gallery.sql` altering `generator_shares`:

```sql
ALTER TABLE generator_shares
  ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0, 1));

ALTER TABLE generator_shares
  ADD COLUMN moderation_status TEXT NOT NULL DEFAULT 'none'
    CHECK (moderation_status IN ('none', 'pending', 'approved', 'hidden'));

ALTER TABLE generator_shares
  ADD COLUMN featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1));

ALTER TABLE generator_shares
  ADD COLUMN moderated_at TEXT;

-- Locked Decision #3: Existing non-revoked shares are immediately public,
-- while future shares default to is_public = 0, moderation_status = 'none'.
UPDATE generator_shares
  SET is_public = 1, moderation_status = 'approved'
  WHERE revoked_at IS NULL;

CREATE INDEX idx_generator_shares_public_created
  ON generator_shares (featured DESC, created_at DESC, share_id DESC)
  WHERE revoked_at IS NULL AND is_public = 1 AND moderation_status = 'approved';

CREATE INDEX idx_generator_shares_public_generator
  ON generator_shares (generator_id, featured DESC, created_at DESC, share_id DESC)
  WHERE revoked_at IS NULL AND is_public = 1 AND moderation_status = 'approved';

CREATE INDEX idx_generator_shares_public_theme
  ON generator_shares (theme, featured DESC, created_at DESC, share_id DESC)
  WHERE revoked_at IS NULL AND is_public = 1 AND moderation_status = 'approved';

CREATE INDEX idx_generator_shares_moderation_created
  ON generator_shares (is_public, moderation_status, created_at DESC, share_id DESC)
  WHERE revoked_at IS NULL;
```

- **Why partial indexes**: Unlisted (`is_public = 0`) and revoked shares remain excluded from the three public gallery indexes, keeping index size bounded as unlisted link volume grows.
- **Why both `is_public` and `moderation_status`**: Separates creator intent (`is_public`) from operator moderation (`moderation_status`). Immediate-on-opt-in sets `INITIAL_OPT_IN_MODERATION_STATUS = "approved"`, while keeping `'pending'` supported in the schema/worker constant if pre-moderation is ever needed, and ensuring a creator toggling `is_public` off and back on cannot clear an operator `'hidden'` decision.

#### 2. Shared Schemas (`packages/schema`)

- **`packages/schema/src/generator-share.ts`**:
  - Add `isPublic: z.boolean().optional()` to `GeneratorShareCreateSchema` (`.strict()`) and `isPublic: z.boolean().optional()` + `moderationStatus: z.enum(["none", "pending", "approved", "hidden"]).optional()` to `GeneratorShareSchema` (keeping `isPublic` optional on input/read fixtures preserves compatibility with existing callers and tests while the worker always returns `isPublic: Boolean(row.is_public)`).
  - Add `GeneratorShareVisibilityPatchSchema = z.object({ isPublic: z.boolean() }).strict()`.
  - Add `PublicShareGalleryQuerySchema` (`generatorId?`, `theme?`, `q?`, `cursor?`, `limit` `1..50` default `24`), `PublicShareGalleryItemSchema` (`shareId`, `generatorId`, `title`, `createdAt`, `viewCount`, `featured`, `metadata: GeneratorShareReadMetadataSchema` — explicitly **no `content`**, **no `managementTokenHash`**), and `PublicShareGalleryResponseSchema` (`{ items, cursor }`).
- **`packages/schema/src/admin-moderation.ts`**:
  - Extend `ADMIN_AUDIT_ACTIONS` with `"share.approve"`, `"share.hide"`, `"share.feature"`, `"share.unfeature"`.
  - Extend `AdminShareListItemSchema` with `isPublic: z.boolean()`, `moderationStatus: z.enum(["none", "pending", "approved", "hidden"])`, `featured: z.boolean()`, `moderatedAt: z.string().datetime().nullable()`.
  - Extend `AdminSharesQuerySchema` with `visibility: z.enum(["all", "public", "unlisted", "pending", "approved", "hidden", "featured"]).default("all")` and optional `theme`.
  - Add `AdminShareModerationPatchSchema` accepting `{ moderationStatus?: "approved" | "hidden", featured?: boolean }` (`.strict()`, `.refine(...)` requiring at least one field).

#### 3. Worker Endpoints (`apps/workers/oracle-proxy/src/`)

To respect **Constitution XIV** (existing `generator-shares.ts` is already 476 lines, near the 500-line review trigger), extract the public gallery query/projection logic into a sibling module:

- **`apps/workers/oracle-proxy/src/generator-shares-public.ts`** (new, <200 lines):
  - `handleListPublicGeneratorShares(request, env)`:
    - Parses `PublicShareGalleryQuerySchema` from URL search params (`400` on invalid params or malformed cursor).
    - Composite keyset cursor format: `${featured ? 1 : 0}|${createdAt}|${shareId}` matching `ORDER BY featured DESC, created_at DESC, share_id DESC`.
    - Mandatory predicate on every query: `revoked_at IS NULL AND is_public = 1 AND moderation_status = 'approved'`.
    - Theme filter equivalence: resolves canonical theme IDs and display labels (e.g. `"fantasy"` ↔ `"Classic Fantasy"`, `"horror"` ↔ `"Gothic Horror"` / `"Vampire / Gothic Noir"` matching `generator-page-identity.ts` / `theme-id-labels.ts`) to `LOWER(theme) IN (...)` so both historical display-label rows and canonical-ID rows match cleanly.
    - Parses each row's `metadata_json` via `GeneratorShareReadMetadataSchema.safeParse`; drops/skips any corrupt row safely rather than failing the whole page.
    - Response headers: `Access-Control-Allow-Origin: *`, `Content-Type: application/json`, `Cache-Control: public, max-age=30` (or `no-store` if instant unlisting/revocation consistency outweighs edge caching — see Tradeoffs), `X-Robots-Tag: noindex, follow`.
- **`apps/workers/oracle-proxy/src/generator-shares.ts`** (<500 lines):
  - Update `json()` header `"Access-Control-Allow-Methods"` from `"GET, POST, DELETE, OPTIONS"` to `"GET, POST, PATCH, DELETE, OPTIONS"` (note `cors.ts` `CORS_ALLOW_METHODS` already permits `PATCH`).
  - Update `handleGeneratorSharesRoute`:
    - Match `pathname === "/api/generator-shares/public"` (`GET` only, `405` for other methods) **before** splitting `:shareId` so `"public"` is never misrouted as a `shareId` (remember `"public"` matches `/^[a-z0-9]+(?:-[a-z0-9]+)*$/i`!).
    - Note `isPublicRead` (`pathname.startsWith("/api/generator-shares/") && request.method === "GET"`) already permits `/api/generator-shares/public` without origin rejection, and `rate-limiting.ts` (`enforcePublishRateLimit`) skips `GET`/`OPTIONS` while rate-limiting `PATCH` via `PUBLISH_WRITE_RATE_LIMITER` keyed by `${ip}:${shareId}`.
    - Route `PATCH` on `/api/generator-shares/:shareId` to `handlePatchGeneratorShare`.
  - Update `handleCreateGeneratorShare`:
    - Reads `payload.isPublic ?? false`.
    - Sets `is_public = isPublic ? 1 : 0` and `moderation_status = isPublic ? INITIAL_OPT_IN_MODERATION_STATUS : 'none'`.
    - Returns `isPublic` (and `moderationStatus`) in the `share` JSON.
  - Add `handlePatchGeneratorShare(request, env, shareId)`:
    - Verifies `env.ANSWER_AGGREGATES` (`500` if absent).
    - Reads Bearer token via `tokenFromRequest(request)`.
    - Reads D1 row via `readD1Share`; returns `404` if missing or `revoked_at IS NOT NULL` (does not fall back to R2 or un-revoke).
    - Verifies token with `authorizeManagementToken` (`401` on mismatch).
    - Parses `GeneratorShareVisibilityPatchSchema` (`400` on invalid body).
    - Computes next `moderation_status`:
      - If `!isPublic`: preserve `'hidden'`, otherwise set `'none'`.
      - If `isPublic`: preserve `'hidden'` or `'approved'`, otherwise set `INITIAL_OPT_IN_MODERATION_STATUS`.
    - Runs `UPDATE generator_shares SET is_public = ?1, moderation_status = ?2 WHERE share_id = ?3 AND revoked_at IS NULL` and returns `200 { shareId, isPublic, moderationStatus }`.
- **`apps/workers/oracle-proxy/src/admin-shares.ts` & `src/admin-routes.ts`**:
  - `routeShares` in `admin-routes.ts`: add `PATCH: () => handleAdminShareModerate(request, env, id)` alongside `DELETE` on `/api/admin/shares/{shareId}`.
  - `handleAdminSharesList`: select `is_public, moderation_status, featured, moderated_at`, map to booleans/enums in `toListItem`, and filter by `visibility` (`public`, `unlisted`, `pending`, `approved`, `hidden`, `featured`) and `theme`.
  - `handleAdminShareModerate(request, env, shareId)`:
    - Protected by `checkAdminAccess` (`404` on invalid/missing `CLOUD_BACKUP_ADMIN_TOKEN`).
    - Validates `shareId` and `AdminShareModerationPatchSchema` (`400` on invalid JSON/body).
    - Rejects missing shares (`404`) and already-revoked shares (`409 Conflict`).
    - Updates `moderation_status`, `featured`, and `moderated_at`, writes metadata-only `appendAuditEntry` entries (no `title` or `content` in audit logs, preserving `#5985` privacy guarantees), and returns `withAudit(...)`.

#### 4. Web Services & UI (`apps/web`)

- **`apps/web/src/lib/services/sharing/GeneratorShareService.ts`**:
  - Add `updateVisibility(shareId: string, isPublic: boolean)` calling `PATCH /api/generator-shares/${shareId}` with the stored management token from `MANAGEMENT_TOKENS_KEY`.
  - Add `listPublic(filters)` calling `GET /api/generator-shares/public` with query parameters (`generatorId`, `theme`, `q`, `cursor`, `limit`).
- **Share Opt-In Flow (`GeneratorShareModal.svelte`, `generator-share-flow.svelte.ts`, `ShareButton.svelte`, `use-generator-sharing.svelte.ts`, `generator-page-sharing.ts`)**:
  - Update `prepareShare?: (options?: { isPublic?: boolean }) => Promise<PreparedShare>` across `ShareButton.svelte` and `generator-share-flow.svelte.ts`.
  - In `GeneratorShareModal.svelte` (`state === "confirm"`):
    - Local state `let isPublic = $state(false)`, reset to `false` whenever `open` transitions to `true` (`$effect`).
    - Render an accessible checkbox (`id="share-public-opt-in"`) unchecked by default:
      - Label: **"List in the public community gallery"**
      - Description: **"Off by default — only people with the link can view it. Check to share it on `/shares`."**
    - Pass `{ isPublic }` into `onConfirm({ isPublic })` -> `flow.confirm(options)` -> `prepareShare(options)`.
    - In `createGeneratorPageSharing` (`generator-page-sharing.ts`): pass `isPublic: Boolean(options?.isPublic)` to `deps.createShare(...)`, and invoke an injected `onRecordShare` callback (wired in `use-generator-sharing.svelte.ts` to `myStuffService.recordSharedGenerator(...)` — fixing the current gap where `recordSharedGenerator` is never called in production, so newly created shares only appeared in `/my-stuff` as `"Shared Result"` token-only stubs!).
- **`/my-stuff` (`apps/web/src/routes/(marketing)/my-stuff/+page.svelte`, `apps/web/src/lib/components/my-stuff/MyStuffSharedCard.svelte`, `my-stuff-service.ts`, `types.ts`)**:
  - **Constitution XIV extraction**: `my-stuff/+page.svelte` is currently **500 lines**. Extract each shared-result card into `apps/web/src/lib/components/my-stuff/MyStuffSharedCard.svelte` so `+page.svelte` drops below 400 lines.
  - Extend `SharedGeneratorItem` (`types.ts`) with optional `isPublic?: boolean` and `moderationStatus?: "none" | "pending" | "approved" | "hidden"`.
  - Add `myStuffService.toggleShareVisibility(shareId, nextIsPublic)` (calls `generatorShareService.updateVisibility`, updates `LOCAL_SHARES_KEY`, returns status or throws/returns `false` on error) and optional `syncSharedMetadata()` on tab open (fetches `GET /api/generator-shares/:shareId` with `X-Codex-Share-Og: 1` or lightweight status read for stale/token-only shares so titles and live visibility stay accurate across devices/moderation, while avoiding inflating view counts!).
  - In `MyStuffSharedCard.svelte`: render a visibility badge (`Unlisted`, `Pending review`, `Public gallery`, or `Hidden by moderator`) and a **Make public** / **Make unlisted** action button next to **Copy Link** and **Revoke** using Tailwind 4 semantic tokens (`bg-theme-surface`, `border-theme-border`, `text-theme-primary`) and `icon-[lucide--globe]` / `icon-[lucide--link]`.
- **Share Detail Page (`apps/web/src/routes/(marketing)/share/[shareId]/+page.svelte`)**:
  - When `generatorShareService.hasManagementToken(share.shareId)` is true, show the current visibility status alongside `"Revoke this share"` with a compact **"Make public" / "Make unlisted"** action so creators can also change visibility directly from the share URL.
- **Admin Moderation (`apps/web/src/lib/services/admin/admin-shares.ts`, `SharedResultsView.svelte`, `AdminAuditLog.svelte`)**:
  - Add `AdminSharesService.moderate(token, shareId, patch)` calling `PATCH /api/admin/shares/${encodeURIComponent(shareId)}`.
  - Extend `SharedResultsView.svelte` filter bar with a `Visibility` select (`All`, `Public / Opted-in`, `Pending review`, `Approved`, `Hidden`, `Unlisted`, `Featured`), add a `Visibility` column with semantic badges + `icon-[lucide--star]` for featured shares, and add **Approve**, **Hide**, and **Feature / Unfeature** buttons on active rows (locking tabs via `onbusychange?.(true)` during mutations).
  - Add `"share.approve"`, `"share.hide"`, `"share.feature"`, `"share.unfeature"` labels to `AdminAuditLog.svelte`.
- **Public Gallery Route (`apps/web/src/routes/(marketing)/shares/+page.svelte`, `+page.ts`, and `explore-sections.ts`)**:
  - Route: `/shares` (`prerender = false`, `ssr = true`, matching `/worlds/+page.ts` so `adapter-static`'s `fallback: "index.html"` serves it and `load({ fetch, url })` handles browser navigation & unit tests).
  - Filters: Generator `<select>` (from `GENERATOR_CATALOGUE`), Theme `<select>` (from `HUB_THEME_LABELS`), optional text search, and URL-synced `?generator=...&theme=...` query parameters + keyset `Load more` pagination.
  - Card layout: follows `ShareArtwork.svelte` safety rules — `portraitUrl` (`isAllowedPortraitAssetUrl`), else `imageUrl` (`isAllowedPublicAssetUrl` / `isAllowedLegacyShareImageUrl`), else `LibraryPicture` (`illustrationId`), else `SilhouetteGlyph` (`resolveEntitySilhouette`) — paired with generator chip, theme label, optional `Featured` star badge, up to 3 `PublicLabelChip` items, `title`, clamped `metadata.description`, view count, and card link to `{cleanBase}/share/{shareId}`.
  - Internal navigation: add `/shares` under `"Get inspired"` in `apps/web/src/lib/components/explore/explore-sections.ts` alongside `/worlds` and `/examples`.
  - **SEO & Discovery Intent Governance (Constitution XIII)**:
    - Existing check: `apps/web/src/lib/content/discovery/entries/examples.ts` already owns `/examples` (`examples-index`, `primaryIntent: "codex cryptica generator examples"`, `userJob: "navigate"`, `indexable: true`). Neither `/shares`, `/community`, nor `/gallery` exists in `apps/web/src/routes/(marketing)/` or `apps/web/src/lib/content/discovery/`. (`/gallery` is used on `assets.codexcryptica.com/gallery` by `oracle-proxy` for the static asset gallery.)
    - Compliance plan: Keep `/shares` **`robots="noindex, follow"`** (in `<SeoHead>` and worker headers), exclude it from `apps/web/src/routes/sitemap.xml/+server.ts`, and leave it outside `governed-routes.ts` — explicitly matching `/worlds` and `/share/[shareId]`. This prevents indexing thin, unedited user-generated rolls and avoids cannibalising `/examples` (`examples-index`). If `/shares` is ever promoted to an indexable page later, Constitution XIII requires registering it in `apps/web/src/lib/content/discovery/entries/` with a distinct `userJob`, a concrete `uniqueValue`, and `acknowledgedOverlap` with `examples-index` _before_ removing `noindex`.

### Key Technical Decisions & Tradeoffs

1. **Both `is_public` and `moderation_status` columns vs single `visibility` column**: A single column conflates creator choice with moderator suppression (making it easy to accidentally override an admin hide when a user toggles visibility, or lose whether an item was opted-in when un-hiding). Two orthogonal columns keep ownership unambiguous and let product policy switch between pre-approval and immediate-on-opt-in with zero migration.
2. **Metadata-only gallery projection vs returning full `content`**: Omitting `content` and `management_token_hash` in `GET /api/generator-shares/public` keeps list responses small, mirrors `GET /api/admin/shares`, and reduces scrape surface; full content lives at `/share/[shareId]`.
3. **`Cache-Control: public, max-age=30` vs `no-store` on `/api/generator-shares/public`**: `no-store` guarantees instant removal on revoke/hide (matching `GET /api/generator-shares/:shareId`), whereas `max-age=30` protects D1 from gallery traffic spikes with a 30s staleness window. Recommend `no-store` initially (or `max-age=30` paired with `404` on `/share/[shareId]` click-through if cache-warm).
4. **Canonical + label theme filtering (`LOWER(theme) IN (...)`) vs migration backfill**: Historical shares store display labels (`"Classic Fantasy"`), while newer shares or tests store theme IDs (`"fantasy"`). Expanding the selected theme into known aliases via the shared theme lookup in `generator-shares-public.ts` makes filtering accurate immediately across both old and new rows.
5. **UI & Design Tokens**: All new Svelte 5 components use Runes (`$state`, `$derived`, `$effect`), Tailwind 4 semantic tokens (`bg-theme-bg`, `bg-theme-surface`, `border-theme-border`, `text-theme-text`, `text-theme-primary`, `text-theme-muted`, `text-theme-danger`), and Iconify utilities (`icon-[lucide--globe]`, `icon-[lucide--eye-off]`, `icon-[lucide--star]`, `icon-[lucide--external-link]`) — never `lucide-svelte`.

### Locked Product Decisions

1. **Moderation (`1b` — Immediate-on-opt-in)**: When `isPublic: true` on `POST /api/generator-shares` (or toggled via `PATCH /api/generator-shares/:shareId`), set `is_public = 1` and `moderation_status = 'approved'` immediately (`INITIAL_OPT_IN_MODERATION_STATUS = "approved"`), unless already `'hidden'` by Admin, in which case `PATCH` cannot unhide it. New shares with `isPublic: false` / omitted default to `is_public = 0, moderation_status = 'none'`. Admin (`SharedResultsView.svelte` + `PATCH /api/admin/shares/:shareId`) can hide (`'hidden'`), restore (`'approved'`), or feature/unfeature (`featured = 1 | 0`) any non-revoked share.
2. **Route (`2a` — `/shares`)**: Public gallery lives at `/shares` (`apps/web/src/routes/(marketing)/shares/+page.svelte`), `noindex, follow`, omitted from `sitemap.xml` and `governed-routes.ts`.
3. **Existing shares (`3` — Backfill non-revoked rows in `0018`)**: In `0018_generator_shares_public_gallery.sql`, after adding the columns with defaults `0` / `'none'`, backfill existing non-revoked rows (`UPDATE generator_shares SET is_public = 1, moderation_status = 'approved' WHERE revoked_at IS NULL;`) so all existing shares are immediately public, while future shares default to `is_public = 0, moderation_status = 'none'`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: User generates an NPC/BBEG, opens the Share modal, optionally ticks **"List in the public community gallery"**, creates the link (recorded in both `MANAGEMENT_TOKENS_KEY` and `LOCAL_SHARES_KEY`), manages/toggles visibility later in `/my-stuff`, and visitors discover it on `/shares` and open `/share/[shareId]`.
- **Negative / Error Paths**:
  - `PATCH /api/generator-shares/:shareId` with missing/wrong Bearer token returns `401`; missing/revoked `shareId` returns `404`; invalid JSON/body returns `400`.
  - `GET /api/generator-shares/public` with invalid `limit`, `generatorId`, or malformed `cursor` returns `400`; when D1 is down (`500`/network error), `/shares` renders an accessible `role="alert"` fallback with retry rather than crashing.
  - Revoking a share (`DELETE` by creator or operator) immediately excludes it from `GET /api/generator-shares/public` even if `is_public = 1` and `moderation_status = 'approved'`.
  - Creator toggling `is_public` off (`false`) then on (`true`) after an operator hid (`'hidden'`) the share does **not** restore it to the public gallery (`moderation_status` stays `'hidden'`).
  - Untrusted `imageUrl` or `portraitUrl` in stored rows is stripped/rejected by `GeneratorShareReadMetadataSchema` and `ShareArtwork` / gallery card validation.
- **Cancellation / Edge Cases**:
  - Clicking **Cancel** or closing `GeneratorShareModal` while confirming resets `isPublic` to `false` on the next open and makes no network request.
  - Clicking **Share** on non-generator pages (e.g. `/answers/[slug]`, where `prepareShare` is undefined) skips `GeneratorShareModal` entirely.
  - `PATCH /api/generator-shares/:shareId` is rate-limited via `PUBLISH_WRITE_RATE_LIMITER` (`${ip}:${shareId}`) and enforces `isOriginAllowed`; `"public"` path literal is matched prior to `:shareId` param parsing.
  - Shares created on another device (no local management token in `/my-stuff` or `/share/[shareId]`) hide the visibility toggle cleanly instead of failing mid-action.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Confirm Open Product Decisions** — Locked immediate-on-opt-in (`1b`), `/shares` route (`2a`), and `0018` backfill for existing non-revoked shares (`3`).
- [x] **Task 2: Schema & Worker Tests First (TDD)** — Add failing tests in `packages/schema`, `apps/workers/oracle-proxy/src/generator-shares.test.ts`, `apps/workers/oracle-proxy/src/__tests__/admin-shares.test.ts`, and `apps/web/src/lib/services/admin/admin-shares.contract.test.ts` covering opt-in creation, default unlisted exclusion, `PATCH` auth/401/404, `"public"` route precedence, `moderation_status = 'hidden'` stickiness, revocation exclusion, theme alias filtering, and admin moderation/audit.
- [x] **Task 3: D1 Migration & Shared Schemas** — Create `apps/workers/oracle-proxy/migrations/0018_generator_shares_public_gallery.sql` and update `packages/schema/src/generator-share.ts` and `packages/schema/src/admin-moderation.ts`.
- [x] **Task 4: Worker Implementation** — Implement `apps/workers/oracle-proxy/src/generator-shares-public.ts`, update `generator-shares.ts` (`POST` opt-in, `PATCH`, `Allow-Methods`, route ordering), and extend `admin-shares.ts` + `admin-routes.ts` (`GET` visibility/theme filters, `PATCH` moderation + audit).
- [x] **Task 5: Frontend Service & Flow Tests (TDD)** — Add failing tests for `GeneratorShareService.ts` (`updateVisibility`, `listPublic`), `ShareButton.test.ts` / `GeneratorShareModal` (unchecked default, reset on reopen, option passing), `my-stuff` (visibility badge, toggle success/failure, token-only hydration), `AdminConsole.test.ts` (`SharedResultsView` filters + approve/hide/feature), and `/shares` route tests.
- [x] **Task 6: Frontend Services & Share Modal Integration** — Update `GeneratorShareService.ts`, `generator-share-flow.svelte.ts`, `ShareButton.svelte`, `GeneratorShareModal.svelte`, `generator-page-sharing.ts`, and `use-generator-sharing.svelte.ts` (including recording created shares for `/my-stuff`).
- [x] **Task 7: `/my-stuff`, `/share/[shareId]`, and Admin UI** — Extract `MyStuffSharedCard.svelte`, wire `myStuffService.toggleShareVisibility` + metadata sync in `my-stuff/+page.svelte` and optional toggle on `/share/[shareId]/+page.svelte`, and update `SharedResultsView.svelte`, `admin-shares.ts`, and `AdminAuditLog.svelte`.
- [x] **Task 8: Public Gallery Route (`/shares`) & Navigation** — Build `apps/web/src/routes/(marketing)/shares/+page.svelte` and `+page.ts` with `noindex, follow`, generator/theme filters, pagination, artwork cards, and add `/shares` to `explore-sections.ts`.
- [x] **Task 9: Discovery, Constitution & Help Check** — Verify `bun scripts/discovery-audit.mjs` passes (`0` errors), check `apps/web/src/lib/content/help/` if user-facing help copy should mention the public gallery toggle (Constitution VII), and inspect all touched files for 500-line bounds (Constitution XIV).
- [x] **Task 10: Local Review (`codex-review`) & Verification Gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, run impacted-only checks, and stamp `HEAD`.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # inside apps/web
bun scripts/discovery-audit.mjs
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
