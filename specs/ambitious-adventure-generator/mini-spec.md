# Ambitious Adventure Generator Mini-Spec (v3 — Phase 1: Best-in-Market TTRPG Craft + Graph-First Scenario Topology)

## 1. Specification (What & Why)

### Problem Statement

The `/generators/adventure-generator` and `/generators/adventure-idea-generator` public routes (along with the shared in-app `"adventure"` generator in `packages/generator-engine`) currently produce small, clinical, low-ambition outlines and **fake their spatial graph** due to six bottlenecks:

1. **Flat `2–3` Cap & No Premise Ambition Scaling**: `clampCount` (`2..3`) and `CONSEQUENCE_LISTS` in `adventure-staged.ts` make `Short Arc (2-3 Sessions)` and `Campaign Arc (4-6 Sessions)` nearly identical in scope to `One-Shot (Single Session)`, while Stage 1 lacks scale-matched premise audacity — allowing mundane paperwork plots (_auditing a second set of guild ledgers, recovering duplicate toll manifests_) to dominate even Campaign Arcs.
2. **Split-MacGuffin Straightjacket**: Unconditional `assets` tracking (`<= 3` places/holders) forces mysteries, rebellions, sieges, diplomatic crises, and expeditions into "visit 3 places, talk to 3 holders, collect 3 split items" fetch quests.
3. **Fake Modulo Graph Instead of Graph-Theoretic Scenario Design**: Unlike `point-crawl-topology.ts` and `mystery-graph.ts`, `/generators/adventure` generates flat prose lists first and `generateAdventureGraphTopology` (`adventure-graph-generator.ts`) wires Adventure Canvas edges using **array-index modulo** (`locationNodes[idx % locationNodes.length]`), ignoring real routes, gates, clue locations, faction rivalries, and softlock/chokepoint invariants.
4. **Passive Summaries Instead of Live Table Craft**: `## Initial Situation` reads like a third-person executive summary rather than an **in-medias-res Cold Open**, and NPCs/factions lack **active moves** in a multi-sided faction powderkeg.
5. **Missing Dramatic Spine & Misplaced Reading Layout**: Outputs lack a **Hidden Truth & Midpoint Turn**, **Escalation & Act Beats**, and a **Climax Crucible** set-piece — and without an `"adventure"` rule in `generator-document-layout.ts`, adding dramatic sections to `lore` would cram 7 sections into the narrow right sidebar instead of reading like a published module in the wide center column.
6. **Solo-Play Spoiler Leak & Blind GM Truth**: `extractItemsOrLines` in `adventure-play-selection.ts` trims whitespace before matching `^[-*]\s+`, leaking indented GM sub-bullets under `## Key Locations` (`Leverage`, `Dilemma`, `Set-Piece / Hazard`) into `playerVisible.startingLocations`, while `gmOnly.truth` ignores `Hidden Truth & Midpoint Turn`.

### Phased Roadmap (Option A)

- **Phase 1 (This Mini-Spec)**:
  1. **Scale-Matched Scope & Premise Ambition Tiers** (`One-Shot`, `Short Arc`, `Campaign Arc`) + anti-mundane-paperwork guardrail + conditional `isAssetCentricPremise`.
  2. **Graph-First Scenario Topology (`AdventureScenarioGraph`)**: Stage 2–3 and `generateAdventureLocal` construct an explicit typed scenario graph (`leads_to`, `requires`, `holds_clue`, `opposes`, `threatens`, `resolves_to`) verified against deterministic graph-theoretic playability invariants (**BFS reachability from unlocked entry**, **lock-before-key acyclicity / zero softlocks**, **multi-path / clue redundancy into the Climax Crucible**, and **signed faction opposition web**) and rendered semantically into Adventure Canvas (eliminating fake `%` wiring).
  3. **High-Voltage Table Craft**: In-medias-res **Cold Open**, **4-beat zero-bloat Location & NPC/Faction cards** with active moves, **Hidden Truth & Midpoint Turn**, **Escalation & Act Beats**, and **Climax Crucible**.
  4. **Published-Module Reading Flow & Solo-Play Secrecy Fix**: Two-column layout promotion in `generator-document-layout.ts` + spoiler-free top-level location extraction and `Hidden Truth` GM wiring in `adventure-play-selection.ts`.
  5. **Phase 2 Data Seam Built In**: Every `AdventureScenarioNode` carries `act` (`1..4`), `tier` (`"entry" | "core" | "crucible"`), and `detailState` (`"detailed" | "horizon"`, defaulting to `"detailed"` in Phase 1) on `PublicGeneratorOutput.adventureGraph`.
- **Phase 2 (Follow-Up Mini-Spec — Out of Scope Here)**:
  - Interactive **Progressive Horizon Builder (`AdventureRefinePanel.svelte` & Canvas Node Expansion)**: Option to generate Act I in full Session-1 detail with downstream Act II–IV nodes as lightweight `detailState: "horizon"` sketches, plus one-click **"Expand Horizon Node / Prep Next Act"** factoring in what the party actually chose.

### Scope & Boundaries (Phase 1)

- **In Scope**:
  - `packages/generator-engine/src/adventure/adventure-scale.ts` (scale profiles, premise ambition tiers, anti-mundane guardrail, `isAssetCentricPremise`).
  - `packages/generator-engine/src/adventure/adventure-scenario-graph.ts` (`AdventureScenarioGraph`, graph construction from staged/one-pass/local data, graph-theoretic invariant analyzer, semantic edge inference fallback for legacy Markdown, and Phase 2 `act` / `tier` / `detailState` node metadata) + optional `adventureGraph?: AdventureScenarioGraph` on `PublicGeneratorOutput`.
  - Decomposed local & staged modules (`adventure-local-builder.ts`, `adventure-local-renderer.ts`, `adventure-staged-prompts.ts`, `adventure-staged-checks.ts`) keeping all files well within Constitution XIV bounds.
  - Updates to `public-adventure.ts`, `adventure-staged.ts`, `adventure-consistency.ts`, `adventure-play-selection.ts`, `adventure-graph-types.ts`, `adventure-graph-generator.ts`, `adventure-graph-validator.ts`, `adventure-flow-layout.ts`, `generator-document-layout.ts`, and `ADVENTURE_DRAFT` in `generator-page-drafts.ts`.
- **Out of Scope**:
  - Phase 2 interactive `AdventureRefinePanel.svelte` UI or adding new inputs to `AdventureFormFields.svelte`.
  - Modifying `public-one-shot.ts`, sub-generators in `generator-page-drafts-adventures.ts`, or Solo Adventure Mode's turn reducer.
  - Adding new `AdventureNodeType` shapes beyond the existing 6 (`situation`, `location`, `npc`, `clue`, `threat`, `outcome`) or changing `adventure-generator` artwork exclusion in `generator-artwork-subjects.ts`.

### Acceptance Criteria

- [ ] **Scale-differentiated scope & premise ambition**: `generateAdventureStaged` and `generateAdventureLocal` produce strictly distinct counts, act progressions, and premise ambition across `One-Shot (Single Session)`, `Short Arc (2-3 Sessions)`, and `Campaign Arc (4-6 Sessions)` — locations (`3 / 4 / 5`), NPCs & factions (`3 / 4 / 6`), threats (`2 / 3 / 4`), discoveries (`3 / 4 / 5`), complications (`2 / 3 / 4`), outcomes (`3 / 3 / 4`), escalation beats (`3 / 4 / 5`), and climax set-pieces (`1 / 1–2 / 2`) — steering away from mundane paperwork plots unless requested.
- [ ] **Escaped split-MacGuffin straightjacket**: Non-asset archetypes without custody keywords in `seed` default to `assets: []`, omit split-item fetch assumptions, and pass `checkSituation` and `consistencyTask` cleanly.
- [ ] **Graph-theoretic scenario invariants enforced**:
  1. **Unlocked Entry & Full Reachability**: At least one `entry` location is ungated from `situation`, and every location and Climax Crucible is reachable from `situation` via `leads_to` / `opens` paths.
  2. **Lock-Before-Key Acyclicity (Zero Softlocks)**: Any gated location `L` (`gatedBy` / `requires` clue `K` or actor `N`) has `K`'s source (`foundAt`) or `N`'s base (`operatesAt`) reachable from `situation` in `G \ {L}`.
  3. **Multi-Path / Clue Redundancy (No Chokepoint Softlock)**: When `keyLocations.length >= 3`, reaching/unlocking the Climax Crucible does not depend on a single unbacked linear chain — at least 2 distinct routes or clue paths (`connectsTo` / `foundAt` / `opens`) converge on the Crucible.
  4. **Signed Faction Opposition Web**: `opposes` relationships connect at least `2` opposing sides (`One-Shot`) or `>= 3` distinct agendas with at least one 3-actor tension triangle/chain (`Short Arc` & `Campaign Arc`).
- [ ] **Real Semantic Adventure Canvas**: `generateAdventureGraphTopology` renders `output.adventureGraph` edges (`leads_to`, `requires`, `holds_clue`, `opposes`, `threatens`, `resolves_to`) instead of `idx % locationNodes.length` modulo wiring, and `validateAdventureGraph` detects unreachable outcomes, key-behind-lock cycles on `requires` edges, and cut-vertex location bottlenecks.
- [ ] **In-Medias-Res Cold Open & 4-Beat Table Cards**: `## Initial Situation` opens with `**Cold Open:**` (`<= 550` chars total); Locations render vivid active-scene leads + `Set-Piece / Hazard`, `Connections`, `Leverage`, `Dilemma`; NPCs/Factions render vivid tell leads + `Drive & Faction`, `Active Move`, `Secret & Leverage`, `Dilemma`.
- [ ] **Published-Module Reading Flow & Solo-Play Secrecy**: `getGeneratorDocumentLayout` promotes `### Escalation & Act Beats` and `### Climax Crucible` into the main center column while keeping `### Hidden Truth & Midpoint Turn`, `Complications`, `Rewards`, `Possible Outcomes`, and `Hooks` in the GM right rail. `selectAdventureForPlay` leaks zero indented sub-bullets into `playerVisible.startingLocations` and feeds `Hidden Truth & Midpoint Turn` into `gmOnly.truth`.
- [ ] **Legacy Compatibility & Constitution XIV**: Legacy minimal JSON/Markdown fixtures (`VALID_AI_RESPONSE`, `generator-engine-modules.test.ts`, `adventure-graph-generator.test.ts`) continue to parse and convert cleanly; all new/edited modules remain well within Constitution XIV line budgets.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **New Modules (`packages/generator-engine/src/adventure/`)**:
  - `adventure-scale.ts` _(~190 lines)_: `AdventureScaleId`, `AdventureScaleProfile`, `resolveAdventureScaleProfile(scale?)`, `isAssetCentricPremise(archetype, seed?)`, Premise Ambition & Wonder directives, anti-mundane-paperwork guardrail, and Act framing helpers.
  - `adventure-scenario-graph.ts` _(~280 lines)_:
    - Types: `AdventureScenarioNode` (`id`, `kind`, `title`, `act: 1 | 2 | 3 | 4`, `tier: "entry" | "core" | "crucible"`, `detailState: "detailed" | "horizon"`), `AdventureScenarioEdge` (`from`, `to`, `type: AdventureEdgeType`, `label?`), `AdventureScenarioGraph` (`nodes`, `edges`), `ScenarioGraphAnalysis`.
    - Builders: `buildScenarioGraphFromStages(situation, cast, consequences, scaleProfile)`, `buildScenarioGraphFromMarkdown(output)` (named-reference semantic inference fallback for legacy drafts without `adventureGraph`).
    - Graph Analyzer: `analyzeScenarioGraph(graph, scaleProfile)` running BFS reachability from `situation`, `G \ {L}` lock-before-key softlock detection on `requires` edges, Crucible multi-path / clue-redundancy check, and `opposes` faction-web connectivity.
  - `adventure-local-builder.ts` & `adventure-local-renderer.ts` _(~250 lines each)_: Deterministic scale-aware offline builder constructing a valid, cycle-free, multi-path `AdventureScenarioGraph` first (entry locations → branching routes + loop + gated Crucible unlocked by reachable clues + 3-way opposing factions) and rendering the 4-beat Markdown + `adventureGraph` from that graph.
  - `adventure-staged-prompts.ts` & `adventure-staged-checks.ts` _(~250 lines each)_: Stage 1–3 graph-aware prompt builders and checks so `adventure-staged.ts` stays a compact orchestrator.
- **Modified Files**:
  - `packages/generator-engine/src/public-generator-types.ts`: Adds optional `adventureGraph?: AdventureScenarioGraph` on `PublicGeneratorOutput`.
  - `packages/generator-engine/src/public-adventure.ts`: Wires `adventure-scale.ts`, `adventure-local-builder.ts`, and `adventure-scenario-graph.ts`; updates `buildAdventurePrompt` and `parseAdventureResponseDetailed` (populating `output.adventureGraph` and keeping legacy JSON backward compatibility).
  - `packages/generator-engine/src/adventure-staged.ts`: Orchestrates graph-first Stage 1–4 validation and attaches `adventureGraph` to the assembled `PublicGeneratorOutput`.
  - `packages/generator-engine/src/adventure-consistency.ts`: Adds revisable targets (`coldOpen`, `hiddenTruth`, `midpointTurn`, `hazard`, `agenda`, `tactic`, `escalationBeats`, `climaxSetPieces`), bumps `MAX_REVISION_LENGTH` to `900`, and locks graph topology fields (`connectsTo`, `gatedBy`, `operatesAt`, `opposes`, `foundAt`, `opens`, `involves`) so Stage 4 prose polish can never break a validated graph.
  - `packages/generator-engine/src/adventure-play-selection.ts`: Top-level-only location bullet extraction (`extractTopLevelBullets`) for `playerVisible.startingLocations` + `Hidden Truth & Midpoint Turn` / `Climax Crucible` priority wiring into `gmOnly`.
  - `packages/generator-engine/src/adventure/adventure-graph-types.ts`, `adventure-graph-generator.ts`, `adventure-graph-validator.ts`, `adventure-flow-layout.ts`:
    - `AdventureNodeData` gains optional `act`, `tier`, `detailState`, `hazard`, `agenda`, `tactic`, `coldOpen`, `hiddenTruth`, `midpointTurn`, `escalationBeats`, `climaxSetPiece`.
    - `generateAdventureGraphTopology` uses `output.adventureGraph` directly when present (and `buildScenarioGraphFromMarkdown` semantic matching before positional fallback when absent), replacing blind `idx % locationNodes.length` edges.
    - `validateAdventureGraph` adds BFS unreachable-outcome traversal from `situation`, `requires` key-behind-lock cycle warnings, and general cut-vertex location bottleneck detection (not just `locationNodes.length === 1`).
  - `apps/web/src/lib/components/seo/generator-document-layout.ts`: Adds `"adventure"` `LAYOUT_RULES` rule promoting `Escalation & Act Beats` and `Climax Crucible` to `layout.content` while keeping `Hidden Truth & Midpoint Turn`, `Complications & Escalating Pressures`, `Rewards & Stakes`, `Possible Outcomes`, and `Adventure Hooks` in `layout.lore` (`unrecognizedLoreToRail: true`).
  - `apps/web/src/lib/components/seo/generator-page-drafts.ts`: Refreshes `ADVENTURE_DRAFT` with a high-concept scenario showcasing the Cold Open, 4-beat cards, faction powderkeg, Escalation & Act Beats, Climax Crucible, Hidden Truth, and a valid `adventureGraph`.

### Data Contracts & Graph Invariants

1. **Scale Profiles & Premise Ambition Tiers (`AdventureScaleProfile`)**:

   | Field / Section                             | `One-Shot (Single Session)`                                                                | `Short Arc (2-3 Sessions)`                                                                                        | `Campaign Arc (4-6 Sessions)`                                                                                |
   | ------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
   | `id`                                        | `"one-shot"`                                                                               | `"short-arc"`                                                                                                     | `"campaign-arc"`                                                                                             |
   | **Premise Ambition Tier**                   | **Pressure-Cooker Flashpoint**: immediate high-voltage crisis with one striking genre hook | **Escalating Regional Crisis**: local flashpoint cracking open a wider conspiracy, breach, or multi-faction clash | **World-Tilting Epic Arc**: audacious, high-concept stakes reshaping a city, realm, sector, or faction order |
   | `keyLocations` target (`[min..max]`)        | `3` (`2..3`)                                                                               | `4` (`3..4`)                                                                                                      | `5` (`4..6`)                                                                                                 |
   | `npcs` target (`[min..max]`)                | `3` (`2..4`)                                                                               | `4` (`3..5`)                                                                                                      | `6` (`5..6`)                                                                                                 |
   | `minDistinctAgendas`                        | `2`                                                                                        | `3`                                                                                                               | `3`                                                                                                          |
   | `threats` / `discoveries` / `complications` | `2` / `3` / `2`                                                                            | `3` / `4` / `3`                                                                                                   | `4` / `5` / `4`                                                                                              |
   | `rewards` / `outcomes` / `hooks`            | `2` / `3` / `2`                                                                            | `3` / `3` / `3`                                                                                                   | `3` / `4` / `3`                                                                                              |
   | `escalationBeats` / `climaxSetPieces`       | `3` / `1`                                                                                  | `4` (`Act I–III`) / `1–2`                                                                                         | `5` (`Act I–IV`) / `2`                                                                                       |
   | `maxAssetPlaces` / `maxAssetHolders`        | `3`                                                                                        | `4`                                                                                                               | `6`                                                                                                          |

2. **Graph-First Stage Schemas**:
   - **Stage 1 (`situation`)**: `{ title, summary, throughline, coldOpen, initialSituation, primaryObjective, hiddenTruth, midpointTurn, assets }`.
   - **Stage 2 (`cast` + spatial/faction subgraph)**:
     - `keyLocations[i]`: `{ name, act?: 1..4, isEntry?: boolean, connectsTo: string[], gatedBy?: string, description, hazard, relation, leverage, dilemma }`
     - `npcs[i]`: `{ name, operatesAt: string, opposes: string, role, agenda, goal, tactic, secret, leverage, dilemma }`
     - _Stage 2 Graph Check_: `>= 1` ungated `isEntry` location; undirected/directed connectivity across `keyLocations` via `connectsTo`; every `operatesAt` matches an established `keyLocations` name; every `opposes` matches another `npcs` name; `>= minDistinctAgendas` distinct agendas.
   - **Stage 3 (`consequences` + clue/resolution completion)**:
     - `discoveries[i]`: `{ title, text, foundAt: string[], opens: string, involves: string[] }`
     - `threats[i]`: `{ title, text, escalates: string, involves: string[] }`
     - `climaxSetPieces[i]`: `{ title, location: string, situation, dynamicElements, stakes, involves: string[] }`
     - `escalationBeats[i]`: `{ phase, trigger, consequence, involves: string[] }`
     - `complications[i]`, `rewards[i]`, `outcomes[i]`, `hooks[i]`
     - _Stage 3 Full Graph Check_:
       - Every `foundAt`, `opens`, and `climaxSetPieces[i].location` resolves to an established Stage 1–2 node.
       - **Lock-Before-Key (`G \ {L}`)**: If location `L` has `gatedBy`, at least one discovery with `opens = L` (or NPC with leverage over `L`) is reachable from `situation` without visiting `L`.
       - **Crucible Redundancy**: Each `climaxSetPieces[i].location` is reachable via `>= 2` incoming paths/unlocks (`connectsTo` routes + `discoveries.opens`) whenever `keyLocations.length >= 3`.

### Failure, Edge & Cancellation Paths

- **Graph softlock / isolated island / missing entry**: `checkCast` returns `hard` errors when `keyLocations` is disconnected or all entry nodes are gated; `checkConsequences` returns `hard` errors when a gated Crucible's unlocking clue `foundAt` lives inside the gated Crucible itself (`key-behind-lock`), naming the cycle so `runCheckedStage` repairs it.
- **Chokepoint warning / repair**: Single-route bottleneck into the Crucible triggers targeted `soft` repair in Stage 2/3 (`add an alternate route or second discovery opening "${crucible}"`) and surfaces as a non-blocking `AdventureGraphValidationWarning` in `validateAdventureGraph`.
- **Legacy Markdown without `adventureGraph`**: `generateAdventureGraphTopology` calls `buildScenarioGraphFromMarkdown` (matching named places/NPCs in `Connections`, `Clues`, and `Outcomes` text) before falling back to positional edges, keeping all existing `adventure-graph-generator.test.ts` cases green.
- **Solo-play clamp & spoiler boundary**: `coldOpen` + `initialSituation` and `primaryObjective` are bounded `<= 550` chars on sentence boundaries; `selectAdventureForPlay` strips indented sub-bullets from `playerVisible.startingLocations`.
- **Fallback & cancellation**: Unrecoverable stage failure falls back to one-pass → graph-first `generateAdventureLocal` (`aiFallback: true`); `AbortSignal` aborts cleanly via `throwIfAborted`.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Scale, Graph Topology & Solo-Play Secrecy Tests (TDD)** — Create `packages/generator-engine/src/adventure/adventure-scale.test.ts` and `packages/generator-engine/src/adventure/adventure-scenario-graph.test.ts` testing BFS reachability, `G \ {L}` lock-before-key softlock rejection, Crucible multi-path redundancy, signed `opposes` faction web, and Phase 2 `act`/`tier`/`detailState` node metadata. Add `adventure-play-selection.test.ts` regressions proving zero sub-bullet spoiler leakage into `playerVisible.startingLocations` and `Hidden Truth` population in `gmOnly.truth`.
- [ ] **Task 2: Scale Module, Scenario Graph Engine, Local Graph-First Builder & Play Selection Fix** — Implement `adventure-scale.ts`, `adventure-scenario-graph.ts`, `adventure-local-builder.ts`, `adventure-local-renderer.ts`, `PublicGeneratorOutput.adventureGraph`, backward-compatible updates in `public-adventure.ts`, and `adventure-play-selection.ts`. Expand `public-adventure.test.ts`.
- [ ] **Task 3: Graph-First Staged Pipeline & Consistency Lock (TDD)** — Add tests in `adventure-staged.test.ts` and `adventure-consistency.test.ts` covering scale range enforcement, `assets: []` acceptance, disconnected-map / key-behind-lock rejection & repair, 3-way faction opposition checks, and Stage 4 consistency revisions keeping graph links locked. Implement `adventure-staged-prompts.ts`, `adventure-staged-checks.ts`, `adventure-staged.ts`, `adventure-consistency.ts`, and update `apps/web/src/lib/services/seo/generator-engine-modules.test.ts`.
- [ ] **Task 4: Semantic Adventure Canvas, Graph Validator, Two-Column Layout & Showcase Draft (TDD)** — Add tests in `adventure-graph-generator.test.ts` (semantic edge rendering from `adventureGraph`, legacy markdown inference, `validateAdventureGraph` cycle/chokepoint warnings) and `generator-document-layout.test.ts` (`Escalation & Act Beats` + `Climax Crucible` promoted to `layout.content`; `Hidden Truth` + `Complications` + `Possible Outcomes` kept in `layout.lore`). Update `adventure-graph-types.ts`, `adventure-graph-generator.ts`, `adventure-graph-validator.ts`, `adventure-flow-layout.ts`, `generator-document-layout.ts`, and `ADVENTURE_DRAFT` in `generator-page-drafts.ts`.
- [ ] **Task 5: Impacted Verification & `codex-review` Gate** — Run all impacted tests, changed-file lint, `apps/web` `svelte-check`, `fallow:audit`, and `codex-review`.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
```
