# Specialist Adventure Node Hydration, Artwork Matching, Secrecy Split & Auto-Wired Vault Connections Mini-Spec (#6026)

> **Parent Epic**: #6025 (Ambitious Adventure Generator & Canvas Pipeline)
> **Dependencies**: Phase 1 (`specs/ambitious-adventure-generator/mini-spec.md` — `AdventureScenarioGraph`, 4-beat cards, `Hidden Truth`) and Phase 2 (`specs/ambitious-adventure-generator-phase-2/mini-spec.md` — `AdventureScenarioDocument`, `detailState: "detailed" | "horizon"`, `act`, `tier`, `use-adventure-canvas-expansion.svelte.ts`)

## 1. Specification (What & Why)

### Problem Statement

In `apps/web/src/lib/components/canvas/AdventureNode.svelte` (`handleCreateOrViewEntity`, lines 65–129), clicking **Create Entity** on an Adventure Canvas node currently runs a naive stub that:

1. **Leaks GM Secrets into Player-Facing Text**: Concatenates `nodeData.leverage`, `nodeData.dilemma`, and `nodeData.secret` straight into `entity.content` while leaving `entity.lore` `undefined`, which breaks `sanitizePlayerSafeEntity` (`packages/schema/src/visibility.ts`) and exposes spoilers during Guest publishing or player exports.
2. **Writes Invalid Entity Categories & Fails to Persist Links**: Maps `clue` to `"concept"` and `threat` to `"threat"` (neither exists in `DEFAULT_CATEGORIES` in `packages/schema/src/entity.ts`) instead of `"item"` / `"note"` / `"creature"` / `"character"`, offers no `"faction"` path for `"NPC / Faction"` nodes, omits R2 catalogue artwork and vector silhouettes, and assigns `nodeData.entityId = entityId` only on local component data without persisting the Canvas (`vault.saveCanvas`) or preserving links across Horizon re-layouts.
3. **Leaves Hydrated Entities Disconnected & Generic**: Produces bare-bones notes rather than domain-crafted cards (Character 6-Elements cards, Faction dossiers, Threat/BBEG sheets, player-safe Clue props, or Location entries), ignores incident `AdventureEdge` topology in Vault connections, and can collide `modalUIStore.openZenMode` with `openGeneratorWorkflowForEntity` during `handleLaunchDungeon`.

This feature upgrades node materialisation into a secrecy-safe, artwork-aware, AI + offline-capable hydration pipeline with single-node **"Hydrate to Vault"**, batch **"Materialize Act I to Vault"**, and idempotent auto-wired Vault relationships.

### Scope & Boundaries

- **In Scope**:
  - **Domain Hydration Planners & Secrecy Sanitizers (`packages/generator-engine/src/adventure/`)**:
    - Prompt builders, structured JSON parsers, secrecy splitters, and deterministic offline fallback builders for `npc` (Character Six-Elements Table Card OR Faction Dossier), `threat` (Villain/BBEG Character OR Monster/Creature), `clue` (player-shareable Tome / Relic / Handout as `"item"` or `"note"`), and `location` (Site / Location card with `"location"` type and `"dungeon"`/`"location"` kind).
    - Scenario context seeding from `genre`, resolved `themeId`, locked `hiddenTruth` / `midpointTurn`, full `AdventureNodeData`, and incident graph neighbours (`leads_to`, `requires`, `holds_clue`, `opposes`, `threatens`, `resolves_to`, `fears`).
    - Pure Vault connection planner (`planAdventureVaultConnections`) mapping incident `AdventureEdge`s onto deduplicated, secrecy-tagged Vault `Connection` operations.
  - **Secrecy Enforcement in Shared Visibility / Guest Export (`packages/schema/`, `packages/vault-engine/`)**:
    - Fix `GuestExporter.collectEntityRelationships` (`packages/vault-engine/src/services/GuestExporter.ts`) and `sanitizePlayerSafeEntity` (`packages/schema/src/visibility.ts`) so `conn.hidden === true` connections (such as `holds_clue` and `requires`) never leak into exported Guest bundles even when both endpoint entities are player-visible.
  - **Artwork & Silhouette Resolution (`apps/web/src/lib/services/adventure/`)**:
    - Player-safe cue projection and matching via `defaultArtworkCatalogue` + `selectIllustration` + `resolveEntitySilhouette` (`@codex/adventure-artwork-engine`), attaching `illustrationId` and `silhouette` without ever feeding `secret`, `leverage`, `dilemma`, `agenda`, `tactic`, or `hiddenTruth` into artwork cue matching.
  - **Canvas Hydration Service, Hook & UI (`apps/web/src/lib/`)**:
    - `AdventureNodeHydrationService` (DI service) + `useAdventureNodeHydration.svelte.ts` (Svelte 5 Runes controller with `AbortSignal`, progress state, stale `entityId` recovery, `vault.saveCanvas` persistence, and auto-wiring).
    - Updated `AdventureNode.svelte`, `AdventureNodeDrawer.svelte` (kind override toggles, **"Hydrate to Vault"** / **"Open Vault Entry"** CTA, Horizon guard), `AdventureCanvasBatchAction.svelte` (mounted in `CanvasHUD.svelte` for **"Materialize Act I to Vault"** with progress and cancel button), `CanvasWorkspace.svelte` typed Svelte context, and preserving `entityId` / hydration metadata across Phase 2 Horizon re-layouts.
- **Out of Scope**:
  - Adding new R2 image assets, modifying `ArtworkAssetSchema` to invent `"item"`/`"faction"` asset types, or downloading external HTTPS URLs into `entity.image`.
  - Modifying Phase 1 / Phase 2 outline generation semantics, Horizon expansion prompts, Solo Adventure Mode's turn reducer (`packages/adventure-engine/`), or `EntityNode.svelte` card layouts.
  - Hydrating `detailState: "horizon"` nodes into incomplete Vault entities (Horizon sketches must be expanded first; batch Act I materialisation ignores `horizon` nodes and `situation`/`outcome` framing nodes).
  - Auto-hydrating during initial public generator creation before the user opens Canvas or chooses to materialise nodes.

### Acceptance Criteria

- [ ] **Strict Player-Safe `content` vs. GM-Only `lore` Split**:
  1. Hydrating any `npc`, `threat`, `clue`, or `location` (both AI and deterministic local fallback) places zero occurrences of `secret`, `leverage`, `tactic` / Active Move, `dilemma`, `hazard`, `agenda`, `escalates`, `opens`, `gatedBy`, `hiddenTruth`, `midpointTurn`, `Knowledge & Secrets`, `Why they are dangerous`, or author-deception/meta hooks inside `entity.content`.
  2. All GM operational material (`Secret`, `Leverage`, `Active Move`, `Dilemma`, `Agenda`, `Escalation`, `Set-Piece / Hazard`, `GM Interpretation` + `Unlocks / Opens`, and tie-ins to `hiddenTruth`) resides exclusively in `entity.lore`.
  3. Calling `GuestExporter.export(...)` and `sanitizePlayerSafeEntity(...)` on a vault containing hydrated Adventure Canvas entities strips `lore` completely and excludes any `conn.hidden === true` connections (`holds_clue`, `requires`), producing zero secret or clue-location spoilers in guest entities or `relationships`.
  4. Fixing the legacy fallback on `situation`/`outcome` nodes (if clicked directly) also writes valid types (`"event"` / `"note"`, never `"concept"` or `"threat"`) and keeps `secret`/`leverage`/`dilemma`/`hiddenTruth` in `lore`.
- [ ] **Specialist Node Hydration & Classification**:
  1. `npc` auto-detects **Faction Dossier** (`type: "faction"`) from organisation/plural cues (`guild`, `syndicate`, `cult`, `order`, `council`, `company`, `watch`, `covenant`, `clan`, `house`, `cartel`, `faction`, `alliance`, `circle`, or role phrasing) or falls back to **Character Six-Elements Table Card** (`type: "character"`), with `Knowledge & Secrets` relocated from `public-npc-table-card`'s `content` section into `lore`. Users can override `character` vs. `faction` in `AdventureNodeDrawer.svelte` before hydrating.
  2. `threat` auto-detects **Monster / Creature** (`type: "creature"`) vs. **Villain / BBEG** (`type: "character"`, `kind: "villain"`) from creature cues vs. named mastermind/boss cues (with drawer override), keeping observable signs / reputation in `content` and escalation tracks + weakness + GM tactics in `lore`.
  3. `clue` produces a player-shareable **Handout / Tome / Relic** (`type: "item"` for physical relics/keys/artefacts or `"note"` for letters/ledgers/maps/handouts, defaulting heuristically with drawer toggle), placing only inspectable physical description and in-world excerpt/text in `content` while putting GM interpretation, truth/deception checks, `opens` gate unlocks, and `hiddenTruth` links in `lore`. Defaults `clue` and `threat` to `visibility: "hidden"` (with a visibility toggle in the drawer) so unpublished secrets stay veiled by default while keeping `content` safe even once revealed.
  4. `location` creates `type: "location"` (`kind: "dungeon"` when `canLaunchDungeon` or delve cues apply, else `"location"`), placing sensory lead and observable architecture/inhabitants in `content` and `Set-Piece / Hazard`, `Leverage`, `Dilemma`, `gatedBy`, and `climaxSetPiece` in `lore`. Clicking **Dungeon Builder** when unhydrated hydrates cleanly with `{ openOnComplete: false }` so Zen Mode never collides with `openGeneratorWorkflowForEntity`.
- [ ] **AI + Deterministic Offline Context Seeding**:
  - Both AI hydration and deterministic offline fallback receive scenario `genre`, resolved `themeId`, `lockedTruth.hiddenTruth` / `midpointTurn`, all node fields, and adjacent node summaries (`title`, `type`, `role`, edge relation) so outputs weave neighbour references cleanly without copying `hiddenTruth` into `content`.
  - When `useAI` is `false`, `discoveryPolicyStore.aiDisabled` is `true`, or AI returns invalid/unreachable output (non-abort), hydration falls back deterministically (`aiFallback: true`) with structured specialist prose and an informational notice.
- [ ] **R2 Catalogue Artwork & Silhouette Matching**:
  - Player-visible cues only (no `secret`/`lore`/`hiddenTruth`) resolve `illustrationId` via `defaultArtworkCatalogue` + `selectIllustration` for `npc` (`character` -> `"npc"`), `threat` (`creature` -> `"creature"`, `villain` -> `"npc"`), and `location` (`"location"`), plus `resolveEntitySilhouette` (`silhouette`) across all entity types (including `faction` and `clue` `item`/`note` where `ArtworkAssetSchema` has no catalogue category).
  - Never stores external HTTPS URLs in `entity.image`; falls back cleanly offline to `seedArtwork` and deterministic `silhouette`.
- [ ] **Single-Node & Batch Act I Hydration + Stale/Horizon Guards**:
  - Single-node **"Hydrate to Vault"** works from both `AdventureNode.svelte` and `AdventureNodeDrawer.svelte`, updates `nodeData.entityId` + `entityCategory` in `logic.nodes`, persists via `vault.saveCanvas`, and updates `Open Vault Entry` / `View Entity` immediately. Clicking **View Entity** / **Hydrate to Vault** when `nodeData.entityId` references a deleted entity clears the dangling reference and re-hydrates instead of opening a broken modal.
  - Unexpanded `detailState: "horizon"` nodes show a clear disabled/informational guard rather than creating under-detailed stubs; batch **"Materialize Act I to Vault"** in the HUD processes only detailed Act I `location`/`npc`/`clue`/`threat` nodes (defaulting missing `act` to Act I on non-horizon canvases), skips nodes with already-valid `entityId`s, shows live progress (`Hydrating X / Y...`), supports `AbortSignal` cancellation without corrupting already-saved entities, and handles empty/guest canvases safely.
  - Horizon expansion (`mergeExpandedFlowGraph` in Phase 2) preserves existing `entityId`, `entityCategory`, and `hydrationKindOverride` values onto matching node IDs / titles and re-runs connection wiring.
- [ ] **Idempotent Auto-Wired Vault Relationship Graph**:
  - Whenever a node receives or recovers an `entityId`, inspects all incident `AdventureEdge`s (`leads_to`, `requires`, `holds_clue`, `opposes`, `threatens`, `resolves_to`, `fears`) against `logic.edges`. For every incident neighbour whose `entityId` exists in `vault.entities`, creates missing connections via `vault.addConnection` with human-readable labels and marks spoiler edges (`holds_clue`, `requires`) `hidden: true` via `vault.setConnectionHidden`.
  - Deduplicates strictly against existing `sourceEntity.connections` `(target, type, normalizedLabel)` so repeated single/batch runs never duplicate entries in `vaultEntities.addConnection`.
- [ ] **Guest Restriction & Constitution XIV**:
  - `vault.isGuest` hides/blocks all hydration and batch materialisation controls cleanly. All new/modified modules stay under 400 lines (trigger 500), isolating orchestration out of `CanvasHUD.svelte` (607 lines) and `public-adventure.ts`.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

Following **Constitution I (Library-First)**, **II (TDD)**, **VIII (Dependency Injection)**, and **XIV (Bounded Responsibility)**, all specialist prompt construction, local card rendering, secrecy sanitisation, kind detection, and connection planning live in framework-free `packages/generator-engine/src/adventure/`, while Svelte 5 UI and Vault/OPFS/IndexedDB persistence remain in thin `apps/web` services and hooks.

- **Schema & Guest Secrecy Guard (`packages/schema/`, `packages/vault-engine/`)**:
  - `packages/schema/src/visibility.ts`: Update `sanitizePlayerSafeEntity` (~15 lines net) to strip any `connections` entry with `conn.hidden === true` when `entity.connections` is present.
  - `packages/vault-engine/src/services/GuestExporter.ts`: Update `collectEntityRelationships` (line 99) to filter `!conn.hidden` alongside `Boolean(conn.target) && includedEntityIds.has(conn.target)`.
- **Domain Engine Modules (`packages/generator-engine/src/adventure/`)** _(all `< 320` lines each)_:
  - `adventure-graph-types.ts`: Extend `AdventureNodeData` with optional hydration fields:
    - `hydrationKindOverride?: AdventureHydrationKind` (`"character" | "faction" | "creature" | "villain" | "item" | "note" | "location"`)
    - `hydratedAt?: number`
    - `hydratedVisibility?: "visible" | "hidden"`
  - `adventure-node-hydration-types.ts` _(new, ~130 lines)_: Contracts for `AdventureHydrationKind`, `AdventureHydrationNeighborContext`, `AdventureNodeHydrationContext`, `HydratedAdventureEntityDraft` (`entityType`, `kind`, `visibility`, `title`, `summary`, `content`, `lore`, `labels`, `publicCues`, `aiFallback`), `AdventureHydrationWarning`.
  - `adventure-node-hydration-secrecy.ts` _(new, ~180 lines)_: Deterministic secrecy sanitizer & section splitter:
    - `stripForbiddenNpcTableCardSecrets(content, lore)` (relocates `- **Knowledge & Secrets**: ...` and GM advice from `public-npc-table-card` output into `lore`).
    - `splitTomeToPlayerHandout(tomeOutput, nodeContext)` (keeps physical form + in-world excerpt in `content`; relocates author interpretation, `Adventure Hooks`, `opens` unlock, and `hiddenTruth` tie to `lore`).
    - `assertPlayerContentLeakFree(draft, sensitiveTerms)` + `extractPlayerVisibleVisualCues(node, genre, themeId)` (strictly excludes `secret`, `leverage`, `dilemma`, `agenda`, `tactic`, `hazard`, `gatedBy`, `hiddenTruth`, `midpointTurn` from both `content` and artwork cue extraction).
  - `adventure-node-hydration-prompts.ts` _(new, ~240 lines)_:
    - Reuses `buildTableCardSystemInstruction` (`public-npc-table-card`), `buildFactionPrompt` / faction table guidance (`public-faction`), `buildVillainPrompt` (`public-villain`), `buildCreaturePrompt` (`public-creature`), `buildTomePrompt` / `buildMinorMagicItemPrompt` (`public-tome` / `public-minor-magic-item`), and `buildSettlementPrompt` (`public-settlement`) wrapped with Adventure Scenario neighbour context + strict JSON output contract `{ title, summary, content, lore, labels, publicCues }` separating player-facing `content` from GM-only `lore`.
  - `adventure-node-hydration-local.ts` _(new, ~260 lines)_:
    - Deterministic offline builders calling `resolveNpc` + `generateNpcTableCardLocal`, `generateFactionLocal`, `generateVillainLocal`, `generateCreatureLocal`, `generateTomeLocal` / `generateMinorMagicItemLocal`, and `generateSettlementLocal`, seeded deterministically from `node.id + node.title + genre` and enriched with neighbour links + locked `hiddenTruth` (placed strictly in `lore`).
  - `adventure-node-hydration.ts` _(new, ~250 lines)_:
    - `inferAdventureHydrationKind(node)`: deterministic classifier for `npc` (`character` vs. `faction` via regex cues `/(?:guild|syndicate|cult|order|council|company|watch|covenant|clan|house|cartel|faction|alliance|circle|league|crew|cartel)/i`), `threat` (`creature` vs. `villain`), `clue` (`item` vs. `note`), and `location` (`location`).
    - `collectNodeHydrationContext(node, canvasNodes, canvasEdges, scenarioDoc, fallbackThemeId)`
    - `hydrateAdventureNodeDraft(context, options)`: orchestrates AI (`complete`, `signal`), JSON validation, secrecy split sanitization, leak guard, and deterministic offline fallback (`aiFallback: true`).
  - `adventure-vault-connections.ts` _(new, ~160 lines)_:
    - `PlannedVaultConnection`: `{ sourceEntityId, targetEntityId, type, label, hidden }`
    - `planAdventureVaultConnections(nodes, edges, existingEntities)`: maps incident edges for hydrated endpoints, resolves human-readable labels and directionality, sets `hidden: true` on `holds_clue` and `requires`, verifies both entities exist in `existingEntities`, and filters out duplicates matching existing `sourceEntity.connections`.
- **Web Artwork, Service & State Hooks (`apps/web/src/lib/`)**:
  - `apps/web/src/lib/services/adventure/adventure-node-artwork.ts` _(new, ~120 lines)_:
    - DI wrapper accepting `catalogue` (`defaultArtworkCatalogue` by default) to resolve `{ illustrationId?: string; silhouette: string }` using player-safe `publicCues` only (`selectIllustration` for `"npc"`, `"creature"`, `"location"`, plus `resolveEntitySilhouette` for all types including `"faction"`, `"item"`, `"note"`).
  - `apps/web/src/lib/services/adventure/adventure-node-hydration-service.ts` _(new, ~240 lines)_:
    - Constructor-injected service (`vault`, `canvasRegistry`, `artworkResolver`, `runModel`, `isAIAllowed`, `clock`).
    - Exposes `hydrateNode(canvasId, nodeId, options)` and `materializeActOne(canvasId, options)`:
      1. Rejects when `vault.isGuest` or target node `detailState === "horizon"`.
      2. Checks dangling `entityId` (if `node.data.entityId` is set and `!vault.entities[node.data.entityId]`, clears the stale ID so re-hydration proceeds).
      3. Resolves `HydratedAdventureEntityDraft` (AI + fallback) + `{ illustrationId, silhouette }`.
      4. Calls `vault.createEntity(draft.entityType, draft.title, { content, lore, kind, visibility, labels, illustrationId, silhouette })` (noting `VaultEntityEditing.createEntity` preserves default stat sheet templates automatically for categories like `character`/`creature`).
      5. Writes `entityId`, `entityCategory`, `hydratedAt`, `hydratedVisibility` back onto `logic.nodes` (or canvas node), updates `vault.canvases[canvasId]` + `canvasRegistry.canvases[canvasId]`, and calls `vault.saveCanvas(canvasId)`.
      6. Calls `planAdventureVaultConnections(...)` over the updated node graph and applies missing links via `vault.addConnection` + `vault.setConnectionHidden` (for `hidden: true` edges), returning `{ entityId, createdConnections, aiFallback }`.
  - `apps/web/src/lib/components/canvas/hooks/use-adventure-node-hydration.svelte.ts` _(new, ~180 lines)_:
    - Svelte 5 Runes controller owning `$state` for `hydratingNodeIds` / `batchProgress: { done: number; total: number; currentTitle: string } | null`, `isBatchRunning`, `lastError`, `AbortController`, and `requestToken`.
    - Exports `hydrateNode(nodeId, options?)`, `viewOrHydrateNode(nodeData, options?)`, `materializeActOne()`, `updateNodeHydrationPreference(nodeId, patch)`, and `abort()`.
    - Provides typed Svelte context via `adventure-canvas-context.ts` (`setAdventureCanvasActions` / `getAdventureCanvasActions`) so `AdventureNode.svelte` consumes live hydration & Phase 2 expansion actions inside `<SvelteFlow>` without breaking prop-based unit tests (`onCreateEntity` / `onHydrateNode` / `onExpandHorizon` props stay intact).
  - Phase 2 continuity patch in `apps/web/src/lib/components/canvas/hooks/use-adventure-canvas-expansion.svelte.ts` _(~15 lines)_:
    - Add `preserveHydratedNodeLinks(previousNodes, nextNodes)` inside `mergeExpandedFlowGraph` so expanding Horizon nodes never drops previously persisted `entityId` / `entityCategory` / `hydrationKindOverride` fields, and re-invoke `wireHydratedAdventureConnections` when newly detailed edges connect two hydrated nodes.
- **UI Components (`apps/web/src/lib/components/canvas/`)**:
  - `AdventureNode.svelte`: Replace inline `handleCreateOrViewEntity` with context/prop-backed `viewOrHydrateNode(nodeData, { openOnComplete: true })` (fixing `"concept"`/`"threat"` types, secret leak, and `openOnComplete: false` inside `handleLaunchDungeon`). Show hydrated indicator badge + spinner while hydrating, disable/warn on `horizon` nodes, and hide creation CTA when `effectiveIsGuest`.
  - `AdventureNodeDrawer.svelte`: Add **Vault Hydration** section (`hydrationKindOverride` segmented selector for `npc` [`Character` / `Faction`], `threat` [`Villain / BBEG` / `Creature`], `clue` [`Item / Relic` / `Note / Handout`], visibility default toggle for `clue`/`threat`, **"Hydrate to Vault"** / **"Open Vault Entry"** CTA, inline busy/error feedback, Horizon prerequisite hint).
  - `AdventureCanvasBatchAction.svelte` _(new, ~90 lines)_ + minimal prop wiring in `CanvasHUD.svelte` _(keep `CanvasHUD.svelte` < 625 lines; extract instead of editing HUD inline)_:
    - Shown when `isAdventureCanvas && !vault.isGuest`.
    - Computes remaining detailed Act I hydrable nodes (`act === 1 || act === undefined` and `detailState !== "horizon"` and `!validEntityId`).
    - Renders **"Materialize Act I to Vault"** button, live progress pill (`Materializing 2/4…`) with **Cancel** button, and `"Act I in Vault"` settled state once complete.

### Data Contracts & Edge-to-Connection Mapping

1. **Node Type -> Vault Entity & Artwork Mapping**:

   | Adventure Node            | Specialist Generator Base                  | Override Options                                      | Vault `type` / `kind`                                      | Default `visibility` | Artwork Source (`selectIllustration` / Silhouette)                        |
   | ------------------------- | ------------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------- |
   | `npc` (Person)            | `public-npc` (`table-card`) + secret strip | `character` (default unless faction cues) / `faction` | `"character"` / `undefined`                                | `"visible"`          | `type: "npc"` -> `illustrationId` + `silhouette`                          |
   | `npc` (Faction)           | `public-faction`                           | `faction` / `character`                               | `"faction"` / `undefined`                                  | `"visible"`          | `null` R2 -> `resolveEntitySilhouette` (`silhouette`)                     |
   | `threat` (BBEG)           | `public-villain`                           | `villain` / `creature`                                | `"character"` / `"villain"`                                | `"hidden"`           | `type: "npc"` -> `illustrationId` + `silhouette`                          |
   | `threat` (Creature)       | `public-creature`                          | `creature` / `villain`                                | `"creature"` / `undefined`                                 | `"hidden"`           | `type: "creature"` -> `illustrationId` (if monster anchor) + `silhouette` |
   | `clue` (Document / Relic) | `public-tome` or `public-minor-magic-item` | `note` / `item`                                       | `"note"` or `"item"` / `"clue-handout"`                    | `"hidden"`           | `null` R2 -> `resolveEntitySilhouette` (`silhouette`)                     |
   | `location`                | `public-settlement` / delve site formatter | `location`                                            | `"location"` / `canLaunchDungeon ? "dungeon" : "location"` | `"visible"`          | `type: "location"` -> `illustrationId` + `silhouette`                     |

2. **`AdventureEdgeType` -> Vault `Connection` Mapping (`adventure-vault-connections.ts`)**:

   | `AdventureEdge.type` | Vault `type`   | Human-Readable `label`                                    | `hidden` Flag | Notes                                                                      |
   | -------------------- | -------------- | --------------------------------------------------------- | ------------- | -------------------------------------------------------------------------- |
   | `leads_to`           | `"related_to"` | `edge.label \|\| "leads to"`                              | `false`       | Navigational scene/site link                                               |
   | `requires`           | `"related_to"` | `edge.label ? "requires: " + edge.label : "requires"`     | `true`        | Spoilers lock-before-key dependency; hidden from player graph/guest export |
   | `holds_clue`         | `"owns"`       | `edge.label ? "holds clue: " + edge.label : "holds clue"` | `true`        | Prevents revealing unfound clue locations in player graph/guest export     |
   | `opposes`            | `"enemy"`      | `edge.label \|\| "opposes"`                               | `false`       | Signed faction/NPC opposition                                              |
   | `threatens`          | `"enemy"`      | `edge.label \|\| "threatens"`                             | `false`       | Threat pressure against site/NPC                                           |
   | `fears`              | `"related_to"` | `edge.label \|\| "fears"`                                 | `false`       | Behavioural leverage/tension                                               |
   | `resolves_to`        | `"related_to"` | `edge.label \|\| "resolves to"`                           | `false`       | Wired only if outcome node has an existing `entityId`                      |
   - **Note on `VaultConnectionRouting`**: Because `VaultConnectionRouting.familyAlias` (`apps/web/src/lib/stores/vault/connection-routing.ts`) only intercepts when both endpoints are `"character"` AND `label` matches a family term, explicit labels above (`"opposes"`, `"leads to"`, `"holds clue: ..."`) pass cleanly without unintended family redirects (edge labels containing freeform `"sibling"`/`"parent"` are preserved or skipped cleanly).
   - **Deduplication Key**: Normalize existing connections on `sourceEntity` by `${conn.target}::${conn.type.toLowerCase()}::${(conn.label ?? "").trim().toLowerCase()}` before calling `vault.addConnection`. When `hidden: true`, call `vault.setConnectionHidden(sourceEntityId, targetEntityId, type, true)`.

3. **UI & Design Tokens**:
   - Strictly Svelte 5 Runes (`$state`, `$derived`, `$effect`, `$props`, `setContext`/`getContext`).
   - Tailwind 4 semantic tokens only: `bg-theme-surface`, `bg-theme-bg`, `border-theme-border`, `text-theme-text`, `text-theme-muted`, `text-theme-primary`, `bg-theme-primary`, `text-theme-on-primary`, `border-theme-danger/40`, `bg-theme-danger/10`.
   - Iconify classes only (never `lucide-svelte`): `icon-[lucide--sparkles]`, `icon-[lucide--layers]`, `icon-[lucide--external-link]`, `icon-[lucide--shield-alert]`, `icon-[lucide--loader-circle]`, `icon-[lucide--castle]`, `icon-[lucide--x]`.

### Key Technical Decisions & Tradeoffs

- **Decision 1 — Typed Svelte Context + Prop Fallback for `AdventureNode.svelte`**: `@xyflow/svelte`'s `<SvelteFlow>` instantiates `AdventureNode` from `canvas-flow-registry.ts` without forwarding custom workspace hooks. Providing `setAdventureCanvasActions` from `CanvasWorkspace.svelte` lets every canvas node invoke `useAdventureNodeHydration` (and Phase 2 expansion) cleanly, while preserving optional `onHydrateNode` / `onCreateEntity` / `onExpandHorizon` props so isolated component tests remain zero-ceremony.
- **Decision 2 — Store `illustrationId` + `silhouette` Instead of Direct Image Downloads**: Existing Vault rendering (`VaultArt`, `LibraryPicture`, `DetailImage`, `defaultArtworkCatalogue`) already resolves `illustrationId` against R2 (`/api/artwork-catalogue`) and automatically falls back offline to bundled `seedArtwork`. Resolving `illustrationId` + `silhouette` at hydration time avoids slow image-fetch queues in `VaultEntityEditing`, guarantees offline functionality, and prevents private artwork snapshots from leaking into `entity.image`.
- **Decision 3 — Enforce `hidden: true` Edge Filtering in `GuestExporter` & `sanitizePlayerSafeEntity`**: Today `world-briefing-tools.ts` and `label-suggestions.ts` skip `conn.hidden`, but `GuestExporter.collectEntityRelationships` does not. Fixing both `GuestExporter` and `sanitizePlayerSafeEntity` prevents `holds_clue` and `requires` edges from appearing in exported player graphs even after GMs toggle `clue` handouts visible.
- **Decision 4 — Extract `AdventureCanvasBatchAction.svelte` Out of `CanvasHUD.svelte`**: `CanvasHUD.svelte` is already 607 lines (above Constitution XIV's 500-line trigger). Mounting one dedicated child component keeps `CanvasHUD.svelte` diff minimal (`~12` lines).

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - Single click (**"Hydrate to Vault"** on a node or inside `AdventureNodeDrawer.svelte`): generates secrecy-split specialist content + artwork/silhouette, calls `vault.createEntity`, stores `entityId` on the node, calls `vault.saveCanvas`, wires deduplicated connections to adjacent already-hydrated entities, and opens Zen Mode (unless `{ openOnComplete: false }` from **Dungeon Builder**).
  - Batch click (**"Materialize Act I to Vault"**): hydrates detailed Act I `location` -> `npc` -> `clue` -> `threat` nodes sequentially with live counter, saving each hydrated `entityId` immediately and wiring edges incrementally as adjacent endpoints obtain `entityId`s.
- **Negative / Error Paths**:
  - **Dangling `entityId` (deleted entity in Vault)**: If `nodeData.entityId` is set but `!vault.entities[nodeData.entityId]`, clear the stale link automatically, inform the user calmly, and re-hydrate a fresh entity rather than opening an empty Zen Mode view.
  - **Unexpanded `detailState: "horizon"` node**: Clicking hydrate notifies `"Expand this Horizon sketch before materializing it to your Vault"` (single-node) and skips Horizon nodes during batch Act I materialisation.
  - **AI fails / invalid JSON / leak check fails / `useAI === false` / `discoveryPolicyStore.aiDisabled`**: Non-abort failures retry zero or one time with sanitization, then fall back to deterministic `hydrateAdventureNodeLocal` (`aiFallback: true`), guaranteeing leak-free structured output offline.
  - **Dungeon Launch Collision Fix**: `handleLaunchDungeon` passes `{ openOnComplete: false }` when auto-hydrating an unlinked `location`, so `modalUIStore.openZenMode` never steals focus from `modalUIStore.openGeneratorWorkflowForEntity(entityId, "dungeon-generator")`.
- **Cancellation & Concurrency Edge Cases**:
  - **Batch Cancellation (`AbortSignal` / Unmount)**: `useAdventureNodeHydration.abort()` aborts the active `AbortController` between or inside awaits (`throwIfAborted`). Entities already created and saved via `vault.saveCanvas` before cancellation remain intact and auto-wired; the remaining nodes stay unhydrated with partial-completion feedback.
  - **Double-Click / Concurrent Hydration Guard**: Per-node `hydratingNodeIds` set + global `isBatchRunning` flag prevent duplicate `vault.createEntity` calls if a user clicks rapidly across the node badge, drawer CTA, and batch toolbar.
  - **Guest Session (`vault.isGuest`)**: All hydration triggers and batch actions stay hidden/no-op in Guest sessions.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Engine Hydration, Secrecy & Connection Tests (TDD — Red Phase)**
  - Create `packages/generator-engine/src/adventure/adventure-node-hydration.test.ts`: cover `npc` (`character` vs. auto-detected `faction`), `threat` (`villain` vs. `creature`), `clue` (`item` vs. `note`), `location`, `lockedTruth.hiddenTruth` + neighbour seeding, zero secret leakage (`assertPlayerContentLeakFree`), `public-npc-table-card` `Knowledge & Secrets` stripping, `public-tome` interpretation stripping, AI fallback to local deterministic builders, and `AbortSignal` cancellation.
  - Create `packages/generator-engine/src/adventure/adventure-vault-connections.test.ts`: verify edge-to-connection mapping (`leads_to`, `requires`, `holds_clue`, `opposes`, `threatens`, `resolves_to`, `fears`), `hidden: true` tagging for `holds_clue`/`requires`, skipping missing/unhydrated targets, and zero duplicates when re-run idempotently.
  - Extend `packages/schema/src/visibility.test.ts` and `packages/vault-engine/src/services/GuestExporter.test.ts`: assert `conn.hidden === true` connections are stripped from `sanitizePlayerSafeEntity` and `GuestExporter.export(...)` `relationships` even when both endpoints are visible.
- [ ] **Task 2: Schema, GuestExporter, & Generator-Engine Domain Modules**
  - Update `packages/schema/src/visibility.ts` and `packages/vault-engine/src/services/GuestExporter.ts` to filter `!conn.hidden`.
  - Add hydration metadata fields to `packages/generator-engine/src/adventure/adventure-graph-types.ts`.
  - Implement `adventure-node-hydration-types.ts`, `adventure-node-hydration-secrecy.ts`, `adventure-node-hydration-prompts.ts`, `adventure-node-hydration-local.ts`, `adventure-node-hydration.ts`, and `adventure-vault-connections.ts`.
- [ ] **Task 3: Artwork Resolver, Web Hydration Service & Cross-Layer Contract Test (TDD)**
  - Create `apps/web/src/lib/services/adventure/adventure-node-artwork.test.ts` and implement `adventure-node-artwork.ts` (verifying R2 `illustrationId` matching for `npc`/`creature`/`location`, offline `seedArtwork` fallback, `silhouette` fallback for `faction`/`clue`, and proving `secret`/`hiddenTruth` never affect selected art).
  - Implement `apps/web/src/lib/services/adventure/adventure-node-hydration-service.ts`.
  - Add a **real cross-layer secrecy & connection contract test** (`apps/web/src/lib/services/adventure/adventure-node-hydration-contract.test.ts`): run `generateAdventureLocal` -> `generateAdventureGraphTopology` -> `AdventureNodeHydrationService.materializeActOne` (against real `vaultEntities` mutation functions & mock persistence/artwork) -> verify persisted `entityId`s on Canvas nodes, deduplicated Vault `connections` + `hidden: true` on `holds_clue`/`requires`, `GuestExporter.export(...)` + `sanitizePlayerSafeEntity` producing **zero** `secret`, `leverage`, `dilemma`, `hiddenTruth`, or hidden clue-location leaks in the compiled guest bundle.
- [ ] **Task 4: Canvas Hydration Hook, Context & Horizon Continuity (TDD)**
  - Create `apps/web/src/lib/components/canvas/hooks/use-adventure-node-hydration.test.ts` covering single-node hydration, `{ openOnComplete: false }` dungeon flow, stale `entityId` recovery, Horizon guard, batch Act I progress + `AbortSignal` cancellation mid-batch, and Guest guard.
  - Implement `adventure-canvas-context.ts` and `use-adventure-node-hydration.svelte.ts`.
  - Update Phase 2 `use-adventure-canvas-expansion.svelte.ts` (`preserveHydratedNodeLinks`) so Horizon re-layout retains `entityId` / overrides and re-runs connection wiring.
- [ ] **Task 5: UI Components (`AdventureNode`, `AdventureNodeDrawer`, `AdventureCanvasBatchAction`, `CanvasHUD`, `CanvasWorkspace`) (TDD)**
  - Extend `apps/web/src/lib/components/canvas/AdventureNode.test.ts` and add `AdventureNodeDrawer.test.ts` / `AdventureCanvasBatchAction.test.ts` (Svelte 5 semantic token & Iconify icon rendering, override toggles for `character`/`faction` & `villain`/`creature` & `item`/`note`, no modal collision on Dungeon Builder launch, batch button progress + cancel, hidden in Guest mode).
  - Update `AdventureNode.svelte`, `AdventureNodeDrawer.svelte`, `CanvasEditorPanels.svelte`, `CanvasWorkspace.svelte`, `CanvasHUD.svelte`, and create `AdventureCanvasBatchAction.svelte`.
- [ ] **Task 6: Local Review (`codex-review`) & Verification Gate**
  - Inspect file lengths across all edited/created files against Constitution XIV (`< 500` lines), run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`), and run the impacted-only verification gate.

---

## 4. Verification Gate

> Only run impacted/changed checks (never run repo-wide `bun run test` or `bun run lint`).

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
