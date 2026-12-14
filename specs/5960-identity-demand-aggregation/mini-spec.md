# Preserve Approved Fictional Identity Cues in Anonymous D1 Demand Aggregation (#5960) Mini-Spec

- **GitHub Issue:** `#5960` (`[Identity demand 2/5] Preserve approved identity cues in anonymous D1 demand aggregation`)
- **Parent Epic:** `#5958`
- **Depends On:** `#5959` (`ApprovedNpcIdentityHandoff` via `@codex/adventure-artwork-engine/npc-identity` and `generator-artwork-subjects.ts`)
- **Handoff Target:** `#5961` (Step 3 — identity-aware artwork backlog and proposals)
- **Target Path:** `specs/5960-identity-demand-aggregation/mini-spec.md`

---

## 1. Specification (What & Why)

### Problem Statement

Step 1 (`#5959`) extracts privacy-stripped `ApprovedNpcIdentityHandoff` facets (`nationality`, `culturalHeritage`, `visualAppearance`, plus explicit resolution status) locally on eligible public NPC generators, but `demand-payload.ts`, `generator-artwork-report.ts`, and `oracle-proxy` discard them. Simply appending multi-value identity arrays into `artwork_cue_demand_v4.signature` would silently alter v4 signature semantics, blow past the 5,000-row admin export cap with ultra-sparse 1-hit cells, expose rare combinations on the unauthenticated `GET /api/artwork-demand/v4` endpoint, and break legacy replay. We need an additive, privacy-reviewed aggregation path that carries approved fictional identity cues alongside eligible public-generator NPC demand while keeping v4 signatures, historical rows, candidate-word discovery, and Adventure/in-app privacy boundaries intact.

### Scope & Boundaries

- **In Scope**:
  - Extend the shared public demand projection (`demand-payload.ts`, `generator-demand.ts`, new `vocabulary/identity-demand.ts` exposed at `./demand-identity`) to pair eligible public-generator NPC observations with a bounded, canonical `NpcIdentityDemand` payload derived exclusively from `#5959`'s `ApprovedNpcIdentityHandoff`.
  - Gate transmission in `GeneratorArtworkReporter` behind existing `reportingAllowed` (allowed origin, `onLine`, `!webdriver`, `!globalPrivacyControl`) and `artworkDemandTelemetry`, plus a new default-`false` runtime feature flag `identityDemandTelemetry` (enabling privacy-review sign-off before activation and instant KV rollback).
  - Validate and atomically persist accepted identity facets in `apps/workers/oracle-proxy/src/artwork-demand-v4.ts` via an additive D1 migration (`0012_artwork_identity_demand.sql`) into a separate coarser daily aggregate table (`artwork_identity_demand`), leaving `artwork_cue_demand_v4` signatures and `hit_count` untouched.
  - Extract admin demand serving into `apps/workers/oracle-proxy/src/admin-artwork-demand.ts` (reducing `admin-artwork.ts` size per Constitution XIV), keeping `GET /api/admin/artwork/demand` (and adding `GET /api/admin/artwork/demand/identity`) behind `checkAdminAccess` (404 without admin token), enforcing 180-day UTC retention, thresholds (`>= 5` observations across `>= 2` distinct UTC days), rare-cell suppression / differencing-safe coarser rollups, and compatible legacy/origin filters.
  - Document the privacy review, count units, rollout/rollback order, and a read-only baseline assessment of existing aggregate D1 coverage (explicitly noting that historical missing identity counts cannot be reconstructed).
  - Deliver unit tests and a real cross-layer contract test (`public generator -> Worker -> SQLite/D1 migration -> Admin query -> replay`).
- **Out of Scope**:
  - Expanding Solo Adventure Mode (`origin: "adventure"`, `artwork-demand-reporter.ts`) or in-app campaign generators (`campaign-generation.svelte.ts`) to emit identity cues.
  - Exposing identity demand fields or `artwork_identity_demand` data on any public `GET /api/artwork-demand*` route.
  - Routing unknown identity terms into `artwork_candidate_words` / `/api/artwork-demand/candidates` (unknown identity terms require reviewed vocabulary expansion, not candidate-word discovery).
  - Backfilling historical `artwork_cue_demand` or `artwork_cue_demand_v4` rows with guessed or inferred identities.
  - Changing portrait matching (`matching.ts`), `ARTWORK_MATCHER_VERSION` (`11`), `BUNDLED_ARTWORK_VOCABULARY`, or backlog/proposal ranking UI (`#5961`).

### Data Contracts & Storage Design

1. **Wire Payload (`npcIdentity` optional on `POST /api/artwork-demand/v4`)**
   - Attached **only** when `origin === "public-generator"`, `signalKind === "generated"`, `type === "npc"`, `displayStatus === "not-observed"`, and `identityDemandTelemetry` is enabled.
   - `NpcIdentityDemand` (`version: 1`): `nationality`, `culturalHeritage`, `hairColour` (`NpcIdentityFacetList`, max 3), `complexion`, `hairTexture` (`NpcIdentityFacetSingle`).
   - `artwork_cue_demand_v4` SHA-256 signature computed **excluding `npcIdentity`**.
   - `roleCue` derived server-side from `knownCues` (`""` sentinel when absent).

2. **Additive D1 Table (`0012_artwork_identity_demand.sql`)**
   - `artwork_identity_demand (day, environment, requested_genre, role_cue, outcome_bucket, facet, resolution, value, hit_count)`.
   - `PRIMARY KEY (day, environment, requested_genre, role_cue, outcome_bucket, facet, resolution, value)`.

3. **Admin Export Contract (`identityDemand` on `GET /api/admin/artwork/demand` & `/demand/identity`)**
   - `protocolVersion: 1`, `countUnit: "facet-observations"`, `coverageCountUnit: "observations"`, `thresholds: { minObservations: 5, minDays: 2 }`, `retentionDays: 180`.
   - `coverage`: `{ explicit, unspecified, ambiguous, contradictory, historicalUnknown }`.
   - `items`: joint `(requestedGenre, roleCue, facet, value, outcomeBucket, observationCount, distinctDays)` where `observationCount >= 5 AND distinctDays >= 2`.
   - `coarseItems`: `(facet, value, observationCount, distinctDays)` rolled up strictly over residual observations excluded from `items`, gated by `>= 5 / >= 2`.
   - `statusSummary`: `(facet, resolution, observationCount, distinctDays)` for `ambiguous` / `contradictory` meeting `5 / 2`.
   - `suppressed`: `{ cells, observations }`.

---

## 2. Privacy Review, Count Units & Rollout Plan

### Privacy Review

| Control                                                 | Implementation Guarantee                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Eligibility boundary**                                | Only public-generator generated NPC observations with `displayStatus === "not-observed"` (`public-npc`, `public-dnd-npc`, `public-bbeg`, `public-one-shot`, `public-business`) can attach `npcIdentity`. `attributeDemand` enforces this boundary and strips `npcIdentity` on `origin === "adventure"`; `campaign-generation.svelte.ts` and `artwork-demand-reporter.ts` emit zero identity cues.                                                                                                                      |
| **Client opt-out & flag gate**                          | Transmission requires `reportingAllowed` (`onLine`, `!webdriver`, `!globalPrivacyControl`, allowed origin), `artworkDemandTelemetry === true`, AND `identityDemandTelemetry === true` (default `false` in both Worker `DEFAULT_FEATURE_FLAGS` and `apps/web/src/lib/stores/feature-flags.svelte.ts`). When `identityDemandTelemetry` is disabled or revoked before retry, `GeneratorArtworkReporter` strips `npcIdentity` from the outgoing `/v4` body.                                                                |
| **Strict closed vocabulary & no free text**             | Upstream `#5959` (`NpcIdentityExtractor`) removes echoed user text (`campaignContext`, custom `"Own option"`), names, locations/upbringings, prose, and artwork tags before producing `ApprovedNpcIdentityHandoff`. `parseNpcIdentityDemand` rejects extra keys, invalid facet statuses, duplicate/over-limit values, and any term outside `BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY`. Worker `/v4` rejects unknown/malformed `npcIdentity` with `400` and never forwards identity terms to `artwork_candidate_words`. |
| **Zero public exposure**                                | `GET /api/artwork-demand*` routes never return `npcIdentity`, `identityDemand`, or `artwork_identity_demand` / `artwork_identity_coverage` rows, and reject `?facet=` with `400`. `artwork_cue_demand_v4.signature` (SHA-256) excludes `npcIdentity`.                                                                                                                                                                                                                                                                  |
| **Admin access, k-threshold & differencing protection** | `/api/admin/artwork/demand` and `/api/admin/artwork/demand/identity` require `checkAdminAccess` (`404` when unauthenticated). Exports enforce `>= 5` observations across `>= 2` distinct UTC days. `coarseItems` rolls up strictly over residual fine cells excluded from `items` so an observer cannot subtract `items` from `coarseItems` to isolate single-day or low-count cells. Below-threshold cells remain hidden inside aggregate `suppressed: { cells, observations }`.                                      |
| **180-day UTC retention**                               | Both `artwork_identity_demand` and `artwork_identity_coverage` store only UTC date (`YYYY-MM-DD`, never finer timestamps, IPs, sessions, or titles). Every admin read purges rows older than `180` UTC days before aggregating.                                                                                                                                                                                                                                                                                        |

### Count Units

- **`countUnit: "facet-observations"`** (`items`, `coarseItems`, `statusSummary`, `suppressed`): counts per-facet aggregate hits. An NPC observation with `hairColour: ["black", "white"]` increments both `(hairColour, black)` and `(hairColour, white)` by `1`; do not sum multi-value facet rows to infer unique characters.
- **`coverageCountUnit: "observations"`** (`coverage`): counts once per public-generator generated NPC observation (`explicit > contradictory > ambiguous > unspecified`).
- **`historicalUnknown`**: `MAX(0, SUM(artwork_cue_demand_v4.hit_count for public-generator generated not-observed NPCs) - (explicit + unspecified + ambiguous + contradictory))`. Historical pre-`0012` observations remain accurately represented in `historicalUnknown` rather than guessed or backfilled.

### Baseline D1 Coverage Assessment

Pre-`0012` `artwork_cue_demand` and `artwork_cue_demand_v4` tables store only reviewed visual/demographic cue tuples (`known_cues`, `demographic_cues`), match metadata, and attribution (`origin`, `signal_kind`, `requested_genre`, `matched_genre`, `environment`). All nationality, cultural heritage, complexion, hair colour, and hair texture terms were stripped prior to persistence. Consequently:

- Historical identity counts cannot be reconstructed from existing D1 rows and must not be inferred or backfilled.
- Pre-`0012` public NPC rows appear automatically under `coverage.historicalUnknown` until aged out or superseded by post-rollout observations.
- Because `artwork_cue_demand_v4.signature` explicitly excludes `npcIdentity`, enabling `identityDemandTelemetry` preserves full `hit_count` continuity on `artwork_cue_demand_v4` without splitting existing demand signatures.

### Rollout & Rollback Order

1. **Apply additive D1 migration (`0012_artwork_identity_demand.sql`)** to `codex-answer-aggregates` before deploying the updated Worker (`deploy-worker.yml` applies pending migrations before `wrangler deploy`). Verified locally across `0002`–`0012` in SQLite contract tests; no remote D1 writes were executed in this PR.
2. **Deploy Worker (`oracle-proxy`)** so `/api/artwork-demand/v4` accepts optional `npcIdentity` atomically via `db.batch([...])` while legacy clients omitting `npcIdentity` continue to use a single upsert statement, and `/api/admin/artwork/demand` detects `0012` tables safely.
3. **Deploy web app (`apps/web`)** with `identityDemandTelemetry: false` as default in both Worker KV (`flags:staging` / `flags:prod`) and client (`feature-flags.svelte.ts`).
4. **Verify privacy sign-off & enable KV flags in stages**: inspect staging payloads and admin `/api/admin/artwork/demand/identity`, then enable `identityDemandTelemetry: true` in `flags:staging` first and `flags:prod` second.
5. **Instant rollback**: set KV `identityDemandTelemetry: false` (`flags:prod` / `flags:staging`) to halt client transmission immediately without code rollback or breaking `artwork_cue_demand_v4`.
