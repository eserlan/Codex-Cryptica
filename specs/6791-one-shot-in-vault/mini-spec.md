# Expose the One-Shot Adventure Builder Inside Campaign Vaults (#6791) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

The **One-Shot Adventure Builder** currently lives only on the public `/generators/one-shot-adventure-generator` page because its entry in [`generator-catalogue.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/content/generator-catalogue.ts#L373-L379) has no `generatorId` and `"one-shot"` is absent from the campaign generator registry. Campaign GMs have to leave their vault, generate a generic adventure with no campaign grounding, and transfer it back manually instead of launching it from **Adventures & Scenarios** (desktop and mobile) or from an entity's **Generate Related** action.

This mini-spec brings the full existing staged One-Shot Adventure Builder pipeline into campaign vaults with bounded vault grounding, explicit reuse/linking of existing entities, editable review before saving, GM-only secret separation, truthful fallback/progress reporting, and zero regressions to the public builder or existing campaign generators.

### Scope & Boundaries

- **In Scope**:
  - Register `"one-shot"` in `@codex/generator-engine` (`GeneratorId`, `SUPPORTED_GENERATOR_IDS`, `GENERATOR_ENTITY_TYPE`, `EXEMPLARS`, `REGISTRY`) and link `generatorId: "one-shot"` in [`generator-catalogue.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/content/generator-catalogue.ts#L373-L379) so it appears under **Adventures & Scenarios** on both desktop (`ActivityBar` / `prepare-items.ts` → `GeneratorPicker.svelte`) and mobile (`MobileCreateEntitySheet.svelte` → `GeneratorPicker.svelte`).
  - Reuse the existing staged one-shot engine (`runOneShotStages`, `resolveOneShot`, `generateOneShotLocal`, `oneShotToOutput`, `renderOneShotMarkdown`, `renderGmSheet`, `validateOneShot`, `checkPlayability`, `generateConceptSeed`, `buildOneShotRegenPrompt`, `applyOneShotRegenResponse`, `regenerateOneShotLocal`) through a vault-safe campaign adapter — zero duplicated orchestration or reduced-quality prompt path.
  - Support launching from any existing entity via **Generate Related** (`modalUIStore.openGeneratorWorkflowForEntity`), carrying bounded active-vault context (`sourceEntity`, first-degree `neighbors`, `worldSample`, explicit user `instructions`, world `theme`, current date, naming/culture policy, `bannedNames`, and `visibility`).
  - Prevent cross-vault leakage: never read public SEO session history stores, guard async context hydration and vault saves with `requestVaultId`, and respect guest/shared-mode `isEntityVisible` filtering.
  - Show live 6-step staged progress (`core`, `structure`, `finale`, `scenes`, `npcs`, `review`) with cancellation via `AbortSignal` and truthful fallback/partial-fallback/review-skipped notices.
  - Allow full review and editing of the structured `OneShotAdventure` before persistence (title, premise, hook, objective, stakes, GM-only central truth, scene minute budgets with live validation, NPCs incl. antagonist fields, clues, clock, endings, alternatives, epilogue hook, live GM cheat sheet copy, and per-scene/per-NPC `Revise` / `Regenerate` refinement).
  - Match generated NPCs, scene locations, and prose-mentioned existing vault entities (`character`, `location`, `faction`) in a pure save plan (`one-shot-save.ts`) so GMs can explicitly **link existing**, **create new (renamed)**, or **skip** entities — never silently duplicating or overwriting existing records.
  - Persist via existing vault patterns (`note` entity with `kind: "one-shot"`, player-safe `content`, GM-only `lore`, `visibility: "hidden"` by default, transactional multi-entity creation/linking/rollback reusing `vault-save-helpers.ts`). Create zero committed entities on cancel/back/discard.
  - Update help docs (`packages/help-engine/src/registry/generators.generated.ts`, `in-app-generators.md`, `generate-related.md`, `adventure-generator.md`), add unit/integration/cross-layer contract tests, and add a Playwright in-app smoke test.

- **Out of Scope**:
  - Compiling a `OneShotAdventure` into an `AdventureJsonV1` package for `AdventureSurface` / Adventure Mode playthrough (ADR 021). That belongs in a separate follow-up PR because it crosses into `@codex/adventure-engine` and package persistence.
  - Modifying public `/generators/one-shot-adventure-generator` UI, routing, discovery registry entries, or SEO `generator-engine-core.ts` behaviour.
  - Adding or modifying IndexedDB object stores, OPFS layouts, or schema migrations.
  - Automatic fuzzy entity merging or mutating/overwriting existing vault entities during save.
  - Sharing or exporting `OneShotAdventure` JSON directly from the review modal.

### Acceptance Criteria

- [ ] **Discovery & Entry Points**: "One-Shot Adventure Builder" appears under **Adventures & Scenarios** in `GeneratorPicker` on both desktop and mobile (matching `generator-catalogue.ts` category `adventures`) and can be selected after clicking **Generate Related** on any vault entity.
- [ ] **Single Staged Engine (Zero Duplication)**: In-app AI runs call the exact same `runOneShotStages` pipeline (6 stages, repair/review loop, `checkPlayability`, `validateOneShot`) and `generateOneShotLocal` fallback as the public builder, using `ProxyAIGeneratorGateway` with `ONE_SHOT_STAGE_GENERATION_CONFIG` (`maxOutputTokens: 16384`) and `disableVaultTools: true`.
- [ ] **Vault Grounding & Naming**: Prompts include explicit user instructions (highest priority), source entity, bounded first-degree neighbours, bounded world sample, world theme/genre/current date, culture naming notes, and existing-note title ban list — without banning existing vault characters, locations, or factions that the adventure should reuse.
- [ ] **Visibility & Cross-Vault Privacy**: Public SEO session history (`getSessionContext`, `generationSeedHistoryStore`, `generationInputHistoryStore`, `generationNameHistoryStore`) is never read. Async context preparation and vault save abort cleanly if `vault.activeVaultId !== requestVaultId`. Guest/shared contexts exclude entities failing `isEntityVisible` and strip `loreExcerpt`; owner GM contexts tag hidden entities as GM-only so prompts keep them out of player-facing premise, hook, and read-aloud fields.
- [ ] **Progress, Cancellation & Truthful Fallback**: While running, `CampaignGenerationProgress` renders the 6-step `GenerationProgressList` (including per-scene detail such as `"2 of 4"`). Clicking **Cancel** aborts the active `AbortController`, clears transient progress state, and creates no entities. AI-disabled, guest/offline, or failed core/plan runs truthfully fall back to `generateOneShotLocal` with `aiFallback: true`; partial stage failures or skipped review surface `aiPartialFallback` / `aiReviewSkipped` notices verbatim.
- [ ] **Full Review, Edit & One-Part Refinement**: Before saving, the GM can edit title, premise, hook, objective, stakes, GM-only central truth, scenes (with live minute-budget total/warning), NPCs, clues, clock, endings, alternatives, and epilogue hook; copy the live GM cheat sheet; and `Revise` / `Regenerate` individual scenes or NPCs via `one-shot-refine.ts` respecting `aiPolicy` and cancellation.
- [ ] **Explicit Entity Reuse & Safe Save**: Saving opens an explicit checklist (`OneShotSaveStep`) showing the adventure note (collision warning + rename, GM-only `visibility: "hidden"` toggled on by default), source entity link (`SaveStepSourceLink`), matched existing NPCs/locations/factions defaulted to **Link existing** (with **Create new + rename** and **Skip** options), and proposed new NPC/location drafts defaulted **un-ticked**. Existing entities are never modified or silently duplicated. Any failure/abort rolls back all newly created entities via `rollbackCreatedEntities`.
- [ ] **GM-Only Secrecy Separation**: Saved adventure note `content` holds only player-safe material (reviewed `briefing.premise` — never `briefing.secret`, `solution`, `turn`, `theories[].isTrue`, `npc.backstory`/`knows`/`stopIf`, or `renderGmSheet`). Saved note `lore` holds `[renderOneShotMarkdown(adventure), renderGmSheet(adventure)].join("\n\n")`. Proposed new NPC entities keep public role/summary in `content` and secret/GM fields in `lore`, with the antagonist inheriting `visibility: "hidden"` when GM-only is enabled.
- [ ] **Cancel / Discard Safety**: Clicking **Back**, **Cancel**, or closing the modal before confirming Save produces zero `createEntity` and zero `addConnection` calls.
- [ ] **Help, Tests & Public Regression**: Help files and `generators.generated.ts` are updated; all unit, integration, cross-layer contract, public regression, and Playwright smoke tests pass.

---

## 2. Technical Plan (How & Where)

### Architecture & Reuse Analysis

#### Why we reuse `runOneShotStages` directly — NOT `generatorEngine.generateOneShot`

[`generateOneShot`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/services/seo/generator-engine-core.ts#L570-L656) in `apps/web/src/lib/services/seo/` is a web-layer SEO wrapper around `packages/generator-engine`'s pure `runOneShotStages`. It directly reads and mutates global browser/session SEO stores:

- `getSessionContext()`
- `generationInputHistoryStore`
- `generationNameHistoryStore`
- `generationSeedHistoryStore`

Calling it inside campaign vaults would both break the framework-free boundary (Constitution I) and **leak prior vault or public-generator context across vaults** (Constitution V). Instead, we share the pure engine core:

| Capability                        | Shared Source Reused                                                                                                                                        | Public `/generators/...`                  | In-App Campaign Vault                                                                              |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Option resolution & clamping      | `resolveOneShot` ([`public-one-shot.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/generator-engine/src/public-one-shot.ts#L120-L149))       | Unchanged                                 | Called via `campaign-one-shot-generation.ts`                                                       |
| Concept seed generation           | `generateConceptSeed` ([`concept-seed.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/generator-engine/src/concept-seed.ts#L324))             | Unchanged (passes SEO history)            | Optional when no user premise/source overrides it; passes bounded vault context only, `recent: []` |
| Staged pipeline + repair + review | `runOneShotStages` ([`one-shot-staged.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/generator-engine/src/one-shot-staged.ts#L440-L495))     | Unchanged (`vaultContextPrefix` omitted)  | Called via `ctx.gateway.complete` with `vaultContextPrefix`, `AbortSignal`, and `onProgress`       |
| Local template fallback           | `generateOneShotLocal` ([`public-one-shot.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/generator-engine/src/public-one-shot.ts#L942-L949)) | Unchanged                                 | Used when AI is disabled, unavailable, or `core`/`structure` fails                                 |
| Validation & rendering            | `oneShotToOutput`, `renderOneShotMarkdown`, `renderGmSheet`, `validateOneShot`, `checkPlayability`                                                          | Unchanged                                 | Reused identically on generation, edit, and save                                                   |
| Single-part refinement            | `buildOneShotRegenPrompt`, `applyOneShotRegenResponse`, `regenerateOneShotLocal`                                                                            | Unchanged via `OneShotRefinePanel.svelte` | Reused via `one-shot-refine.ts` + shared `OneShotPartRow.svelte` & `RefineNotice.svelte`           |
| Progress & notice UI              | `GenerationProgressList.svelte`, `GeneratorAiNotice.svelte`                                                                                                 | Unchanged                                 | Reused inside `CampaignGenerationProgress.svelte` and `OneShotReviewPanel.svelte`                  |

#### Critical Gateway Traps Found During Investigation

1. **Token cap (`4096` vs `16384`)**: [`ProxyAIGeneratorGateway`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/services/generators/ai-generator-gateway.ts#L20-L25) defaults `maxOutputTokens` to `4096`, whereas public one-shot uses [`ONE_SHOT_GENERATION_CONFIG`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/services/seo/generator-ai-transport.ts#L40-L48) (`temperature: 0.7`, `topP: 0.9`, `maxOutputTokens: 16384`, `responseMimeType: "application/json"`). `campaign-one-shot-generation.ts` MUST pass `ONE_SHOT_STAGE_GENERATION_CONFIG` in `options.generationConfig` (which `ProxyAIGeneratorGateway.complete` spreads over defaults) to avoid silent mid-JSON truncation.
2. **Automatic vault-tool loop per stage**: [`campaign-generator-service.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/components/generators/campaign-generator-service.ts#L15-L19) wires `getVaultToolDeps` into `inAppAiGeneratorGateway`, so every `complete()` call runs `runGeneratorVaultToolLoop` (up to 2 extra round-trips) and could fetch arbitrary unfiltered entities mid-stage. Across 6–9 staged one-shot calls that multiplies latency/cost and weakens explicit visibility bounds. Adding an optional `disableVaultTools?: boolean` flag on `AIGeneratorCompleteOptions` (default `false`, zero impact on existing generators) and setting `disableVaultTools: true` for one-shot staged/refine calls keeps calls single-shot, bounded, and visibility-safe.
3. **Existing-titles ban vs entity reuse**: In [`generator-vault-context.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/services/generators/generator-vault-context.ts#L323-L341), `existingTitles` is filtered to `targetEntityType`. Because `"one-shot"` maps to `"note"`, `existingTitles` only contains existing notes/adventures — ideal for banning duplicate adventure titles without banning existing characters, locations, or factions! In addition, `one-shot-stage-context.ts` applies `avoidNamesExcludingContext` ([`campaign-context.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/generator-engine/src/campaign-context.ts#L92-L105)) and explicitly instructs the model to preserve canonical names from `sourceEntity`, `neighbors`, and `worldSample` when referencing established vault entities.
4. **Dropped `draft.content` in `composeDraftVaultFields`**: [`composeDraftVaultFields`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/generator-engine/src/campaign-generator-service-core.ts#L240-L252) currently drops `draft.content` for any generator other than `"dungeon"` and `"heist"`. Adding `"one-shot"` routes `[draft.content, draft.lore].filter(Boolean).join("\n\n")` into GM-only `lore` while keeping player-safe `draft.summary` in `content` — protecting both completeness and secrecy on every save path.
5. **No server-side continuity threads**: `campaign-one-shot-generation.ts` always passes `interaction: undefined`, matching `useStagedRoute` and preventing cross-turn state bleed across vaults.

#### How Vault Context Flows Into Every Stage

Because [`one-shot-staged.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/generator-engine/src/one-shot-staged.ts) is currently **496 lines** (Constitution XIV review trigger at 500 lines), vault context formatting lives in a new pure helper `packages/generator-engine/src/one-shot-stage-context.ts`:

- `buildOneShotStageVaultBlocks(requestOrPrefix)`: produces two compact strings:
  - **`core` (full bounded grounding)**: user instructions (`[HIGHEST PRIORITY]`), world theme/genre + description, current campaign date, `sourceEntity` (full bounded excerpt, tagged GM-only if `visibility === "hidden"`), first-degree `neighbors` (up to 5, tagged GM-only if hidden), `worldSample` (up to 6, tagged GM-only if hidden), culture naming guidance + `nameExamples`, and existing-note title ban list (filtered via `avoidNamesExcludingContext`). Includes an explicit privacy directive: _"Any entry marked `(GM-only)` may shape the hidden truth, antagonist motives, clues, or GM notes, but must NOT be revealed in `briefing.premise`, `briefing.hook`, or `opening.readAloud`."_
  - **`compact` (lightweight continuity block for `structure`, `finale`, `scenes`, `npcs`)**: pinned canonical names of established vault entities supplied in context (so names are never altered or duplicated across stages), culture naming snippet, existing-note title ban list, and the 1-line GM-only separation reminder. No full vault dump repeated on every scene call.
- Optional `vaultBlock = ""` parameter added to `corePrompt`, `structurePrompt`, `finalePrompt`, `scenePrompt`, and `npcsPrompt` in [`one-shot-stage-prompts.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/generator-engine/src/one-shot-stage-prompts.ts). When omitted or empty, **every public prompt stays byte-identical**.

#### Visibility & Cross-Vault Privacy Flow

- `VaultContextEntityExcerpt` gains optional `visibility?: "visible" | "hidden"`.
- In [`campaign-generator-request.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/components/generators/campaign-generator-request.ts#L164-L265) (reusing the `hydrateRumourContext` guard pattern rather than bloating the 486-line [`generator-vault-context.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/services/generators/generator-vault-context.ts)):
  - Capture `const requestVaultId = vault.activeVaultId` before any async lookup.
  - For `req.generatorId === "one-shot"`:
    - Hydrate content only for the bounded chosen IDs (`sourceEntity`, `neighbors`, `worldSample`) via `vault.loadEntityContent(id)`.
    - Assert `vault.activeVaultId === requestVaultId` after each `await`; throw `"World changed during one-shot preparation. Please retry."` on mismatch.
    - Check visibility via `isEntityVisible` from [`schema/visibility.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/schema/src/visibility.ts#L31-L70):
      - **Guest / shared mode** (`vault.isGuest`): exclude any entity where `!isEntityVisible(entity, { sharedMode: true, defaultVisibility })` and strip `loreExcerpt`.
      - **Owner GM mode**: keep hidden entities (e.g. a secret villain launched via **Generate Related**), but set `visibility: "hidden"` on the excerpt so `one-shot-stage-context.ts` marks them `(GM-only)`.
- `CampaignGeneration` stores `requestVaultId` for the active draft. `CampaignGeneratorSaver.saveOneShot` asserts `vault.activeVaultId === context.requestVaultId` before creating or linking any record.

#### Existing-Entity Matching & Explicit Reuse/Linking (`one-shot-save.ts`)

Mirroring [`business-save.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/generator-engine/src/business-save.ts), `buildOneShotSavePlan(adventure, options)` is pure and never mutates vault state:

- Inputs: `OneShotAdventure`, `existingEntities: readonly OneShotExistingEntityRef[]` (`{ id, title, type, aliases?, visibility? }`), optional `source?: { entityId, entityType }`, `gmOnlyDefault = true`.
- Matching (deterministic exact match only — trimmed lower-case title or exact alias; never fuzzy auto-merge):
  1. **Adventure note**: checks title collision against all `existingEntities`; flags `collision: existingId` if matched (requires rename or explicit "keep both", never overwrites). Defaults `visibility: "hidden"` + `"hidden"` label when `gmOnly` is ticked.
  2. **Source entity**: if opened via **Generate Related**, adds `plan.source` (`labelOptions`: `["related", "set in", "involves", "triggered by", "features"]`, default ticked).
  3. **NPCs (`adventure.npcs`)**: exact match (preferring `character`/`creature`) → `{ kind: "match", entityId, entityTitle, entityType, action: "link", relationLabel: "features" }` (default **Link existing**; user can switch to **Create new (rename)** or **Skip**). Unmatched NPC → `{ kind: "create", entityType: "character", draft, ticked: false }` (default **un-ticked**; public role/summary in `content`, secret `backstory`/`knows`/`stopIf`/`limits` in `lore`; antagonist inherits `visibility: "hidden"` when `gmOnly` is on).
  4. **Scene locations (unique `scene.location` values)**: exact match (preferring `location`) → default **Link existing** (`"set in"`). Unmatched → `{ kind: "create", entityType: "location", draft, ticked: false }`.
  5. **Mentioned existing entities (incl. factions)**: scans adventure prose (premise, hook, objective, secret, scene situations, NPC roles/motivations, epilogue hook) for whole-word case-insensitive matches of existing `character`, `location`, or `faction` titles/aliases not already matched above (excluding `sourceEntityId`) → offers them in a **Link existing** group (default ticked if non-hidden or `gmOnly` is on, unticked otherwise? Simpler & safer: default **ticked** for `link` since linking never duplicates or modifies the target entity, and never leaks if the adventure note itself defaults to `visibility: "hidden"`).

#### Bounded File Sizes (Constitution XIV)

Existing files already near the 500-line trigger are kept lean by delegating to new cohesive modules:

| Existing File                             | Current Lines |             Planned Delta | Mitigation                                                            |
| ----------------------------------------- | ------------: | ------------------------: | --------------------------------------------------------------------- |
| `one-shot-staged.ts`                      |           496 |  ~0 lines (stay `<= 496`) | Context builder lives in new `one-shot-stage-context.ts`              |
| `CampaignGeneratorModal.svelte`           |           488 | ~+10 lines (stay `< 500`) | Logic stays in `OneShotReviewPanel.svelte` & `OneShotSaveStep.svelte` |
| `generator-vault-context.ts`              |           486 |     `0` lines (untouched) | Hydration & visibility live in `campaign-generator-request.ts`        |
| `GeneratorDraftReview.svelte`             |           453 | ~+18 lines (stay `< 475`) | Delegates entirely when `draft.oneShot` is set                        |
| `campaign-generator-service-streaming.ts` |           433 | ~+28 lines (stay `< 465`) | Delegates stream runner to `campaign-one-shot-generation.ts`          |
| `campaign-generator-save.ts`              |           404 | ~+30 lines (stay `< 440`) | Delegates plan + writes to `one-shot-vault-save.ts`                   |

### Data Contracts & State Flow

- **New / Extended Types** (no schema/DB migrations):
  - `GeneratorId` / `SUPPORTED_GENERATOR_IDS`: add `"one-shot"`.
  - `GENERATOR_ENTITY_TYPE`: `"one-shot": "note"`.
  - `OneShotRunMeta`: `{ aiFallback?: boolean; aiReviewSkipped?: boolean; aiPartialFallback?: string[]; coverLocation?: string; visualCues?: string[]; visualCueGroups?: VisualCueGroups }`.
  - `GeneratorOutput` & `GeneratedDraft`: add optional `oneShot?: OneShotAdventure` and `oneShotMeta?: OneShotRunMeta`.
  - `VaultContextEntityExcerpt`: add optional `visibility?: "visible" | "hidden"`.
  - `GenerationEvent` (`phase` variant): add optional `steps?: StagedProgressStep[]` (engine-internal; not emitted by the Worker wire contract).
  - `AIGeneratorCompleteOptions`: add optional `disableVaultTools?: boolean`.
  - `GeneratorVaultGateway.createEntity` & `MultiEntityVaultGateway.createEntity` `data`: add optional `visibility?: "visible" | "hidden"`.
  - `CampaignGeneration` Svelte 5 Runes state: `progressSteps = $state<StagedProgressStep[] | null>(null)` and `requestVaultId = $state<string | null>(null)` (both cleared on `clearPreview()` / `cancel()` / `reset()`).
  - `OneShotSavePlan` & `OneShotSaveChoices` (`packages/generator-engine/src/one-shot-save.ts` + `apps/web/src/lib/services/generators/one-shot-vault-save.ts`): pure plan + user choices applied atomically via `saveOneShotToVault`.
- **Persistence**: Transient client-side `$state` during configure/generate/review. On explicit Save only, writes a `note` entity (`kind: "one-shot"`, `visibility: "hidden"` by default, player-safe `content`, GM-only `lore`) plus any explicitly ticked new entities and edges via `vault.createEntity` / `vault.addConnection` (with `bulkDelete` rollback on failure/abort). Zero IndexedDB, OPFS, or schema migration changes.
- **Registry Options (`one-shot`)**: Mirror [`OneShotFormFields.svelte`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/components/seo/OneShotFormFields.svelte) 1:1 using `oneShotConfig`:
  - `genre` (`select`, `""` = _"Match campaign theme"_ resolved from `themeIdToLabel[request.themeId]`, plus `oneShotConfig.genres`)
  - `durationHours` (`select`: `"2"`, `"3"`, `"4"`, `"6"`, default `"3"`)
  - `partySize` (`select`: `"2"`, `"3"`, `"4"`, `"5"`, `"6"`, default `"4"`)
  - `emphasis` (`select`: `oneShotConfig.emphases`, default `"Investigation / mystery"`)
  - `structure` (`select`: `oneShotConfig.structures`, default `"Three-act"`)
  - `system` (`select`: `oneShotConfig.systems`, default `"System-neutral"`; in Tales of the Valiant vaults default to `"Tales of the Valiant"` via `generator-option-rules.ts` or helper)
  - `partyLevel` (`text`, `visibleWhen: { optionId: "system", notValues: ["System-neutral"] }`, default `""`)
  - `tone` (`text`, default `""`)
  - `premise` (`textarea`, default `""`)
  - `boundaries` (`textarea`, default `""`)
  - _(No duplicate `campaignContext` textarea: in-app uses `GeneratorRunControls`'s `Instructions` + bounded `vaultContext`.)_

### UI Conventions

- **Svelte 5 Runes only**: `$state`, `$derived`, `$effect` — never initialise `$state` from props where live sync is expected; copy editable local state explicitly with a brief comment (matching `BusinessSaveStep.svelte`). Pass `$state.snapshot(...)` into async handlers.
- **Tailwind 4 semantic tokens**: `bg-theme-surface`, `bg-theme-bg`, `text-theme-text`, `text-theme-muted`, `text-theme-primary`, `border-theme-border`, `text-theme-warning` (or `chrome-*` tokens matching `CampaignGeneratorModal`'s contextual theme mapping).
- **Iconify utility classes only**: `class="icon-[lucide--name] h-4 w-4"`. Never import from `lucide-svelte`.
- **Accessibility**: `<fieldset>`/`<legend>` for save-step checklists, `<details>` for collapsible scene/NPC editors on mobile & desktop, `aria-current="step"` via `GenerationProgressList.svelte`, `role="status"` / `aria-live="polite"` via `GeneratorAiNotice.svelte`, keyboard `Escape` support in `OneShotPartRow.svelte`.
- **DI defaults**: `one-shot-vault-save.ts` and `one-shot-refine.ts` accept injected gateway/policy dependencies with sensible defaults.

### Blast-Radius Caller Check (Guardrail 11)

Grepping all references to `listGenerators`, `SUPPORTED_GENERATOR_IDS`, `GENERATOR_ENTITY_TYPE`, `EXEMPLARS`, `one-shot`, and `runOneShotStages` across `apps/` and `packages/` identified these impacted callers/tests outside the primary edited files:

- [`apps/web/src/lib/components/generators/generator-categories.test.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/components/generators/generator-categories.test.ts) — asserts every `listGenerators()` entry exists in `GENERATOR_SECTION_MAP` and matches `generator-catalogue.ts`. Updated/satisfied by adding `generatorId: "one-shot"` in PR 1.
- [`apps/web/src/lib/content/help-generators.test.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/src/lib/content/help-generators.test.ts) — asserts `help-engine` `GENERATORS` matches `listGenerators()` exactly in order. Satisfied by running `bun scripts/sync-help-generators.ts` in PR 1.
- [`packages/generator-engine/src/campaign-generator-registry.test.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/generator-engine/src/campaign-generator-registry.test.ts#L48-L84) — hardcodes exact `listGenerators()` order and `GENERATOR_ENTITY_TYPE` map (line 1790), plus iterates `SUPPORTED_GENERATOR_IDS` for `EXEMPLARS` JSON validity (line 1214). Updated in PR 1.
- [`packages/generator-engine/src/campaign-generator-exemplars.test.ts`](file:///home/antigravity/eserlan/Codex-Cryptica/packages/generator-engine/src/campaign-generator-exemplars.test.ts) — checks motif exclusivity (`bell|ledger|tide|harbour|salt|chapel|lantern|debt`) and word overlap across all `EXEMPLARS`. Verified in PR 1.
- Public regression suite (untouched, run explicitly in Verification Gate): `packages/generator-engine/src/public-one-shot.test.ts`, `packages/generator-engine/src/one-shot-staged.test.ts`, `apps/web/src/lib/components/seo/generator-page-generation.test.ts`, `apps/web/src/lib/components/seo/OneShotRefinePanel.test.ts`.
- In-app consumer tests (updated/run in PR 2 & PR 3): `apps/web/src/lib/components/generators/GeneratorPicker.test.ts`, `campaign-generator-service.test.ts`, `campaign-generator-request.test.ts`, `campaign-generation.svelte.test.ts`, `CampaignGenerationProgress.test.ts`, `campaign-generator-save.test.ts`, `CampaignGeneratorModal.test.ts`.

### Key Technical Decisions & Tradeoffs

- **Share `runOneShotStages`, isolate SEO stores**: Avoids duplicating staged logic while guaranteeing zero cross-vault session-history leakage from public `/generators`.
- **Disable vault tool loop on staged one-shot calls (`disableVaultTools: true`)**: Prevents 6–9 stages from each spawning multi-round tool calls and keeps visibility strictly controlled by the explicit bounded context packet.
- **Exact-match entity reuse, never fuzzy auto-merge**: Matches `business-save.ts`'s conservative safety contract — no accidental linking to an unrelated entity and no silent overwrite or duplication.
- **Default new extracted entities un-ticked, matched links ticked, note GM-only**: Lets a GM save a grounded one-shot in one click without polluting the vault with unwanted stub records or exposing secrets in player views.
- **No `OneShot -> AdventureJsonV1` compiler in this issue**: Keeps the PR chain within slice budgets and avoids coupling two separate pipelines; the saved `note` (`kind: "one-shot"`) matches `point-crawl`, `heist`, `mystery-investigation`, and `dungeon`.

### Failure, Edge & Cancellation Paths

| Scenario                                                       | Expected Behaviour                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Positive / Happy path**                                      | Launches from **Adventures & Scenarios** or **Generate Related** → runs 6 staged steps with bounded vault context → GM edits scene/NPC/truth & runs `Revise` → links matched NPC/location/faction & saves GM-only note + source edge with player-safe `content` and full GM `lore`.                |
| **AI disabled or guest/offline**                               | Skips gateway calls completely; runs `generateOneShotLocal` with `oneShotMeta.aiFallback: true`; notice states clearly that a basic local outline was generated, not the full AI adventure. In guest mode, save is blocked (`canWrite() === false`) and hidden entities are excluded from context. |
| **Core or structure stage fails / returns malformed JSON**     | Retries once per `runOneShotStages`; throws to `campaign-one-shot-generation.ts`, which catches non-abort errors and falls back to `generateOneShotLocal` with `aiFallback: true` (never silent fake AI success).                                                                                  |
| **Later stage (`finale`, `scenes`, `npcs`) or `review` fails** | Existing `runOneShotStages` template-fills only the failed part and sets `fallbackParts` / `reviewSkipped`; surfaced verbatim via `GeneratorAiNotice` in `OneShotReviewPanel`.                                                                                                                     |
| **User clicks Cancel / closes modal mid-run**                  | `AbortController.abort()` stops `runOneShotStages` (rethrown on abort — never silently falls back locally!), clears `progressSteps` and preview state, leaves zero committed vault entities.                                                                                                       |
| **User clicks Back / Cancel / Close during Review**            | Discards transient `OneShotAdventure` draft; zero `createEntity` or `addConnection` calls occur.                                                                                                                                                                                                   |
| **Vault switched during async prep or before Save**            | `vault.activeVaultId !== requestVaultId` throws a user-readable retry error before model call or before any vault write; zero cross-vault reads or writes.                                                                                                                                         |
| **Title collision on adventure note or created entity**        | Save plan flags `collision: existingId`; UI warns and lets user rename or explicitly choose **Link existing** / **Keep both** (never overwrites).                                                                                                                                                  |
| **Partial write failure or abort mid-save**                    | `rollbackCreatedEntities` removes every newly created entity from this save via `vault.bulkDelete`, leaving matched existing entities untouched; incomplete rollback throws an explicit warning message.                                                                                           |
| **Time-budget drift during manual editing**                    | Editing a scene's `minutes` triggers live `validateOneShot` feedback (e.g. total vs duration + buffer) without blocking the GM from saving their intentional edits.                                                                                                                                |
| **Single-part refinement fails with custom instruction**       | Preserves the existing adventure unchanged and surfaces a warning (never silently replaces an explicit GM edit request with a random local roll).                                                                                                                                                  |

---

## 3. Tasks & Execution Sequence (When)

### PR Slice Plan (3 sequential PRs into `staging`, each `<= 12–14` files, independently CI-green)

#### PR 1 (`6791a`): Engine Contract, Staged Reuse, Registry & Safe Service Wiring

_Focus: Pure `@codex/generator-engine` integration plus 2 mechanical registry-sync files so `staging` CI stays green from day one._

- **Files** (12 source + 2 mechanical sync + 3 tests):
  1. `packages/generator-engine/src/one-shot-stage-context.ts` _(new)_ — pure helper splitting bounded vault context into `core` (full grounding + GM-only tags + note-title ban rule excluding context names) and `compact` (pinned canonical names + culture naming + GM-only reminder).
  2. `packages/generator-engine/src/one-shot-stage-prompts.ts` — add optional `vaultBlock = ""` parameter to `corePrompt`, `structurePrompt`, `finalePrompt`, `scenePrompt`, `npcsPrompt` (byte-identical when omitted).
  3. `packages/generator-engine/src/one-shot-staged.ts` — add optional `vaultContextPrefix?: string` (or `vaultBlocks`) on `OneShotStageDeps`; wire through `one-shot-stage-context.ts` while staying `<= 496` lines.
  4. `packages/generator-engine/src/campaign-one-shot-generation.ts` _(new)_ — `oneShotOptionsFromRequest`, `ONE_SHOT_STAGE_GENERATION_CONFIG` (`maxOutputTokens: 16384`, `temperature: 0.7`, `topP: 0.9`, `responseMimeType: "application/json"`), `generateOneShotWithAI`, `streamCampaignOneShot` (adapts `onProgress` → `{ type: "phase", label, steps }`, `disableVaultTools: true`, `interaction: undefined`, optional `generateConceptSeed` with vault context only, `AbortSignal` propagation, truthful `aiFallback`/`aiReviewSkipped`/`aiPartialFallback`, `generateOneShotLocal` fallback).
  5. `packages/generator-engine/src/campaign-generator-types.ts` — add `"one-shot"` to `GeneratorId` & `SUPPORTED_GENERATOR_IDS`; add `OneShotRunMeta`, optional `oneShot`/`oneShotMeta` on `GeneratorOutput` & `GeneratedDraft`, optional `visibility` on `VaultContextEntityExcerpt`, optional `steps?: StagedProgressStep[]` on `GenerationEvent` (`phase`), optional `disableVaultTools?: boolean` on `AIGeneratorCompleteOptions`, optional `visibility` on `GeneratorVaultGateway.createEntity`.
  6. `packages/generator-engine/src/generator-entity-types.ts` — add `"one-shot": "note"`.
  7. `packages/generator-engine/src/campaign-generator-exemplars.ts` — add valid JSON `"one-shot"` exemplar avoiding shared `MOTIF` words and excessive word overlap.
  8. `packages/generator-engine/src/campaign-generator-registry.ts` — register `"one-shot"` matching `oneShotConfig` options 1:1; propagate `oneShot`/`oneShotMeta` in `optionalOutputFields`.
  9. `packages/generator-engine/src/campaign-generator-service-core.ts` — include `"one-shot"` in `composeDraftVaultFields` GM-only `lore` branch (keeping `content` player-safe) and exclude `"one-shot"` from `isGenericStreamable`.
  10. `packages/generator-engine/src/campaign-generator-service-ai.ts` — register `["one-shot", generateOneShotWithAI]` in `AI_ROUTES`.
  11. `packages/generator-engine/src/campaign-generator-service-streaming.ts` — add `case "one-shot": yield* this.generateOneShotDraftStream(request, signal); return;`.
  12. `packages/generator-engine/src/campaign-generator-service-persistence.ts` — pass `kind: "one-shot"` and safe default `visibility: "hidden"` (+ `"hidden"` label when absent) on standard-path saves.
  - _Mechanical sync_: `apps/web/src/lib/content/generator-catalogue.ts` (add `generatorId: "one-shot"` under `adventures`), `packages/help-engine/src/registry/generators.generated.ts` (via `bun scripts/sync-help-generators.ts`).
  - _Tests_: `packages/generator-engine/src/campaign-one-shot-generation.test.ts` _(new)_, updates to `campaign-generator-registry.test.ts` and `one-shot-staged.test.ts`.
- [ ] **Task 1.1 (Tests first)**: Add failing tests for registry metadata/options/exemplar, vault context injection (preserving established NPC/location names while banning note titles), GM-only context marker, staged `phase` events, `maxOutputTokens: 16384` + `disableVaultTools: true`, `AbortSignal` rethrow (no silent fallback), truthful `aiFallback` / `aiPartialFallback` / `aiReviewSkipped`, `composeDraftVaultFields` secret separation, and byte-identical public prompts when `vaultBlock` is omitted.
- [ ] **Task 1.2 (Implementation)**: Implement files 1–12 and sync `generator-catalogue.ts` + `generators.generated.ts`.
- [ ] **Task 1.3 (Review & gate)**: Run `codex-review` on `git diff origin/staging...HEAD`, stamp with `bun scripts/codex-review-stamp.mjs`, and run PR 1 verification gate (incl. `generator-categories.test.ts`, `help-generators.test.ts`, `public-one-shot.test.ts`, `one-shot-staged.test.ts`, `campaign-generator-exemplars.test.ts`).

#### PR 2 (`6791b`): Vault Context Privacy, Gateway Flag, Staged Progress, Pure Save Plan & Transactional Saver

_Focus: Context hydration/visibility/cross-vault guards, `disableVaultTools` gateway support, staged progress list state, pure entity matching/save plan, transactional vault saver, and in-app single-part refinement adapter._

- **Files** (8 source + 4–5 tests = clean single-layer integration slice):
  1. `apps/web/src/lib/services/generators/ai-generator-gateway.ts` — honour `options?.disableVaultTools` in `completeStateless` (skip `runGeneratorVaultToolLoop` when `true`).
  2. `apps/web/src/lib/components/generators/campaign-generator-request.ts` — for `"one-shot"`: snapshot/assert `requestVaultId`, hydrate bounded `sourceEntity`/`neighbors`/`worldSample` excerpts, exclude hidden entities + strip `loreExcerpt` in guest/shared mode via `isEntityVisible`, tag hidden entities `visibility: "hidden"` in owner GM mode.
  3. `apps/web/src/lib/components/generators/campaign-generation.svelte.ts` — track `progressSteps` (from `phase.steps`) and `requestVaultId`; clear on `clearPreview()` / `cancel()` / `reset()`.
  4. `apps/web/src/lib/components/generators/CampaignGenerationProgress.svelte` — render existing `GenerationProgressList.svelte` when `progressSteps?.length` is set, preserving `spoilerShield` and `Cancel`.
  5. `packages/generator-engine/src/one-shot-save.ts` _(new)_ — pure `buildOneShotSavePlan(adventure, options)` matching NPCs, unique scene locations, and prose-mentioned existing entities (`character`, `location`, `faction`) against vault entities; separates player-safe `content` vs GM-only `lore` on both the adventure note and proposed NPCs/locations; defaults adventure note `visibility: "hidden"`, matched entities `"link"`, proposed new entities un-ticked, and flags note/new-entity collisions.
  6. `apps/web/src/lib/services/generators/vault-save-helpers.ts` — add optional `visibility?: "visible" | "hidden"` on `MultiEntityVaultGateway.createEntity`.
  7. `apps/web/src/lib/services/generators/one-shot-vault-save.ts` _(new)_ — transactional `saveOneShotToVault` reusing `vault-save-helpers.ts` (asserts `signal` not aborted & `vaultId` unchanged, creates adventure note + ticked new entities, connects source + ticked matched existing entities without mutating them, applies renames consistently via `renameOccurrences`, rolls back newly created entities on error/abort).
  8. `apps/web/src/lib/services/generators/one-shot-refine.ts` _(new)_ — in-app single-scene/NPC refinement adapter reusing `buildOneShotRegenPrompt`, `applyOneShotRegenResponse`, and `regenerateOneShotLocal` over `AIGeneratorGateway` (`disableVaultTools: true`, respects `aiPolicy` & `AbortSignal`, preserves existing adventure with warning if an instructed AI call fails, zero SEO global history).
  - _Tests_: `packages/generator-engine/src/one-shot-save.test.ts` _(new)_, `apps/web/src/lib/services/generators/one-shot-vault-save.test.ts` _(new — includes real cross-layer contract test against `schema`'s `isEntityVisible`!)_, `apps/web/src/lib/services/generators/one-shot-refine.test.ts` _(new)_, updates to `ai-generator-gateway.test.ts`, `campaign-generator-request.test.ts`, `campaign-generation.svelte.test.ts`, and `CampaignGenerationProgress.test.ts`.
- [ ] **Task 2.1 (Tests first)**: Add failing unit and cross-layer contract tests covering `disableVaultTools`, vault-switch abort, guest vs owner-GM `isEntityVisible` filtering, `progressSteps` lifecycle & cancellation clearing, exact NPC/location/faction matching & collision handling, transactional rollback, zero mutation of linked existing entities, GM-only secrecy separation verified via `isEntityVisible`, and `one-shot-refine.ts` instructed failure preservation.
- [ ] **Task 2.2 (Implementation)**: Implement files 1–8.
- [ ] **Task 2.3 (Review & gate)**: Run `codex-review`, stamp, and execute PR 2 verification gate.

#### PR 3 (`6791c`): Review/Edit Panel, Entity-Reuse Save Step, Help & In-App Smoke Test

_Focus: Primary frontend UI, saver wiring, help documentation, and Playwright smoke test._

- **Files** (9 source/docs + 4 tests = clean UI slice):
  1. `apps/web/src/lib/components/generators/OneShotReviewPanel.svelte` _(new)_ — editable structured review for title, premise, hook, objective, stakes, clearly badged GM-only central truth, collapsible scenes (with live `validateOneShot` budget feedback), NPCs (incl. antagonist fields), clues, clock, endings, alternatives, epilogue hook; live `Copy GM sheet`; `GeneratorAiNotice` truthful fallback banners; per-scene/NPC refinement reusing `OneShotPartRow.svelte` + `RefineNotice.svelte` backed by `one-shot-refine.ts`.
  2. `apps/web/src/lib/components/generators/OneShotSaveStep.svelte` _(new)_ — mirrors `BusinessSaveStep.svelte` + `SaveStepSourceLink.svelte`: adventure note collision rename + GM-only toggle (default `true`), source link selector, matched existing NPCs/locations/factions (default **Link existing**, switchable to **Create new (rename)** or **Skip**), proposed new NPCs/locations (default **un-ticked**), Cancel / Save buttons.
  3. `apps/web/src/lib/components/generators/GeneratorDraftReview.svelte` — minimal delegation (`~18` lines) when `draft.oneShot` is present; hides generic `DraftBody` and generic `Open in Editor` button.
  4. `apps/web/src/lib/components/generators/CampaignGeneratorModal.svelte` — minimal edit (`~10` lines): add `"one-shot"` to `SPOILER_SHIELDED_GENERATORS`, pass `existingEntityRefs`, `oneShotSource`, `requestVaultId`, and `generation.progressSteps`.
  5. `apps/web/src/lib/components/generators/campaign-generator-save.ts` — add `oneShotChoices`, `existingEntities`, `requestVaultId`, and `saveOneShot()` delegating to `buildOneShotSavePlan` + `saveOneShotToVault` with cross-vault `requestVaultId` assertion.
  6. `apps/web/src/lib/components/generators/generator-option-rules.ts` — default `one-shot`'s `system` option to `"Tales of the Valiant"` when in a ToV vault (keeping `"System-neutral"` otherwise).
  7. `apps/web/src/lib/content/help/in-app-generators.md` — document **One-Shot Adventure Builder** under **Adventures & Scenarios**, staged progress, editing before save, entity reuse/linking, GM-only secrecy, and `AI Disabled` fallback.
  8. `apps/web/src/lib/content/help/generate-related.md` — document generating a grounded one-shot from an entity's **Generate Related** button with existing-entity linking.
  9. `apps/web/src/lib/content/help/adventure-generator.md` — update line 20 to reflect that the One-Shot Adventure Builder is available both in campaign vaults and on the public generators page.
  - _Tests_: `apps/web/src/lib/components/generators/OneShotReviewPanel.test.ts` _(new)_, `OneShotSaveStep.test.ts` _(new)_, updates to `campaign-generator-save.test.ts` & `CampaignGeneratorModal.test.ts`, and Playwright smoke test `apps/web/tests/one-shot-in-vault.spec.ts` _(new — desktop + mobile picker under **Adventures & Scenarios**, **Generate Related**, AI-disabled local generation, edit/review, cancel = zero committed entities, save with link-existing & GM-only secrecy)_.
- [ ] **Task 3.1 (Tests first)**: Add failing component, modal, saver, and Playwright smoke tests covering edit propagation, minute-budget warning, refinement with abort/stale guard, reuse/link vs rename vs skip, cancel creating zero entities, spoiler shield in solo/Adventure mode, and cross-vault save refusal.
- [ ] **Task 3.2 (Implementation)**: Build `OneShotReviewPanel.svelte`, `OneShotSaveStep.svelte`, wire `GeneratorDraftReview.svelte`, `CampaignGeneratorModal.svelte`, `campaign-generator-save.ts`, `generator-option-rules.ts`, and update the 3 help articles.
- [ ] **Task 3.3 (Review & gate)**: Run `codex-review`, stamp, and execute PR 3 verification gate + Playwright smoke test + public-generator regression tests.

---

## 4. Verification Gate

Run per PR slice (impacted-only — **never** full-repo `bun run test`, `bun run lint`, or `bun run lint:types`):

```bash
# Pre-PR size check (target: <= 15-20 non-mechanical files, <= ~1,200 added lines, 1 layer):
git diff --shortstat origin/staging...HEAD

# Impacted tests, lint, type-check & fallow audit:
bun run test:changed
bun run lint:changed
bun run fallow:audit

# Scoped workspace type-checks (run for each affected workspace):
bun run typecheck:changed
# - PR 1 / PR 2 (generator-engine has no lint:types script in package.json):
bunx tsc --noEmit -p packages/generator-engine/tsconfig.json
# - PR 1 / PR 2 / PR 3 (web):
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error)

# Explicit cross-workspace & public-generator regression tests (not always auto-selected by test:changed):
(cd packages/generator-engine && bun test src/public-one-shot.test.ts src/one-shot-staged.test.ts src/campaign-generator-exemplars.test.ts)
(cd apps/web && bunx vitest run src/lib/components/generators/generator-categories.test.ts src/lib/content/help-generators.test.ts src/lib/components/seo/generator-page-generation.test.ts src/lib/components/seo/OneShotRefinePanel.test.ts)

# PR 3 in-app Playwright smoke test:
(cd apps/web && bunx playwright test tests/one-shot-in-vault.spec.ts)

# Local specialist review (Sweeps 0-8) and stamp before pushing / opening PR:
# codex-review on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
