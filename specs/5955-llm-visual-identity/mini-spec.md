# Enrich Character Artwork Candidates with LLM-Generated Visual Identities (#5955) Mini-Spec

## 0. Current Pipeline Audit (As Inspected)

1. **`packages/adventure-artwork-engine`**
   - **Diversity planner (#5944)**: `src/portrait-diversity.ts`, `src/portrait-diversity-tables.ts`, `src/portrait-diversity-roles.ts`, and `src/portrait-diversity-coverage.ts` (re-exported from `src/curation.ts`, kept off root `src/index.ts` to protect the entry graph). `inspectPortraitCollectionCoverage(catalogue, genre)` tallies active `npc` assets across 8 axes (`pose`, `framing`, `cameraAngle`, `expression`, `age`, `physique`, `genderPresentation`, `lightingMood`) and pairs (`pose|framing`, `cameraAngle|framing`), using legacy heuristics when `provenance.intendedComposition` is absent. `extractExplicitPortraitConstraints(proposal)` locks explicit demographic/ancestry/role/setting/lighting/feature cues. `planNpcPortraitComposition(proposal, options)` emits `PortraitCompositionPlan`; `formatNpcPortraitPrompt(proposal, subjectText, options)` emits a deterministic 3:4 painterly prompt without bust boilerplate.
   - **Proposal briefs**: `src/curation-proposals.ts` (`artBrief`) emits backlog brief strings with `style.npc = "painterly tabletop RPG character portrait, vertical 3:4"`.
   - **Catalogue schema & budgets**: `src/catalogue.ts` defines strict Zod `assetSchema` (`MAX_CATALOGUE_ASSETS = 600`, `MAX_CATALOGUE_BYTES = 1_048_576`; `seedArtwork` is currently 138 assets / 219,294 bytes). `provenance` is `.strict()` and currently accepts `IntendedPortraitCompositionSchema.optional()` for `npc` assets only (`validateIntendedComposition`).

2. **`apps/workers/oracle-proxy`**
   - **Admin generation route**: `src/admin-artwork.ts` exposes `POST /api/admin/artwork/generate` behind `checkAdminAccess` (`src/admin-routes.ts`) and `enforceAdminArtworkGenerateRateLimit` (`src/rate-limiting.ts`, `ADMIN_ARTWORK_GENERATE_RATE_LIMITER`, 20 req/60 s per IP). Validates `ArtworkGenerateRequestSchema` (`packages/schema/src/admin-artwork.ts`, 16 KiB body cap), forwards directly to OpenAI `gpt-image-2` (`GENERATE_TIMEOUT_MS = 85_000`), records a metadata-only `artwork.generate` audit entry (`src/admin-audit.ts`), and returns `{ image, model, auditFailed? }`.
   - **Text LLM pipeline**: `src/llm/registry.ts`, `src/llm/resolver.ts`, `src/llm/provider-resolver.ts`, `src/llm/schema-validation.ts`, and `src/llm/adaptors/{openai,gemini}-adaptor.ts`. Primary `luna-fast` (`gpt-6-luna`) with `gemini-flash-lite` (`gemini-3.5-flash-lite`) fallback; `resolver.ts` retries once on `structuredOutputValidationFailed` then falls back across providers. Currently `OPERATION_DEFAULTS` only defines `context: "public"` entries, and `createProviderResolver` does not forward injected `fetchImpl`, `AbortSignal`, or a per-call timeout override (adaptors default to `PROVIDER_TIMEOUT_MS = 120_000`).
   - **D1 catalogue storage**: `src/admin-artwork-vocabulary-store.ts` and `src/admin-artwork-catalogue-assets.ts` persist full `ArtworkAsset` JSON rows in `artwork_catalogue_assets.asset` (`migrations/0009_artwork_catalogue_assets.sql`, `0010_artwork_catalogue_source.sql`, `MAX_ASSET_BODY_BYTES = 16_384`), validate via `parseCatalogue([asset])`, and reject in-place edits to `provenance` via `immutableFieldsChanged()`.

3. **`apps/web`**
   - **Admin Artwork Studio**: `src/lib/components/admin/ArtworkStudio.svelte` (492 lines), `ArtworkPortraitComposition.svelte` (46 lines), `ArtworkStudioResult.svelte` (56 lines), `ArtworkCuration.svelte` (505 lines), `ArtworkDemandPriority.svelte` (483 lines).
   - **Studio service & tests**: `src/lib/services/admin/artwork-curation.ts` (`ArtworkCurationService`, `planNpcHousePrompt`, `housePrompt`, `catalogueEntry`, `checkCatalogueEntry`, `GENERATE_CLIENT_TIMEOUT_MS = 95_000`) and `src/lib/services/admin/artwork-generate.contract.test.ts`. Player-facing artwork matching (`src/lib/services/adventure/artwork/`) and `discoveryPolicyStore.aiDisabled` never invoke Artwork Studio or LLM enrichment.

---

## 1. Specification (What & Why)

### Problem Statement

Collection-aware compositional diversity (#5944) prevents character (`npc`) portraits from sharing identical poses, crops, and lighting, yet portraits produced across the same role, genre, and demographic still suffer from "same-face syndrome" because the prompt stops at generic labels (e.g. `female smith`). Rather than writing a brittle procedural table of facial traits, the pipeline should keep compositional diversity under deterministic engine control while introducing a bounded, validated LLM visual identity stage in Admin Artwork Studio: **let code manage diversity, let the LLM create individuality, and let the image model illustrate it.**

### Scope & Boundaries

- **In Scope**:
  - Zod-validated structured `NpcVisualIdentity` schema and semantic non-contradiction validator in `@codex/adventure-artwork-engine` (`apparentAge`, `physique`, `presentation`, `faceMorphology`, `hairAndGrooming`, `complexionAndMarks`, `attireAndAccessories`, optional `speciesTraits`), plus `provenance.visualIdentity` on `ArtworkAsset` for `npc` entries only.
  - Deterministic final prompt assembly (`assembleNpcPortraitPrompt`) combining the house art direction, #5944 composition profile, validated visual identity, and unchanged negative/aspect-ratio constraints.
  - Worker-side LLM enrichment (`POST /api/admin/artwork/identity` plus optional inline enrichment/reuse on `POST /api/admin/artwork/generate`) using `src/llm/` (`luna-fast` primary, `gemini-flash-lite` fallback) with bounded validation retries, strict `12_000` ms timeout budget, and clean observable procedural fallback when LLM calls fail or are unconfigured.
  - Persistence and idempotency: persist accepted identity, schema/prompt versions, and model identifier on Studio session state (for image retry/regeneration reuse) and published `ArtworkAsset.provenance.visualIdentity` (saved into D1 `artwork_catalogue_assets` and R2 releases without SQL migrations).
  - Admin Artwork Studio UX (`ArtworkPortraitIdentity.svelte` + `ArtworkStudio.svelte`) displaying the generated/reused identity (or fallback reason), allowing **New identity** vs. automatic retry reuse, and providing a toggle to compare procedural vs. LLM-enriched prompts.
  - Minimum candidate specification only (zero vault/campaign content) and a real cross-layer contract test (engine → Worker enrichment/fallback/persistence → Studio client).
- **Out of Scope**:
  - Non-NPC subject types (`monster`, `location`, `scene`, `atmosphere`).
  - Bulk regeneration or rewriting of existing `seedArtwork` or D1 catalogue portraits.
  - Changing player-facing Solo Adventure matching/selection, `discoveryPolicyStore.aiDisabled` paths, or image aspect-ratio/variant budgets.
  - D1 SQL schema migrations (`artwork_catalogue_assets.asset` already stores full `ArtworkAsset` JSON).

### Acceptance Criteria

- [ ] **Structured identity & semantic validation**: `NpcVisualIdentitySchema` validates all required morphological, grooming, complexion, physique/age/presentation, attire, and optional species fields within compact byte bounds (`<= 1,200` bytes JSON per identity); `validateNpcVisualIdentity()` rejects contradictions against explicit proposal cues or #5944 axes (e.g. `aged` vs. youthful, `bearded` vs. clean-shaven, `human` vs. elf ears/orc tusks, `historical` vs. cyberpunk/modern gear, or generic filler).
- [ ] **Deterministic prompt assembly**: `assembleNpcPortraitPrompt(proposal, subjectText, options)` is deterministic for identical inputs, preserves `"Painterly tabletop RPG character illustration, vertical 3:4 portrait:"` and `"No text, watermarks, borders or UI."`, integrates #5944 composition + validated identity cleanly, and yields the exact #5944 `formatNpcPortraitPrompt()` output when `identity` is `null`.
- [ ] **Bounded retry & observable fallback**: `enrichNpcVisualIdentity()` in `oracle-proxy` performs at most `2` domain attempts (including 1 targeted repair retry on invalid/contradictory output, leveraging `resolver.ts` primary → fallback model routing) within `12_000` ms; missing keys, timeouts, upstream errors, or exhausted retries return `{ status: "fallback", identity: null, meta: { ..., source: "fallback", fallbackReason } }` (`200` on `/identity`) and never block `gpt-image-2` generation.
- [ ] **Persistence & idempotency**: Accepted identities carry `{ schemaVersion: 1, promptVersion: 1, source, model?, fallbackReason?, identity? }`. Studio stores the rolled identity in `sessionStorage` keyed by `(proposal.key, compositionKey)` so `504`/`502` retries or **Generate again** reuse the exact same person without re-calling the text LLM; `generate` snapshots `visualIdentity` at generation time into published `provenance.visualIdentity` (validated by `parseCatalogue`, stored in D1 `artwork_catalogue_assets`, rejected on non-NPCs).
- [ ] **Admin Studio UX**: `ArtworkStudio` shows an **Identity** panel for `npc` proposals only (hidden for non-NPCs) displaying the structured traits or procedural fallback indicator, a **New identity** button to roll a fresh face, clear retry-reuse state, and a toggle to inspect/compare procedural vs. LLM-enriched prompts (respecting manual prompt edits).
- [ ] **Privacy & AI-disabled invariance**: `/api/admin/artwork/identity` and LLM prompts accept only controlled candidate cues + composition axes (zero vault/campaign/operator text); player-facing AI-disabled paths and `seedArtwork` (`parseCatalogue(seedArtwork)`) remain completely unchanged.
- [ ] **Cross-layer contract & impacted checks pass**: New cross-layer contract test (engine → Worker `/identity`, `/generate`, `/assets`, `/vocabulary/assets` → Studio client), unit tests (positive, negative, fallback, abort), `bun run test:changed`, `bun run lint:changed`, workspace typechecks, `bun run fallow:audit`, and `codex-review` pass with zero errors.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/schema/src/npc-portrait-identity.ts` & `packages/adventure-artwork-engine/src/portrait-identity.ts` (new): `NPC_VISUAL_IDENTITY_SCHEMA_VERSION = 1`, `NPC_VISUAL_IDENTITY_PROMPT_VERSION = 1`, `NpcVisualIdentitySchema`, `NpcVisualIdentityProvenanceSchema`, `getNpcVisualIdentityJsonSchema()`, `validateNpcVisualIdentity(raw, proposal, context)`, `buildNpcVisualIdentityMessages(candidate, previousSummary?)`, `assembleNpcPortraitPrompt(proposal, subjectText, options)` (pure schema/validator/message/clause-assembly primitives live in `schema` so both `adventure-artwork-engine` and `oracle-proxy` share them cleanly).
  - `packages/adventure-artwork-engine/src/catalogue.ts`: Add `visualIdentity: NpcVisualIdentityProvenanceSchema.optional()` to `assetSchema.shape.provenance`; extend `validateIntendedComposition` (or add `validateVisualIdentity`) to reject `provenance.visualIdentity` when `asset.type !== "npc"`. Export `NpcVisualIdentity`, `NpcVisualIdentityProvenance`, and schemas.
  - `packages/adventure-artwork-engine/src/curation.ts`: Re-export `portrait-identity.ts` symbols (keep off root `src/index.ts` to protect `check-entry-graph.mjs`).
  - `packages/schema/src/admin-artwork.ts`: Add `ArtworkIdentityRequestSchema` (`proposal`, `composition`, `clauses?`, `previousIdentitySummary?`, `reviewer?`), `NpcIdentityCandidateSchema`, and optional `npcCandidate?`, `visualIdentity?`, `visualIdentityMeta?` on `ArtworkGenerateRequestSchema`.
  - `packages/schema/src/admin-moderation.ts`: Add `"artwork.identity"` to `ADMIN_AUDIT_ACTIONS`.
  - `apps/workers/oracle-proxy/src/llm/{types.ts,registry.ts,provider-resolver.ts,adaptors/openai-adaptor.ts,adaptors/gemini-adaptor.ts}`: Add server-internal `LlmOperation` `"artwork-identity"`, add `OPERATION_DEFAULTS` entry for `{ operation: "artwork-identity", context: "admin", defaultModelKey: "luna-fast", fallbackModelKey: "gemini-flash-lite", reasoningEffort: "low" }`, and support optional `fetcher`, `signal`, and `timeoutMs` parameters on `createProviderResolver` / `LlmRequest` so `admin-artwork` retains full `AbortSignal` and `fetchImpl` DI control.
  - `apps/workers/oracle-proxy/src/admin-artwork-identity.ts` (new): `IDENTITY_TIMEOUT_MS = 12_000`, `MAX_IDENTITY_ATTEMPTS = 2`, `enrichNpcVisualIdentity(candidate, env, deps)` calling `createProviderResolver` with structured schema + up to 1 semantic repair retry + fallback classification (`"unconfigured" | "timeout" | "upstream-error" | "validation-failed"`), plus `handleAdminArtworkIdentity(request, env, fetchImpl, timeoutMs)`.
  - `apps/workers/oracle-proxy/src/admin-artwork.ts` & `src/admin-routes.ts`: Wire `POST /api/admin/artwork/identity` (behind `checkAdminAccess` + `enforceAdminArtworkGenerateRateLimit` + `withAdminCors`); extend `handleAdminArtworkGenerate` so if `npcCandidate` is sent without `visualIdentity`, it runs bounded inline enrichment (`Math.min(12_000, remainingMs)`) with procedural fallback, while if `visualIdentity` is supplied it reuses it idempotently and echoes `{ image, model, visualIdentity?, identityMeta?, prompt? }`. Never log prompt or identity prose in audit entries.
  - `apps/web/src/lib/services/admin/artwork-curation.ts`: Add `enrichIdentity(token, input, signal?)` (`POST /api/admin/artwork/identity`), update `generate(...)` response/input types for optional identity fields, and extend `CatalogueEntryInput` + `catalogueEntry()` to write `provenance.visualIdentity` for `npc` entries only when enrichment ran.
  - `apps/web/src/lib/services/admin/artwork-studio-identity.ts` (new): Session persistence helper (`sessionStorage` via injected `StorageLike`, keyed by `codex-admin-studio-identity:${proposalKey}:${compositionKey}`) and prompt-mode reconciliation helpers.
  - `apps/web/src/lib/components/admin/ArtworkPortraitIdentity.svelte` (new): Visual identity summary, fallback status banner, **New identity** button, and procedural vs. enriched prompt comparison toggle.
  - `apps/web/src/lib/components/admin/ArtworkStudio.svelte`: Integrate `<ArtworkPortraitIdentity>`, background/explicit identity rolling, `promptDirty` guard, `$state.snapshot(acceptedIdentity)` capture at `generate()` time, and `Vary composition` re-keying while staying below 500 lines (Constitution XIV).

- **Data Contracts & State Flow**:
  - **Studio state (Svelte 5 Runes)**: `identityState` (`"idle" | "loading" | "ready" | "fallback"`), `acceptedIdentity` (`NpcVisualIdentity | null`), `identityMeta` (`NpcVisualIdentityMeta | null`), `promptMode` (`"enriched" | "procedural"`), `promptDirty` (`boolean`), `showPromptCompare` (`boolean`), and generation-time snapshots `generatedVisualIdentity` alongside `generatedPrompt` and `generatedComposition`.
  - **Idempotency & retry flow**:
    1. When Studio opens for an `npc` proposal, it first checks `sessionStorage` for `(proposal.key, compositionKey)`. If a cached identity exists, it restores it with zero LLM calls and populates the enriched prompt (unless `promptDirty`). Otherwise it triggers a background `service.enrichIdentity(...)` call (`AbortController` tied to `disposed` and composition changes).
    2. Clicking **Generate** invokes `service.generate(...)` synchronously (preserving immediate `AbortSignal` attachment and single-flight `generating` lock). If `acceptedIdentity` is already resolved, Studio passes `visualIdentity` + `visualIdentityMeta` (no duplicate LLM call); if background enrichment is still in flight and `!promptDirty`, Studio aborts the preview roll and lets `/generate` resolve `npcCandidate` once on the Worker, then persists the returned `visualIdentity` + `identityMeta` in Studio state & `sessionStorage`.
    3. On image failure (`504`/`502`) or **Generate again**, Studio reuses `acceptedIdentity` + `identityMeta` deterministically.
    4. Clicking **New identity** sends `previousIdentitySummary` (non-identifying facial/hair summary only) to `/api/admin/artwork/identity`, replaces the cached slot, and updates the prompt (confirming or respecting `promptDirty`).
    5. Clicking **Publish** freezes `generatedVisualIdentity` into `ArtworkAsset.provenance.visualIdentity`, clears the `sessionStorage` slot after `addAsset` succeeds, and persists to D1 `artwork_catalogue_assets` via `PUT /api/admin/artwork/vocabulary/assets/{id}`.

- **UI & Design Tokens**:
  - Reuse existing Studio Tailwind 4 semantic tokens (`border-theme-border`, `border-theme-text`, `bg-theme-bg`, `text-theme-text`, `text-theme-muted`, `bg-theme-primary`, `text-theme-on-primary`).
  - Use Iconify classes exclusively: `icon-[lucide--user-check]`, `icon-[lucide--dices]` or `icon-[lucide--refresh-cw]` (**New identity**), `icon-[lucide--columns-2]` (**Compare prompts**), `icon-[lucide--alert-triangle]` (fallback notice). Never import `lucide-svelte`.

### Key Technical Decisions & Tradeoffs

1. **Two-stage identity capability (`/identity`) + optional `/generate` support vs. `/generate`-only enrichment**: OpenAI `gpt-image-2` (`high`) routinely takes 45–80 s under Cloudflare's ~100 s edge response ceiling (#5926). Decoupling `POST /api/admin/artwork/identity` (`12_000` ms cap) lets Studio roll, inspect, compare, and persist the identity _before_ image generation so `gpt-image-2` retains its full `85_000` ms edge budget and `504`/`502` image retries never lose the character identity. Supporting optional `npcCandidate` on `/generate` keeps direct API calls and early clicks seamless.
2. **Reuse Worker `src/llm/` registry/adaptors vs. ad-hoc fetch**: Extending `createProviderResolver` / `callOpenAi` / `callGemini` with optional `fetcher`, `signal`, and `timeoutMs` plus an `"artwork-identity"` `admin` operation default reuses `gpt-6-luna` primary + `gemini-3.5-flash-lite` fallback and structured-output validation with zero duplicated provider code. Keeping `"artwork-identity"` out of `LLM_OPERATIONS` in `handle-operation-request.ts` ensures public endpoints cannot invoke it.
3. **Compact bounded `NpcVisualIdentity` over `ArtworkAsset.provenance`**: `MAX_CATALOGUE_BYTES` caps the entire 600-asset catalogue at 1 MiB (~1,747 B/asset average; current `seedArtwork` averages 1,589 B). Enforcing per-field length caps and a `<= 1,200`-byte serialized `identity` budget (and omitting `identity` on `fallback` records) keeps 600-asset releases safely within D1 (`MAX_ASSET_BODY_BYTES = 16 KiB`) and catalogue budgets without requiring a D1 migration.
4. **Synchronous `generate()` dispatch + `promptDirty` guard**: Triggering background `/identity` on mount without blocking `generate()` guarantees immediate `AbortSignal` propagation and never overwrites operator-edited prompts.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Studio loads NPC proposal → `/identity` returns valid `NpcVisualIdentity` from `gpt-6-luna` (or `gemini-flash-lite` fallback) → `assembleNpcPortraitPrompt` builds enriched prompt → operator compares procedural vs. enriched prompt → `generate` renders portrait reusing the identity → `Generate again` keeps the same identity → **Publish** stores `provenance.visualIdentity` in D1.
- **Negative / Error Paths**:
  - _Invalid/partial or contradictory LLM JSON_: `resolver.ts` retries structured JSON mismatch once and tries `gemini-flash-lite`; `enrichNpcVisualIdentity` performs 1 targeted repair retry with validation issues. If still invalid, returns `status: "fallback"`, `fallbackReason: "validation-failed"`, and procedural #5944 prompt.
  - _Missing LLM keys, upstream 5xx, or 12 s timeout_: `/identity` returns `200` `{ status: "fallback", identity: null, meta: { source: "fallback", fallbackReason: "unconfigured" | "upstream-error" | "timeout" } }`; Studio displays a clear fallback notice and generates normally with the procedural prompt.
  - _Image generation `504` / `502` failure_: Studio preserves `acceptedIdentity` in state + `sessionStorage` so clicking **Generate** / **Generate again** reuses the exact same person.
  - _Malformed / oversized request body or disallowed Origin_: Worker returns `400` / `413` / `403` with CORS rules matching `cors.ts`; wrong admin token returns `404`.
- **Cancellation / Edge Cases**:
  - Closing `ArtworkStudio` or clicking **Vary composition** / **New identity** aborts any in-flight `/identity` or `/generate` `AbortController`; Worker propagates `AbortSignal` to upstream fetch and returns `499 GENERATION_CANCELLED` without writing an audit entry or leaking alerts.
  - Manual operator prompt edits set `promptDirty = true` so async background enrichment never clobbers custom prompt text; clicking **Apply enriched** / **Use procedural** explicitly resets `promptDirty`.
  - Non-NPC proposals (`monster`, `location`, `scene`, `atmosphere`) hide identity UI, skip `/identity`, and omit `provenance.visualIdentity`.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Engine Schema, Semantic Validator & Prompt Assembly (TDD)** — Write failing tests in `packages/adventure-artwork-engine/tests/portrait-identity.test.ts` and `catalogue.test.ts` (valid morphology, byte budget, contradiction rejection for age/gender/ancestry/features/genre, deterministic assembly, null fallback equivalence, non-NPC rejection); implement `src/portrait-identity.ts`, update `src/catalogue.ts` and `src/curation.ts`.
- [ ] **Task 2: Shared Contracts & LLM Pipeline Wiring (TDD)** — Update `packages/schema/src/admin-artwork.ts` and `admin-moderation.ts` with tests; extend `apps/workers/oracle-proxy/src/llm/{types,registry,provider-resolver,adaptors/*}` to support `"artwork-identity"` (`admin`) + injected `fetcher`/`signal`/`timeoutMs` (update `registry.test.ts`, `provider-resolver.test.ts`).
- [ ] **Task 3: Worker Identity Enrichment & `/generate` Integration (TDD)** — Write failing unit tests in `apps/workers/oracle-proxy/src/__tests__/admin-artwork-identity.test.ts` and `admin-artwork.test.ts` covering happy path, 1-shot semantic repair retry, primary→fallback model failover, timeout/unconfigured/exhausted fallback (`200`), `AbortSignal` (`499`), rate limiting (`429`), and `/generate` idempotent reuse vs. inline enrichment; implement `src/admin-artwork-identity.ts`, update `src/admin-artwork.ts` and `src/admin-routes.ts`.
- [ ] **Task 4: Studio Client, Persistence & Svelte 5 UI (TDD)** — Add failing tests in `artwork-curation.test.ts` and `ArtworkCuration.test.ts` (identity display, fallback notice, retry reuse across failures, **New identity**, prompt comparison toggle, `Vary composition` re-keying, manual prompt edit preservation, non-NPC invisibility, `provenance.visualIdentity` publish); implement `artwork-studio-identity.ts`, `artwork-curation.ts`, `ArtworkPortraitIdentity.svelte`, and wire into `ArtworkStudio.svelte`.
- [ ] **Task 5: Cross-Layer Contract Test** — Add/extend `apps/web/src/lib/services/admin/artwork-generate.contract.test.ts` (or `artwork-identity.contract.test.ts`) wiring real engine functions → real CORS preflight + `handleAdminRoutes` (`/identity`, `/generate`, `/assets`, `/vocabulary/assets` with in-memory R2 + SQLite D1) → real `ArtworkCurationService` + `ArtworkVocabularyService` + `catalogueEntry` across enriched, fallback, retry-reuse, and abort flows.
- [ ] **Task 6: Local Review (`codex-review`) & Verification Gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve findings, run impacted checks, and stamp `HEAD`.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bun scripts/affected-workspaces.mjs --base origin/staging
# Run scoped typechecks for impacted workspaces (e.g. inside apps/web and packages/adventure-artwork-engine):
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
