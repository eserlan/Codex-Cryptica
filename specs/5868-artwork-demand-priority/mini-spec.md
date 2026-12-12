# Origin-aware unmet artwork demand in Admin Artwork Curation

Third part of [#5865](https://github.com/eserlan/Codex-Cryptica/issues/5865), implementing [#5868](https://github.com/eserlan/Codex-Cryptica/issues/5868) on top of the v4 contract (#5866) and public generator reports (#5867).

## 1. Specification

### Problem

Admin curation read only the pre-v4 aggregate table, so new Adventure and generator observations never reached it, and every observation counted the same. Operators need to see which subjects are genuinely missing from the current catalogue, by origin, without a bulk generator or a covered subject drowning the queue.

### Boundaries

- One shared, pure calculation in `packages/adventure-artwork-engine` used by Admin and `scripts/artwork-backlog.ts --priority`.
- Admin demand route reads legacy and v4 rows together. No migration, telemetry store, write path, image generation or publication change.
- Existing proposals, review decisions, studio, upload safeguards and the default CLI output are unchanged.
- Out of scope: retention/export and unmet-search signals (not implemented, so no weight), variety tracking for heavily reused illustrations.

### Acceptance criteria

- [x] Default weights rank generator-only fixtures: 40 missing dwarven smiths 40, 60 partial cyberpunk bartenders 30, 25 missing western sheriffs 25, 300 exact taverns 0. (`demand-priority.test.ts`, synthetic reviewed vocabulary.)
- [x] Four generic generator fallbacks score 3, two partial Adventure encounters score 3, origins add without double counting, and changing weights leaves raw totals unchanged.
- [x] An exact match in the current catalogue moves the opportunity out of the queue while its observations and genre breakdown remain in coverage.
- [x] Admin shows generator-only, Adventure-only and combined views, origin breakdown, historical/unknown and other excluded observations, and the weighting rationale.
- [x] Backlog export stays compatible (extra fields are ignored by the proposal parser); admin totals are computed over every D1 row before the 5,000-row bound.
- [x] Private choices, delivery events, vocabulary/detection gaps, unsupported genre mappings, conflicting attribution and historical rows never score.
- [x] Raw vs weighted top lists, three sensitivity scenarios and generator/largest-opportunity score shares are shown.
- [ ] Staging validation (manual, below).

## 2. Technical plan

- `demand-priority.ts`: `rankUnmetDemand(observations, { weights, deficiency, limit })`. Score per row = observations × weight(signal kind) × deficiency(current quality); exact is fixed at 0. Groups by subject type, requested genre and reviewed cue tuple. Returns totals, influence shares, weighted and raw top lists, per-origin views, covered groups and sensitivity.
- `demand-priority-rows.ts`: `prioritiseArtworkDemand(rows, assets, catalogue, options)`. Parses attribution, reuses `replayArtworkDemand` for validation and current-catalogue re-evaluation, recomputes recorded effective quality (never trusts the export), caps a reviewed substitute at partial, and buckets everything else as diagnostics. Adds coverage by requested genre × type and lists genres with no public art in the supplied catalogue (since #5876 every theme has its own genre).
- `admin-artwork.ts`: `GET /api/admin/artwork/demand` uses `readOriginRows` (legacy + v4, totals before the bound) and adds v4 dimensions to each item; `protocolVersion` is 4.
- `ArtworkDemandPriority.svelte`: “Unmet demand” view in the Artwork tab with origin/type/genre/quality filters and adjustable weights and factors.
- CLI: `--priority`, `--origin`, `--requested-genre`, `--quality`, `--weight-generated`, `--weight-encountered`.

## 3. Staging validation (manual)

1. With isolated D1 and the test flag on, complete an eligible generator run (for example a one-shot with a reviewed role that has no catalogue art). Confirm one v4 row with `origin=public-generator`.
2. Open `/admin/vaults` → Artwork → Unmet demand. Confirm the subject appears under “Generator only” and Combined with score = observations × 1 × deficiency.
3. Play an Adventure scene with the same subject; confirm the encountered count and weighted contribution appear on the same row.
4. Turn the flag off or enable Global Privacy Control, run again and confirm the counts do not change.
5. Compare the admin totals line with `GET /api/artwork-demand/v4` totals for the same database.
