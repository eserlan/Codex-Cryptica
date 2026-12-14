# Artwork Demand Admin Query Filtering & Transparency (#5928) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

`handleAdminArtworkDemand` (`GET /api/admin/artwork/demand`) currently calls `readOriginRows` with an empty `WHERE` clause and `LIMIT 5001` ordered solely by `hit_count DESC`. As `artwork_cue_demand` and `artwork_cue_demand_v4` grow past 5,000 rows, high-volume `display_status IN ('loaded', 'failed')` delivery telemetry and `exact` matched rows consume the 5,000-row cap and silently drop long-tail unmet demand (`catalogue-gap`, `fallback`, `partial`) before `buildArtworkBacklog` or `ArtworkDemandPriority` sees it.

In addition, `curationEvidence` (the **Proposals** tab) excludes rows whose `matcherVersion !== ARTWORK_MATCHER_VERSION`, whereas `prepareArtworkDemand` (the **Unmet demand** tab) re-evaluates all historical matcher versions under the current catalogue. Because the admin UI neither explains this scope difference nor distinguishes exact-row truncation from unmet-row truncation, the two tabs display unexplained count mismatches.

### Acceptance Criteria

- [ ] `GET /api/admin/artwork/demand` excludes `display_status IN ('loaded', 'failed')` rows in SQL before the 5,000-row cap, while `totals` (`generated`, `encountered`, `unknown`, `attributed`, `delivered`) still reflects every stored row in `artwork_cue_demand` and `artwork_cue_demand_v4`.
- [ ] When total non-delivery rows exceed 5,000 due to high-volume `exact` rows, all unmet demand rows (`catalogue-gap`, `fallback`, `partial`, plus cross-genre `exact` where `requested_genre IS NOT NULL AND (matched_genre IS NULL OR requested_genre <> matched_genre)`) are returned before `exact` rows; `truncated` is `true` and `unmetTruncated` is `false`.
- [ ] When unmet demand rows themselves exceed 5,000, the top 5,000 unmet rows by `hit_count DESC, last_seen_at DESC, signature ASC` are returned, `truncated` is `true`, and `unmetTruncated` is `true`.
- [ ] Response shape stays backward-compatible (`items`, `unmappedSummary`, `countUnit`, `protocolVersion`, `totals` with exact existing keys, `truncated`, plus additive `unmetTruncated: boolean`); public `/api/artwork-demand/v4` is unchanged.
- [ ] **Proposals** (`ArtworkCuration.svelte`) surfaces a clear notice whenever rows/observations are excluded due to `matcherVersion !== ARTWORK_MATCHER_VERSION` or legacy `unclassified` status, explains the zero-proposals state when all unmet rows are from older matcher versions, and distinguishes unmet-row truncation from exact-row truncation.
- [ ] **Unmet demand** (`ArtworkDemandPriority.svelte`) surfaces truncation state, notes cross-version evaluation versus Proposals' current-matcher scope, and provides a `Matcher version` filter (`All versions` default, `v{ARTWORK_MATCHER_VERSION} (current)`, and observed older versions).
- [ ] All unit tests, edge/negative tests, UI tests, and the cross-layer Worker+D1+Engine contract test pass under the impacted validation gate.

## 2. Technical Plan

- `apps/workers/oracle-proxy/src/artwork-demand-origin-query.ts`:
  - Keep `dimensionFilters`, `dimensions`, and `readOriginRows` intact for `/api/artwork-demand/v4`.
  - Add `readOriginTotals(db: D1DatabaseLike)` running the lightweight aggregate query over `hit_count, display_status, origin, signal_kind` (using `.bind().all()` and `COALESCE(..., 0)`).
  - Add `isUnmetOriginRow(row)` predicate and `readAdminOriginRows(db: D1DatabaseLike, limit: number)` running `readOriginTotals(db)` and the filtered, 4-tier priority-ordered row query in `Promise.all`. Validate `Number.isSafeInteger(limit) && limit > 0` before binding (throw `"Invalid demand row limit"` otherwise).
- `apps/workers/oracle-proxy/src/admin-artwork.ts`:
  - Update `handleAdminArtworkDemand` to call `readAdminOriginRows(env.ANSWER_AGGREGATES, MAX_DEMAND_ROWS + 1)`.
  - Compute `truncated = results.length > MAX_DEMAND_ROWS` and `unmetTruncated = truncated && isUnmetOriginRow(results[MAX_DEMAND_ROWS]!)`.
  - Return `{ ...summary, items, totals, truncated, unmetTruncated }`.
- `packages/adventure-artwork-engine/src/demand-priority.ts`:
  - Add optional `matcherVersion?: number | null` to `PriorityObservation`.
- `packages/adventure-artwork-engine/src/demand-priority-rows.ts`:
  - Add optional `matcherVersion?: number` to `DemandPriorityFilters`.
  - Attach `matcherVersion` on `observation` in `classify()`.
  - Enforce `(!filters.matcherVersion || o.matcherVersion === filters.matcherVersion)` in `matches()`.
  - Compute `matcherVersions` (sorted distinct `number[]`) and `matcherBreakdown` (`{ currentVersion, currentRows, currentObservations, olderRows, olderObservations, olderVersions }`) in `prepareArtworkDemand` and surface in `rankPreparedDemand`.
- `packages/adventure-artwork-engine/src/curation-backlog.ts`:
  - Compute `matcherExclusion` (`{ staleMatcherRows, staleMatcherObservations, staleMatcherVersions, legacyRows, legacyObservations }`) in `summarize(rows)` from rows with disposition `"historical-review"` or `"historical-candidate"`.
- `apps/web/src/lib/services/admin/artwork-curation.ts`:
  - Add optional `unmetTruncated?: boolean` to `ArtworkCurationService.demand()` return type (keep file `< 500` lines).
- `apps/web/src/lib/components/admin/ArtworkDemandStatusNotice.svelte` (new):
  - Shared Svelte 5 Runes component using Tailwind 4 semantic tokens displaying truncation and matcher-version notices for `"proposals"` and `"priority"` modes.
  - IMPORTANT: Do NOT add `role="status"` to the new notices (existing `ArtworkCuration.test.ts` uses `screen.findByRole("status")` for `liveNote`); use semantic `<p class="text-xs text-theme-text">` with `data-testid` (`demand-truncation-notice`, `proposals-matcher-notice`, `priority-matcher-notice`).
- `apps/web/src/lib/components/admin/ArtworkCuration.svelte` & `ArtworkDemandPriority.svelte`:
  - Wire `unmetTruncated`, `<ArtworkDemandStatusNotice />`, empty-proposals stale-matcher explanation, and string-bound `Matcher version` `<select>` in `ArtworkDemandPriority.svelte`. Keep both files `< 500` lines.
