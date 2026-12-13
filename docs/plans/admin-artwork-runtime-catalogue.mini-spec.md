# Admin Artwork Runtime Catalogue Mini-Spec

Builds on `admin-artwork-curation.mini-spec.md` and the admin vocabulary release (#5884).

## 1. Specification (What & Why)

### Problem Statement

After the Artwork studio publishes an image to R2, it shows a `seed.ts` entry with the instruction "Paste into packages/adventure-artwork-engine/src/catalogue/seed.ts". Every new artwork therefore needs a hand edit, a commit and a deploy before players see it. The operator wants published artwork to reach the app without touching the seed.

### Approach

Published artwork rides the vocabulary release that already exists: draft rows in D1, an immutable content-addressed snapshot in R2, one pointer per environment, a loader in the browser and a registry in the Worker. A release document gains an optional `assets` list of complete catalogue entries. The effective catalogue under a release is the bundled seed plus the release's assets, with tag overrides and word normalisation applied to both. The release fingerprint covers the assets, so a demand report that names a release also names the artwork it could match.

`catalogueVersion` still hashes the bundled seed only, so the released demand pairs (`RELEASED_DEMAND_VERSIONS`) and the staging deploy gate do not change.

### Scope & Boundaries

- **In Scope**:
  - Release documents (schema version 2) may carry `assets` (at most 300). The fingerprint includes them only when present, so existing releases keep their fingerprints.
  - `effectiveArtworkAssets(seed, release)` returns seed + release assets. A release asset whose id is in the seed is ignored (the seed wins), so folding assets into the seed later is safe.
  - Release build rejects an added asset whose id is already in the seed, and the catalogue check covers added assets.
  - Catalogue budget raised from 200 assets / 256 KB to 600 assets / 1 MiB; release document budget raised from 128 KiB to 640 KiB.
  - D1 table `artwork_catalogue_assets` (migration 0009) holding draft additions.
  - Worker: `PUT /api/admin/artwork/vocabulary/assets/{id}` adds one entry to the draft (both variant objects must exist in R2 with the recorded byte size); `DELETE` removes it from the draft. Tag overrides and word usage include draft additions. The draft GET returns the added assets.
  - Worker demand: a matched asset id is accepted when it is public in the seed or in the release the report names.
  - Studio: after both variants upload, the entry is added to the draft automatically. The seed snippet and the paste instruction are removed. A failed add can be retried without re-uploading.
  - Vocabulary view: lists draft additions with a Remove action.
- **Out of Scope**:
  - Folding released assets back into `seed.ts` (a later chore; seed-wins makes it safe).
  - Editing an added asset's alt text or provenance (remove and re-add instead; tags are edited with the existing tag editor).
  - Deleting R2 objects.
  - Old app builds: they reject a release with `assets` (strict schema) and use the bundled vocabulary and seed, as they already do for any release they cannot read.

### Acceptance Criteria

- [ ] Publishing in the studio adds the entry to the draft without any copy or paste; the page says to publish a release to ship it.
- [ ] Publishing a release to staging makes the new artwork appear in Adventure artwork selection on staging after reload, with no code change.
- [ ] A release without added assets has the same fingerprint as before this change.
- [ ] Adding an id that exists in the seed or the draft is refused; adding an entry whose variant objects are missing in R2 is refused; nothing is written in either case.
- [ ] A demand report naming a release can claim one of that release's assets; a report under bundled cannot.
- [ ] Removing a draft addition takes it out of the next release only.

## 2. Technical Plan (How & Where)

- `packages/adventure-artwork-engine/src/vocabulary/{schema,fingerprint,compile,tags,validate,release}.ts`, `src/catalogue.ts` (budget).
- `apps/workers/oracle-proxy/migrations/0009_artwork_catalogue_assets.sql`; `admin-artwork-vocabulary{,-draft,-store}.ts`; `artwork-demand-public.ts`.
- `apps/web/src/lib/services/admin/{artwork-vocabulary,artwork-curation}.ts`; `components/admin/{ArtworkStudio,ArtworkCuration,ArtworkVocabularyView}.svelte`.

## 3. Tasks

- [ ] Engine: schema, fingerprint, compile, effective assets, release build, budgets; tests.
- [ ] Worker: migration, store, routes, demand claim; tests.
- [ ] Web: service, studio auto-add with retry, draft additions list; tests.
- [ ] Validation: changed lint, changed tests, svelte-check, fallow audit.
