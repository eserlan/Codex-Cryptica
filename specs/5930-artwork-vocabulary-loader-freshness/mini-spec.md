# ArtworkVocabularyLoader Freshness, Worker Validation & Startup Race (#5930) Mini-Spec

## 1. Specification (What & Why)

### Acceptance Criteria

- [ ] `ArtworkVocabularyLoader` stores `{ document, fetchedAt, etag }`, reads legacy raw documents as stale (`fetchedAt: undefined`), and sends `If-None-Match` whenever a cached snapshot exists.
- [ ] When the cached snapshot is fresh (`0 <= now - fetchedAt < 24h`), `ArtworkVocabularyLoader.resolve()` activates it immediately without blocking and refreshes in the background (`304` refreshes `fetchedAt`, `200` updates cache for next load, `404` clears cache, network failure keeps cache).
- [ ] When the cached snapshot is stale (`>= 24h`, missing `fetchedAt`, or clock skew `now < fetchedAt`), `ArtworkVocabularyLoader.resolve()` awaits the bounded network check (`timeoutMs`) before activating: `304` refreshes `fetchedAt` and activates `"cached"`; valid `200` caches and activates `"remote"`; `404` clears cache and activates `"bundled"`; offline/timeout/5xx/invalid-200 keeps cache and activates `"bundled"`.
- [ ] Worker `GET /api/artwork-vocabulary` checks `fitsCatalogue(seedArtwork, compileArtworkVocabulary(document))` before `If-None-Match`: incompatible releases return `404 { bundled: true }` (never `200` or `304`).
- [ ] Worker CORS allows `If-None-Match` on preflight and exposes `ETag` on `GET /api/artwork-vocabulary` `200`/`304` responses; `If-None-Match` matches strong, weak (`W/"..."`), and comma-separated ETags.
- [ ] `resolveAdventureDependencies()` / `AdventureRuntime.saveTurn()` does not silently default to `[]` while `defaultArtworkCatalogue` can resolve within a short bounded wait (250 ms) when artwork is flagged and enabled, warms `defaultArtworkCatalogue` non-blockingly on `open()`/`start()`, preserves sync mock/test behaviour, and never triggers network fetches when `adventureArtwork` is disabled.
- [ ] `turn-artwork-reveals.ts` exposes `resolveTurnArtworkReveals()` for async callers, avoids touching `defaultArtworkCatalogue` when disabled/empty, preserves synchronous `computeTurnArtworkReveals()` compatibility, and `AdventureLiveTranscript.svelte` distinguishes unloaded vs loaded empty catalogues cleanly.
- [ ] Cross-layer Worker + loader + demand contract test passes in `bun run test:changed` alongside unit tests.

## 2. Technical Plan

- `apps/web/src/lib/services/adventure/artwork/artwork-vocabulary-loader.ts`:
  - Export `DEFAULT_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000`.
  - Extend `ArtworkVocabularyLoaderDeps` with `maxCacheAgeMs: number` (default `DEFAULT_CACHE_MAX_AGE_MS`) and `now: () => number` (default `() => Date.now()`).
  - Persist `{ document: ArtworkVocabularyDocument; fetchedAt: number; etag?: string }` at `codex-artwork-vocabulary:<env>`; decode legacy raw `ArtworkVocabularyDocument` with `fetchedAt: undefined` and fallback `etag = \`"${parsed.document.fingerprint}"\``.
  - Send `If-None-Match: cached.etag` whenever `cached` exists; handle `304` (refresh `fetchedAt` + `etag`), `404` (clear cache), `200` (validate + cache).
- `apps/workers/oracle-proxy/src/artwork-vocabulary.ts`:
  - Check `fitsCatalogue(seedArtwork, compileArtworkVocabulary(document))` BEFORE `If-None-Match` / `200` / `304`. On mismatch, `console.warn(...)` and return `404 { bundled: true }`.
  - Add `matchesIfNoneMatch(header, etag)` stripping optional `W/` prefixes across comma-separated tags.
  - Add `"Access-Control-Expose-Headers": "ETag"` to `200`/`304` responses.
- `apps/workers/oracle-proxy/src/cors.ts`:
  - Append `If-None-Match` to `Access-Control-Allow-Headers` in `handleCorsPreflight()` (or `CORS_ALLOW_HEADERS`).
- `apps/web/src/lib/stores/oracle/adventure-dependencies.ts`, `adventure-runtime.ts`, `adventure-opening.ts`, `adventure-lifecycle.ts`:
  - Export `DEFAULT_CATALOGUE_COMMIT_WAIT_MS = 250` and `createDefaultArtworkCatalogueResolver()`.
  - Widen `AdventureManagerDependencies.artworkCatalogue` return type to `readonly ArtworkAsset[] | Promise<readonly ArtworkAsset[]>` and add optional `warmArtworkCatalogue?: () => void`.
  - Check `defaultArtworkCatalogue.peek()` synchronously first; if `null` and `!featureFlags.isEnabled("adventureArtwork") || !artworkPreferences.enabled`, return `[]`; else race `defaultArtworkCatalogue.get()` against `250` ms (clearing timer in `finally`).
  - In `saveTurn()`, await `Promise.resolve(this.deps.artworkCatalogue())` inside existing `try/catch`; warm non-blockingly in `AdventureOpening.start()` and `AdventureLifecycle.open()`.
- `apps/web/src/lib/services/adventure/artwork/turn-artwork-reveals.ts` & `apps/web/src/lib/components/oracle/adventure/AdventureLiveTranscript.svelte`:
  - Move guard checks above `defaultArtworkCatalogue.peek()`, add optional `onCatalogueReady`, export `resolveTurnArtworkReveals(options)`, and distinguish `catalogue === undefined` vs `[]` in `AdventureLiveTranscript.svelte`.
- `docs/adventure-artwork-demand.md`:
  - Update cache/ETag/`fitsCatalogue` notes.
- Cross-layer contract test: `apps/web/src/lib/services/adventure/artwork/artwork-vocabulary-contract.test.ts` wiring `ArtworkVocabularyLoader`, `ArtworkCatalogueService`, and `ArtworkDemandReporter` to `handleArtworkVocabularyRoute`, `handleArtworkDemandRoute`, `handleCorsPreflight`, `Bucket`, and in-memory SQLite D1.
