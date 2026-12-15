# Admin-Editable Artwork Cue Aliases (#5991) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

`ARTWORK_ALIASES` is currently hardcoded in `packages/adventure-artwork-engine/src/static-lexicon.ts`. When `artwork_gaps` surfaces an unmapped synonym for an existing canonical cue (e.g. `warrior -> fighter`, `swashbuckler -> pirate`, `watchman -> guard`), operators must modify code and redeploy to make existing portraits match. Persisting operator-managed aliases in D1 and bundling them into `GET /api/artwork-catalogue` lets operators fix synonym gaps live with zero extra client network requests and full offline fallback.

### Scope & Boundaries

- **In Scope**:
  - D1 migration `0015_artwork_cue_aliases.sql` creating `artwork_cue_aliases` (`alias TEXT PRIMARY KEY`, `canonical_cue TEXT NOT NULL`, `updated_at TEXT NOT NULL`, `updated_by TEXT`).
  - Public `GET /api/artwork-catalogue` delivery of `aliases: Record<string, string>` (with ETag & `catalogueVersion` invalidation when aliases change, and graceful `{}` fallback if the table is absent or offline).
  - Optional `aliases?: ReadonlyMap<string, string> | Readonly<Record<string, string>>` parameter on `normalizeArtworkCue` (and siblings in `cues.ts`), `projectPersonVisualCues`, and `selectIllustration`, layered above `ARTWORK_ALIASES` and wired into `library-artwork.ts` (`resolveLibraryArt`) and `generator-artwork-report.ts`.
  - Admin endpoints `GET /api/admin/artwork/aliases`, `PUT /api/admin/artwork/aliases`, and `DELETE /api/admin/artwork/aliases/:alias` with strict kebab-case Zod validation (`isArtworkCue`), `"artwork.alias"` audit logging, and `400`/`404` handling.
  - Minimal **Cue Aliases** card inside `ArtworkCuration.svelte` (list, add/update `alias -> canonicalCue`, delete) using Svelte 5 Runes, Tailwind 4 semantic tokens, and Iconify `icon-[lucide--*]`.
  - Unit tests across `schema`, `adventure-artwork-engine`, `oracle-proxy`, and `web`, plus a real cross-layer CORS + D1 `0015` + `/api/artwork-catalogue` + `selectIllustration` contract test.
- **Out of Scope**:
  - Runtime overrides for `CREATURE_ALIASES` or `NON_CUE_META_LABELS`.
  - Multi-hop/recursive alias chains (single-hop lookup only).
  - Bulk CSV import/export or gap-row one-click quick-map shortcuts (`ArtworkGapRow.svelte` remains unchanged).
  - Adventure-mode turn replay alias injection.

### Acceptance Criteria

- [ ] Migration `0015_artwork_cue_aliases.sql` creates `artwork_cue_aliases` in `codex-answer-aggregates` without altering `0001`–`0014`.
- [ ] Authenticated admins can `GET`, `PUT` (upsert `{ alias, canonicalCue }`), and `DELETE` (`/api/admin/artwork/aliases/:alias`) cue aliases; invalid kebab-case cues, self-aliases (`alias === canonicalCue`), or `NON_CUE_META_LABELS` targets return `400`; unknown `DELETE` aliases and unauthenticated calls return `404`; writes log `"artwork.alias"` to `moderation/audit/`.
- [ ] `GET /api/artwork-catalogue` returns `aliases: Record<string, string>` sorted by key and changes its `ETag` (and client `catalogueVersion`) whenever aliases change.
- [ ] `selectIllustration`, `normalizeArtworkCue`, and `projectPersonVisualCues` resolve runtime `aliases` ahead of `ARTWORK_ALIASES`; `resolveLibraryArt` applies loaded aliases with zero extra network requests and falls back cleanly when offline.
- [ ] Admin **Cue Aliases** card renders inside `ArtworkCuration.svelte`, supports listing, adding, and deleting aliases with inline validation/error feedback, and records `"artwork.alias"` in `AdminAuditLog.svelte`.

## 2. Technical Plan (How & Where)

- `apps/workers/oracle-proxy/migrations/0015_artwork_cue_aliases.sql` **[NEW]**: `artwork_cue_aliases` table (`alias TEXT PRIMARY KEY CHECK (length(alias) BETWEEN 2 AND 64)`, `canonical_cue TEXT NOT NULL CHECK (length(canonical_cue) BETWEEN 2 AND 64)`, `updated_at TEXT NOT NULL`, `updated_by TEXT`).
- `packages/schema/src/admin-artwork.ts` & `admin-moderation.ts`: `ArtworkCueSlugSchema`, strict `AdminArtworkAliasUpsertSchema` (rejecting `alias === canonicalCue`), and `"artwork.alias"` in `ADMIN_AUDIT_ACTIONS`.
- `packages/adventure-artwork-engine/src/`:
  - `cues.ts`: `ArtworkAliases`, safe `lookupArtworkAlias` (`Map.get` or `Object.hasOwn`; checks collapsed lowercase & space-to-hyphen slug on runtime `aliases` before `ARTWORK_ALIASES`), optional `aliases?` on `resolveArtworkSynonym`, `normalizeArtworkCue`, `normalizeKnownArtworkCue`, `isTransientArtworkCue`, `normalizeArtworkCues`, `normalizeKnownArtworkCues`.
  - `visual-cues.ts`, `person-visual-cues.ts`, `library.ts`, `catalogue.ts`: thread optional `aliases?` through `extractVisualCueTokens`, `partitionVisualCues`, `projectPersonVisualCues`, `hasUnmappedPersonCue`, `selectIllustration`, `computeCatalogueVersion`, `buildArtworkCatalogueReadiness`.
- `apps/workers/oracle-proxy/src/`:
  - `artwork-catalogue.ts`: read `artwork_cue_aliases` inside `try/catch` (`{}` fallback if missing), merge `updatedAt`, emit sorted `aliases` in JSON (updating `ETag`).
  - `admin-artwork-aliases.ts` **[NEW]** & `admin-routes.ts`: `GET /api/admin/artwork/aliases`, `PUT /api/admin/artwork/aliases`, `DELETE /api/admin/artwork/aliases/:alias` (`NON_CUE_META_LABELS` check, `artwork.alias` audit, `503` if unconfigured, `404` on missing `DELETE`).
- `apps/web/src/lib/`:
  - `services/adventure/artwork/artwork-catalogue-loader.ts`, `catalogue-service.ts`, `default-artwork-catalogue.ts`, `services/library-artwork.ts`, `components/seo/generator-artwork-report.ts`: retain valid `aliases` on `ResolvedCatalogue`, expose `peekAliases()`/`getAliases()`, pass into `selectIllustration` and `generator-artwork-report.ts`.
  - `services/admin/artwork-aliases.ts` **[NEW]**, `components/admin/ArtworkCueAliasesCard.svelte` **[NEW]**, `ArtworkCuration.svelte` (mount on `gaps` tab), `AdminAuditLog.svelte` (`"artwork.alias": "Updated artwork cue alias"`).
- Tests: unit tests across `schema`, `adventure-artwork-engine`, `oracle-proxy`, `web`, plus `apps/web/src/lib/services/admin/artwork-aliases.contract.test.ts` (`@vitest-environment node`).
