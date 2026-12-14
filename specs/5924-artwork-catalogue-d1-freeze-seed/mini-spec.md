# Artwork Catalogue in D1, Release Versioning, and Frozen Fallback (`#5924`) Mini-Spec

## 1. Specification (What & Why)

### Acceptance Criteria

- [x] Migration `0010` and `scripts/artwork-seed-to-d1.ts` cleanly import all 138 `seedArtwork` rows (`source = 'seed'`) into `artwork_catalogue_assets`, remain idempotent on repeat runs, and guard against resurrecting deleted seed entries once `seed_imported = 1`.
- [x] While `seed_imported = 0` (pre-import deploy window), the Worker draft builder and publish flow keep `#5923` `seed + assets` behaviour; once `seed_imported = 1`, published releases ship the full catalogue in `document.catalogue` (`document.assets` omitted).
- [x] Every D1 asset (`seed` and `studio`) can be edited (`alt`, `genres`, `crop`), retagged via `Asset tags`, withdrawn/reinstated, and removed from the draft in the Admin console, with optimistic revision locking (`409` on stale revision), and shipped to staging/production with zero code changes or Worker redeploys.
- [x] Browser clients (`defaultArtworkCatalogue`, `ArtworkCatalogueService`, `ArtworkVocabularyLoader`) fetch and cache full-catalogue snapshots offline, use `vocabulary.catalogue` in place of `seedArtwork`, keep `#5923` `assets` snapshots working, and fall back to frozen `seedArtwork` when offline/uncached or unhealthy.
- [x] Client readiness and Worker admission produce and accept:
  - Bundled: `catalogueVersion = seedHash`, no `vocabularyVersion`.
  - `#5923` delta (`catalogue === undefined`): `catalogueVersion = seedHash` + `vocabularyVersion = release.fingerprint`.
  - `#5924` full catalogue (`catalogue !== undefined`): `catalogueVersion = release.fingerprint` + `vocabularyVersion = release.fingerprint` (with both `ARTWORK_MATCHER_VERSION` and any `matcherVersion` recorded in `RELEASED_DEMAND_VERSIONS`).
- [x] `GET /api/artwork-demand`, `replayArtworkDemand`, `curationEvidence`, and `buildArtworkBacklog` resolve both `vocabularyVersion` and `catalogueVersion` through the vocabulary registry, verify historical IDs from historical releases, and handle removed/withdrawn assets accurately without exposing redacted IDs.
- [x] `scripts/artwork-demand-versions.ts --check` passes when `origin/main` matches the Worker's current bundled matcher+seed pair or `RELEASED_DEMAND_VERSIONS`, so catalogue updates never require touching git or redeploying the Worker.
- [x] `packages/adventure-artwork-engine/tests/catalogue.test.ts` fails with a clear message if `seed.ts` count (`138`) or SHA-256 fingerprint changes.

## 2. Technical Plan

- **Engine (`packages/adventure-artwork-engine`)**:
  - `src/vocabulary/schema.ts`: Raise `MAX_VOCABULARY_DOCUMENT_BYTES` to `1280 * 1024`; add `MAX_CATALOGUE_RELEASE_ASSETS = 600`; raise `assetTags` array cap to `MAX_CATALOGUE_RELEASE_ASSETS`; add optional `catalogue: z.array(releaseAsset).max(MAX_CATALOGUE_RELEASE_ASSETS).optional()` on `ArtworkVocabularyDocumentV2Schema` (no `.superRefine()` so `toJSONSchema()` parity holds). Regenerate `schemas/artwork-vocabulary-v2.schema.json`.
  - `src/vocabulary/fingerprint.ts`: Include `catalogue` (sorted by `(id, version)`) only when `doc.catalogue !== undefined`.
  - `src/vocabulary/validate.ts`: Enforce mutual exclusion (`catalogue` and `assets` cannot both be defined; `"catalogue-assets-conflict"`) and unique `id`s.
  - `src/vocabulary/compile.ts`: Add `readonly catalogue: readonly ArtworkAsset[] | null` on `ArtworkVocabulary`.
  - `src/vocabulary/tags.ts`: Update `changesCatalogue(vocabulary)`, `applyArtworkTagOverrides(seed, vocabulary)` (`base = vocabulary.catalogue ?? withReleaseAssets(seed, vocabulary)`), and `effectiveArtworkAssets(seed, vocabulary)` memoisation.
  - `src/vocabulary/release.ts`: Add optional `catalogue?: readonly ArtworkAsset[]` on `buildArtworkRelease` input (keep `< 500` lines).
  - `src/vocabulary/impact.ts`: Pass `catalogueVersionOverride = vocabulary.catalogue !== null ? vocabulary.fingerprint : undefined` into `readyArtworkCatalogue`.
  - `src/demand-catalogue.ts`: Extend `readyArtworkCatalogue(assets, vocabularyVersion?, fingerprintAssets?, catalogueVersionOverride?)`.
  - `src/demand-versions.ts` & `src/demand-telemetry.ts`: Add & re-export `acceptedMatcherVersions(currentMatcher, released)`.
  - `src/demand-replay.ts`, `src/curation-evidence.ts`, `src/curation-backlog.ts`: Resolve `catalogueVersion` via `vocabularies`, augment `knownAssetIds` / `historicalAssetsByVersion` from `vocab.catalogue` & `vocab.assets`.
  - `src/catalogue/seed.ts`: Export `FROZEN_SEED_FINGERPRINT = "3a6d1c9bb3ec55c242ad04c282029f9926f95837946963992aa8845f933bfbf4"` and `FROZEN_SEED_COUNT = 138` (do NOT edit `seedArtwork`).
- **Schema (`packages/schema/src/admin-moderation.ts`)**:
  - Append `"artwork.catalogue-update"`, `"artwork.catalogue-withdraw"`, `"artwork.catalogue-reinstate"` to `ADMIN_AUDIT_ACTIONS`.
- **Worker (`apps/workers/oracle-proxy`)**:
  - `migrations/0010_artwork_catalogue_source.sql`: Add `source TEXT NOT NULL DEFAULT 'studio' CHECK (source IN ('seed', 'studio'))` on `artwork_catalogue_assets`, and `INSERT OR IGNORE INTO artwork_vocabulary_meta (key, value) VALUES ('seed_imported', 0);`.
  - `src/admin-artwork-vocabulary-store.ts`, `admin-artwork-vocabulary-draft.ts`, `admin-artwork-vocabulary.ts`, `admin-artwork-catalogue-assets.ts`: Support `seedImported`, `source`, `PUT /assets/{id}` in-place edit (when `seedImported`, locking immutable provenance/identity, skipping `missingVariant` when variants unchanged), `POST /assets/{id}/withdraw`, `POST /assets/{id}/reinstate`, `DELETE /assets/{id}` (cleaning `artwork_asset_tags` after `followUps`).
  - `src/artwork-demand-v4.ts` & `src/artwork-demand-query.ts`: Accept full-catalogue (`catalogueVersion === vocabulary.fingerprint` + `acceptedMatcherVersions`), `#5923` delta, and bundled; collect both `vocabulary_version` and `catalogue_version` (excluding `FROZEN_SEED_FINGERPRINT`) in `registryForRows`.
- **Scripts & CI**:
  - `scripts/artwork-seed-to-d1.ts` + `scripts/artwork-seed-to-d1.test.ts` (chunked idempotent import guarded by `seed_imported = 0`).
  - `scripts/artwork-demand-versions.ts` (+ test) & `.github/workflows/deploy-worker.yml`: pass when `origin/main` matches current bundled pair or `RELEASED_DEMAND_VERSIONS`.
- **Web (`apps/web`)**:
  - `catalogue-service.ts`, `default-artwork-catalogue.ts`: forward `catalogueVersion: vocabulary.fingerprint` when `vocabulary.catalogue !== null`.
  - `artwork-vocabulary.ts`, `artwork-vocabulary-labels.ts`, `ArtworkVocabularyView.svelte`, `ArtworkDraftAssets.svelte` (filters, pagination, badges, withdraw/reinstate, inline `alt`/`genres`/`crop` editor, seed remove confirm), `ArtworkVocabularyRelease.svelte`, `ArtworkCuration.svelte`, `AdminAuditLog.svelte`.
  - Expand `apps/web/src/lib/services/adventure/artwork/artwork-vocabulary-contract.test.ts` with full 3-era SQLite D1 + R2 contract test.
