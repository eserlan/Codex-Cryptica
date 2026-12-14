# Identity-Aware Artwork Backlog and Proposals (#5961) Mini-Spec

- **GitHub Issue:** `#5961` (`[Identity demand 3/5] Make artwork backlog and proposals identity-demand aware`)
- **Parent Epic:** `#5958`
- **Depends On:** `#5959` (`@codex/adventure-artwork-engine/npc-identity` reviewed facets & extraction), `#5960` (`AdminIdentityDemandExport` via `GET /api/admin/artwork/demand` and `/api/admin/artwork/demand/identity`)
- **Handoff Target:** `#5963` (Step 4 — preserve requested identity through `#5955` LLM enrichment & reviewed catalogue metadata)
- **Target Path:** `specs/5961-identity-aware-backlog/mini-spec.md`

---

## 1. Specification (What & Why)

### Problem Statement

Steps 1–2 (`#5959`–`#5960`) preserve privacy-reviewed fictional NPC identity cues (`nationality`, `culturalHeritage`, `complexion`, `hairColour`, `hairTexture`) into an aggregate `AdminIdentityDemandExport` (`identityDemand` on `GET /api/admin/artwork/demand`), while intentionally keeping `artwork_cue_demand_v4` signatures identity-free to protect cardinality and rare-cell privacy. Today, `demand-replay.ts`, `curation-identity.ts`, `curation-evidence.ts`, `curation-proposals.ts`, `curation-backlog.ts`, `demand-priority-rows.ts`, and the Admin Artwork UI ignore `AdminIdentityDemandExport`. Consequently:

1. Explicit cultural/appearance demand (for example, an explicit Filipino corporate NPC) collapses into generic `v4` role/demographic proposals, hiding representation gaps even when a generic portrait already matches the role.
2. Operators cannot distinguish missing identity signals (`historicalUnknown`, `unspecified` generic runs, or `ambiguous`/`contradictory` extractor diagnostics) from missing artwork or missing identity coverage, nor see non-additive `facet-observations`, origin (`public-generator` only), and privacy thresholds (`>= 5` observations across `>= 2` UTC days).
3. `ArtProposal` lacks a structured identity-context contract for `#5955`'s enrichment pipeline (`toNpcIdentityCandidate` / `#5963`) distinguishing `requested`, `optional`, and `unknown` facets or requesting representative variants without inventing source identities from unknown demand.

### Scope & Boundaries

- **In Scope**:
  - Update replay (`demand-replay.ts` + new `curation-identity-demand.ts`), curation identity/evidence (`curation-identity.ts`, `curation-evidence.ts`), proposal grouping/coverage (`curation-proposals.ts`), backlog (`curation-backlog.ts`), and unmet-demand preparation (`demand-priority-rows.ts`) to consume optional `AdminIdentityDemandExport` safely.
  - Add a versioned, backwards-compatible `identityContext?: ProposalIdentityContext` (with per-facet `requested | optional | unknown` requirements, `variantMode`, and `countUnit`) and `existingIdentityAssetIds` on `ArtProposal`, strictly separate from `requiredPrimary` (fantasy ancestry/role) and `requiredDemographic` (apparent age/gender presentation).
  - Define deterministic rules for: explicit identity-variant proposals (`generate` vs `vary`), representative-diversity proposals for generic/multi-identity demand, and strict `unknown` preservation for legacy/historical demand.
  - Surface identity coverage (`explicit`, `unspecified`, `ambiguous`, `contradictory`, `historicalUnknown`), joint `(requestedGenre, roleCue, facet, value)` representation gaps, residual `coarseItems`, `statusSummary` signal diagnostics, and `suppressed` rare-cell aggregate counts in `ArtworkDemandPriority.svelte` (via extracted `ArtworkIdentityDemandPanel.svelte`), `ArtworkProposalCard.svelte`, `ArtworkCuration.svelte`, and CLI `scripts/artwork-backlog*.ts`.
  - Document the Step 4 (`#5963`) handoff contract connecting `ArtProposal.identityContext` into `#5955`'s `NpcIdentityCandidate` / LLM enrichment flow.
- **Out of Scope**:
  - Modifying `matching.ts`, `ARTWORK_MATCHER_VERSION`, `BUNDLED_ARTWORK_VOCABULARY`, or turning nationality/cultural heritage into hard portrait matcher filters (`#5964`).
  - Modifying `#5955`'s LLM prompts, `NpcIdentityProposalSchema` wire validation, or `ArtworkAsset.provenance` catalogue persistence (`#5963`).
  - Inventing/backfilling ethnicity or appearance labels onto `seedArtwork`, legacy `artwork_cue_demand` rows, or `suppressed` rare cells, or scraping `alt`/`prompt`/`visualIdentity` prose for ethnicity inference.
  - Expanding `AdminIdentityDemandExport` collection to Adventure (`origin: "adventure"`) or private Vault/Campaign generators.

### Acceptance Criteria

- [ ] **Distinct Explicit vs Generic vs Legacy Context**: Synthetic demand containing an explicit Filipino corporate NPC (`public-generator`), generic/unspecified corporate NPC runs, and legacy unknown rows produces distinct actionable proposals (`requested-identity` Filipino corporate vs `representative-diversity` generic corporate) while keeping legacy unknown as `legacy-unknown` with all identity facets `unknown`.
- [ ] **No Dimension Conflation**: Cultural identity (`nationality`, `culturalHeritage`) and `visualAppearance` (`complexion`, `hairColour`, `hairTexture`) never enter `requiredPrimary` or `requiredDemographic`; fantasy ancestry (`human`, `elf`, etc.) and apparent age (`young`, `adult`, `aged`) remain disjoint from `identityContext.facets`; nationality/heritage is marked `nonDeterministicContext: true` and never enforces hard appearance or matcher constraints.
- [ ] **No Double Counting or Rare-Cell Exposure**: Multi-value facets (e.g., mixed `culturalHeritage` or `hairColour`) remain `countUnit: "facet-observations"` and are never summed into `observations`, `summary.eligibleObservations`, `summary.unmetObservations`, or `rankUnmetDemand` totals; multiple `outcomeBucket` rows for the same `(requestedGenre, roleCue, facet, value)` merge without summing `distinctDays` (`distinctDaysAtLeast = Math.max(...)`); `suppressed` cells expose only `{ cells, observations }`, never cell values; `coarseItems` never attach to `(requestedGenre, roleCue)`.
- [ ] **Coverage, Mixed/Ambiguous Cues & Existing Art Distinction**: Tests verify grouping across `outcomeBucket`s, mixed multi-value heritage, `ambiguous`/`contradictory` cues routed to `review-identity-signal` diagnostics (never image proposals), distinction between missing artwork (`generate`, `existingArchetypeAssetIds: []`), missing identity coverage (`vary`, `existingArchetypeAssetIds.length > 0 && existingIdentityAssetIds.length === 0`), and resolved identity coverage (`existingIdentityAssetIds.length > 0`).
- [ ] **Backwards Compatibility & Filtering**: Omitting `identityDemand` preserves exact existing replay, `exact`/`partial`/`fallback`, historical exclusion, proposal ranking, and `type`/`genre`/`reason`/`minObservations` filtering behaviour; all emitted proposal keys satisfy `CurationReviewsSchema` (`/^[a-z0-9:+-]{1,512}$/`).
- [ ] **Admin Clarity & Privacy**: Admin UI (`ArtworkProposalCard.svelte` + `ArtworkIdentityDemandPanel.svelte`) and CLI markdown show why each variant is requested, origin (`public-generator` only), evidence quality/thresholds (`>= 5` obs, `>= 2` days), existing coverage, and approved cues without exposing private prose, character names, or suppressed values.
- [ ] **Step 4 (`#5963`) Handoff Readiness**: `ArtProposal.identityContext` contract and `toNpcIdentityCandidate` / `#5963` mapping are typed, tested, and documented.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

To respect **Constitution XIV** (500-line review trigger; `ArtworkCuration.svelte` is 544 lines, `ArtworkDemandPriority.svelte` is 483 lines, `artwork-curation.ts` is 509 lines) and **bundle isolation** (`check-entry-graph.mjs` — keep curation off `@codex/adventure-artwork-engine` root), new engine logic and new Admin UI panels live in focused sibling modules:

- **Engine (`packages/adventure-artwork-engine/src/`)**:
  - `curation-identity.ts` _(extend)_: Keep `CurationIdentity`, `curationIdentity()`, and `coversIdentity()` intact for matcher-hard cues; add `ProposalIdentityRequirement` (`"requested" | "optional" | "unknown"`), `ProposalIdentityVariantMode` (`"requested-identity" | "representative-diversity" | "legacy-unknown"`), `ProposalIdentityContext` (`version: 1`), `assetReviewedIdentity(asset)` (strict structural reader for optional reviewed asset identity metadata; zero prose scraping), and builders (`legacyUnknownIdentityContext`, `requestedIdentityContext`, `representativeIdentityContext`).
  - `curation-identity-demand.ts` _(new, `< 350` lines)_: Pure replay, validation, evidence classification, gap grouping, and proposal-building over `AdminIdentityDemandExport`:
    - Validates `AdminIdentityDemandExport` against `#5960`'s schema and checks `(facet, value)` against `#5959`'s active reviewed identity lexicon + `roleCue` against active NPC role cues (flagging unrecognised values as `unknownVocabulary`, never trusting raw strings).
    - Merges `items` by `(requestedGenre, roleCue, facet, value)` across `outcomeBucket`s (`unmet` / `partial` / `covered-generic` counts in `facet-observations`, `distinctDaysAtLeast = Math.max(...)`).
    - Evaluates each merged gap against approved non-withdrawn NPC `assets` for `existingArchetypeAssetIds` (exact or reviewed-fallback genre + role cue) and `existingIdentityAssetIds` (explicit reviewed identity metadata match).
    - Classifies disposition: `"identity-art-gap"` (`generate`), `"identity-variant-gap"` (`vary`), `"identity-covered"` (suppressed from new art proposals), `"identity-unanchored-role"` (`roleCue === ""`), `"identity-vocabulary-review"`, or `"identity-signal-review"` (`statusSummary` `ambiguous`/`contradictory`).
  - `demand-replay.ts` _(extend)_: Add `parseDemandExport(input)` (returns `{ items, identityDemand? }` while preserving `parseDemandReplayExport(input): unknown[]` unchanged) and re-export `replayIdentityDemand` from `curation-identity-demand.ts`.
  - `curation-evidence.ts` _(extend)_: Re-export `IdentityCurationEvidence` / `IdentityCurationDisposition` and `curationIdentityEvidence` without altering `curationEvidence()` dispositions for `v4`/legacy rows.
  - `curation-proposals.ts` _(extend)_: Add optional `countUnit?: "observations" | "facet-observations"`, `existingIdentityAssetIds?: string[]`, `identityContext?: ProposalIdentityContext`, and `identityDemand?: ProposalIdentityEvidenceSummary` to `ArtProposal`; annotate `v4` NPC proposals with `identityContext` (`"representative-diversity"` when generic/multi-identity demand exists in `identityDemand`, `"legacy-unknown"` otherwise); append bounded (`MAX_VARIANTS = 32` per `(genre, roleCue)`) actionable `"requested-identity"` proposals from unmet/uncovered `identityDemand` gaps using `CurationReviewsSchema`-safe keys (`npc:${genre}:${roleCue}:${roleCue}:any:id-${facet}-${value}`); rank unmet/partial before generic-covered without mixing observation units in `summary`.
  - `curation-backlog.ts` _(extend)_: Add optional `identityDemand?: unknown` on `ArtworkBacklogOptions`; add `"review-identity-signal"` to `CURATION_ACTIONS`; emit optional `identitySummary` and `identityGaps` on `ArtworkBacklogReport` when `identityDemand` is supplied; keep `summary` (`eligibleObservations`, `unmetObservations`, `unmetShare`) strictly in `observations` (v4 only) so zero double counting occurs.
  - `demand-priority-rows.ts` _(extend)_: Add optional `identityDemand?: unknown` parameter/option to `prepareArtworkDemand` / `prioritiseArtworkDemand` (leaving existing signatures 100% backwards-compatible), attaching `identityReport: IdentityDemandGapReport | null` to `PreparedArtworkDemand` and `ArtworkDemandPriorityReport` without altering `rankUnmetDemand` scores, totals, or `coverage`.
  - `curation.ts` _(extend)_: Export `ProposalIdentityContext`, `ProposalIdentityRequirement`, `ProposalIdentityVariantMode`, `IdentityDemandGap`, `IdentityDemandGapReport`, `replayIdentityDemand`, and `identityGapToProposal` off `./curation` only (never root `src/index.ts`).
- **Admin Services & UI (`apps/web/src/lib/`)**:
  - `services/admin/artwork-curation.ts` _(minimal type update)_ & `services/admin/artwork-identity-curation.ts` _(new)_: Ensure `ArtworkCurationService.demand()` exposes optional `identityDemand?: AdminIdentityDemandExport`; put `identityGapToProposal(gap, vocabulary)` and `formatIdentityContextLines(context)` in `artwork-identity-curation.ts`.
  - `components/admin/ArtworkProposalCard.svelte` _(extend)_: Render `countUnit`-aware metrics (`facet-observations · N+ days · origin: public-generator` vs `observations · signatures`), structured `identityContext` facet summary (`requested` / `optional` / `unknown`), `existingArchetypeAssetIds` vs `existingIdentityAssetIds` status, and plain-English rationale.
  - `components/admin/ArtworkIdentityDemandPanel.svelte` _(new)_: Render `AdminIdentityDemandExport` coverage counts (`explicit`, `unspecified`, `ambiguous`, `contradictory`, `historicalUnknown` in `observations`), non-additive `facet-observations` explanation, origin (`public-generator` only) + privacy thresholds (`>= 5` obs, `>= 2` days, `180`-day retention) + `suppressed` aggregate notice (`{ cells, observations }`), joint representation gaps table (with **Open in Studio** button), residual `coarseItems` table, and `statusSummary` signal diagnostics.
  - `components/admin/ArtworkDemandPriority.svelte` _(minimal wiring)_: Accept `identityDemand?: unknown` prop, pass to `prepareArtworkDemand`, and mount `<ArtworkIdentityDemandPanel>`.
  - `components/admin/ArtworkCuration.svelte` _(minimal wiring)_: Store `identityDemand` from `service.demand(token)`, pass to `buildArtworkBacklog` and `<ArtworkDemandPriority>`, and merge any `identitySummary.genres` into the `Genre` filter dropdown.
- **CLI (`scripts/`)**:
  - `artwork-demand-files.ts`, `artwork-backlog.ts`, `artwork-backlog-markdown.ts`, `artwork-priority-markdown.ts`: Read single-export `identityDemand` safely (refusing to combine `identityDemand` across multiple snapshots to prevent double counting), and render identity summary / non-additive notices / proposal identity context in markdown output.

### Data Contracts & State Flow

1. **Proposal Identity Context (`ArtProposal.identityContext`)**:

   ```ts
   export type ProposalIdentityRequirement =
     | "requested"
     | "optional"
     | "unknown";
   export type ProposalIdentityVariantMode =
     | "requested-identity"
     | "representative-diversity"
     | "legacy-unknown";

   export interface ProposalIdentityContext {
     readonly version: 1;
     readonly variantMode: ProposalIdentityVariantMode;
     readonly signalOrigin: "public-generator" | "unknown";
     readonly representativeVariantSuggested: boolean;
     readonly nonDeterministicContext: true;
     readonly facets: {
       readonly nationality: {
         readonly requirement: ProposalIdentityRequirement;
         readonly values: readonly string[]; // canonical #5959 slugs; [] when unknown
         readonly status:
           | "explicit"
           | "unspecified"
           | "ambiguous"
           | "contradictory"
           | "historical-unknown";
       };
       readonly culturalHeritage: {
         readonly requirement: ProposalIdentityRequirement;
         readonly values: readonly string[];
         readonly status:
           | "explicit"
           | "unspecified"
           | "ambiguous"
           | "contradictory"
           | "historical-unknown";
       };
       readonly complexion: {
         readonly requirement: ProposalIdentityRequirement;
         readonly value: string | null;
         readonly status:
           | "explicit"
           | "unspecified"
           | "ambiguous"
           | "contradictory"
           | "historical-unknown";
       };
       readonly hairColour: {
         readonly requirement: ProposalIdentityRequirement;
         readonly values: readonly string[];
         readonly status:
           | "explicit"
           | "unspecified"
           | "ambiguous"
           | "contradictory"
           | "historical-unknown";
       };
       readonly hairTexture: {
         readonly requirement: ProposalIdentityRequirement;
         readonly value: string | null;
         readonly status:
           | "explicit"
           | "unspecified"
           | "ambiguous"
           | "contradictory"
           | "historical-unknown";
       };
     };
     /** Approved visual-appearance inspiration hints from coarseItems when demand is generic (never claims source nationality/heritage). */
     readonly representativeAppearanceHints?: readonly {
       readonly facet: "complexion" | "hairColour" | "hairTexture";
       readonly value: string;
     }[];
   }
   ```
   - **Rule for `requested` vs `optional` vs `unknown`**:
     - `requested-identity` proposal (from `identityDemand.items` cell `(requestedGenre, roleCue, facet, value)`): that single `facet` has `requirement: "requested"`, `status: "explicit"`, and its approved `value`; all other 4 facets stay `requirement: "unknown"`, `status: "unspecified"`, avoiding false joint co-occurrence.
     - `representative-diversity` proposal (from `v4` NPC demand when `identityDemand` indicates `coverage.unspecified > 0` or multiple distinct approved identities exist for `(genre, roleCue)`): `nationality` and `culturalHeritage` stay `requirement: "unknown"` (never invent a source nationality or heritage); if collection-wide `coarseItems` contain underrepresented `visualAppearance` cues (`complexion`, `hairColour`, `hairTexture`), up to 1 per visual facet may surface with `requirement: "optional"` (or stay `"unknown"` if none qualify), signalling `#5955` / `#5963` to generate varied individual portraits.
     - `legacy-unknown` proposal (when `identityDemand` is absent/null, `historicalUnknown`-only, or non-NPC): all 5 facets have `requirement: "unknown"`, `status: "historical-unknown"` (or `"unspecified"`), `values: []`, `value: null`.

2. **Proposal Key Contract**:
   - Base `v4` proposals keep exact keys: `${type}:${genre}:${archetype}:${variantKey}`.
   - Identity-variant proposals use `${type}:${requestedGenre}:${roleCue}:${roleCue}:any:id-${facetSlug}-${value}` where `facetSlug` maps `nationality | cultural-heritage | complexion | hair-colour | hair-texture`. Strictly matches `/^[a-z0-9:+-]{1,512}$/` required by `CurationReviewsSchema` (`packages/schema/src/admin-artwork.ts`), avoiding `_` or `=`.

3. **Step 4 (`#5963`) Handoff Contract (Documented for `#5955` Enrichment)**:
   - Currently `toNpcIdentityCandidate()` (`artwork-studio-identity.ts`) extracts `{ key, genre, archetype, requiredPrimary, requiredDemographic, optionalCues }` matching `.strict()` `NpcIdentityProposalSchema` (`packages/schema/src/admin-artwork.ts`). Therefore `#5961` leaves `toNpcIdentityCandidate()` untouched so `#5955` remains green today.
   - In `#5963`, Step 4 extends `NpcIdentityProposalSchema` and `PortraitProposalLike` (`packages/schema/src/npc-portrait-identity.ts`) with `identityContext?: ProposalIdentityContext`, forwards `proposal.identityContext` in `toNpcIdentityCandidate()`, updates `buildNpcVisualIdentityMessages()` + `validateNpcVisualIdentity()` to preserve `requested` facets without stereotyping while creatively varying `unknown`/`optional` appearance, updates procedural fallback (`buildNpcSubjectText` / `formatNpcPortraitPrompt`) to preserve `requested` context, and records reviewed identity metadata on `ArtworkAsset` separately from LLM visual prose.

4. **UI & Design Tokens**:
   - Svelte 5 Runes only (`$props`, `$derived`).
   - Tailwind 4 semantic tokens matching existing admin curation components (`border-theme-border`, `border-theme-text`, `bg-theme-bg`, `text-theme-text`, `bg-theme-primary`, `text-theme-on-primary`).
   - Iconify classes only (`class="icon-[lucide--users] h-3.5 w-3.5"`, `icon-[lucide--sparkles]`, `icon-[lucide--alert-triangle]`); never import `lucide-svelte`.

### Key Technical Decisions & Tradeoffs

1. **Keep `v4` `observations` and `identityDemand` `facet-observations` in separate accounting structures rather than merging counts**:
   - `artwork_cue_demand_v4` excludes `npcIdentity`, whereas `artwork_identity_demand` emits one row per `(facet, value)` (so multi-value traits like dual nationality or mixed heritage emit >1 `facet-observation` per NPC). Keeping `summary` / `rankUnmetDemand` strictly in `observations` and `identitySummary` / `identityGaps` strictly in `facet-observations` guarantees zero double counting and preserves existing `#5868` ranking math.
2. **Never synthesize cross-facet Cartesian products from independent `identityDemand.items` rows**:
   - Because `#5960` aggregates `(requestedGenre, roleCue, facet, value)` per facet rather than joint 5-facet tuples, combining `nationality=filipino` and `hairTexture=wavy` into one proposal would fabricate an unverified joint claim. Proposing one approved `(facet, value)` slice per gap (leaving unobserved facets `unknown`, capped at `MAX_VARIANTS = 32` per `(genre, roleCue)`) stays faithful to the evidence and bounds cardinality.
3. **Group across `outcomeBucket` using `Math.max(distinctDays)` instead of summing `distinctDays`**:
   - The same `(genre, roleCue, facet, value)` can appear in multiple `outcomeBucket` rows (e.g. `unmet` and `covered` on the same 2 UTC days). Summing `distinctDays` would overstate day spread; recording `distinctDaysAtLeast = Math.max(...)` alongside per-bucket `facet-observations` prevents false precision.
4. **Emit identity-variant `"vary"` proposals even when `v4` considers a generic portrait `"exact"`/`"partial"`**:
   - Until `#5964` updates `matching.ts`, a generic `corporate` asset gives an explicit Filipino corporate NPC an `"exact"`/`"partial"` match in `v4`, hiding the gap from `v4`-only `art-gap` filtering. Reading `identityDemand.items` directly against `existingIdentityAssetIds` surfaces actionable `"vary"` proposals when the catalogue covers the role generically but lacks reviewed identity coverage.
5. **Preserve `toNpcIdentityCandidate()` wire shape in `#5961` while adding `ArtProposal.identityContext`**:
   - Keeps `#5955`'s strict `NpcIdentityProposalSchema` and Worker `/identity` contract passing without touching Worker LLM prompts prematurely, while providing the exact typed contract `#5963` requires.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - `GET /api/admin/artwork/demand` returns `{ items, ..., identityDemand }`. Explicit Filipino corporate demand (`>= 5` obs, `>= 2` days) yields an actionable `ArtProposal` (`action: "vary"` if generic `corporate` portrait exists, `"generate"` if none) with `facets.nationality = { requirement: "requested", values: ["filipino"], status: "explicit" }`; generic corporate demand yields a `representative-diversity` proposal without invented nationality; Admin inspects origin, thresholds, coverage, and rationale and can open Studio.
- **Negative / Error Paths**:
  - _Malformed `identityDemand` or failed schema validation_: `replayIdentityDemand` rejects invalid export payloads cleanly (`rejected: true`, `items: []`) without throwing or poisoning `v4` proposals/priority ranking; Admin displays a clear notice.
  - _Unrecognised/retired identity cue or `roleCue`, or private-prose injection_: rejected at regex/lexicon boundary (`unknownVocabulary` / `rejectedRows`) and routed to `review-vocabulary` diagnostics; raw strings never enter prompts, proposals, or UI.
  - _Ambiguous / contradictory `statusSummary` rows_: routed strictly to `review-identity-signal` diagnostics, never turned into image-generation proposals.
  - _Combining multiple JSON files in CLI with `identityDemand`_: CLI rejects or omits merged `identityDemand` with an explicit warning rather than double-counting overlapping snapshots.
- **Cancellation / Edge Cases**:
  - _Legacy / pre-`#5960` Worker (`identityDemand` omitted or `null`)_: `buildArtworkBacklog` and `prepareArtworkDemand` operate identically to baseline; all proposals carry `variantMode: "legacy-unknown"` with every facet `"unknown"`.
  - _All identity cells below `5 / 2` privacy threshold_: `items` is empty and only `suppressed: { cells, observations }` is non-zero; UI shows aggregate suppressed count only, zero suppressed terms exposed.
  - _`roleCue === ""` (genre-wide NPC without role)_: surfaces in `identitySummary.rolelessItems` / `ArtworkIdentityDemandPanel` rather than fabricating an invalid empty `archetype` `ArtProposal`.
  - _Reviewed asset already covers `(genre, roleCue, facet, value)`_: `existingIdentityAssetIds` is non-empty, marking the gap `"identity-covered"` and suppressing duplicate proposals.
