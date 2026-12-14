# Preserve Requested Identity Through LLM Enrichment and Reviewed Catalogue Metadata (#5963) Mini-Spec

- **GitHub Issue:** `#5963` (`[Identity demand 4/5] Preserve requested identity through LLM enrichment and reviewed catalogue metadata`)
- **Parent Epic:** `#5958`
- **Depends On:** `#5955` / PR `#5956` (landed NPC visual identity pipeline), `#5961` (`ArtProposal.identityContext?: ProposalIdentityContext`)
- **Target Path:** `specs/5963-identity-enrichment-metadata/mini-spec.md`

---

## 1. Specification (What & Why)

### Problem Statement

PR `#5956` (`#5955`) introduced LLM visual identity enrichment (`proposal → NpcIdentityCandidate → LLM messages → validated identity → deterministic prompt assembly`) on top of `#5944` compositional diversity, while `#5961` attaches bounded `ProposalIdentityContext` (`nationality`, `culturalHeritage`, `complexion`, `hairColour`, `hairTexture`, `variantMode`, `representativeVariantSuggested`) to `ArtProposal`. Today, `toNpcIdentityCandidate`, `buildNpcVisualIdentityMessages`, `validateNpcVisualIdentity`, `buildNpcSubjectText`, `assembleNpcPortraitPrompt`, `formatNpcPortraitPrompt`, and `ArtworkAsset` drop `ProposalIdentityContext` completely and lack a clean separation between requested identity context, LLM-generated visual prose, and human-reviewed visible metadata. As a result, a synthetic demand proposal such as **Apolonia** (explicitly Filipino, specific occupational role where supported, unspecified visual traits) loses its requested cultural/national context in both enriched and fallback prompts, and operators cannot review separated prompt/identity/visible-feature metadata before publishing to D1.

### Scope & Boundaries

- **In Scope**:
  - Extend the existing `#5955` pipeline (`packages/schema`, `@codex/adventure-artwork-engine`, `oracle-proxy`, and Admin Artwork Studio) to carry `ProposalIdentityContext` end-to-end across `ArtProposal` → `NpcIdentityCandidateInput` → `buildNpcVisualIdentityMessages` → `validateNpcVisualIdentity` → `buildNpcSubjectText` / `assembleNpcPortraitPrompt` / `formatNpcPortraitPrompt`.
  - Separate source-established/requested identity from creatively generated physical traits: preserve explicit `nationality`, `culturalHeritage`, fantasy `ancestry`, and explicit `visualAppearance` without stereotyping or inferring complexion, hair, face, costume, or personality from nationality or heritage; leave `unspecified` / `optional` / `ambiguous` / `contradictory` visual facets as coherent creative choices, and never override explicit appearance cues.
  - Ensure procedural fallback (`buildNpcSubjectText` / `formatNpcPortraitPrompt` and inline `/generate` fallback) preserves approved requested identity context and supported specific roles rather than reverting to a generic role.
  - Extend `ArtworkAsset` (`packages/adventure-artwork-engine/src/catalogue.ts` + `portrait-identity-schema.ts`) for `type === "npc"` only with three strictly separated layers:
    1. `provenance.intendedIdentity`: requested/intended identity context (`variantMode`, `signalOrigin`, `representativeVariantSuggested`, requested/explicit facets).
    2. `provenance.visualIdentity`: LLM-generated visual description or observable fallback metadata (`#5955`).
    3. `review.identityReview`: human-reviewed observable metadata (`reviewState` and `visibleFeatures` only — strictly no ethnicity, nationality, or cultural heritage fields).
  - Add pre-publish review controls in Admin Artwork Studio (`ArtworkPortraitIdentity.svelte` + new `ArtworkPortraitMetadataReview.svelte` inside `ArtworkStudioPublish.svelte`) so the operator inspects the requested context, generated prompt, LLM traits, and editable visible-feature review metadata before publishing to D1 `artwork_catalogue_assets`.
  - Preserve `#5944` composition planning, operator prompt overrides (`promptDirty`), retries/idempotent identity reuse, `MAX_CATALOGUE_BYTES` (`1 MiB`), 12 s `/identity` timeout, fallback behaviour, cost controls (`luna-fast` → `gemini-flash-lite`), metadata-only audit logging, and matcher/gallery invariance.
  - Deliver unit, component, invariance, and cross-layer contract tests (`Studio → Worker /identity + /generate + /vocabulary/assets → D1 artwork_catalogue_assets`).

- **Out of Scope**:
  - Replacing the `#5955` enrichment pipeline, modifying `matching.ts`, changing `ARTWORK_MATCHER_VERSION` (`11`), or promoting `intendedIdentity` / `visualIdentity` / `identityReview` into hard matcher filters or `/portraits` gallery constraints.
  - Non-NPC subject types (`monster`, `location`, `scene`, `atmosphere`).
  - Bulk-editing or regenerating existing `seedArtwork` (`138` frozen assets) or post-publish in-place editing of `provenance` / `review` in `admin-artwork-catalogue-assets.ts` (existing immutability guarantees remain intact).
  - D1 SQL schema migrations (`artwork_catalogue_assets.asset` already persists full `ArtworkAsset` JSON).
  - Accepting free-text names, places, or user/vault prose into identity candidates or LLM prompts.

### Acceptance Criteria

- [x] **Apolonia Synthetic End-to-End Preservation:** Evaluating an Apolonia synthetic `ArtProposal` (explicit `nationality: ["filipino"]`, `culturalHeritage` / `complexion` / `hairColour` / `hairTexture` `unspecified`, specific role such as `forensic-accountant` in `requiredPrimary` when active vocabulary supports it or mapped role otherwise, `genre: "contemporary"`) preserves `"Filipino"` and the specific role in both the LLM-enriched prompt (`assembleNpcPortraitPrompt`) and the procedural fallback prompt (`formatNpcPortraitPrompt` / `buildNpcSubjectText`), never leaks `"Apolonia"`, `"Dizon"`, or `"Manila"`, and accepts varied coherent complexions, hair textures, hair colours, faces, and attire as creative choices.
- [x] **Non-Stereotyping & Non-Override Validation:** `buildNpcVisualIdentityMessages()` separates requested identity context from unspecified creative dimensions and forbids stereotyping complexion, face, hair, attire, or personality from `nationality` or `culturalHeritage`. `validateNpcVisualIdentity()` rejects LLM outputs that override or contradict explicit requested `complexion`, `hairColour`, or `hairTexture`, non-human `ancestry` traits, `#5944` axes, or genre era, triggering the bounded 1-shot repair retry (`MAX_IDENTITY_ATTEMPTS = 2`).
- [x] **Ambiguous, Contradictory, Mixed & Non-Human Handling:** Mixed heritage/nationality (e.g. `nationality: ["british"]`, `culturalHeritage: ["filipino", "nigerian"]`) and non-human ancestry (e.g. `elf`, `tiefling` with `speciesTraits`) are preserved without collapsing or erasing either dimension; `ambiguous`, `contradictory`, `unspecified`, and `historical-unknown` facets are never emitted as positive prompt requirements and never trigger false validation failures.
- [x] **Three-Layer Catalogue Separation & Matcher Invariance:** `parseCatalogue` validates `provenance.intendedIdentity` (`<= 600` UTF-8 bytes), `provenance.visualIdentity` (accepting legacy `promptVersion: 1` as well as `2`), and `review.identityReview` (`<= 600` UTF-8 bytes, observable `visibleFeatures` + `reviewState` only, forbidding `nationality`/`ethnicity`/`culturalHeritage`) on `npc` assets only, rejects them on non-NPCs, keeps `seedArtwork` and legacy `#5955` assets valid, stays within `MAX_CATALOGUE_BYTES` (`1 MiB`) and `MAX_ASSET_BODY_BYTES` (`16 KiB`), and leaves `matchArtwork` / `matchArtworkWithEvidence` behaviour completely invariant.
- [x] **Retries, Fallback & Manual Overrides:** Studio `sessionStorage` caches by `(proposal.key, compositionKey, identityContextKey)` so `504`/`502` retries and **Generate again** reuse the same identity; **New identity** re-rolls while keeping `identityContext`; `/identity` timeout/error/exhaustion falls back cleanly within `12_000` ms without blocking `/generate`; `promptDirty = true` protects manual operator edits while defaulting `identityReview.reviewState` to `"adjusted"`.
- [x] **Pre-Publish Studio Review & Cross-Layer Contract:** Operator inspects requested context, generated prompt (`generatedMeta.prompt`), LLM visual description, and editable `identityReview` (`reviewState`, observable `visibleFeatures`, `notes`) in Admin Studio before publishing; a cross-layer contract test exercises `Studio helpers → CORS + handleAdminRoutes (/identity, /generate, /assets/{id}/{variant}, /vocabulary/assets/{id}) → node:sqlite D1 artwork_catalogue_assets` for enriched, fallback, retry, override, and legacy flows with zero prompt/identity prose in `moderation/audit/`.

---

## 2. Technical Plan (How & Where)

### Constitution XIV Decomposition Check (Pre-Existing Triggers)

Four touched files are at or near the 500-line review trigger (`packages/schema/src/npc-portrait-identity.ts` at 501 lines, `apps/workers/oracle-proxy/src/admin-artwork.ts` at 720 lines, `apps/web/src/lib/services/admin/artwork-curation.ts` at 509 lines, and `ArtworkStudio.svelte` at 495 lines). Per Constitution Principle XIV, do **not** widen these seams; decompose first and keep every touched module under 500 lines:

- Split `packages/schema/src/npc-portrait-identity.ts` into:
  - `packages/schema/src/npc-portrait-identity-validation.ts` _(new, ~250 lines)_: cue conflict tables (age, presentation, physique, facial hair, ancestry, genre, explicit complexion/hair checks) + `validateNpcVisualIdentity`.
  - `packages/schema/src/npc-portrait-prompt.ts` _(new, ~220 lines)_: `buildNpcVisualIdentityMessages`, `buildNpcSubjectText`, `assemblePortraitPromptText`, `assemblePortraitFromClauses`, `summarizeNpcVisualIdentity`.
  - `packages/schema/src/npc-portrait-identity.ts` _(< 140 lines)_: shared interfaces (`PortraitProposalLike`, `NpcIdentityCandidateData`, `IdentityValidationContext`, `getNpcVisualIdentityJsonSchema`) + pure re-exports so all existing imports keep working unchanged.
- Extract `resolveGenerateIdentity` out of `apps/workers/oracle-proxy/src/admin-artwork.ts` into `apps/workers/oracle-proxy/src/admin-artwork-identity.ts` (or `admin-artwork-generate-identity.ts`) so `admin-artwork.ts` shrinks below 620 lines.
- Extract pure prompt & catalogue entry helpers (`planNpcHousePrompt`, `housePrompt`, `catalogueEntry`, `checkCatalogueEntry`, `suggestedAlt`, `nextFreeId`) out of `apps/web/src/lib/services/admin/artwork-curation.ts` into `apps/web/src/lib/services/admin/artwork-studio-catalogue.ts` (re-exported from `artwork-curation.ts` for zero breaking imports).
- Keep `ArtworkStudio.svelte` below 500 lines by holding review-state defaults/mapping in `artwork-studio-identity.ts` / `artwork-studio-actions.ts` and rendering the new `ArtworkPortraitMetadataReview.svelte` inside `ArtworkStudioPublish.svelte` (currently 94 lines).

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/schema/src/proposal-identity-context.ts` _(new)_ & `packages/schema/src/admin-artwork.ts`:
    - Define strict Zod `ProposalIdentityContextSchema` matching `#5961` (`version: 1`, `variantMode`, `signalOrigin`, `representativeVariantSuggested`, `nonDeterministicContext: true`, `facets: { nationality, culturalHeritage, complexion, hairColour, hairTexture }`, optional `representativeAppearanceHints`). Restrict every facet value to kebab-case `cue` (`/^[a-z0-9]+(?:-[a-z0-9]+)*$/`, max 64 chars), `values` max 3, `hints` max 3; enforce via `.superRefine` that `requirement === "requested"` requires `status === "explicit"` and non-empty values.
    - Add optional `identityContext: ProposalIdentityContextSchema.optional()` on `NpcIdentityProposalSchema` (`MAX_IDENTITY_BODY_BYTES = 8 * 1024` easily covers the ~700-byte addition).
    - Add `NPC_VISUAL_IDENTITY_SUPPORTED_PROMPT_VERSIONS = [1, 2] as const`, bump `NPC_VISUAL_IDENTITY_PROMPT_VERSION = 2` for the updated prompt contract, and accept `1 | 2` in `AdminNpcVisualIdentityMetaSchema` so legacy v1 cached/stored records remain valid.
  - `packages/schema/src/npc-portrait-identity.ts`, `npc-portrait-identity-validation.ts` _(new)_, `npc-portrait-prompt.ts` _(new)_:
    - Extend `PortraitProposalLike` and `NpcIdentityCandidateData` with `readonly identityContext?: ProposalIdentityContext` and `IdentityValidationContext.explicit` with `{ ancestry, identityContext? }`.
    - Update `buildNpcVisualIdentityMessages(candidate, previousSummary?)`: render two explicit blocks in the user message (`Requested identity context (preserve without stereotyping)` for `requirement === "requested" && status === "explicit"` facets; `Creative-choice appearance dimensions (unspecified/unresolved)` for all `unspecified`/`optional`/`ambiguous`/`contradictory`/`historical-unknown` facets, plus optional non-mandatory `representativeAppearanceHints` when `variantMode === "representative-diversity"`). Update system instructions to forbid inferring skin tone, face shape, hair, attire, or personality from `nationality`/`culturalHeritage` and forbid overriding explicit appearance.
    - Update `validateNpcVisualIdentity(raw, proposal, context)`: add non-overriding validation for explicit requested `complexion`, `hairColour`, and `hairTexture` (rejecting direct contradictions like `"pale"`/`"fair"` vs `"deep-brown"`/`"dark"`, `"blonde"` vs `"black"`, `"straight"` vs `"coily"`/`"curly"`, or `"bald"` when explicit hair is requested), while imposing zero complexion/hair/attire restrictions when those facets are `unspecified`, `optional`, `ambiguous`, or `contradictory` even when `nationality`/`culturalHeritage` is explicit. Preserve non-human `ancestry` + `speciesTraits` handling.
    - Update `buildNpcSubjectText(proposal, options?)`: emit `[demographic, ancestry, explicit nationality/heritage, role, optional context]` cleanly, capitalising reviewed demonyms/heritage labels (e.g. `"Filipino"`, `"British"`, `"Filipino and Nigerian heritage"` when `nationality` vs `culturalHeritage` differ; deduplicating if identical), ignoring `ambiguous`/`contradictory`/`unspecified`/`historical-unknown`, and including explicit visual appearance phrases (`complexion`, `hairColour`, `hairTexture`) when `options.includeExplicitAppearance !== false` (the default, so procedural fallback always retains explicit visual cues).
    - Update `assemblePortraitFromClauses(proposal, subjectText, identity, clauses)`: ensure any requested `nationality`/`culturalHeritage` on `proposal.identityContext` missing from a caller-supplied `subjectText` is still preserved in the subject phrase without duplicating appearance traits already articulated in `identity`.
  - `packages/adventure-artwork-engine/src/portrait-identity-schema.ts`, `portrait-identity.ts`, `catalogue.ts`, `curation-proposals.ts`, `curation.ts`:
    - Add `IntendedPortraitIdentitySchema` (compact storage form of `ProposalIdentityContext` omitting trivial `unspecified` facets, `<= 600` UTF-8 bytes) and `ReviewedPortraitIdentitySchema` (`schemaVersion: 1`, `reviewState: "approved" | "adjusted" | "unverified"`, strict `visibleFeatures` `{ apparentAge?, presentation?, complexion?, hairColour?, hairTexture? }`, optional `notes <= 200`, `<= 600` UTF-8 bytes, **no** `nationality`/`ethnicity`/`culturalHeritage` fields).
    - Make `NpcVisualIdentityProvenanceSchema` accept legacy `promptVersion: 1 | 2` so `seedArtwork` and pre-`#5963` D1 entries continue passing `parseCatalogue`.
    - Extend `assetSchema` in `catalogue.ts` with `provenance.intendedIdentity` (optional) and `review.identityReview` (optional); extend `validateIntendedComposition` (renamed `validateNpcIdentityMetadata`) to reject `intendedIdentity`, `visualIdentity`, and `identityReview` when `asset.type !== "npc"`.
    - Update `assembleNpcPortraitPrompt(proposal, subjectText, options)`: when `identity !== null`, strip duplicate appearance phrases via `buildNpcSubjectText(proposal, { includeExplicitAppearance: false })` if `subjectText` wasn't already custom-built, while preserving explicit `nationality`/`culturalHeritage`; when `identity === null`, pass full `subjectText` into `formatNpcPortraitPrompt` so procedural fallback preserves requested identity context + explicit appearance + specific role.
    - Keep `ArtProposal.identityContext?: ProposalIdentityContext` aligned in `curation-proposals.ts` (`#5961` contract) and export helpers via `curation.ts` (off root `src/index.ts`, protecting `check-entry-graph.mjs`).
  - `apps/workers/oracle-proxy/src/admin-artwork-identity.ts` & `admin-artwork.ts`:
    - Forward `proposal.identityContext` in `toEngineCandidate`, `toProposalInput`, and `validationContext.explicit` in `enrichNpcVisualIdentity`.
    - Update extracted `resolveGenerateIdentity`: pass `proposal.identityContext` into `validateNpcVisualIdentity` when reusing supplied `visualIdentity`; rebuild enriched or fallback prompt with `assembleNpcPortraitPrompt` / `buildNpcSubjectText(..., { includeExplicitAppearance: true })` so inline enrichment and inline fallback both preserve requested identity context.
    - Keep `MAX_IDENTITY_ATTEMPTS = 2`, `IDENTITY_TIMEOUT_MS = 12_000`, `GENERATE_TIMEOUT_MS = 85_000`, `ADMIN_ARTWORK_GENERATE_RATE_LIMITER`, and metadata-only `moderation/audit/` logging untouched.
  - `apps/web/src/lib/services/admin/artwork-studio-identity.ts`, `artwork-studio-actions.ts`, `artwork-studio-catalogue.ts` _(new)_, `artwork-curation.ts`:
    - Include a canonical hash/fingerprint of `proposal.identityContext` in `identityStorageKey` so `sessionStorage` reuse never collides across distinct identity variants of the same `proposal.key`.
    - Forward validated `proposal.identityContext` in `toNpcIdentityCandidate`.
    - Add `toIntendedIdentityProvenance(proposal.identityContext)` and `defaultIdentityReview(identity, composition, promptDirty, existing?)` in `artwork-studio-identity.ts`.
    - Extend `planNpcHousePrompt` (passing `{ includeExplicitAppearance: false }` when `options.identity` is present), `StudioGeneratedMeta`, `CatalogueEntryInput`, `buildStudioCatalogueEntry`, and `catalogueEntry` to carry `intendedIdentity` (`provenance.intendedIdentity`) and `identityReview` (`review.identityReview`) for `npc` entries only.
  - `apps/web/src/lib/components/admin/ArtworkPortraitIdentity.svelte`, `ArtworkPortraitMetadataReview.svelte` _(new)_, `ArtworkStudioPublish.svelte`, `ArtworkStudio.svelte`:
    - In `ArtworkPortraitIdentity.svelte`: display a dedicated **Requested context** block (separate from **Generated visual traits**) when `proposal.identityContext` is present (showing `variantMode`, `nationality`, `culturalHeritage`, any explicit appearance cues, or `"Unspecified — creative choice"`).
    - In `ArtworkPortraitMetadataReview.svelte` (rendered inside `ArtworkStudioPublish.svelte` for `npc` variants before publish): show the three separated sections side-by-side (`Requested context`, `Generated prompt & visual description`, and editable `Reviewed visible features` with `reviewState` selector `"approved" | "adjusted" | "unverified"`, observable `apparentAge`, `presentation`, `complexion`, `hairColour`, `hairTexture`, and optional `notes` with clear copy noting visual inspection never records ethnicity or nationality).
    - Pre-populate `identityReview` at generation completion (`reviewState: promptDirty ? "adjusted" : "approved"`) so existing fast-publish flows keep working while any edit before clicking **Publish** flows straight into `buildStudioCatalogueEntry` → `vocabularyService.addAsset`.

- **Data Contracts & State Flow**:
  - **Studio Reactivity (Svelte 5 Runes)**: `identityReview` lives as `$state<ReviewedPortraitIdentity | null>(null)` seeded when `applyGenerationOutcome` populates `generatedMeta`, updated via `bind:identityReview` in `ArtworkStudioPublish.svelte` → `ArtworkPortraitMetadataReview.svelte` (`$state.snapshot(identityReview)` passed into `buildStudioCatalogueEntry`).
  - **Cache & Retry Keying**: `codex-admin-studio-identity:${proposalKey}:${compositionKey}:${identityContextDigest}` in `sessionStorage` via injected `StorageLike`; cleared on successful `commitStudioCatalogueAsset`.
  - **Persistence**: Stored as optional `provenance.intendedIdentity` and `review.identityReview` inside `artwork_catalogue_assets.asset` JSON in D1 and R2 vocabulary release snapshots (`document.assets` / `document.catalogue`). Zero D1 SQL migration required.

- **UI & Design Tokens**:
  - Tailwind 4 semantic tokens exclusively (`border-theme-border`, `border-theme-text`, `bg-theme-bg`, `text-theme-text`, `text-theme-muted`, `bg-theme-primary`, `text-theme-on-primary`).
  - Iconify classes exclusively (`icon-[lucide--shield-check]`, `icon-[lucide--user-check]`, `icon-[lucide--eye]`, `icon-[lucide--alert-triangle]`). Never import `lucide-svelte`.

### Key Technical Decisions & Tradeoffs

1. **Extend `#5955` in place rather than introducing a parallel route**: Reusing `POST /api/admin/artwork/identity`, `POST /api/admin/artwork/generate`, `NpcVisualIdentityProvenanceSchema`, and `ArtworkStudio` preserves all rate limits, timeouts (`12_000` ms / `85_000` ms), CORS guarantees, and `gpt-6-luna` → `gemini-3.5-flash-lite` failover with zero duplicated LLM plumbing.
2. **Preserve `nationality`/`culturalHeritage` in deterministic subject assembly + prompt instructions rather than stereotyping LLM trait validation**: Because national/cultural identity does not dictate skin tone, hair texture, or attire, `validateNpcVisualIdentity` checks contradictions only against _explicit_ requested physical facets (`complexion`, `hairColour`, `hairTexture`, `ancestry`, `#5944` axes, genre era) while `buildNpcSubjectText` / `assemblePortraitFromClauses` guarantee the explicit context reaches both enriched and procedural prompts.
3. **Compact `intendedIdentity` & `identityReview` sub-objects inside `ArtworkAsset`**: Omitting all `unspecified` default facets from `provenance.intendedIdentity` and enforcing `<= 600`-byte caps on both `intendedIdentity` and `identityReview` keeps enriched NPC entries around ~3.5–4.3 KiB (far under `MAX_ASSET_BODY_BYTES = 16 KiB` and comfortably within `MAX_CATALOGUE_BYTES = 1 MiB`), avoiding a D1 schema migration.
4. **Schema-enforced separation of `review.identityReview` (visible-only) from `provenance.intendedIdentity`**: Omitting `nationality`, `ethnicity`, and `culturalHeritage` properties from `ReviewedPortraitIdentitySchema` makes it structurally impossible for human visual review to assert ethnicity/nationality from an image, while keeping `matching.ts` completely decoupled from all three metadata blocks.
5. **Backward-compatible `promptVersion` (`1 | 2`)**: Accepting `promptVersion: 1 | 2` in `AdminNpcVisualIdentityMetaSchema` and `NpcVisualIdentityProvenanceSchema` allows bumping `NPC_VISUAL_IDENTITY_PROMPT_VERSION` to `2` for `#5963` outputs without breaking `parseCatalogue` on legacy `#5955` assets or `sessionStorage` entries.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Apolonia or explicit-appearance proposal opens in Studio → `toNpcIdentityCandidate` forwards `identityContext` → `/identity` runs `luna-fast` (or `gemini-flash-lite`) with separated requested vs creative instructions → `validateNpcVisualIdentity` passes → `assembleNpcPortraitPrompt` includes explicit context + role + concrete traits → operator inspects prompt and `ArtworkPortraitMetadataReview`, optionally adjusts `visibleFeatures` / `reviewState`, generates portrait, and publishes `provenance.intendedIdentity` + `provenance.visualIdentity` + `review.identityReview` to D1.
- **Negative / Error Paths**:
  - _LLM overrides explicit appearance (e.g. `"pale"` when `"deep-brown"` requested) or uses filler_: `validateNpcVisualIdentity` rejects → 1 targeted repair retry listing issues → if still invalid or timed out (`12_000` ms) or unconfigured/5xx, `/identity` returns `200` `status: "fallback"` and procedural fallback prompt still retains requested identity context (`"Filipino"`, explicit appearance, specific role).
  - _Malformed or PII-bearing `identityContext` (`"Apolonia"`, `"Manila"`, prose) or contradictory `requested` + `unspecified` payload_: rejected with `400 INVALID_REQUEST` at Worker `/identity` and `/generate`.
  - _Stale/contradictory manual `visualIdentity` sent to `/generate`_: rejected with `400 INVALID_VISUAL_IDENTITY` before calling `gpt-image-2`.
  - _Image `504`/`502` failure_: `sessionStorage` retains the resolved identity keyed by `(proposalKey, compositionKey, identityContextDigest)` so retry reuses the exact same character.
- **Cancellation / Edge Cases**:
  - _Aborted request_: closing Studio, changing composition, or re-rolling aborts the active `AbortController`; Worker returns `499 GENERATION_CANCELLED` with zero audit writes.
  - _Manual prompt override (`promptDirty = true`)_: preserved across background `/identity` completion, **New identity**, and **Vary composition**; `identityReview.reviewState` defaults to `"adjusted"`.
  - _Ambiguous / contradictory / legacy / non-NPC proposals_: ambiguous/contradictory facets never inject conflicting descriptors into prompts; legacy proposals omit `intendedIdentity` and produce identical output to `#5955`; non-NPCs hide review UI and reject `intendedIdentity`/`visualIdentity`/`identityReview` in `parseCatalogue`.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Shared Identity Context Contract & Schema Decomposition (TDD)** — Added `proposal-identity-context.ts`, `npc-portrait-identity-types.ts`, `npc-portrait-identity-validation.ts`, `npc-portrait-prompt.ts`, and `npc-portrait-identity.test.ts`; updated `admin-artwork.ts` and `admin-artwork.test.ts`.
- [x] **Task 2: Engine Catalogue Metadata & Prompt Assembly (TDD)** — Updated `portrait-identity-schema.ts`, `portrait-identity.ts`, `catalogue.ts`, `portrait-diversity-roles.ts`, `portrait-diversity.ts`, `curation-identity.ts`, `curation.ts`, and `tests/{portrait-identity,catalogue,matching}.test.ts`.
- [x] **Task 3: Worker Enrichment & `/generate` Preservation (TDD)** — Extracted `admin-artwork-generate-identity.ts` from `admin-artwork.ts`; updated `admin-artwork-identity.ts` and `src/__tests__/{admin-artwork-identity,admin-artwork}.test.ts`.
- [x] **Task 4: Studio Helpers, Pre-Publish Review UI & Decomposition (TDD)** — Extracted `artwork-studio-catalogue.ts` from `artwork-curation.ts`, `ArtworkPortraitRequestedContext.svelte` and `ArtworkPortraitMetadataReview.svelte`, updated `artwork-studio-identity.ts`, `artwork-studio-actions.ts`, `ArtworkPortraitIdentity.svelte`, `ArtworkPortraitControls.svelte`, `ArtworkStudioPublish.svelte`, `ArtworkStudio.svelte`, `artwork-curation.test.ts`, and `ArtworkCuration.test.ts`.
- [x] **Task 5: Cross-Layer Contract Test** — Added `apps/web/src/lib/services/admin/artwork-identity-context.contract.test.ts` and updated `artwork-identity.contract.test.ts` (`promptVersion: 2`).
- [x] **Task 6: Local Review (`codex-review`) & Verification Gate** — Completed Sweeps 0–8, resolved all lint/UI contrast/Fallow/typecheck findings, verified `apps/web` build + entry graph, and ready to stamp HEAD.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bun scripts/affected-workspaces.mjs --base origin/staging
# Run scoped typechecks for impacted workspaces:
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error && cd ../..
cd packages/schema && bunx tsc --noEmit && cd ../..
cd packages/adventure-artwork-engine && bunx tsc --noEmit && cd ../..
cd apps/web && bun run build && bun scripts/check-entry-graph.mjs && cd ../..
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
