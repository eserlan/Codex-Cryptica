# NPC Gap Reporting & Cue Quality Tuning Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Post-0017 D1 inspection shows two avoidable sources of noise in public NPC artwork gap reporting: (1) NPC portraits that already match genre, primary cues, demographics, and requested identity are still reported as `"partial"` whenever scene-level `setting`, `mood`, or `time` cues do not match the portrait, and (2) unpinned LLM `visualCues` outputs stack synonym role titles, include transient gestures or posture phrases in `features`, or emit hyphenated `*-lit` / schedule phrases in `time` that miss static lexicon normalisation. Tightening gap outcome classification for NPCs, refining the NPC cue prompt, and normalising canonical lighting/daypart/weather cues will eliminate false `"partial"` gaps and align D1 telemetry with Studio portrait curation.

### Scope & Boundaries

- **In Scope**:
  - Update `classifyGapOutcome` in `apps/web/src/lib/components/seo/generator-artwork-report.ts` so `subject.type === "npc"` classifies as `"exact"` when genre matches, `missingPrimary.length === 0`, `missingDemographic.length === 0`, and `identityCoverage` is `"complete"`, `"not-requested"`, or `undefined` (ignoring `missingSetting`, `missingMood`, `missingTime`, and `evidence.coverage` for NPCs).
  - Tighten `buildNpcVisualCuesInstruction` in `packages/generator-engine/src/public-npc-constants.ts` for `primary`, `features`, and `time` cues while preserving existing prompt contract substrings.
  - Add `"lanternlit"` (`LIGHTING_CUES`), `"overcast"` (`WEATHER_CUES`), `"noon"` (`DAYPART_CUES`), and hyphenated `*-lit` / `*light` normalisations (`ARTWORK_ALIASES`) in `packages/adventure-artwork-engine/src/static-lexicon.ts`, add static slug fallback in `cues.ts`, and mirror `"lanternlit"` / `"noon"` in `portrait-diversity-roles.ts`.
  - Update and expand unit/contract tests across `generator-artwork-report.test.ts`, `public-npc.test.ts`, and `static-lexicon.test.ts`.
- **Out of Scope**:
  - Changing `coverageOf` in `packages/adventure-artwork-engine/src/matching.ts` or altering `resolveSubjectArtwork`, `artwork-outcomes.ts`, or `location`/`monster` gap classification.
  - Adding gender or apparent-age form controls, `SmartGeneratorSchema` axes, or RNG demographic seeding to `public-npc.ts` (confirmed D1 demographic skew reflects unpinned LLM priors rather than a generator bug; parked for a separate product decision).
  - Backfilling or mutating existing D1 `artwork_gaps` rows or `seedArtwork` catalogue entries.

### Acceptance Criteria

- [ ] An NPC subject matching an asset's genre, all requested `primaryCues`, all requested `demographicCues`, and requested `npcIdentity` (`"complete"` or `"not-requested"`) classifies as `"exact"` in `classifyGapOutcome` (and skips `POST /api/artwork-gaps`), even when `settingCues`, `moodCues`, or `timeCues` differ or `additionalPrimary` contains `"human"`.
- [ ] An NPC subject missing any requested `primaryCues`, `demographicCues`, or `npcIdentity` coverage still reports `"partial"`, and `location`/`monster` subjects continue to honour `evidence.coverage !== "complete"`.
- [ ] `buildNpcVisualCuesInstruction` (both dossier and table-card prompts) constrains `primary` to non-human ancestry (when `!isHumanOnly`) plus a single core role without synonym stacking, `features` to static visible traits/attire/props without gestures or posture phrases, and `time` to canonical single-token time/weather/lighting cues without schedule phrases.
- [ ] `normalizeArtworkCue`, `normalizeKnownArtworkCue`, and `lookupArtworkAlias` normalise `lantern-lit`, `candle-lit`, `torch-lit`, `fire-lit`, `moon-lit`, `sun-lit`, `star-lit` (plus space-separated variants and `lanternlight`/`firelight`) to unhyphenated canonical lighting cues, while keeping `neon-lit` hyphenated; `isTimeCue` returns `true` and `isNpcPersonCue` returns `false` for `lanternlit`, `overcast`, and `noon`.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `apps/web/src/lib/components/seo/generator-artwork-report.ts`: Scope `evidence.coverage !== "complete"` check in `classifyGapOutcome` so it applies only when `subject.type !== "npc"`. Continue forwarding `featureCues`, `settingCues`, `moodCues`, and `timeCues` to `matchArtworkWithEvidence` for tie-breaking and to `ArtworkGapReport` payloads when an actual gap occurs.
  - `apps/web/src/lib/components/seo/generator-artwork-report.test.ts`: Update the setting-mismatch `nomadAsset` assertion (`setting: ["alley"]` vs `["culvert"]`) to expect `"exact"` (no POST), and add explicit NPC `"partial"` assertions (e.g. missing `demographicCues`, missing `primaryCues`, or incomplete `npcIdentity`) plus `"exact"` check when `"human"` is omitted from `primary` on a `"human"`-tagged asset.
  - `packages/generator-engine/src/public-npc-constants.ts`: Tighten `buildNpcVisualCuesInstruction(isHumanOnly)` guidance text for `primary`, `features`, and `time`.
  - `packages/generator-engine/src/public-npc.test.ts`: Assert new prompt constraints in both `dossier` and `table-card` modes while retaining existing contract checks.
  - `packages/adventure-artwork-engine/src/static-lexicon.ts`: Add `"lanternlit"` to `LIGHTING_CUES`, `"overcast"` to `WEATHER_CUES`, `"noon"` to `DAYPART_CUES`, and `*-lit` / `lanternlight` / `firelight` mappings to `ARTWORK_ALIASES`.
  - `packages/adventure-artwork-engine/src/cues.ts`: Update `lookupArtworkAlias` to fall back to `ARTWORK_ALIASES.get(slug)` when `slug !== collapsed`, matching runtime alias lookup behaviour.
  - `packages/adventure-artwork-engine/src/portrait-diversity-roles.ts`: Add `"lanternlit"` to `LIGHTING_TOKENS` and `LIGHTING_LABELS`, and `"noon"` to `DAYPART_TOKENS`, keeping Studio portrait constraint extraction aligned with `static-lexicon.ts`.
  - `packages/adventure-artwork-engine/tests/static-lexicon.test.ts`: Add positive and negative tests for hyphenated/spaced `*-lit` normalisation, `neon-lit` preservation, and `isTimeCue`/`isNpcPersonCue` classification of `lanternlit`, `overcast`, and `noon`.
- **Data Contracts & State Flow**:
  - Transient public-generator cue projection (`PublicGeneratorSubject`) and `ArtworkGapReportSchema` payloads are unchanged.
  - No IndexedDB, OPFS, D1 migration, or persisted schema changes.
- **UI & Design Tokens**:
  - N/A (prompt, static lexicon, and telemetry reporter only; no Svelte component changes).

### Key Technical Decisions & Tradeoffs

- **Scope relaxation to `classifyGapOutcome` (NPC only) rather than `coverageOf` in `matching.ts`**: `evidence.coverage` in `matching.ts` feeds `qualityOfEvidence` and `classifyArtworkOutcome` (`artwork-outcomes.ts`), which Solo Adventure Mode (`artwork-cue-assessment.ts`, `resolveSubjectArtwork`) relies on to distinguish `"exact"` from `"partial"` (`reason: "optional-missing"`). Keeping `coverageOf` untouched avoids any side effects in `adventure-engine`, Adventure Mode cue assessment, `location`/`monster` gap reports, and `matching.test.ts`.
- **Check `missingPrimary`, `missingDemographic`, `genre`, and `incompleteIdentity` directly for NPCs**: Ignoring `evidence.coverage !== "complete"` for `subject.type === "npc"` also prevents false `"partial"` rows when a portrait has `"human"` in `additionalPrimary` (`hasExtraIdentity` in `matching.ts`) after the prompt instructs LLMs to omit `"human"` from `primary`. Tradeoff: a role-only query without ancestry matching a non-human portrait (or ancestry-only query matching a specific-role portrait) would also report `"exact"`, which is acceptable because public NPC forms/prompts include explicit ancestry when non-human and a single core role.
- **Keep `"neon-lit"` hyphenated while canonicalising `*-lit` lighting words**: Existing `LIGHTING_CUES`, `seedArtwork`, `portrait-diversity-roles.ts`, and contract tests already standardise on `"neon-lit"` alongside unhyphenated `candlelit`, `torchlit`, `firelit`, `moonlit`, `sunlit`, `starlit`, and `lanternlit`. Adding static aliases + slug lookup normalises LLM hyphenated/spaced outputs without breaking `"neon-lit"`.
- **Park demographic variation**: Confirmed no demographic RNG seeding exists in `public-npc.ts` or NPC UI forms; adding forced demographic randomness could alter user expectations for unpinned characters, so it is kept out of scope here.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - An NPC generated in a `"cyberpunk"` `"culvert"` at `"night"` with `"tense"` mood matches an approved `"cyberpunk"` `"nomad"` portrait matching `demographicCues` (`["male", "adult"]`) and `npcIdentity` (`"not-requested"` or `"complete"`), even if the portrait's `settingCues`/`moodCues`/`timeCues` differ -> classified `"exact"`, no network POST fired.
  - Hyphenated/spaced lighting inputs (`"lantern-lit"`, `"Lantern lit"`, `"candle-lit"`) normalise to `"lanternlit"` / `"candlelit"` and classify as time cues (`isTimeCue === true`, `isNpcPersonCue === false`).
- **Negative / Error Path**:
  - NPC matches portrait on genre + role, but misses `demographicCues` (e.g. asks for `["female", "aged"]`, matches `["male", "adult"]` if unconflicted or `["adult"]`), misses a requested `primaryCue`, or has `identityCoverage === "unlabelled" | "partial"` -> still classified `"partial"` and reported with full categorised cues.
  - Non-NPC subjects (`"location"`, `"monster"`) missing `setting`, `mood`, `time`, or `preferred` cues still classify as `"partial"` via `evidence.coverage !== "complete"`.
  - Meta labels and non-canonical phrases (e.g. `"table-card"`, `"old road"`, `"shift-change"`) remain rejected by `normalizeArtworkCue` / `normalizeKnownArtworkCue` (`undefined`).
- **Cancellation / Edge Case**:
  - `AbortSignal` already aborted, reporting disabled, offline, GPC enabled, or `catalogue()` rejecting -> `GeneratorArtworkReporter.report` aborts early without posting; `matchArtworkWithEvidence` returning `null` yields `"missing"`.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — Add failing tests first:
  - In `apps/web/src/lib/components/seo/generator-artwork-report.test.ts`: assert NPC setting/mood/time mismatch (`alley` vs `culvert`) and omitted-`"human"` match against `"human"`-tagged asset classify as `"exact"` (no POST), while missing `demographicCues`/`primaryCues`/`npcIdentity` still report `"partial"` and `monster`/`location` still honour `evidence.coverage`.
  - In `packages/adventure-artwork-engine/tests/static-lexicon.test.ts`: assert `"lantern-lit"`, `"lantern lit"`, `"candle-lit"`, `"torch-lit"`, `"fire-lit"`, `"moon-lit"`, `"sun-lit"`, `"star-lit"` normalise to canonical unhyphenated cues, `"neon lit"`/`"neon-lit"` stays `"neon-lit"`, `"overcast"` and `"noon"` and `"lanternlit"` pass `isTimeCue` and fail `isNpcPersonCue`, and invalid `"old road"` still returns `undefined`.
  - In `packages/generator-engine/src/public-npc.test.ts`: assert tightened `buildNpcVisualCuesInstruction` guardrails across both `dossier` and `table-card` modes.
- [ ] **Task 2: Static Lexicon & Cue Normalisation** — Update `packages/adventure-artwork-engine/src/static-lexicon.ts`, `cues.ts`, and `portrait-diversity-roles.ts` with `lanternlit`, `overcast`, `noon`, `*-lit` / `*light` aliases, and `ARTWORK_ALIASES.get(slug)` fallback.
- [ ] **Task 3: NPC Gap Classification** — Update `classifyGapOutcome` in `apps/web/src/lib/components/seo/generator-artwork-report.ts` to skip `evidence.coverage !== "complete"` when `subject.type === "npc"`.
- [ ] **Task 4: NPC Prompt Instructions** — Tighten `buildNpcVisualCuesInstruction` in `packages/generator-engine/src/public-npc-constants.ts` (preserving existing test substrings).
- [ ] **Task 5: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 6: Verification Gate** — Execute impacted-only repository quality checks.

---

## 4. Verification Gate

```bash
bun run test:changed -- --base origin/staging
bun run lint:changed -- --base origin/staging
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
