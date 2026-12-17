# Ambitious Adventure Generator Mini-Spec (Phase 2: Interactive Progressive Horizon Builder)

## 1. Specification (What & Why)

### Problem Statement

Phase 1 (`specs/ambitious-adventure-generator/mini-spec.md`) introduces scale-matched `One-Shot`, `Short Arc (2-3 Sessions)`, and `Campaign Arc (4-6 Sessions)` adventures backed by `AdventureScenarioGraph` (`act`, `tier`, `detailState`) and 4-beat table craft. However, Phase 1 prepares every act in full upfront (`detailState: "detailed"` everywhere). For multi-session arcs (`Short Arc` and `Campaign Arc`), Game Masters face two friction points:

1. **Premature Prep Waste**: Fully detailing Acts II–IV before Session 1 creates prose for scenes the party may bypass, alter, or burn down.
2. **Rigid Re-Prepping**: Once Session 1 finishes, GMs have no interactive workflow on `/generators/adventure-generator` or Adventure Canvas to expand Act II–IV sketches while feeding in what actually changed at the table (new alliances, destroyed locations, missed clues) without breaking the overarching mystery or introducing graph softlocks.

Phase 2 builds **Horizon Mode** (`"Prep Act I Only (Expand Later)"`) and **Interactive Progressive Horizon Expansion** directly onto Phase 1's `AdventureScenarioGraph` (`act`, `tier`, `detailState: "detailed" | "horizon"`) and `PublicGeneratorOutput.adventureGraph` seam.

### Prerequisite

- **Phase 1 (`specs/ambitious-adventure-generator/mini-spec.md`)** provides `adventure-scale.ts`, `adventure-scenario-graph.ts`, `adventure-local-builder.ts`, `adventure-local-renderer.ts`, `adventure-staged-prompts.ts`, `adventure-staged-checks.ts`, `PublicGeneratorOutput.adventureGraph`, `AdventureNodeData` phase-2 fields (`act`, `tier`, `detailState`), `generator-document-layout.ts` `"adventure"` layout rule, and semantic `generateAdventureGraphTopology`.

### Scope & Boundaries

- **In Scope**:
  - **Horizon Mode option (`prepMode: "full" | "horizon"`)** for `Short Arc (2-3 Sessions)` and `Campaign Arc (4-6 Sessions)` via `AdventureFormFields.svelte` (`"Prep Act I Only (Expand Later)"` toggle), `AdventureGeneratorOptions`, staged/one-pass AI prompts, and deterministic `generateAdventureLocal`.
  - **Structured Horizon State (`AdventureScenarioDocument` & `AdventureHorizonSketch`)** on `PublicGeneratorOutput.adventureScenario`, synchronized with `PublicGeneratorOutput.adventureGraph` and Markdown rendering (`content`, `lore`).
  - **Progressive Expansion Engine (`packages/generator-engine/src/adventure/`)**:
    - `adventure-horizon-expand.ts`, `adventure-horizon-prompts.ts`, and `adventure-horizon-local.ts` supporting single-node expansion (`{ kind: "node", nodeId }`) and whole-act expansion (`{ kind: "act", act }` — **"Prep Next Act"**), with optional `"What happened so far / Party choices"` (`partyChoices`), deterministic offline fallback, and post-expansion `analyzeScenarioGraph` invariant verification & repair.
  - **Public Generator UI & Save/Canvas Plumbing (`apps/web/`)**:
    - `AdventureRefinePanel.svelte` (+ `AdventureHorizonRow.svelte`) wired through `GeneratorPageOutputExtras.svelte` for `"adventure-generator"` and `"adventure-idea-generator"`, plus preloading in `generator-page-local-generation.ts`.
    - `apps/web/src/lib/services/seo/adventure-horizon-service.ts` (DI service) exposed cleanly via `GeneratorEngineMystery` / `generatorEngine`.
    - `generator-save.ts` and `generator-canvas-transfer.ts` / `adventure-graph-generator.ts` preserving `adventureScenario` and Horizon metadata across Vault save and Adventure Canvas handoff.
  - **Adventure Canvas Horizon Inspection & Expansion (`apps/web/src/lib/components/canvas/`)**:
    - Horizon styling/badge & quick expand trigger on `AdventureNode.svelte`.
    - Horizon sketch preview, `"What happened so far / Party choices"` input, and **"Expand on Canvas"** action in `AdventureNodeDrawer.svelte` backed by `use-adventure-canvas-expansion.svelte.ts` (reusing `expandAdventureHorizonTarget`, `AdventureFlowLayout`, and `validateAdventureGraph`).
  - **User Help Documentation (Constitution VII)**: `apps/web/src/lib/content/help/adventure-generator.md` covering Horizon Mode, progressive expansion, party choices, offline fallback, and Canvas integration.
- **Out of Scope**:
  - Modifying Solo Adventure Mode's turn-by-turn runtime (`packages/adventure-engine/`), imported Adventure JSON v1 schemas, or `selectAdventureForPlay` selection logic (beyond regression testing that Horizon drafts never leak Act II–IV spoilers into `playerVisible.startingLocations`).
  - Modifying `OneShotRefinePanel.svelte`, `PointCrawlRefinePanel.svelte`, or `BusinessRefinePanel.svelte`.
  - Allowing Horizon expansion to overwrite or delete already-`detailed` Act I canon or alter locked `hiddenTruth` / `midpointTurn` (established canon stays immutable; only unexpanded targets and downstream `horizon` / `climax` links adapt).
  - Adding new public discovery routes or keyword landing pages (Constitution XIII).
  - Remote/cloud storage of unsaved generator drafts (all draft state remains local in browser memory, `localStorage` handoff keys, OPFS, and IndexedDB per Constitution V).

### Acceptance Criteria

- [ ] **Horizon Mode Gating & Form State**: `AdventureFormFields.svelte` displays `"Prep Act I Only (Expand Later)"` only when `resolveAdventureScaleProfile(scale).id !== "one-shot"`. Selecting `One-Shot (Single Session)` hides the toggle and forces `prepMode: "full"`. Both `generateAdventure` (AI) and `generateAdventureLocal` (offline) honour `prepMode`.
- [ ] **Locked Global Truth & Graph Invariants in Horizon Mode**: Generating a `Short Arc` or `Campaign Arc` with `prepMode: "horizon"` (both AI staged/one-pass and deterministic offline):
  1. Locks `title`, `summary`, `throughline`, `coldOpen`, `initialSituation`, `primaryObjective`, `hiddenTruth`, `midpointTurn`, `escalationBeats`, and `>= 3` distinct faction agendas with signed `opposes` edges upfront.
  2. Fully details **Act I** locations, NPCs/factions, threats, and clues as `detailState: "detailed"` with complete 4-beat table cards.
  3. Emits **Act II–IV** locations, NPCs/factions, threats/clues, and Climax Crucibles as lightweight Horizon Nodes (`detailState: "horizon"`) carrying `horizon: { hook, stakes, gate?, factionOwner? }` and `act`, `tier`.
  4. Passes `analyzeScenarioGraph` with zero `hard` errors (unlocked entry, full BFS reachability from `situation`, `G \ {L}` lock-before-key acyclicity, multi-path Crucible redundancy) even before any Horizon Node is expanded.
- [ ] **Single-Node & Next-Act Expansion (`expandAdventureHorizonTarget`)**:
  1. Expanding a single `horizon` node converts it to `detailState: "detailed"` with a full 4-beat card, adds/updates scoped clues and complications, and synchronizes `adventureScenario`, `adventureGraph`, `content`, and `lore`.
  2. `"Prep Next Act"` (`{ kind: "act", act }`) expands all remaining `horizon` nodes in the target Act in one cohesive call.
  3. Supplying optional `partyChoices` adapts newly detailed cards, active faction moves, and downstream `horizon` / `climax` connections (e.g., providing a reachable backup clue path if an Act I clue was missed or a location destroyed) while keeping `lockedTruth` and previously `detailed` nodes uncorrupted.
  4. Post-expansion `analyzeScenarioGraph` enforces zero softlocks (`hard.length === 0`); invalid AI expansions trigger at most one targeted repair pass before rejecting/falling back cleanly.
- [ ] **Offline Fallback & Failure Safety**: When `useAI` is `false`, or when AI fails/returns invalid output (non-abort), `expandAdventureHorizonTarget` falls back to deterministic `expandAdventureHorizonLocal` (incorporating `partyChoices` adaptation notes) with `aiFallback: true` and an explicit user-visible warning; `AbortSignal` aborts cleanly without mutating state.
- [ ] **Refine Panel Concurrency & Recovery**: `AdventureRefinePanel.svelte` renders inside `GeneratorPageOutputExtras.svelte` for `"adventure-generator"` and `"adventure-idea-generator"`, preserves chunk-load retry/reload recovery, disables concurrent runs (`busyId !== null`), aborts on unmount or output replacement, and drops stale responses via request-token + `startedFrom` guards.
- [ ] **Markdown, Vault Save & Adventure Canvas Continuity**:
  - `onReplace` reactively updates `GeneratorOutputCard.svelte` and `GeneratorRail.svelte` without losing two-column reading layout (`generator-document-layout.ts`).
  - `buildGeneratorSavePayload` preserves optional `metadata.adventureScenario` only when present (keeping legacy `adventure` save payloads unchanged).
  - `buildAdventureCanvasTransfer` / `generateAdventureGraphTopology` maps `act`, `tier`, `detailState`, `horizon`, and `metadata.adventureScenario` into `AdventureCanvasDocument`.
  - `AdventureNode.svelte` visually distinguishes `horizon` nodes and `AdventureNodeDrawer.svelte` expands them on Canvas (disabled/hidden for `vault.isGuest`), re-running `AdventureFlowLayout` + `validateAdventureGraph`, persisting via `vault.saveCanvas`, and syncing the updated scenario/lore to the linked `sourceEntity` Note when present.
- [ ] **Constitution XIV & Documentation**: Every new/edited file remains well below the 500-line trigger (no new code appended to `public-adventure.ts`, `adventure-staged.ts`, `generator-engine-specialized.ts`, or `generator-page-generation.ts`), and `apps/web/src/lib/content/help/adventure-generator.md` documents the feature in plain British English.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

Following **Constitution I (Library-First)**, **VIII (Dependency Injection)**, and **XIV (Bounded Responsibility)**, domain models, prompt construction, offline expansion, Markdown rendering, and graph invariant validation live in `packages/generator-engine/src/adventure/`, while `apps/web/` acts as a thin Svelte 5 UI + Canvas/Vault persistence layer.

- **New Modules in `packages/generator-engine/src/adventure/`** _(all < 300 lines)_:
  - `adventure-scenario-types.ts` _(~160 lines)_:
    - `AdventurePrepMode = "full" | "horizon"`
    - `AdventureHorizonSketch` (`hook`, `stakes`, `gate?`, `factionOwner?`)
    - `AdventureLocationCard`, `AdventureNpcCard`, `AdventureThreatCard`, `AdventureDiscoveryCard`, `AdventureEscalationBeat`, `AdventureClimaxSetPiece`
    - `AdventurePlayUpdate` (`id`, `targetLabel`, `summary`, `timestamp`)
    - `AdventureScenarioDocument` (`version: 1`, `prepMode`, global metadata, `lockedTruth`, typed card arrays, `graph: AdventureScenarioGraph`, `playUpdates`)
    - `AdventureExpandTarget` (`{ kind: "node"; nodeId: string } | { kind: "act"; act: 2 | 3 | 4 }`)
    - `AdventureExpandResult` (`{ document, output, expandedNodeIds, warnings, aiFallback?: boolean }`)
  - `adventure-horizon-prompts.ts` _(~180 lines)_:
    - `buildHorizonModeDirective(scaleProfile)`: instructs Phase 1 staged/one-pass generation when `prepMode === "horizon"` to detail Act I cards completely while outputting Acts II–IV nodes with `detailState: "horizon"` and `{ hook, stakes, gate, factionOwner }`.
    - `buildHorizonExpandPrompt(doc, target, partyChoices?)` and `buildHorizonRepairPrompt(doc, target, errors, rawDraft)`: feeds locked truth, already-`detailed` canon, target `horizon` sketch(es), graph neighbourhood, and sanitized `partyChoices` (`<= 1500` chars); requests strict JSON containing ONLY expanded cards + allowed downstream `addEdges` / `updatedHorizonHooks` / `updatedClimaxPressure`.
  - `adventure-horizon-local.ts` _(~220 lines)_:
    - `expandAdventureHorizonLocal(doc, target, partyChoices?, rng?)`: deterministic genre-table expansion reusing `forAdventureGenreTables` and `adventure-scale.ts`. Converts target `horizon` node(s) to 4-beat detailed cards, derives at least one contextual clue/complication, weaves a deterministic adaptation from `partyChoices` (e.g., recording lost/damaged leads and generating a reachable backup clue path if `partyChoices` mentions missing/destroyed clues or burned sites), and updates downstream `horizon` hooks/climax pressure.
  - `adventure-horizon-expand.ts` _(~250 lines)_:
    - `expandAdventureHorizonTarget(doc, target, options)`: orchestrates AI call (`complete`, `signal`), strict JSON extraction (`parseFencedJson`), merge guard (ensuring `lockedTruth` and previously `detailed` nodes remain intact), `analyzeScenarioGraph` validation (`hard` zero-softlock gate + 1 targeted AI repair attempt), deterministic fallback via `expandAdventureHorizonLocal` on non-abort AI failure, `renderAdventureScenarioToOutput`, and `AbortSignal` propagation (`throwIfAborted`).
    - `synthesizeScenarioDocumentFromCanvas(nodes, edges, metadata)`: lightweight adapter enabling Canvas-only or manually edited Adventure Canvases (where `metadata.adventureScenario` is absent or partially edited) to run the exact same expansion pipeline cleanly.
- **Modified Modules in `packages/generator-engine/`**:
  - `packages/generator-engine/src/public-generator-types.ts`: add optional `adventureScenario?: AdventureScenarioDocument` on `PublicGeneratorOutput`.
  - `packages/generator-engine/src/adventure/adventure-scenario-graph.ts` _(Phase 1 module)_: add optional `horizon?: AdventureHorizonSketch` and `expandedFromPlayContext?: string` on `AdventureScenarioNode`.
  - `packages/generator-engine/src/adventure/adventure-scale.ts` _(Phase 1 module)_: add `resolveAdventurePrepMode(scale, requested?: AdventurePrepMode): AdventurePrepMode` (forces `"full"` for `one-shot`, honours `"horizon"` for `short-arc` / `campaign-arc`).
  - `packages/generator-engine/src/adventure/adventure-local-builder.ts` & `adventure-local-renderer.ts` _(Phase 1 modules)_:
    - Support `prepMode: "horizon"` in `adventure-local-builder.ts` (Act I `detailed`, Acts II–IV `horizon` with `{ hook, stakes, gate, factionOwner }`).
    - Export `renderAdventureScenarioToOutput(doc)` in `adventure-local-renderer.ts` so initial generation and Phase 2 expansions share one canonical Markdown + `adventureGraph` + `adventureScenario` renderer; render `detailState: "horizon"` cards as compact `[Horizon — Act N]` sketches (`Hook`, `Stakes`, `Gate`, `Faction`).
  - `packages/generator-engine/src/adventure/adventure-staged-prompts.ts` & `adventure-staged-checks.ts` _(Phase 1 modules)_:
    - Forward `prepMode` into Stage 2/3 prompts and validate that `horizon` runs emit `detailState: "detailed"` on Act I nodes and valid `horizon` sketches on Act II–IV nodes while preserving full `AdventureScenarioGraph` invariants.
  - `packages/generator-engine/src/public-adventure.ts` _(thin wrapper update only)_: extend `AdventureGeneratorOptions` with `prepMode?: AdventurePrepMode` and forward to `resolveAdventurePrepMode` / `parseAdventureResponseDetailed` (populating `output.adventureScenario` alongside `output.adventureGraph`). Keep structural helper logic in the new `adventure/` modules to avoid expanding `public-adventure.ts`.
  - `packages/generator-engine/src/adventure/adventure-graph-types.ts` & `adventure-graph-generator.ts`:
    - Add optional `horizon?: AdventureHorizonSketch` on `AdventureNodeData`.
    - Propagate `act`, `tier`, `detailState`, `horizon` onto `AdventureNodeData` and attach `adventureScenario` into `AdventureCanvasDocument.metadata` when present on `PublicGeneratorOutput`.
  - `packages/generator-engine/src/adventure/adventure-graph-validator.ts`: emit an `"info"` diagnostic when an Adventure Canvas still contains unexpanded `horizon` nodes (guiding GMs without blocking edits).
- **New & Modified Modules in `apps/web/`**:
  - `apps/web/src/lib/services/seo/adventure-horizon-service.ts` _(new, ~100 lines)_: DI service wrapping `expandAdventureHorizonTarget` with `SharedGenerationDependencies` (`runModel`, `isAIAllowed`), respecting `discoveryPolicyStore.aiDisabled`.
  - `apps/web/src/lib/services/seo/generator-engine-mystery.ts`: expose `expandAdventureHorizon(doc, target, options)` delegating to `AdventureHorizonService` (keeps `generator-engine-specialized.ts` untouched, respecting Constitution XIV since that file is 578 lines).
  - `apps/web/src/lib/components/seo/AdventureFormFields.svelte`, `generator-page-form-props.ts`, `generator-page-adventure-defaults.ts`, `GeneratorStoryFormFields.svelte`:
    - Define `AdventureFormState` (`genre`, `archetype`, `scale`, `tone`, `seed`, `campaignContext`, `prepMode: "full" | "horizon"` defaulting to `"full"`).
    - Render the `"Prep Act I Only (Expand Later)"` toggle conditionally when `resolveAdventureScaleProfile(scale).id !== "one-shot"`.
  - `apps/web/src/lib/components/seo/AdventureRefinePanel.svelte` _(~240 lines)_ & `AdventureHorizonRow.svelte` _(~100 lines)_:
    - Reuses `RefineNotice.svelte` and mirrors the request-token / `AbortController` / `startedFrom` identity pattern from `OneShotRefinePanel.svelte` and `PointCrawlRefinePanel.svelte`.
    - Groups nodes by Act (`Act II`, `Act III`, `Act IV`), highlights the earliest unexpanded Act with a **"Prep Next Act"** CTA, offers per-node **"Expand"** buttons, provides an optional **"What happened so far / Party choices"** textarea, and includes a **"Copy GM sheet"** button.
  - `apps/web/src/lib/components/seo/GeneratorPageOutputExtras.svelte` & `generator-page-local-generation.ts`:
    - Load `AdventureRefinePanel.svelte` lazily (with `?retry` recovery and `loadAdventureOverride` test prop) when `slug === "adventure-generator" || slug === "adventure-idea-generator"`.
    - Add `"adventure-generator"` and `"adventure-idea-generator"` to `refinementPreloaders` in `generator-page-local-generation.ts` (note: `generator-page-generation.ts` and `loadAdventureLocalHandler` already spread `...(ctx.adventure as object)`, so no extra code is needed there).
  - `apps/web/src/lib/components/seo/generator-save.ts` & `generator-canvas-transfer.ts`:
    - `buildGeneratorSavePayload`: include `metadata: { adventureScenario: data.adventureScenario }` ONLY when `data.adventureScenario` is defined (legacy adventure saves without `adventureScenario` stay byte-for-byte identical).
    - `buildAdventureCanvasTransfer`: automatically inherits `adventureScenario` and Horizon node data via `generateAdventureGraphTopology(output)`.
  - `apps/web/src/lib/components/canvas/hooks/use-adventure-canvas-expansion.svelte.ts` _(new, ~150 lines)_:
    - Mirrors `useCanvasAreaEnhancement` (`canvas-area-enhancement.svelte.ts`) with DI for `expandAdventureHorizon`, `vault`, `canvasRegistry`, `logic`, `clock`.
    - Expands a selected `detailState: "horizon"` node in place on Canvas, merges newly added clue/location/edge nodes via `AdventureFlowLayout`, re-runs `validateAdventureGraph`, updates `canvas.metadata.adventureScenario`, persists via `vault.saveCanvas(...)`, and updates the linked `sourceEntity` Note (`lore` + `adventureScenario` metadata) via `vault.updateEntity` when present.
  - `apps/web/src/lib/components/canvas/AdventureNode.svelte`, `AdventureNodeDrawer.svelte`, `CanvasEditorPanels.svelte`, `CanvasWorkspace.svelte`:
    - `AdventureNode.svelte`: dashed card frame (`border-dashed`) + `Act {act} · Horizon` badge + compact `hook`/`stakes`/`gate` preview when `data.detailState === "horizon"`.
    - `AdventureNodeDrawer.svelte`: shows Horizon Sketch fields (`Hook`, `Stakes`, `Gate`, `Faction Owner`), optional `"What happened so far / Party choices"` textarea, and **"Expand on Canvas"** button (hidden when `isGuest` or already `detailed`), displaying inline busy/error status without closing silently.
  - `apps/web/src/lib/content/help/adventure-generator.md` & `apps/web/src/lib/components/seo/generator-page-meta.ts`:
    - Document Horizon Mode, progressive expansion, party choices, offline fallback, and Canvas workflow.

### Data Contracts & State Flow

1. **Horizon Node & Document Shape (`packages/generator-engine/src/adventure/adventure-scenario-types.ts`)**:

   ```ts
   export type AdventurePrepMode = "full" | "horizon";

   export interface AdventureHorizonSketch {
     hook: string;
     stakes: string;
     gate?: string;
     factionOwner?: string;
   }

   export interface AdventureScenarioDocument {
     version: 1;
     prepMode: AdventurePrepMode;
     themeId: string;
     genre: string;
     archetype: string;
     scale: string;
     tone: string;
     title: string;
     summary: string;
     throughline: string;
     lockedTruth: {
       coldOpen: string;
       initialSituation: string;
       primaryObjective: string;
       hiddenTruth: string;
       midpointTurn: string;
       assets: Array<{
         name: string;
         status: string;
         place: string;
         heldBy: string;
       }>;
     };
     locations: AdventureLocationCard[];
     npcs: AdventureNpcCard[];
     threats: AdventureThreatCard[];
     discoveries: AdventureDiscoveryCard[];
     escalationBeats: AdventureEscalationBeat[];
     climaxSetPieces: AdventureClimaxSetPiece[];
     complications: string[];
     rewards: string[];
     outcomes: string[];
     hooks: string[];
     graph: AdventureScenarioGraph;
     playUpdates: Array<{
       id: string;
       targetLabel: string;
       summary: string;
       timestamp: string;
     }>;
   }
   ```

2. **Reactivity & State Ownership**:
   - **Generator Page**: `AdventureFormFields` binds `adventure.prepMode` using Svelte 5 `$bindable("full")`. `AdventureRefinePanel` derives `scenario = $derived(output.adventureScenario)` and `canUseAI = $derived(useAI && onlineStatus.current && online && !discoveryPolicyStore.aiDisabled)`. A `$effect` resets in-flight `AbortController` / `requestToken` / transient `busyId` whenever `output.adventureScenario` reference changes (matching `PointCrawlRefinePanel.svelte`). Successful expansion calls `onReplace(result.output)` (`session.replaceOutput`), reactively updating `GeneratorOutputCard`, `GeneratorRail`, `Save to Codex`, and `Open Adventure Canvas`.
   - **Adventure Canvas**: `useAdventureNodeSelection` passes `activeNode` + `isGuest: vault.isGuest` + `expansion` state (`isExpanding`, `expansionError`) to `AdventureNodeDrawer`. Canvas nodes (`logic.nodes`), edges (`logic.edges`), and `canvas.metadata.adventureScenario` update atomically after invariant checks pass and call `vault.saveCanvas(...)`.

3. **UI & Design Tokens**:
   - Strictly Svelte 5 Runes (`$state`, `$derived`, `$effect`, `$props`, `$bindable`).
   - Tailwind 4 semantic tokens only: `bg-theme-surface/40`, `bg-theme-bg`, `border-theme-border/60`, `border-dashed`, `text-theme-text`, `text-theme-muted`, `bg-theme-primary`, `text-theme-on-primary`, `text-theme-accent`, `border-theme-danger/40 bg-theme-danger/10`.
   - Accessible typography (`>= 12px` / `text-helper` / `text-xs` for readable labels and notices, sentence-case action labels, `aria-live="polite"` status region, `aria-busy`, `Escape` handling in drawers/forms).
   - Iconify utility classes ONLY (`icon-[lucide--compass]`, `icon-[lucide--sparkles]`, `icon-[lucide--layers]`, `icon-[lucide--check-circle-2]`, `icon-[lucide--clipboard-list]`, `icon-[lucide--refresh-cw]`). Never import `lucide-svelte`.

### Key Technical Decisions & Open Decisions

- **Decision 1 — Structured `AdventureScenarioDocument` alongside `AdventureScenarioGraph`**: Rather than re-parsing Markdown prose on every progressive expansion (which is fragile once user edits or `partyChoices` alter descriptions), store a versioned structured `AdventureScenarioDocument` on `PublicGeneratorOutput.adventureScenario` (and `canvas.metadata.adventureScenario`), mirroring `PublicGeneratorOutput.oneShot` and `PublicGeneratorOutput.pointCrawl`. One canonical renderer (`renderAdventureScenarioToOutput`) keeps Markdown, `adventureGraph`, and `adventureScenario` synchronized.
- **Decision 2 — Single-Call Cohesive `"Prep Next Act"` vs N Sequential Calls**: Expanding an entire Act sends one AI prompt containing all `horizon` nodes in that Act together, ensuring clues, NPC active moves, and hazards generated for Act II interlock in one roundtrip with one atomic graph-invariant check.
- **Decision 3 — Delegate via `AdventureHorizonService` instead of expanding `generator-engine-specialized.ts`**: `generator-engine-specialized.ts` already exceeds Constitution XIV's 500-line trigger (`578` lines). Placing AI/fallback orchestration in `apps/web/src/lib/services/seo/adventure-horizon-service.ts` and delegating from `GeneratorEngineMystery` (`151` lines) avoids widening a god file while keeping `generatorEngine.expandAdventureHorizon` discoverable in tests.
- **Decision 4 — Fallback on Non-Abort AI Failure**: Unlike one-line `instruction` edits in One-Shot/Point Crawl, Horizon expansion unlocks structurally required scenario material that already has a valid `horizon` sketch and `partyChoices` context. Falling back deterministically via `expandAdventureHorizonLocal` with `aiFallback: true` + visible warning ensures offline or rate-limited GMs still get playable Act II–IV prep with their `partyChoices` preserved, rather than hitting a dead end (Style Guide Principle 5).
- **Confirmed Decisions**:
  1. **Default `prepMode` for Multi-Session Arcs**: Defaults to `"full"` across all scales, with opt-in `"Prep Act I Only (Expand Later)"` toggle for `Short Arc` and `Campaign Arc`.
  2. **Post-Expansion Revisions When Zero Horizon Nodes Remain**: Once all nodes are `detailed`, `AdventureRefinePanel` shows `"All acts detailed"` alongside `"Copy GM sheet"`, delegating general prose rewrites to `GeneratorOutputCard`'s existing `Refine` modal.
  3. **Canvas-to-Vault Note Sync**: Expanding a Horizon Node inside Adventure Canvas updates both the Canvas (`nodes`, `edges`, `metadata.adventureScenario` via `vault.saveCanvas`) and the linked `sourceEntity` Note (`lore` + `adventureScenario` metadata via `vault.updateEntity`) when one is linked.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - User picks `Short Arc` or `Campaign Arc`, enables `"Prep Act I Only (Expand Later)"`, generates Act I + locked global truth + Horizon sketches for Acts II–IV, optionally types `partyChoices`, and clicks **"Prep Next Act"** or **"Expand"** on a node (either in `AdventureRefinePanel` or `AdventureNodeDrawer`). Output updates reactively, passes `analyzeScenarioGraph`, and remains valid for `Save to Codex` and `Open Adventure Canvas`.
- **Negative / Error / Invariant Repair Path**:
  - **Missing `adventureScenario` (legacy draft)**: `AdventureRefinePanel` stays hidden (or displays a calm note that Horizon expansion applies to newly generated Arcs), never crashing on `undefined`.
  - **Invalid target ID / already-detailed node**: `expandAdventureHorizonTarget` returns the unchanged document with a clear warning (`"Node ... is already detailed or no longer exists."`) without making an AI call.
  - **AI introduces softlock, orphan node, banned cliché name, or corrupts locked Act I / `hiddenTruth`**: Guard strips disallowed edits to locked nodes/truth, runs `analyzeScenarioGraph`, attempts **1** targeted repair call citing the exact invariant errors, and if still invalid falls back to `expandAdventureHorizonLocal` with `aiFallback: true` and an explicit warning.
  - **AI unreachable / network drop / `discoveryPolicyStore.aiDisabled`**: Routes automatically to `expandAdventureHorizonLocal` (embedding `partyChoices` adaptation notes) and informs the user via `RefineNotice` (`aiFallback: true`).
  - **Guest mode on Canvas (`vault.isGuest`)**: Horizon expansion controls are hidden/disabled in `AdventureNodeDrawer` and `AdventureNode` (per Style Guide guest rules).
  - **Lazy chunk failure**: `GeneratorPageOutputExtras.svelte` uses `LazyChunkFailure` retry (`?retry`) and output-preserving reload recovery.
- **Cancellation & Concurrency Edge Cases**:
  - **AbortSignal / Unmount / Output Replaced**: `AdventureRefinePanel` and `use-adventure-canvas-expansion` abort any in-flight `AbortController` on unmount or when `output.adventureScenario` changes, increment `requestToken`, and ignore late-resolving promises (`isCurrentRequest` check). `expandAdventureHorizonTarget` checks `throwIfAborted(signal)` before and after async boundaries and propagates `AbortError` cleanly without fallback or mutation.
  - **Concurrent double-clicks**: `busyId !== null` disables all Expand / Prep Act buttons until settlement.
  - **One-Shot / Solo-Play Secrecy Edge Case**: Horizon Act II–IV `stakes` / `gate` / `hiddenTruth` never leak into `selectAdventureForPlay`'s `playerVisible.startingLocations`.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Engine Contracts & TDD Test Suite (Red Phase)** — Create `packages/generator-engine/src/adventure/adventure-scenario-types.ts` and write failing unit tests in:
  - `packages/generator-engine/src/adventure/adventure-horizon-expand.test.ts` (Horizon Mode generation counts/states, single-node expansion, `"Prep Next Act"` batch expansion, `partyChoices` adaptation + backup-clue softlock prevention, locked-truth immutability, AI invariant violation → 1 repair → local fallback, offline deterministic expansion, already-detailed/missing-target rejection, and `AbortSignal` cancellation).
  - `packages/generator-engine/tests/adventure-play-selection.test.ts` (assert Horizon Act II–IV sketches and `hiddenTruth` never leak into `playerVisible.startingLocations`).
- [ ] **Task 2: Horizon Mode Generation & Renderer Updates** — Implement `resolveAdventurePrepMode` in `adventure-scale.ts`, Horizon Mode directives/checks in `adventure-staged-prompts.ts`, `adventure-staged-checks.ts`, `adventure-local-builder.ts`, `adventure-local-renderer.ts` (`renderAdventureScenarioToOutput`), and wire `prepMode` + `PublicGeneratorOutput.adventureScenario` in `public-adventure.ts` and `public-generator-types.ts`.
- [ ] **Task 3: Progressive Expansion Engine & Graph/Canvas Adapters** — Implement `adventure-horizon-prompts.ts`, `adventure-horizon-local.ts`, and `adventure-horizon-expand.ts`; update `adventure-graph-types.ts`, `adventure-graph-generator.ts`, and `adventure-graph-validator.ts` to carry `horizon` sketches and `adventureScenario` metadata cleanly. Add tests in `adventure-graph-generator.test.ts`.
- [ ] **Task 4: Web DI Service, Form Toggle, Save & Cross-Layer Contract Tests (TDD)** — Implement `apps/web/src/lib/services/seo/adventure-horizon-service.ts`, expose `expandAdventureHorizon` on `GeneratorEngineMystery`, add `prepMode` toggle (`"Prep Act I Only (Expand Later)"`) to `AdventureFormFields.svelte` / `generator-page-form-props.ts` / `generator-page-adventure-defaults.ts` / `GeneratorStoryFormFields.svelte`, and update `generator-save.ts`. Add tests in `AdventureFormFields.test.ts` (toggle visibility for `Short Arc` / `Campaign Arc` vs `One-Shot`), `generator-save.test.ts`, `generator-canvas-transfer.test.ts`, and a real cross-layer contract test (`generateAdventureLocal({ prepMode: "horizon" })` → `expandAdventureHorizonTarget` → `buildGeneratorSavePayload` & `buildAdventureCanvasTransfer` → `CanvasSchema.parse` & `selectAdventureForPlay`).
- [ ] **Task 5: `AdventureRefinePanel.svelte` & `GeneratorPageOutputExtras.svelte` (TDD)** — Write failing component tests in `AdventureRefinePanel.test.ts` (expand single node, Prep Next Act with `partyChoices`, offline fallback, stale-result drop when output changes or during engine load, `AbortController` abort on unmount, concurrent click guard) and extend `GeneratorPageOutputExtras.test.ts` (loading `AdventureRefinePanel` for `"adventure-generator"` / `"adventure-idea-generator"`, chunk retry/reload recovery). Implement `AdventureHorizonRow.svelte`, `AdventureRefinePanel.svelte`, `GeneratorPageOutputExtras.svelte`, and `refinementPreloaders` entry in `generator-page-local-generation.ts`.
- [ ] **Task 6: Adventure Canvas Horizon Inspection & Expansion (TDD)** — Write failing tests in `AdventureNode.test.ts` / `use-adventure-canvas-expansion.test.ts` (Horizon badge rendering, drawer Horizon sketch preview + `"Expand on Canvas"` with `partyChoices`, layout & validator re-run, error preservation, guest-mode restriction). Implement `use-adventure-canvas-expansion.svelte.ts` and update `AdventureNode.svelte`, `AdventureNodeDrawer.svelte`, `CanvasEditorPanels.svelte`, and `CanvasWorkspace.svelte`.
- [ ] **Task 7: User Help Documentation & Editorial Copy** — Add `apps/web/src/lib/content/help/adventure-generator.md` and update `generator-page-meta.ts` FAQ copy if needed. Verify `bun scripts/discovery-audit.mjs` passes.
- [ ] **Task 8: Local Review (`codex-review`) & Verification Gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve findings, stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`), and execute the impacted-only verification gate.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
bun scripts/discovery-audit.mjs
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
