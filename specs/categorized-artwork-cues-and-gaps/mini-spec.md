# Categorized Artwork Cues & Gap Deduplication Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Public NPC generation can emit partial single-word primary tokens alongside curated hyphenated role/ancestry compounds (for example `agent, clone, corporate-agent, corporate-clone`), while dropping un-aliased two-word categorized cues containing spaces and discarding all categorized `featureCues`, `settingCues`, `moodCues`, and `timeCues` when posting artwork gaps. Consequently, D1 `artwork_gaps`, Admin triage rows, and Studio pre-filling via `gapToStudioSeed` lose every feature, setting, mood, and time cue and pre-fill polluted primary cues that cause endless partial-match re-reports and inflated asset IDs.

### Scope & Boundaries

- **In Scope**:
  - Public NPC prompt guidance (`buildNpcVisualCuesInstruction`), categorized cue parsing (`visual-cues-field.ts`), and generator cue sanitisation/deduplication (`public-generator-cues.ts`, `generator-artwork-subjects.ts`).
  - End-to-end categorized gap reporting and deduplication across `generator-artwork-report.ts`, `gaps-contract.ts` (`ArtworkGapReportSchema`, `canonicalizeGapReport`, `computeGapKey`), D1 migration `0017_artwork_gap_cue_categories.sql`, Worker `POST /api/artwork-gaps` & `GET /api/admin/artwork/gaps`, Admin types/UI (`ArtworkGapRow.svelte`), and Studio seeding (`gapToStudioSeed`).
  - Partitioning non-NPC flat `location` / `scene` / `atmosphere` gaps consistently across reporting (when safe) and `gapToStudioSeed` (including legacy D1 rows).
- **Out of Scope**:
  - Sending any artwork gap telemetry from AI Adventure GM or private Vaults (zero-telemetry invariant stays intact), or changing AI Adventure GM flat cue schemas (`packages/adventure-engine`) or `projectPersonVisualCues` Vault label matching rules.
  - Backfilling historical D1 rows emitted before migration `0017`, or changing D1 `artwork_catalogue_assets` / `OpenCatalogueAssetSchema` field limits.

### Acceptance Criteria

- [ ] **No redundant partial compound tokens**: Given curated NPC selections `"Corporate Agent"` + `"Corporate Clone"` and model `primary` output containing `["corporate-agent", "agent", "corporate-clone", "clone"]` (or space-separated equivalents), `sanitizePublicGeneratorCues` / `captureGenerator` produces `["corporate-agent", "corporate-clone"]` without `"agent"`, `"clone"`, or `"corporate"`. Similarly, `"Half-Elf"` + `"elf"` resolves cleanly to `["half-elf"]` without triggering ancestry conflicts.
- [ ] **Space-separated 2-word categorized cues survive scrubbing**: Model-emitted 2-word lowercase cues such as `"wire glasses"`, `"alley wall"`, and `"neon lit"` normalise to kebab-case (`"wire-glasses"`, `"alley-wall"`, `"neon-lit"`) in `visualCueGroups` and `collectCategorizedFields` while still blocking title/name/prose/user-text leaks.
- [ ] **Categorized cues flow end-to-end to D1 and Studio**: Reporting an NPC partial/missing gap with `featureCues`, `settingCues`, `moodCues`, and `timeCues` persists all four arrays in D1 `artwork_gaps`, returns them via `GET /api/admin/artwork/gaps`, displays them in `ArtworkGapRow.svelte`, and pre-populates `Features`, `Setting cues`, `Mood cues`, and `Time cues` in `gapToStudioSeed` -> `ArtworkStudioView` within `OpenCatalogueAssetSchema` (`featureCues <= 4` NPC-only, `allCues <= 24`, no duplicate cue across fields) and `NpcIdentityProposalSchema` (`optionalCues <= 16`) bounds.
- [ ] **Location & legacy flat gap seeding works in Studio**: Uncategorized `location` (e.g. `tavern`, `interior`, `ominous`, `night`), `scene`, `atmosphere`, and `monster` gap rows automatically populate `settingCues`, `moodCues`, and `timeCues` in `gapToStudioSeed` without ever emptying `primaryCues` (`["urban", "night"]` safely retains non-empty `primaryCues`).
- [ ] **Backwards compatibility & distinct gap keys**: Legacy payloads/rows with empty categorized arrays yield the exact same SHA-256 `gapKey` in `computeGapKey` as before; two gaps sharing `requestedCues` + `demographicCues` but differing in `featureCues`/`settingCues`/`moodCues`/`timeCues` produce distinct `gapKey`s.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/generator-engine/src/public-npc-constants.ts`: Update `buildNpcVisualCuesInstruction` (`primary` and shared rule) to specify lowercase kebab-case and instruct the model not to split multi-word roles/ancestries into separate single words, while preserving existing tested substrings (`ancestry (if non-human)`, `attire/props`, `time, lighting, or weather`, no `3-8`).
  - `packages/generator-engine/src/visual-cues-field.ts`: Normalise safe 2-word `[a-z]+(?:-[a-z]+)* [a-z]+(?:-[a-z]+)*` strings to kebab-case in `parseVisualCueArray` / `parseCategorizedVisualCues` (matching `parseCreatureVisualCues` pattern while rejecting apostrophes/digits/>2 words) and prune model-emitted component tokens covered by a compound cue in `primary`.
  - `packages/adventure-artwork-engine/src/public-generator-cues.ts`: Extend `PublicGeneratorCueInput` with optional `allowSpaceToKebab?: boolean`; in `sanitizePublicGeneratorCues`, allow space-to-kebab when requested (for categorized generator groups after `isBlockedVisualCue` scrubbing), and when `type !== "monster"` suppress non-curated model cues whose hyphen-tokens are a contiguous segment sub-span of another compound cue in the same output (keeping any cue present in `curatedFields` intact).
  - `packages/adventure-artwork-engine/src/gaps-contract.ts`: Extend `ArtworkGapReportSchema` with optional `.default([])` arrays `featureCues` (max 4, superRefine-rejected when `type !== "npc"`), `settingCues` (max 4), `moodCues` (max 4), and `timeCues` (max 4) — ensuring combined optional cues never exceed `NpcIdentityProposalSchema.optionalCues.max(16)` (`4+4+4+4 = 16`); update `canonicalizeGapReport` and `computeGapKey` (disjointing `demographicCues` and appending the categorized canonical suffix **only** when at least one categorized field is non-empty so empty-category hashes—including legacy payloads where `requestedCues` overlaps `demographicCues`—are byte-identical); and require at least one `primaryCue` on `OpenCatalogueAssetSchema`.
  - `apps/web/src/lib/components/seo/generator-artwork-subjects.ts`: Pass `allowSpaceToKebab: true` for categorized NPC groups in `collectCategorizedFields` and `primary` NPC cues in `projectSingleSubject`; deduplicate constituent sub-tokens in `display.subject.cues` / `subject.cues`.
  - `apps/web/src/lib/components/seo/generator-artwork-report.ts`: In `buildGapReport` (and `optionalCategoryCues`), normalise categorized cues with runtime `aliases`, deduplicate against `requestedCues`/`demographicCues`, cap to schema limits (`4` each) before `safeParse` so an over-4 `featureCues` list truncates cleanly instead of dropping the gap report, forward `featureCues`/`settingCues`/`moodCues`/`timeCues` on `npc` reports, and for `location` subjects partition via `partitionVisualCues("location", ...)` when `primaryCues.length > 0`.
  - `apps/workers/oracle-proxy/migrations/0017_artwork_gap_cue_categories.sql` **[NEW]**: `ALTER TABLE artwork_gaps ADD COLUMN` for `feature_cues`, `setting_cues`, `mood_cues`, `time_cues` (`TEXT NOT NULL DEFAULT '[]'`).
  - `apps/workers/oracle-proxy/src/artwork-gaps.ts`: Bump `MAX_BODY_BYTES` from `2048` to `4096`; persist `feature_cues`, `setting_cues`, `mood_cues`, `time_cues` on `INSERT INTO artwork_gaps`.
  - `apps/workers/oracle-proxy/src/admin-artwork-gaps.ts`: Select and return `featureCues`, `settingCues`, `moodCues`, `timeCues` in `formatGapRow` and `handleAdminArtworkGapsList`; include those 4 columns in `applySearchFilter` (`?q=`).
  - `apps/web/src/lib/services/admin/artwork-gaps.ts`: Add optional `featureCues?: readonly string[]`, `settingCues?: readonly string[]`, `moodCues?: readonly string[]`, `timeCues?: readonly string[]` to `ArtworkGapRow`.
  - `apps/web/src/lib/components/admin/ArtworkGapRow.svelte`: Render category-labelled cue pills for non-empty `featureCues`, `settingCues`, `moodCues`, and `timeCues`.
  - `apps/web/src/lib/services/admin/artwork-studio-seed.ts` & `ArtworkStudioView.svelte`: Update `gapToStudioSeed` to seed persisted categorized cues AND run `partitionVisualCues(gap.type, ...)` as a fallback for uncategorized/legacy rows across `"monster"`, `"location"`, `"scene"`, `"atmosphere"`, and `"npc"` (preserving non-empty `primaryCues` for non-NPCs and whenever non-feature cues exist on NPCs while routing `FEATURE_CUES` to `featureCues` on NPCs per `OpenCatalogueAssetSchema`, enforcing NPC-only `featureCues <= 4`, and deduplicating across fields without silently dropping persisted setting/mood/time cues); surface any >24 total cue or >4 NPC feature cue overflow clearly in `ArtworkStudioView` and require at least one non-feature `primaryCue` and `<= 24` total cues (`canPublish` + `OpenCatalogueAssetSchema`) before publishing.
  - **AI Adventure GM check (read-only invariant verified)**: `packages/adventure-engine` and `apps/web/src/lib/services/adventure/artwork/` never report to `/api/artwork-gaps` and already run client-side `partitionVisualCues` / `projectPersonVisualCues` against `GET /api/artwork-catalogue`; keeping `projectPersonVisualCues` unchanged preserves Vault/Adventure label tests and automatically benefits from richer D1 assets.
  - Affected tests & SQLite migration helpers: `public-npc.test.ts`, `visual-cues-field.test.ts`, `public-generator-cues.test.ts`, `gaps-contract.test.ts`, `generator-artwork-subjects.test.ts`, `generator-artwork-report.test.ts`, `generator-artwork-gap.contract.test.ts`, `artwork-studio-seed.test.ts`, `artwork-gaps.test.ts`, `admin-artwork-gaps.test.ts`, `artwork-prompt.contract.test.ts`, `artwork-identity.contract.test.ts`, `artwork-identity-context.contract.test.ts`, `artwork-studio.contract.test.ts`, `ArtworkCuration.test.ts`.

- **Data Contracts & State Flow**:
  - Client -> Worker `POST /api/artwork-gaps` (`ArtworkGapReport`): `{ genre, type, requestedCues, demographicCues, featureCues, settingCues, moodCues, timeCues, matchedAssetId, outcome, identityHints }`.
  - Worker D1 (`artwork_gaps` via `0017_artwork_gap_cue_categories.sql`) -> Admin `GET /api/admin/artwork/gaps` (`ArtworkGapRow`) -> Studio `gapToStudioSeed` (`StudioSeed`) -> `cueInputsFromSeed` -> `ArtworkStudioFields.svelte` -> `studioSeedToProposal` -> `buildStudioCatalogueAsset`.
  - Local-only AI Adventure GM (`describeVisiblePlace`, `describeVisiblePerson`, `projectEnvironmentVisualCues`) continues matching offline against `GET /api/artwork-catalogue` with zero writes to `/api/artwork-gaps`.

- **UI & Design Tokens**:
  - `ArtworkGapRow.svelte` renders categorized pills inside its existing `flex flex-wrap items-center gap-1` container using Tailwind 4 semantic tokens (`rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-theme-text`, e.g. `feature: scarred`, `setting: alley`) and existing Iconify classes (`icon-[lucide--*]`) with Svelte 5 Runes. `ArtworkStudioFields.svelte` requires no layout changes (already binds `feature`, `setting`, `mood`, `time`).

### Key Technical Decisions & Tradeoffs

- **Additive D1 Migration (`0017_artwork_gap_cue_categories.sql`) vs Zero-Migration (Chosen: Additive Migration)**:
  - _Alternative (Zero-migration)_: Overloading `requested_cues` (prefixed strings or JSON objects) or stuffing scene/feature cues into `identity_hints`. Rejected because overloading `requested_cues` breaks `ARTWORK_CUE_PATTERN`, SQL `LIKE` queries, and primary-cue semantics, while `identity_hints` is forbidden for non-NPC gaps and reserved for PII-scrubbed demographic/cultural facets (`IDENTITY_HINTS_MAX_BYTES = 512`).
  - _Chosen (`ALTER TABLE artwork_gaps ADD COLUMN ... DEFAULT '[]'`) + Backwards-Compatible `computeGapKey`_: Zero-downtime additive DDL matching prior migrations (`0003`–`0012`); existing rows default to `'[]'` with zero backfill; keeping `computeGapKey` identical when all 4 categorized arrays are empty avoids duplicate gap rows for legacy/flat gaps while giving categorized partial/missing gaps distinct deduplicated keys. **Deployment order**: apply `0017` -> deploy `oracle-proxy` -> deploy/promote `apps/web` (so older strict workers never reject new JSON fields).
- **Redundant Partial-Token Suppression in `sanitizePublicGeneratorCues` (`type !== "monster"`)**:
  - _Tradeoff_: Suppresses non-curated cues whose hyphenated words form a contiguous sub-span of another compound cue in the same subject (`agent`/`clone` vs `corporate-agent`/`corporate-clone`, `elf` vs `half-elf`), while never dropping cues explicitly present in `curatedFields` and skipping `type === "monster"` so `#6002` relational anatomy tags remain untouched.
- **Report Limits (`4` each for `featureCues`/`settingCues`/`moodCues`/`timeCues`) & `MAX_BODY_BYTES = 4096`**:
  - _Tradeoff_: `4 + 4 + 4 + 4 = 16` matches `NpcIdentityProposalSchema.optionalCues.max(16)`, stays compatible with `OpenCatalogueAssetSchema` (`featureCues.max(4)`, `allCues <= 24`), and worst-case JSON (~3.1 KB including `requestedCues(16)` + `identityHints(512B)`) fits comfortably inside `4096` bytes.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: `# Last Footnote` emits `Corporate Agent` + `Corporate Clone` with `features`/`setting`/`mood`/`time`; `captureGenerator` deduplicates to `["corporate-agent", "corporate-clone"]`; `buildGapReport` sends all 4 categorized arrays; D1 stores them cleanly under a stable 64-char `gapKey`; `ArtworkGapRow` displays them; `gapToStudioSeed` pre-fills Studio fields cleanly; publishing passes `validateOpenCatalogueAsset` and subsequent matches resolve `"exact"`.
- **Negative / Error Path**:
  - Sending `featureCues` on a non-`npc` gap report fails `ArtworkGapReportSchema` with `400 Invalid artwork gap report` (Worker).
  - Pre-`0017` payload omitting categorized fields defaults all 4 arrays to `[]` and hashes identically to legacy keys.
  - Model outputting `> 4` features or a proper name inside 2-word features (`"Toma Zoric"`): name cues are still scrubbed via `isBlockedVisualCue` split tokens, and excess valid features are sliced to 4 before schema validation so valid gaps are never silently dropped.
  - Payloads exceeding `4096` bytes return `413 Payload too large`.
- **Cancellation / Edge Case**:
  - Aborted reporting (`AbortSignal`) still cancels without posting.
  - `location` gap containing only framing/time cues (`["urban", "night"]`) skips splitting `requestedCues` so `requestedCues` never becomes empty (`min(1)`), and `gapToStudioSeed` keeps `primaryCues` non-empty and cross-field disjoint (`OpenCatalogueAssetSchema` uniqueness).

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — Add failing unit & contract tests covering: compound-token dedup (`corporate-agent`/`agent`, `corporate-clone`/`clone`, `half-elf`/`elf`) and 2-word space-to-kebab categorized cues with name-leak blocking (`public-npc.test.ts`, `visual-cues-field.test.ts`, `public-generator-cues.test.ts`, `generator-artwork-subjects.test.ts`); categorized `ArtworkGapReportSchema` validation, negative non-NPC `featureCues` rejection, and `computeGapKey` backwards compatibility (`gaps-contract.test.ts`); `buildGapReport` forwarding categorized NPC & partitioned location cues and truncating >4 features (`generator-artwork-report.test.ts`); Worker `413` threshold (`>4096`) and `0017` persistence/filtering (`artwork-gaps.test.ts`, `admin-artwork-gaps.test.ts`); `gapToStudioSeed` & `ArtworkGapRow` rendering/cross-field uniqueness (`artwork-studio-seed.test.ts`, `ArtworkCuration.test.ts`, `generator-artwork-gap.contract.test.ts`).
- [ ] **Task 2: Prompt, Parser & Sanitizer (`generator-engine`, `adventure-artwork-engine`, `generator-artwork-subjects.ts`)** — Update `buildNpcVisualCuesInstruction`, `parseVisualCueArray`/`parseCategorizedVisualCues`, `sanitizePublicGeneratorCues`, and `collectCategorizedFields` / `projectSingleSubject`.
- [ ] **Task 3: Shared Contract & Client Reporter (`gaps-contract.ts`, `generator-artwork-report.ts`)** — Extend `ArtworkGapReportSchema`, `canonicalizeGapReport`, `computeGapKey`, and `buildGapReport` (including runtime alias normalisation and safe `location` partitioning).
- [ ] **Task 4: D1 Migration & Worker (`0017_artwork_gap_cue_categories.sql`, `artwork-gaps.ts`, `admin-artwork-gaps.ts`)** — Add D1 columns, update SQLite test migration lists (`0013` + `0017`), bump `MAX_BODY_BYTES` to `4096`, persist/select/filter/format the 4 columns.
- [ ] **Task 5: Admin Service, Studio Seeding & UI (`artwork-gaps.ts`, `artwork-studio-seed.ts`, `ArtworkGapRow.svelte`)** — Update `ArtworkGapRow`, render categorized cue pills with semantic Tailwind tokens in `ArtworkGapRow.svelte`, and update `gapToStudioSeed` across all gap types with cross-field dedup and non-empty `primaryCues` guarantee.
- [ ] **Task 6: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 7: Verification Gate** — Execute impacted-only workspace checks (plus D1 migration rollout order: D1 `0017` -> `oracle-proxy` -> `apps/web`).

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
