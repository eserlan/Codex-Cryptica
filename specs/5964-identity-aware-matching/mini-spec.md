# Evaluate Identity-Aware Artwork Matching and End-to-End Representation Coverage (#5964) Mini-Spec

- **GitHub Issue:** `#5964` (`[Identity demand 5/5] Evaluate identity-aware artwork matching and end-to-end representation coverage`)
- **Parent Epic:** `#5958`
- **Depends On:** `#5959` (Step 1 — `@codex/adventure-artwork-engine/npc-identity`), `#5960` (Step 2 — `artwork_identity_demand` / `AdminIdentityDemandExport`), `#5961` (Step 3 — `ProposalIdentityContext`), `#5963` (Step 4 — `provenance.intendedIdentity`, `provenance.visualIdentity`, `review.identityReview`)
- **Target Path:** `specs/5964-identity-aware-matching/mini-spec.md`

---

## 1. Specification (What & Why)

### Problem Statement

Steps 1–4 extract explicit fictional NPC identity facets on eligible public generators (`#5959`), aggregate them into thresholded D1 tables (`#5960`), carry them into curation proposals (`#5961`), and store separated `provenance.intendedIdentity` and human-reviewed `review.identityReview` metadata on NPC assets (`#5963`). However, `matching.ts`, `matching-score.ts`, `demand-replay.ts`, and `ARTWORK_MATCHER_VERSION` (`11`) still ignore these facets, preventing compatible identity-reviewed portraits from ranking ahead of unlabelled assets, failing to record partial vs. complete identity coverage, and leaving end-to-end representation coverage unmeasured.

### Scope & Boundaries

- **In Scope**:
  - Extend catalogue metadata readers, `ArtworkCues`, `ArtworkMatchEvidence`, scoring, and matching rules (decomposed cleanly via `identity-matching.ts` to keep `matching.ts` under 500 lines) to consume `provenance.intendedIdentity` and approved/adjusted `review.identityReview.visibleFeatures`.
  - Enforce strict epistemic separation between explicit fictional context (`nationality`/`culturalHeritage` in `provenance.intendedIdentity`) and observable appearance (`complexion`/`hairColour`/`hairTexture` in `review.identityReview.visibleFeatures`).
  - Keep existing hard gates (`genre`, `type`, `fantasyAncestry`, `specificRole`, `age`, `gender`, `excludes`, `hasUnmappedPersonCue`), keep unknown/legacy/unverified assets usable without claiming exact identity coverage, avoid hard rejection solely on nationality/heritage, and leave private/custom artwork precedence and saved `ArtworkAssociation` records untouched.
  - Bump `ARTWORK_MATCHER_VERSION` (`11` → `12`), record production's `v11` pair in `RELEASED_DEMAND_VERSIONS` via `scripts/artwork-demand-versions.ts`, and keep legacy (`<= 11` / `null`) and identity-aware demand replay backwards-compatible.
  - Add synthetic end-to-end tests covering the full pipeline (`#5959` → `#5960` → `#5961` → `#5963` → `#5964`) across Apolonia Dizon, distinct nationality vs. heritage, mixed heritage, unknown/unverified, fantasy ancestry, and opt-out/private-data cases.
  - Define and script a bounded, offline evaluation protocol and representation coverage report (`scripts/artwork-identity-eval.ts`) plus explicit documentation of remaining gaps.
- **Out of Scope**:
  - Sending live synthetic telemetry to staging/production D1 or bypassing GPC/`webdriver`/`identityDemandTelemetry` opt-outs.
  - Bulk image generation or modifying the frozen `seedArtwork` asset bytes/count (`138`).
  - Extracting or transmitting `npcIdentity` telemetry from Solo Adventure sessions, private Vault notes, or in-app campaign generators.
  - Parsing unreviewed LLM prose (`provenance.visualIdentity`) or `reviewState === "unverified"` drafts inside the matcher.
  - Automated rewriting of existing saved `ArtworkAssociation` records or per-character bespoke face continuity.

### Acceptance Criteria

- [x] **Epistemic Separation & Non-Inference:** `nationality`/`culturalHeritage` never map to or conflict with `complexion`/`hairColour`/`hairTexture`, and `review.identityReview.visibleFeatures` never claims or proves `nationality`/`culturalHeritage`. Matching never hard-rejects solely on `nationality` or `culturalHeritage`.
- [x] **Reviewed Visual Features & Cultural Context:** Approved/adjusted `review.identityReview.visibleFeatures` break ties and elevate compatible portraits (while excluding explicit reviewed `visibleFeatures` contradictions so the matcher falls back to compatible/unlabelled assets or abstains when only contradictory reviewed portraits exist). `provenance.intendedIdentity` informs ranking/context evidence where supported, and `reviewState === "unverified"` / `provenance.visualIdentity` prose are ignored.
- [x] **Legacy Usability & Hard Gates:** Unlabelled/legacy assets remain selectable for NPC requests with `coverage: "partial"` (`identityCoverage: "unlabelled" | "partial"`), never claiming `"complete"`/`"exact"` identity coverage. Incompatible `fantasyAncestry`, `specificRole`, `age`, `gender`, `genre`, `type`, `excludes`, and `hasUnmappedPersonCue` abstention behave identically to v11.
- [x] **Private & Saved Precedence:** `entity.image` (`vault`), snapshot/catalogue/dismissed `ArtworkAssociation` overrides, and saved `association.automatic.assetId` remain strictly untouched and never re-selected or displaced by identity facets.
- [x] **Version Bump & Safe Replay:** `ARTWORK_MATCHER_VERSION` is `12`; `RELEASED_DEMAND_VERSIONS` includes `origin/main`'s `v11` pair so `bun scripts/artwork-demand-versions.ts --check --ref origin/main` passes; legacy v4/v3/legacy replay rows (`matcherVersion <= 11` or `null`) produce identical results, and `evaluateIdentityDemandCoverage` consumes `#5960` `AdminIdentityDemandExport`.
- [x] **End-to-End Synthetic Fixtures & Bounded Coverage Report:** All six required synthetic scenario families pass across extraction → aggregate → proposal → enrichment/fallback → reviewed metadata → matcher/replay, and `scripts/artwork-identity-eval.ts` outputs the deterministic coverage report offline with zero live telemetry and zero image generation.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/adventure-artwork-engine/src/identity-matching.ts` _(new, < 250 lines)_: `NpcIdentityQuery`, `ApprovedAssetIdentity`, `readApprovedAssetIdentity(asset)`, `visualFeatureCompatibility`, `conflictsWithNpcVisualIdentity`, `collectIdentityEvidence`, `scoreIdentityEvidence`, and `npcIdentityQueryFromDemand`. Mirrors `monster-matching.ts` to keep `matching.ts` below the 500-line Constitution XIV threshold.
  - `packages/adventure-artwork-engine/src/matching.ts`: Add optional `npcIdentity?: NpcIdentityQuery` on `ArtworkCues`; add `matchedVisualIdentity`, `missingVisualIdentity`, `matchedCulturalContext`, `missingCulturalContext`, and `identityCoverage` (`"not-requested" | "unlabelled" | "partial" | "complete"`) to `ArtworkMatchEvidence`; delegate NPC visual-identity conflict, evidence collection, and `coverageOf` check to `identity-matching.ts`.
  - `packages/adventure-artwork-engine/src/matching-score.ts`: Add optional `identityBonus` parameter to `scoreEvidence(asset, evidence, identityBonus = 0)`.
  - `packages/adventure-artwork-engine/src/library.ts`: Forward optional `npcIdentity` on `LibrarySubject` into `matchArtwork` for `"npc"` subjects.
  - `packages/adventure-artwork-engine/src/demand-telemetry.ts` & `src/demand-versions.ts`: Bump `ARTWORK_MATCHER_VERSION = 12`; run `bun scripts/artwork-demand-versions.ts --write --ref origin/main` to record `origin/main`'s `{ matcherVersion: 11, catalogueVersion: FROZEN_SEED_FINGERPRINT }` in `RELEASED_DEMAND_VERSIONS`.
  - `packages/adventure-artwork-engine/src/demand-replay.ts` & `src/identity-demand-replay.ts` _(new, < 200 lines)_: Keep `replayArtworkDemand` backwards-compatible for rows without `npcIdentity`; allow optional schema-validated `npcIdentity` on replay rows (`#5959` bounded lexicon only) with `current.identityCoverage` output; add `evaluateIdentityDemandCoverage(identityExport, assets, catalogue)` to evaluate `#5960` `AdminIdentityDemandExport` aggregates against reviewed asset metadata.
  - `packages/adventure-artwork-engine/src/curation-evidence.ts`: Guard `suitableDisposition` / `alternateSuitable` so a `matcherVersion >= 12` NPC `catalogue-gap` row is not misclassified as `resolver-review` when the un-filtered v4 candidate carries `review.identityReview.visibleFeatures`.
  - `packages/adventure-artwork-engine/src/generator-demand.ts`: Forward `subject.npcIdentity` into `ArtworkCues.npcIdentity` and `selectIllustration` for eligible `"npc"` subjects without altering v4 signature hashing.
  - `packages/adventure-artwork-engine/src/curation.ts`: Re-export `evaluateIdentityDemandCoverage` via `./curation` only (keeping root `/` bundle impact unchanged).
  - `scripts/artwork-identity-eval.ts` _(new, < 250 lines)_ + `scripts/artwork-identity-fixtures.ts` _(new)_ + `scripts/artwork-identity-eval.test.ts`: Offline bounded evaluation runner & report generator.
  - `packages/adventure-artwork-engine/tests/matching.test.ts`, `identity-matching-e2e.test.ts` _(new)_, `feature-cues.test.ts`, `vocabulary.test.ts`, `npc-identity-extraction.test.ts`, and `apps/web/src/lib/components/seo/generator-identity-demand-contract.test.ts`: Unit, version-pin, cross-layer D1, and end-to-end synthetic tests.

### Data Contracts & Matching Rules

1. **Catalogue Reader Contract (`readApprovedAssetIdentity`)**:
   - Reads `provenance.intendedIdentity` (only `requirement === "requested"` and `status === "explicit"` `nationality` and `culturalHeritage` values, max 3 each) and `review.identityReview` **only when** `asset.type === "npc"`, `!asset.withdrawn`, `asset.review.status === "approved"`, and `identityReview.reviewState === "approved" || identityReview.reviewState === "adjusted"`.
   - Ignores `reviewState === "unverified"`, missing `identityReview`, and **never** reads `provenance.visualIdentity` prose for matching.
   - `demographicCues` remains the canonical hard gate for `age` and `gender`; `visibleFeatures` contributes `complexion`, `hairColour`, and `hairTexture`.

2. **Query Contract (`NpcIdentityQuery` on `ArtworkCues`)**:
   - Carries separated explicit dimensions with their `#5959` `IdentityFacetResolution`:
     - Cultural context: `nationality` (`string[]`), `nationalityStatus`, `culturalHeritage` (`string[]`), `culturalHeritageStatus`.
     - Visible appearance: `complexion` (`string | null`), `complexionStatus`, `hairColour` (`string[]`), `hairColourStatus`, `hairTexture` (`string | null`), `hairTextureStatus`.
   - Only facets with status `"explicit"` are active; `"unspecified"`, `"ambiguous"`, and `"contradictory"` act as unrequested (never guessed or inferred).
   - Ignored for non-`"npc"` subject types.

3. **Ranking, Compatibility & Coverage Precedence**:
   - **Hard Rejection (returns `null` / skips candidate)**: `type`, `genre` compatibility, `excludes`, empty `primaryCues` overlap, `fantasyAncestry` conflict or `untaggedAncestryConflict`, `specificRole` conflict, `gender`/`age` conflict, `hasUnmappedPersonCue` ancestry-only abstention, and **explicit reviewed `visibleFeatures` incompatibility** (when both query facet is `"explicit"` and asset has `approved`/`adjusted` `visibleFeatures` on that sub-field outside the compatible band — e.g. `"dark-brown"`/`"deep"` vs `"pale"`/`"fair"`, disjoint non-adjacent `hairColour`, or contrasting `hairTexture` like `"straight"` vs `"coily"`).
   - **Never Hard-Rejects**: `nationality`, `culturalHeritage`, missing/unlabelled `intendedIdentity`, missing/unlabelled `identityReview`, or `reviewState === "unverified"`.
   - **Scoring Bonuses (`scoreIdentityEvidence`)**:
     - Visible appearance (only when compatible): `complexion` (`+10` exact, `+4` adjacent compatible band), `hairColour` (`+6` exact overlap, `+2` adjacent), `hairTexture` (`+4` exact, `+2` adjacent).
     - Cultural context (only when `intendedIdentity` explicitly records matching values): `nationality` overlap (`+5` per matched value), `culturalHeritage` overlap (`+5` per matched value). If an asset explicitly records a _different_ `intendedIdentity` nationality/heritage with zero overlap when the query specifies one, apply `-2` so a generic unlabelled asset is preferred over a mismatched cultural context without ever rejecting it.
     - `betterMatch` ensures core primary (`role`, `ancestry`) and `demographic` (`age`, `gender`) satisfaction always take precedence over identity bonuses.
   - **Coverage & Quality**:
     - `coverageOf` yields `"partial"` whenever `missingVisualIdentity.length > 0 || missingCulturalContext.length > 0` or `identityCoverage` is `"unlabelled"` or `"partial"`; `"complete"` only when all requested primary, demographic, context, setting/mood/time, AND explicit identity facets are matched exact with reviewed metadata (`identityCoverage: "complete"`).
     - `qualityOfEvidence` (`artwork-outcomes.ts`) returns `"partial"` for `"partial"` coverage, so unlabelled/legacy assets remain usable (`outcome: "partial"`, `gap: "none"`) without claiming `"exact"` identity coverage.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 0: Write Mini-Spec (`specs/5964-identity-aware-matching/mini-spec.md`)**
- [x] **Task 1: Synthetic E2E & Matching Tests (TDD)** — Add failing tests in `packages/adventure-artwork-engine/tests/matching.test.ts` and `tests/identity-matching-e2e.test.ts`.
- [x] **Task 2: Identity Matching Engine (`identity-matching.ts`, `matching.ts`, `matching-score.ts`, `library.ts`)** — Implement `readApprovedAssetIdentity`, strict cultural-vs-visual separation, compatible-feature ranking, reviewed visual-conflict exclusion, and `ArtworkMatchEvidence` coverage fields while keeping every file `< 500` lines.
- [x] **Task 3: Version Bump (`11` → `12`) & Replay (`demand-telemetry.ts`, `demand-versions.ts`, `demand-replay.ts`, `identity-demand-replay.ts`, `curation-evidence.ts`)** — Bump `ARTWORK_MATCHER_VERSION = 12`, pin in `vocabulary.test.ts`, `feature-cues.test.ts`, & `npc-identity-extraction.test.ts`, run `bun scripts/artwork-demand-versions.ts --write --ref origin/main`, extend `replayArtworkDemand` + `evaluateIdentityDemandCoverage`, and guard `curationEvidence`.
- [x] **Task 4: Public Generator Wiring & Cross-Layer Contract Test** — Pass `npcIdentity` through `generator-demand.ts` (keeping v4 signature invariance) and verify end-to-end SQLite D1 contract in `apps/web/src/lib/components/seo/generator-identity-demand-contract.test.ts`.
- [x] **Task 5: Bounded Evaluation Script & Gap Documentation** — Implement `scripts/artwork-identity-eval.ts` + `scripts/artwork-identity-eval.test.ts` emitting `IdentityCoverageReport` and document the bounded protocol & remaining gaps in `docs/adventure-artwork-evaluation.md`.
- [x] **Task 6: Local Review & Verification Gate** — Run all checks, push, open PR, wait for CI, and squash-merge.
