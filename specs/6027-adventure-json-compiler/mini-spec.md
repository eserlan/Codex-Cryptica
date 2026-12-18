# Adventure Scenario -> AdventureJsonV1 Compiler & Full-Module Play Mini-Spec (#6027)

> **Epic Context**: Sub-issue **3B** of Epic **#6025** (`feat(adventure-engine): compile AdventureScenarioDocument + AdventureScenarioGraph into validated AdventureJsonV1 package`).  
> **Branch Baseline**: Targets the combined Phase 1 (`specs/ambitious-adventure-generator/mini-spec.md`) and Phase 2 (`specs/ambitious-adventure-generator-phase-2/mini-spec.md`) scenario output contracts on top of `AdventureJsonV1` in `@codex/adventure-engine`.

---

## 1. Specification (What & Why)

### Problem Statement

Phase 1 and Phase 2 generate richly structured, scale-matched adventures — `AdventureScenarioDocument` (`lockedTruth`, `locations`, `npcs`, `threats`, `discoveries`, `escalationBeats`, `climaxSetPieces`, `complications`, `rewards`, `outcomes`, `hooks`, `prepMode: "full" | "horizon"`) and `AdventureScenarioGraph` (`act`, `tier`, `detailState: "detailed" | "horizon"`) — yet Solo Adventure Mode only receives a 600-character markdown clamp through `selectAdventureForPlay` (`packages/generator-engine/src/adventure-play-selection.ts`). Players cannot export a generated adventure as a portable `AdventureJsonV1` module or launch a full, hash-pinned `AdventureSession.sourcePackage` playthrough with scene graph progression, structured actors/locations, discoverable clues, escalation pressures, and guaranteed GM-only secrecy isolation.

### Scope & Boundaries

- **In Scope**:
  - **Pure Deterministic Compiler (`compileAdventureToJsonV1`)** in `@codex/adventure-engine` (`packages/adventure-engine/src/adventure-json/compiler/`), exporting deterministic sync build (`compileAdventureJsonV1Sync`) and full async hash-verified compilation (`compileAdventureToJsonV1`):
    1. **Phase 2 Primary Input**: `AdventureScenarioDocument` + `AdventureScenarioGraph`, handling both `prepMode: "full"` and `prepMode: "horizon"` (gracefully compiling unexpanded `detailState: "horizon"` nodes with accurate `epistemicStatus`, explicit `unresolved` notices, and zero broken references or invented lore).
    2. **Phase 1 & Canvas Fallback Inputs**: `PublicGeneratorOutput` (`content`, `lore`, optional `adventureGraph`) when `adventureScenario` is absent (for Phase 1 drafts, legacy Vault Notes, and in-app `CampaignGeneratorService` drafts), plus optional `AdventureCanvasDocument` node/edge overrides when compiling from Adventure Canvas.
    3. **Guaranteed Contract Compliance**: Every compiled package passes `validateAdventureJson`, `preflightAdventureJson`, and `computeAdventureJsonHash`, maintains strict `visibility: "gm-only"` / `fieldVisibility` isolation matching `gm-leak-harness.ts`, and links records into scene/location/actor IDs so `retrieveAdventureJsonContext` surfaces relevant GM and player context turn-by-turn.
  - **Export & Full-Module Play Flows (`apps/web/`)**:
    1. **`Export .v1.json`**: Instant client-side `.adventure.v1.json` download via `downloadText` (`apps/web/src/lib/utils/download.ts`) across `/generators/adventure-generator`, `/generators/adventure-idea-generator`, the in-app generator modal (`CampaignGeneratorModal.svelte`), and Adventure Canvas (`CanvasWorkspace.svelte`) — works offline and in Guest mode.
    2. **`Save & Play Full Module`**: Compiles to `AdventureJsonV1`, persists the immutable package under `.codex/adventures/packages/<hash>.json` via `adventurePackageRepository.saveApprovedJson` (`saveApprovedAdventureJson`), refreshes `AdventurePackageLibrary`, and launches Solo Adventure Mode preloaded via `AdventureStartDraft.fromPackage(pkg, hash)` so the created `AdventureSession` pins `sourcePackage` (`{ packageId, version, formatVersion: "adventure-json/v1", hash }`).
    3. **Cross-Route Public Handoff (`PendingAdventurePackageService`)**: Safe `localStorage`-backed handoff (`__codex_pending_adventure_package`) carrying a compiled module from marketing routes (`/generators/adventure*`) to `(app)/adventure`, with Guest/no-Vault protection and active-session conflict resolution (`AdventurePackageHandoffConflict.svelte`).
  - **Acyclic Package Boundary**: Zero circular dependencies between `@codex/adventure-engine` and `generator-engine`.
  - **User Help Documentation (Constitution VII)**: Short plain-English section in `apps/web/src/lib/content/help/adventure-generator.md` covering `.v1.json` export and **Save & Play Full Module**.
- **Out of Scope**:
  - Modifying `selectAdventureForPlay` quick-start behaviour (`AdventurePlayAction` keeps its `"Play with Oracle (Quick Start)"` flow intact for fast, unpinned rumour-style runs).
  - Adding LLM calls during compilation (compilation MUST be 100% deterministic, offline, and free of invented lore).
  - Modifying `AdventureJsonV1Schema`, `validator.ts`, or `AdventureSession` persistence formats (`CURRENT_ADVENTURE_SCHEMA_VERSION` and package JSON Schema v1 stay unchanged).
  - Auto-creating Vault entities from compiled actors/locations on launch (users may continue using the existing `AdventureCreatureImportDialog` on saved packages).
  - Creating any new public SEO/discovery route (Constitution XIII).

### Acceptance Criteria

- [ ] **Deterministic Phase 2 Compilation**: Given any valid Phase 2 `AdventureScenarioDocument` + `AdventureScenarioGraph` (across `One-Shot`, `Short Arc`, and `Campaign Arc`, in both `prepMode: "full"` and `prepMode: "horizon"`), `compileAdventureToJsonV1` produces a deterministic `AdventureJsonV1` package and identical SHA-256 `hash` across repeated runs (zero volatile timestamps or random UUIDs).
- [ ] **Phase 1 & Canvas Fallback Compilation**: Given a Phase 1 `PublicGeneratorOutput` + `adventureGraph` (or markdown-only `content` + `lore` without `adventureScenario`, or an `AdventureCanvasDocument`), `compileAdventureToJsonV1` extracts locations, actors/factions, threats, clues, hidden truth, midpoint turn, escalation beats, climax set-pieces, hooks, and endings without requiring LLM repair or external network access.
- [ ] **Unexpanded Horizon Grace & Zero Invented Lore**: Any `detailState: "horizon"` node compiles cleanly without dangling references, `UNRESOLVED_REFERENCE`, `SELF_REFERENCE`, `UNREACHABLE_SCENE`, or `DEAD_END_CYCLE`. Horizon-derived records carry `epistemicStatus: "inferred"` (or `"unresolved"` when sketch fields are empty) plus a corresponding `unresolved[]` item (`code: "HORIZON_NODE_UNEXPANDED"`, or `"UNKNOWN_SCENE_PROGRESSION"` when a source graph leaves a scene genuinely disconnected), without inventing unauthored plot prose or DC checks.
- [ ] **Validator, Preflight & Hash Gate**: Every compiled `AdventureJsonV1` package passes `AdventureJsonV1Schema.safeParse`, `validateAdventureJson(pkg).ok === true`, `preflightAdventureJson(JSON.stringify(pkg)).status === "valid"`, and `computeAdventureJsonHash(pkg)` without errors.
- [ ] **GM-Only Secrecy & Retrieval Parity**: Passing a compiled package through `collectGmOnlyStrings` + `assertNoGmLeak` (`apps/web/src/lib/stores/oracle/tests/gm-leak-harness.ts`) confirms that `hiddenTruth`, `midpointTurn`, NPC `secret`s, GM `leverage`/`dilemma`, `escalationBeats`, `complications`, `"secretly critical"` asset importance, clue `reveals`, ending descriptions/conditions, and horizon `stakes` are strictly guarded (`secrets[]` with `visibility: "gm-only"`, inherently GM-only `clues[].reveals` / `rumours[].truth`, or `fieldVisibility` set to `"gm-only"`) and NEVER leaked into `premise.*` or `"player-visible"` summary fields. `retrieveAdventureJsonContext(pkg, { focusSceneId: pkg.scenes[0].id })` surfaces the opening scene, connected exits, initial clues, actors, and relevant `secrets[]` (`relatedEntityIds`).
- [ ] **Export `.v1.json` Flow**: Clicking **"Export .v1.json"** on `/generators/adventure-generator`, `/generators/adventure-idea-generator`, in-app `CampaignGeneratorModal`, or Adventure Canvas downloads `<slug>.adventure.v1.json` conforming to `AdventureJsonV1` without requiring a Vault or AI.
- [ ] **Save & Play Full Module Flow**: Clicking **"Save & Play Full Module"**:
  - From `/generators/adventure*`: compiles, stores pending payload safely in `localStorage`, navigates to `/adventure`, calls `saveApprovedAdventureJson` once `vault.isInitialized` (with `configureAdventureRepository` ensured), refreshes `library`, and either preloads `AdventureStartDraft.fromPackage(pkg, hash)` (when no active session is running) or surfaces `AdventurePackageHandoffConflict` (when an active session exists). In Guest mode, prevents Vault writes and offers `.v1.json` download or local-Vault instruction while retaining pending payload until dismissed.
  - From `CampaignGeneratorModal`: keeps existing quick-start working (`Play with Oracle (Quick Start)`), exposes `Export .v1.json` + `Save & Play Full Module`, saves directly to `adventurePackageRepository.saveApprovedJson`, navigates to `/adventure`, and rejects cleanly in Guest mode or when `aiDisabled` is active.
  - From Adventure Canvas (`isAdventureCanvas`): compiles current canvas/metadata, exposes `Export .v1.json` (always) and `Save & Play Full Module` (non-Guest only) with double-click / concurrency guards.
- [ ] **Acyclic Dependencies & Constitution XIV**: `@codex/adventure-engine` introduces zero dependency on `generator-engine`, all new files remain `< 300` lines, and existing files over 500 lines (`GeneratorOutputCard.svelte`, `SEOGeneratorLayout.svelte`, `CanvasHUD.svelte`, `adventure-runtime.ts`) receive zero or `< 15` lines of structural delegation.

---

## 2. Technical Plan (How & Where)

### Package Boundary Decision (Acyclic Monorepo DAG)

Inspecting `packages/adventure-engine/package.json` and `packages/generator-engine/package.json` confirms neither workspace package currently depends on the other (`apps/web` and `packages/ai-engine` depend on both):

- **`@codex/adventure-engine` dependencies**: `@codex/adventure-artwork-engine`, `@codex/runtime`, `chronology-engine`, `pdfjs-dist`, `zod`.
- **`generator-engine` dependencies**: `@codex/oracle-engine`, `@codex/runtime`, `@codex/stat-sheet-engine`, `schema`, `zod`.

To keep dependency flow strictly **acyclic** and avoid widening cross-package rebuild fan-out:

1. **All compilation logic lives in `@codex/adventure-engine`** (`packages/adventure-engine/src/adventure-json/compiler/`), exported from `@codex/adventure-engine` via `src/adventure-json/index.ts`.
2. `@codex/adventure-engine` **never imports `generator-engine`**. Instead, `compiler/types.ts` defines a self-contained, framework-free structural input contract (`CompilableAdventureScenarioDocument`, `CompilableAdventureGraph`, `CompilableLegacyAdventureOutput`, `CompilableAdventureCanvasDocument`) matching Phase 2's `AdventureScenarioDocument` + `AdventureScenarioGraph` and Phase 1's `PublicGeneratorOutput` subset.
3. Because TypeScript uses structural typing, callers in `apps/web` (or cross-package tests) pass `output.adventureScenario`, `output` (`PublicGeneratorOutput`), or `AdventureCanvasDocument` directly into `compileAdventureToJsonV1` with compile-time safety enforced by TypeScript without adding any dependency edge between `@codex/adventure-engine` and `generator-engine`.
4. To prevent stale drift if Phase 2 changes `AdventureScenarioDocument` field names, a cross-package contract test in `apps/web/` (which imports both `generator-engine` and `@codex/adventure-engine`) executes `generateAdventureLocal` -> `compileAdventureToJsonV1` -> `validateAdventureJson` -> `preflightAdventureJson` -> `retrieveAdventureJsonContext` -> `assertNoGmLeak` against real generator outputs.

---

### Deterministic Compiler Architecture (`packages/adventure-engine/src/adventure-json/compiler/`)

Decomposed under `packages/adventure-engine/src/adventure-json/compiler/` so every file remains well under 300 lines (Constitution XIV):

- `compiler/types.ts` _(~150 lines)_:
  - Structural input types: `CompilableAdventureScenarioDocument`, `CompilableAdventureGraph`, `CompilableLocationCard`, `CompilableNpcCard`, `CompilableThreatCard`, `CompilableDiscoveryCard`, `CompilableEscalationBeat`, `CompilableClimaxSetPiece`, `CompilableHorizonSketch`, `CompilableLegacyMarkdownInput`, `CompilableCanvasInput`.
  - Options & output types: `AdventureCompileOptions` (`packageId?`, `version?`, `author?`, `systemName?`, `targetParty?`, `sourceTitle?`, `sourceUrl?`, `sourceDocumentHash?`), `CompileAdventureFailureReason`, `CompiledAdventureJsonResult` (`{ ok: true; package: AdventureJsonV1; hash: string; canonicalJson: string; preflight: AdventurePreflightReport; warnings: string[] } | { ok: false; reason: CompileAdventureFailureReason; preflight: AdventurePreflightReport; errors: AdventureJsonValidationError[] }`).
- `compiler/id-allocator.ts` _(~120 lines)_:
  - Pure deterministic `slugifyIdPart(raw, maxLen)` + FNV-1a 32-bit hex fallback so arbitrary titles (even non-ASCII or short strings) become valid `/^[a-zA-Z0-9_-]{3,64}$/` identifiers with zero `Math.random()` / `crypto.randomUUID()`.
  - `ScopedIdAllocator`: guarantees global ID uniqueness across all 11 `ENTITY_COLLECTIONS` (`loc-`, `actor-`, `faction-`, `scene-`, `enc-`, `clue-`, `rumour-`, `item-`, `secret-`, `ending-`, `unresolved-`), deduplicating collisions deterministically (`-2`, `-3`, …) and recording canonical name -> ID and source nodeId -> ID lookup indexes.
  - `NameIndex`: normalized case-insensitive + trimmed lookup (`resolveLocationId`, `resolveActorId`, `resolveSceneId`, `resolveAnyEntityId`) rejecting self-references automatically before emitting any relation field.
- `compiler/extract-from-markdown.ts` _(~220 lines)_:
  - Used when `adventureScenario` is absent (Phase 1 `PublicGeneratorOutput` with `content`/`lore` and optional `adventureGraph`, or legacy Notes).
  - Parses markdown headings (`## Initial Situation` + `**Cold Open:**`, `## Primary Objective`, `## Key Locations` + 4-beat sub-bullets, `## Key NPCs & Factions` + 4-beat sub-bullets, `## Threats & Antagonists`, `## Clues & Discoveries`, `### Hidden Truth & Midpoint Turn`, `### Escalation & Act Beats`, `### Climax Crucible`, `### Complications & Escalating Pressures`, `### Rewards & Stakes`, `### Possible Outcomes`, `### Adventure Hooks`, plus `[Horizon — Act N]` compact bullets if rendered).
  - Merges `adventureGraph` edges (`leads_to`, `requires`, `holds_clue`, `opposes`, `threatens`, `resolves_to`) and node metadata (`act`, `tier`, `detailState`, `gatedBy`, `agenda`, `horizon`) so Phase 1 topology is preserved accurately without inventing prose.
- `compiler/extract-from-canvas.ts` _(~130 lines)_:
  - Normalizes `AdventureCanvasDocument` (`nodes`, `edges`, `metadata.adventureScenario`, optional linked Note `content`/`lore`) into `CompilableAdventureScenarioDocument` when compiling directly from Adventure Canvas, applying user Canvas edits (renamed titles, edited node descriptions/secrets/leverages, added `leads_to`/`requires`/`holds_clue`/`opposes` edges, or Canvas-expanded nodes) cleanly on top of any attached `adventureScenario`.
- `compiler/map-world.ts` _(~230 lines)_:
  - Compiles `factions`, `locations` (with deduplicated `connections[]` + `travelConditions[]` derived from `connectsTo`/`gatedBy`/`horizon.gate`), `actors` (`kind`, `role`, `motivation`, `factionId`, `locationId`), and `items` (from `lockedTruth.assets`), enforcing `fieldVisibility` and GM secrecy extraction (`secrets[]` fragments collected cleanly).
- `compiler/map-narrative.ts` _(~250 lines)_:
  - Compiles `scenes` (`scenes[0]` opening entry scene + topologically ordered location/climax scenes + cycle-safe `branches`), `clues` (`foundAt`, `opens`, `reveals`), `encounters` (`threats` + `climaxSetPieces`, guaranteed `alternativeSolutions` schema compliance), `rumours` (`hooks`), `endings` (`outcomes` + rewards), `secrets` (`hiddenTruth`, `midpointTurn`, NPC/location GM notes, `escalationBeats`, `complications`, horizon `stakes`, `"secretly critical"` asset notes), and `unresolved` (`HORIZON_NODE_UNEXPANDED`, `UNKNOWN_SCENE_PROGRESSION`).
- `compiler/compile.ts` _(~180 lines)_:
  - Implements `compileAdventureJsonV1Sync(input, options)` and async `compileAdventureToJsonV1(input, options)`.
  - Runs the post-compile player-safety sanitizer (scrubbing verbatim GM secret clauses if accidentally echoed in input `summary`/`premise`/`hook`), runs `validateAdventureJson` + `preflightAdventureJson` + `computeAdventureJsonHash`, and returns `CompiledAdventureJsonResult`.
- `compiler/index.ts` _(~25 lines)_: Barrel exporting public compiler API, wired into `packages/adventure-engine/src/adventure-json/index.ts`.

---

### Exact Field Mapping & Validator Invariants

#### 1. Root Metadata, Premise & Source

| `AdventureJsonV1` Field | Source Input                                                                                                | Normalization & Rules                                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `formatVersion`         | Literal `"adventure-json/v1"`                                                                               | Fixed constant `ADVENTURE_JSON_V1_FORMAT_VERSION`.                                                                                                                                                             |
| `id`                    | `options.packageId` or derived from `title`                                                                 | Normalized to `/^[a-zA-Z0-9_-]{3,64}$/` (fallback `"adv-" + fnv1aHex(title)` if slug < 3 chars). Excluded from entity ID collisions.                                                                           |
| `title`                 | `scenario.title` / `output.title`                                                                           | Trimmed, clamped to `1..200` chars (`AdventureJsonV1Schema` limit). Fallback `"Untitled Adventure"`.                                                                                                           |
| `version`               | `options.version ?? "1.0.0"`                                                                                | Validated against strict `SEMVER_RE` (`"1.0.0"` default).                                                                                                                                                      |
| `description`           | `scenario.summary`                                                                                          | Sanitized against GM secrets (`hiddenTruth`, `midpointTurn`, NPC `secret`). Omitted if empty.                                                                                                                  |
| `premise.background`    | `lockedTruth.coldOpen` + `lockedTruth.initialSituation`                                                     | Joined cleanly (`\n\n`). Never contains `hiddenTruth`, `midpointTurn`, `climaxSetPieces`, `complications`, or NPC secrets.                                                                                     |
| `premise.hook`          | `lockedTruth.primaryObjective` (+ sanitized opening prompt or `hooks[0]` only if `primaryObjective` absent) | Player-facing immediate inciting call. Fallback `description` or `"Uncover the crisis unfolding at the starting location."` when legacy input lacks objective prose.                                           |
| `premise.theme`         | `[genre, archetype, scale, throughline?]`                                                                   | Non-empty trimmed strings; excludes any string overlapping GM secrets.                                                                                                                                         |
| `premise.tone`          | `scenario.tone`                                                                                             | Optional trimmed string when non-empty.                                                                                                                                                                        |
| `source`                | `{ title, authors: [author], url?, documentHash? }`                                                         | `title` >= 1 char; omit `source.documentHash` unless explicitly supplied in `options.sourceDocumentHash` so `computeAdventureJsonHash(pkg)` is deterministic and non-circular.                                 |
| `system`                | `{ name: options.systemName ?? "System-Agnostic TTRPG", targetParty? }`                                     | Included with clean non-empty `name`; optional `targetParty` when supplied.                                                                                                                                    |
| `extensions`            | `extensions["com.codexcryptica.scenario"]`                                                                  | Structural metadata only: `{ version: 1, prepMode, scale, genre, archetype, themeId, horizonRecordIds }`. Zero volatile timestamps (`updatedAt`/`timestamp` omitted so hashes deduplicate!) and zero GM prose. |

#### 2. World Collections (`factions`, `locations`, `actors`, `items`)

- **`factions[]`**:
  - Extracted from distinct `npcs[].agenda` values and `horizon.factionOwner` labels across the scenario.
  - `id`: `faction-<slug>`.
  - `name`: Faction / agenda title.
  - `summary`: Neutral player-safe presence summary (`"${name} operates within ${title}"` or non-secret agenda label).
  - `goals`: Derived from member `npc.goal`s; guarded with `fieldVisibility: { goals: "gm-only", ...(hasSecretMemberMoves ? { description: "gm-only" } : {}) }`.
  - `dispositionTowardsParty`: Derived only if stated; omitted otherwise (never invented).
  - `visibility`: `"player-visible"` when associated with Act I / detailed named factions, `"gm-only"` ONLY if never mentioned in any player-visible text (guarding against `gm-leak-harness` guarded-name collisions).
  - `epistemicStatus`: `"explicit"` when directly authored in `npcs[].agenda`, `"inferred"` when consolidated from `horizon.factionOwner`.
- **`locations[]`**:
  - Ordered entry locations first (`isEntry` / `act === 1` without `gatedBy`), then core, then crucible (`isCrucible` / highest act).
  - `id`: `loc-<slug>`.
  - `name`, `summary`: Player-facing sensory setting from `loc.description` (or neutral Act `N` Horizon location intro if `detailState === "horizon"` and `loc.description` is empty — keeping `horizon.stakes` / `dilemma` / `leverage` OUT of `summary`).
  - `description`: Optional `loc.hazard` / `loc.role` / `loc.relation` plus `loc.leverage` & `loc.dilemma` when detailed. When `description` includes `leverage` or `dilemma`, set `fieldVisibility: { description: "gm-only" }` so players only read `summary` while the GM receives tactical leverage & dilemmas.
  - `connections[]`: Mapped from `loc.connectsTo[]` -> `{ targetLocationId, description, travelConditions? }`:
    - Target resolved strictly via `NameIndex.resolveLocationId`; unresolved strings or self-targets (`targetId === loc.id`) are skipped (recording an `unresolved` entry only if no valid location target exists and `loc` is orphaned).
    - If target location has `target.gatedBy` or `target.horizon?.gate`, attach `travelConditions: ["Gated by: " + gate]`.
  - `visibility`: `"player-visible"` (late-act hidden stakes/dilemmas stay protected in `fieldVisibility: { description: "gm-only" }` and `secrets[]`, preventing `gm-leak-harness` collisions when `connections` or `scenes` name connected places).
  - `epistemicStatus`: `"explicit"` (`detailState === "detailed"`), `"inferred"` (`detailState === "horizon"` with sketch), `"unresolved"` (no prose).
  - `sourceRef`: `{ section: "Key Locations", anchor: loc.id }`.
- **`actors[]`**:
  - Each `AdventureNpcCard` compiles to an `AdventureJsonActor` (`kind: "character"`):
    - `id`: `actor-<slug>`.
    - `name`: `npc.name`.
    - `summary`: Concise public role/tell (`npc.role` and non-secret `npc.relation`), strictly scrubbed of `npc.secret`, `npc.leverage`, `npc.dilemma`, and `npc.tactic` / `horizon.stakes`.
    - `description`: Public mannerisms/presence (or Act `N` horizon sketch note if unexpanded).
    - `role`: `npc.role`.
    - `motivation`: Combined `npc.agenda`, `npc.goal`, `npc.tactic`, and `opposes` friction (`"Opposes ${targetNpc}"`).
    - `factionId`: Matched compiled `factionId` (never self-referencing).
    - `locationId`: Matched compiled `locId` resolved from `npc.operatesAt` (omitted cleanly if unmapped so `UNRESOLVED_REFERENCE` is impossible).
    - `visibility`: `"player-visible"` for Act I / named public actors (and any actor whose name appears in visible location/scene text), with `fieldVisibility: { motivation: "gm-only", role: "gm-only" }` whenever motivation encodes active plot tactics/agendas so player views never leak GM schemes! Actors existing strictly inside concealed late-act `gm-only` encounters whose names do not appear in player-visible text may use `visibility: "gm-only"`.
    - `epistemicStatus`: `"explicit"` (`detailed`) | `"inferred"` (`horizon`) | `"unresolved"`.
    - `sourceRef`: `{ section: "Key NPCs & Factions", anchor: npc.id }`.
- **`items[]`**:
  - Each `lockedTruth.assets[]` entry (`{ name, status, place, heldBy }`):
    - `id`: `item-<slug>`.
    - `name`: `asset.name`.
    - `summary`: Player-neutral item summary (`asset.status.toLowerCase() === "secretly critical"` MUST NOT appear verbatim in player-visible `summary`! Emit `"Key scenario object located in play."` cleanly instead, and record true status in `secrets[]`).
    - `description`: Full `status` + custody context (`fieldVisibility: { description: "gm-only" }` when `"secretly critical"`).
    - `locationId` / `actorId`: Resolved cleanly via `NameIndex`.
    - `visibility`: `"player-visible"`, `epistemicStatus`: `"explicit"`.

#### 3. Narrative, Graph, Clues, Encounters & Secrecy Collections

- **`scenes[]`** _(Critical: `scenes[0]` = Entry Scene, full BFS reachability, zero `DEAD_END_CYCLE`)_:
  1. **`scenes[0]` (`scene-opening`)**: Synthesized Opening Scene from `lockedTruth.coldOpen` (`readAloud`) and `lockedTruth.initialSituation` (`summary`), `locationId` pointing to the primary unlocked entry location (`isEntry`), `visibility: "player-visible"`, `epistemicStatus: "explicit"`. Always first in `pkg.scenes` (`entrySceneId(pkg)`).
  2. **Location Scenes (`scene-loc-<slug>`)**: One scene per compiled location in topological BFS order from entry locations -> core -> crucible.
     - For `detailed` locations: `summary` from player-safe location intro, `body` from environmental/hazard framing (never GM secrets/leverage), `conditions` (if `gatedBy`, marked `fieldVisibility: { conditions: "gm-only" }` if revealing a hidden gate), `visibility: "player-visible"`, `epistemicStatus: "explicit"`.
     - For `horizon` locations (`detailState === "horizon"`): `summary` built from `horizon.hook` (never `horizon.stakes`), `conditions` carrying `horizon.gate` when defined (`fieldVisibility: { conditions: "gm-only" }`), `visibility: "player-visible"`, `epistemicStatus: "inferred"`.
  3. **Climax Crucible Scene(s) (`scene-climax-<slug>`)**: Compiled for each `climaxSetPieces[]` item targeting its `setPiece.location` (with `branches: []` so climax resolution is always a valid terminal exit scene in `validateMandatorySceneCycles`!). Marked `fieldVisibility: { body: "gm-only", conditions: "gm-only" }` (or `visibility: "gm-only"` ONLY if its title is not echoed in visible location text; if `visibility: "gm-only"`, mark `epistemicStatus: "explicit"` and verify reachability from `scenes[0]` via parent scene branch!).
  4. **Branch Generation & Cycle-Free Reachability Guarantee**:
     - `scenes[0].branches` connects to every unlocked entry location scene (`isEntry` / `act === 1` without `gatedBy`), plus any `adventureGraph` edge `{ from: "situation", type: "leads_to" | "resolves_to" }` targeting a scene.
     - Each location scene `A` adds `branches` for `loc.connections` (`targetSceneId`), `adventureGraph` `leads_to`/`resolves_to` edges, and transitions from a Crucible location scene to its `scene-climax-*` scene.
     - **Dead-End Cycle Rule (`validateMandatorySceneCycles`)**: Compute BFS hop depth from `scenes[0]` over candidate branches; set `optional: true` on any lateral/backward/exploration branch (`depth(to) <= depth(from)`) and on branches between non-terminal hub scenes so no cycle can ever consist solely of mandatory edges (`optional !== true`), while terminal Climax / leaf scenes have `branches: []`. This mathematically guarantees zero `DEAD_END_CYCLE` errors on arbitrary bidirectional or cyclic maps.
     - **Reachability Rule (`validateSceneReachability`)**: Run compiler-internal BFS from `scenes[0].id`. If any scene `S` (`index > 0`) remains unreachable (for example, an orphaned custom Canvas cluster without an incoming path from `situation`), NEVER fabricate a missing `branch`; emit one `unresolved` record with `{ code: "UNKNOWN_SCENE_PROGRESSION", relatedEntityId: S.id, epistemicStatus: "unresolved" }`, satisfying `validator.ts` verbatim (`!progressionUnknown.has(scene.id)`).
- **`clues[]`**:
  - Each `AdventureDiscoveryCard` -> `AdventureJsonClue`:
    - `id`: `clue-<slug>`.
    - `text`: Observable discovery (`disc.title` + observable portion of `disc.text`, or Horizon `hook` when `detailState === "horizon"`).
    - `reveals`: GM significance (`disc.text` causal meaning, `disc.horizon?.stakes`, or `"Opens path/leverage toward ${disc.opens}"`). **Inherently GM-only** (`INHERENTLY_GM_ONLY_FIELDS.clues`); explicitly set `fieldVisibility: { reveals: "gm-only", ...(horizonOrGated ? { leadTargetId: "gm-only" } : {}) }`.
    - `placedLocationId` / `placedActorId` / `placedSceneId`: Resolved deterministically from `disc.foundAt` + `disc.involves`; `placedSceneId` links to the corresponding location scene (or `scenes[0].id` if entry discovery) so `retrieveAdventureJsonContext` surfaces it in play.
    - `leadTargetId`: Resolved entity ID matching `disc.opens` (omitted if unmapped or self-referential so `UNRESOLVED_REFERENCE` / `SELF_REFERENCE` never occur).
    - `visibility`: `"player-visible"`, `epistemicStatus`: `"explicit"` (`detailed`) | `"inferred"` (`horizon`).
- **`encounters[]`**:
  - **Threats (`threats[]`)**: `id: "enc-" + slug`, `title`, `description` (`threat.text`, with escalation trigger appended or guarded via `fieldVisibility: { conditions: "gm-only" }`), `locationId` + `sceneId` (resolved from `threat.involves` -> actor's `operatesAt` or mentioned location, fallback `scenes[0].id` when scenario-wide pressure), `actorIds` (all resolved involved actors), `conditions: threat.escalates ? ["Escalation: " + threat.escalates] : undefined`, `alternativeSolutions` (strict `{ method, description, socialBypassOfCombat? }[]` derived ONLY from grounded `leverage` on involved locations/NPCs, or `[]` when none is stated — zero invented solutions!), `visibility: "player-visible"` (with `fieldVisibility: { conditions: "gm-only", alternativeSolutions: "gm-only" }`, or `"gm-only"` for horizon-only hidden threats whose title doesn't appear in player-visible fields).
  - **Climax Set-Pieces (`climaxSetPieces[]`)**: `id: "enc-climax-" + slug`, `title` (`setPiece.title`), `locationId` + `sceneId` (Climax scene), `description` (`situation` + `dynamicElements` + `stakes`), `actorIds` (from `involves`), `conditions` (`["Climax Crucible (Act " + setPiece.act + ")"]`), `alternativeSolutions` (grounded from outcomes/leverage or `[]`), `visibility: "gm-only"` (never leaked prematurely at start of session), `epistemicStatus: detailState === "horizon" ? "inferred" : "explicit"`.
- **`rumours[]`**:
  - Each `hooks[]` entry -> `AdventureJsonRumour`:
    - `id: "rumour-" + slug`, `text`, `truth: "unverified"` (never invent `"true"`/`"false"`), `sourceLocationId: scenes[0].locationId`, `visibility: "player-visible"`, `fieldVisibility: { truth: "gm-only" }`, `epistemicStatus: "inferred"`.
- **`endings[]`**:
  - Each `outcomes[]` entry -> `AdventureJsonEnding`:
    - `id: "ending-" + slug`, `title` (parsed heading before `:` if present, else `"Ending " + (i + 1)`), `description` (outcome + grounded `rewards` attribution), `conditions` (derived from `primaryObjective` / climax completion), `fieldVisibility: { description: "gm-only", conditions: "gm-only" }`, `epistemicStatus: outcomesExplicit ? "explicit" : "inferred"`.
- **`secrets[]`** _(Every item strictly `visibility: "gm-only"`, `SecretSchema`-strict — NO `fieldVisibility` property)_:
  - Emitted from all GM-only scenario elements, each attaching grounded `relatedEntityIds` (deduplicated existing entity/scene IDs so `retrieveAdventureJsonContext` pulls secrets into active scene prompts!):
    1. `lockedTruth.hiddenTruth` (`relatedEntityIds: [scenes[0].id, ...entryLocationIds]`, `epistemicStatus: "explicit"`).
    2. `lockedTruth.midpointTurn` (`relatedEntityIds: [scenes[0].id, ...crucibleIds]`, `epistemicStatus: "explicit"`).
    3. Per-NPC GM truths: non-empty `npc.secret`, `npc.leverage`, `npc.dilemma` (`relatedEntityIds: [actorId, ...(locationId ? [locationId] : [])]`).
    4. Per-Location GM pressures: non-empty `loc.leverage`, `loc.dilemma` (`relatedEntityIds: [locId, sceneId]`).
    5. Per-Asset hidden truth: `"secretly critical"` status + true custodian (`relatedEntityIds: [itemId, ...]`).
    6. `escalationBeats[]`: `"Escalation (${beat.phase}): Trigger — ${beat.trigger}. Consequence — ${beat.consequence}"` (`relatedEntityIds`: resolved `involves` IDs or `[scenes[0].id]`).
    7. `complications[]`: each pressure clock/complication (`relatedEntityIds`: matched entity IDs or `[scenes[0].id]`).
    8. Horizon GM stakes: each unexpanded `detailState === "horizon"` node's `horizon.stakes` (`relatedEntityIds: [compiledRecordId]`, `epistemicStatus: "inferred"`).
    9. `rewards[]`: guarded reward stakes when not exposed in player premise (`relatedEntityIds: [scenes[0].id]`).
- **`unresolved[]`**:
  - Unexpanded Horizon items (`detailState === "horizon"`): `{ id, code: "HORIZON_NODE_UNEXPANDED", message: "Act ${act} ${kind} \"${title}\" is a Horizon sketch; expand before detailed play if visited.", relatedEntityId, context: "prepMode=horizon; detailState=horizon", epistemicStatus: "unresolved" }`.
  - Any scene disconnected from `scenes[0]`: one `{ id, code: "UNKNOWN_SCENE_PROGRESSION", relatedEntityId: sceneId, epistemicStatus: "unresolved" }`.
  - Any broken reference in an arbitrary/edited Canvas input (e.g. a `connectsTo` or `gatedBy` label naming a non-existent place) is surfaced cleanly as `unresolved` (`code: "UNRESOLVED_LINK_TARGET"`) instead of failing validation or inventing a phantom entity.

#### 4. Secrecy Sanitizer & `gm-leak-harness` Alignment

`gm-leak-harness.ts` (`collectGmOnlyStrings`) collects every string on `"gm-only"` records, `secrets[].text`, `clues[].reveals`, `rumours[].truth`, and `"gm-only"` fields in `fieldVisibility`, then asserts none appear in player-visible transcripts, `visibleState`, `recap`, `pendingRoll`, or `summary` requests — **and** allows text only when it was already present on a `"player-visible"` field. Conversely, if a GM secret sentence or `"gm-only"` actor name is accidentally duplicated inside `premise.background`, `premise.hook`, `description`, or `"player-visible"` `locations[].summary` / `scenes[].summary`, a test or runtime leak check either skips guarding it (allowing spoilers into Turn 1!) or fails.

Therefore, `compile.ts` enforces two deterministic compile-time secrecy invariants:

1. **GM Clauses Never Enter Player Fields**: `premise.background`, `premise.hook`, `description`, and `"player-visible"` summaries strip any sentence matching `hiddenTruth`, `midpointTurn`, `npc.secret`, or `horizon.stakes` (normalized prefix/sentence check) and drop `"secretly critical"` tokens from player-visible asset summaries.
2. **Whole-Record `"gm-only"` Name Safety**: Before setting whole-record `visibility: "gm-only"` on any actor/location/faction/item, verify its `name` is not already mentioned in any `"player-visible"` field (`premise`, visible `locations`, `scenes`, `clues[].text`). If mentioned publicly, keep the record `"player-visible"` with sensitive fields redacted via `fieldVisibility: { ...: "gm-only" }` and `secrets[]`; otherwise mark the full record `"gm-only"`.

---

### UX, Download & Vault Package Flow (`apps/web/`)

To respect **Constitution XIV** (`GeneratorOutputCard.svelte` is `620` lines, `SEOGeneratorLayout.svelte` is `704` lines, `CanvasHUD.svelte` is `607` lines), all new UI logic sits in compact, bounded modules (`< 250` lines each):

#### 1. Shared Web Package Export & Handoff Services

- `apps/web/src/lib/services/adventure/compiled-adventure-package.ts` _(~120 lines)_:
  - Thin coordinator taking `{ output?, scenario?, canvas?, fallbackOptions? }`:
    1. Calls `compileAdventureToJsonV1(...)` cleanly.
    2. Maps preflight failure into user-readable validation feedback (never silently swallowing invalid state).
    3. `exportAdventurePackageFile(compiled)`: generates a safe kebab-case `<slug>.adventure.v1.json` filename and triggers browser download via existing `downloadText(JSON.stringify(compiled.package, null, 2), filename, "application/json")` (`apps/web/src/lib/utils/download.ts`).
- `apps/web/src/lib/services/adventure/pending-adventure-package.ts` _(~160 lines)_:
  - Constructor-injected service (`storage: StorageLike = browserStorage`, mirroring `PendingDelveTransferService` / `storage-errors.ts` with `MAX_ADVENTURE_JSON_BYTES` check).
  - Storage key: `PENDING_ADVENTURE_PACKAGE_KEY = "__codex_pending_adventure_package"`.
  - Schema: `{ version: 1, pkg: AdventureJsonV1, sourceSlug?: string }`.
  - Methods: `stage(pkg, sourceSlug?)`, `peek()`, `clear()`, and `consumeAndSaveToVault({ vaultId, saveApprovedJson, isGuest })`:
    - When `isGuest` is `true`: leaves the staged package intact (or surfaces `{ status: "guest-blocked", pkg }`) so the user can download `.v1.json` or sign in / open a local Vault without data loss.
    - When `!isGuest`: validates + saves via `saveApprovedJson(vaultId, pkg)`, clears `PENDING_ADVENTURE_PACKAGE_KEY` **only after** persistence resolves, and returns `{ status: "saved", package, hash, saveStatus }`.

#### 2. Surface 1 — Public Generators (`/generators/adventure-generator` & `/generators/adventure-idea-generator`)

- **`AdventureModuleActions.svelte`** _(~130 lines, `apps/web/src/lib/components/seo/AdventureModuleActions.svelte`)_:
  - Rendered inside `GeneratorPageOutputExtras.svelte` (`135` -> `~150` lines) whenever `slug === "adventure-generator" || slug === "adventure-idea-generator"`. (Avoids touching 620-line `GeneratorOutputCard.svelte` and 704-line `SEOGeneratorLayout.svelte`.)
  - Renders a cohesive card strip using Svelte 5 Runes, Tailwind 4 semantic tokens (`bg-theme-surface/50 border-theme-border text-theme-text bg-theme-primary text-theme-on-primary`), and Iconify utilities (`icon-[lucide--download]`, `icon-[lucide--play]`, `icon-[lucide--alert-circle]`):
    - **"Export .v1.json"** button: compiles current `output` (`output.adventureScenario` when present, or `output` Markdown/`adventureGraph`), downloads `<slug>.adventure.v1.json`, works completely offline and without any Vault/AI. Note: when `prepMode === "horizon"` and unexpanded Horizon nodes remain, displays a calm `text-xs` helper note (`"Includes Act I in full and Horizon sketches for Acts II–IV; expand acts first if you want full detail before export."`).
    - **"Save & Play Full Module"** primary CTA: compiles current `output`, validates (`ok`), stages via `pendingAdventurePackageService.stage(pkg, slug)`, unregisters stale dev service workers (`unregisterDevelopmentServiceWorkers`), and navigates to `/adventure` (`resolve("/(app)/adventure")`), matching `use-generator-handoffs.svelte.ts`. Disables both action buttons while compilation/navigation is in flight (`busy !== null`).
- **`AdventureSurface.svelte` Consumption (`(app)/adventure`)**:
  - Add a dedicated controller `apps/web/src/lib/components/oracle/adventure/adventure-pending-package.svelte.ts` _(~150 lines)_ instantiated alongside `imports`/`library` in `AdventureSurface.svelte` (adds only `~25` lines to `AdventureSurface.svelte`, keeping it under 430 lines).
  - Runs once `adventure && oracle.vault.isInitialized && !restoringActiveAdventure`:
    1. Note: `configureAdventureRepository(oracle.vault)` runs inside `configureAdventureSurfaceRuntime` inside `configureManager` (before `restoringActiveAdventure` resolves), guaranteeing `adventurePackageRepository` already has its Vault root resolver before consuming!
    2. **If `vault.isGuest`**: sets `pendingNotice = { kind: "guest-readonly", pkg }`, rendering a clear semantic banner on `/adventure` with **"Export .v1.json"** and **"Dismiss"** buttons without writing to OPFS.
    3. **If `!vault.isGuest`**: calls `pendingAdventurePackageService.consumeAndSaveToVault(...)`, refreshes `library.refresh(vaultId)`, and:
       - **No active `adventure.session`**: immediately opens the package start screen via `draft.fromPackage(saved.package, saved.hash)` (pre-filling title, premise, `sourcePackage` pin, and `startSceneId`, allowing character selection and respecting `startPrecheck` / `aiDisabled`).
       - **Active `adventure.session` already exists**: does NOT silently clobber the active playthrough! Shows `AdventurePackageHandoffConflict.svelte` _(~90 lines)_ inline above `AdventureFocusPlay` with:
         - **"Save to library & stay here"** (default safe dismiss; the compiled module is already saved in `ApprovedAdventurePackages`),
         - **"Archive active adventure & start new module"** (calls `await adventure.end()`, clears session cleanly, refreshes library, and invokes `draft.fromPackage(saved.package, saved.hash)`).

#### 3. Surface 2 — In-App Generator (`CampaignGeneratorModal.svelte` & `AdventurePlayAction.svelte`)

- Preserve `AdventurePlayAction.svelte`'s existing `selectAdventureForPlay` quick-start (`"Play with Oracle (Quick Start)"`), ensuring every existing test and quick-start expectation continues to pass unchanged.
- Extend `AdventurePlayAction.svelte` _(~121 -> ~190 lines)_ and wire a parallel `onplayfullmodule` / `onexportjson` callback in `CampaignGeneratorModal.svelte` (`~20` lines):
  - When `draft.sourceGeneratorId === "adventure"`:
    - Render **"Export .v1.json"** (visible even when `vault.isGuest` is true, so guest users inside the modal can still export valid `AdventureJsonV1`!).
    - Inside `!vault.isGuest`: alongside **"Play with Oracle (Quick Start)"**, render **"Save & Play Full Module"** (disabled when `aiDisabled` or `busy`).
    - Clicking **"Save & Play Full Module"** compiles `draft` (`adventureScenario` if present, else `content`/`lore`/`adventureGraph`), ensures `configureAdventureRepository(oracle.vault)`, calls `adventurePackageRepository.saveApprovedJson(vaultId, compiled.package)`, stages an in-memory/pending package handoff (`pendingAdventurePackageService.stageReadyStart(saved.package, saved.hash)` or staged key so `/adventure` opens `draft.fromPackage(saved.package, saved.hash)` directly without re-saving unnecessarily!), navigates to `/adventure`, and closes the modal (`close({ preserveSession: true })`).

#### 4. Surface 3 — Adventure Canvas (`CanvasWorkspace.svelte` & `CanvasHUD.svelte`)

- Add `apps/web/src/lib/components/canvas/hooks/use-adventure-canvas-package.svelte.ts` _(~130 lines)_ with constructor DI (`compileAdventureToJsonV1`, `saveApprovedJson`, `configureRepository`, `goto`, `downloadText`, `stagePendingPackage`):
  - Compiles `source.canvas` (`canvas.metadata?.adventureScenario`, current `logic.nodes`, `logic.edges`, plus linked `sourceEntity?.content`/`lore` when `sourceEntityId` exists) via `compileAdventureToJsonV1`.
  - `exportJson()` downloads `<canvas-slug>.adventure.v1.json` (works in Guest mode!).
  - `saveAndPlayFullModule()` checks `!vault.isGuest && vault.activeVaultId`, ensures `configureAdventureRepository(vault)`, persists via `adventurePackageRepository.saveApprovedJson(vaultId, pkg)`, stages `saved` handoff for `/adventure`, and navigates to `/adventure`.
- Mount a tiny dedicated component `CanvasAdventureModuleActions.svelte` _(~90 lines)_ in `CanvasHUD.svelte` (`~10` lines added inside `{#if onAddAdventureNode}` block) so `CanvasHUD.svelte` stays within its current footprint while giving Canvas authors one-click **"Export .v1.json"** and **"Save & Play Full Module"** actions.

---

### UI & Design Tokens

- **Svelte 5 Runes Only**: `$state`, `$state.raw`, `$derived`, `$derived.by`, `$effect`, `$props`, `$bindable` (`run` callbacks without legacy Svelte 4 event modifiers).
- **Tailwind 4 Semantic Tokens Only**: `bg-theme-surface`, `bg-theme-bg`, `border-theme-border`, `border-theme-primary`, `text-theme-text`, `text-theme-muted`, `bg-theme-primary`, `text-theme-on-primary`, `border-theme-danger/40 bg-theme-danger/10` (and `chrome-*` tokens inside `AdventurePlayAction.svelte` to match existing modal palette).
- **Icons (Repository Mandatory Rule)**: Iconify utility classes ONLY (`icon-[lucide--download]`, `icon-[lucide--play]`, `icon-[lucide--loader-2]`, `icon-[lucide--alert-circle]`, `icon-[lucide--check]`). NEVER import `lucide-svelte`.
- **Accessibility**: `min-h-11` / `min-h-10` touch targets, `aria-busy`, `role="alert"` on compile/save errors, `aria-live="polite"` on status updates, and `disabled` state while actions are in flight.

---

### Key Technical Decisions & Tradeoffs

1. **Structural Contract in `@codex/adventure-engine` vs Depending on `generator-engine`**:
   - _Chosen_: Self-contained structural compiler input types + Phase 1 Markdown extractor inside `@codex/adventure-engine`, verified via cross-package contract tests in `apps/web/`.
   - _Tradeoff_: Avoids coupling runtime/import package `@codex/adventure-engine` to generator heuristics/tables and guarantees zero circular package dependencies in Turborepo/Bun workspaces, at the minor cost of keeping the structural interface synchronized via cross-package tests.
2. **Optional Branches for Lateral/Loop Connections vs Arbitrary Mandatory Edges**:
   - _Chosen_: Compute BFS depth from `scenes[0]` and mark same-depth/reverse/exploration branches with `optional: true`, leaving forward progression and terminal Climax Crucible transitions clean.
   - _Tradeoff_: Guarantees zero `DEAD_END_CYCLE` validation errors even on multi-path cyclic dungeon/city graphs without losing any map connections (`locations[].connections` retains every bidirectional link).
3. **Never Fabricating Unauthored Scene Paths (`UNKNOWN_SCENE_PROGRESSION`)**:
   - _Chosen_: When an authored/edited Canvas or legacy draft leaves a scene unreachable from `scenes[0]`, emit `UNKNOWN_SCENE_PROGRESSION` in `pkg.unresolved` instead of hallucinating a narrative transition.
   - _Tradeoff_: Strictly preserves source epistemic honesty and passes `validateAdventureJson` cleanly without inventing plot steps.
4. **Mounting Public Actions in `GeneratorPageOutputExtras.svelte` Instead of `GeneratorOutputCard.svelte`**:
   - _Chosen_: Mount `AdventureModuleActions.svelte` in `GeneratorPageOutputExtras.svelte` (`135` lines) for `"adventure-generator"` and `"adventure-idea-generator"`.
   - _Tradeoff_: Keeps `GeneratorOutputCard.svelte` (`620` lines) and `SEOGeneratorLayout.svelte` (`704` lines) untouched per Constitution XIV; appears whenever the user has a generated draft (`!isExampleDraft`).

---

### Failure, Edge & Cancellation Paths

- **Positive / Expected Paths**:
  - Phase 2 `full` or `horizon` draft, Phase 1 `PublicGeneratorOutput` (with or without `adventureGraph`), and edited Adventure Canvas all compile deterministically to validated, hash-identical `AdventureJsonV1` packages, download cleanly, persist to `.codex/adventures/packages/<hash>.json`, and launch pinned `AdventureSession.sourcePackage` sessions.
- **Negative / Validation / Error Paths**:
  - **Empty / malformed input** (missing title and empty markdown/locations): `compileAdventureToJsonV1` returns `{ ok: false, reason: "empty-adventure-input" | "validation-failed", preflight, errors }` without throwing unhandled exceptions; UI renders `role="alert"` inline while preserving the draft/canvas.
  - **Broken or self-referential targets in Horizon / Canvas** (`connectsTo`, `operatesAt`, `opposes`, `foundAt`, `opens`, `involves` referencing missing/deleted or self-same IDs): compiler skips self-references, resolves only validated target IDs, and records non-fatal `UNRESOLVED_LINK_TARGET` / `HORIZON_NODE_UNEXPANDED` / `UNKNOWN_SCENE_PROGRESSION` notices instead of emitting invalid references.
  - **Vault storage full / OPFS permission error / `saveApprovedJson` rejection**: `pendingAdventurePackageService` keeps `PENDING_ADVENTURE_PACKAGE_KEY` intact (or surfaces an inline error with `"Retry"` / `"Export .v1.json"` fallback) so no generated adventure is lost.
  - **Guest mode (`vault.isGuest`) or uninitialized Vault**: **"Export .v1.json"** continues working cleanly everywhere; **"Save & Play Full Module"** on `/adventure` shows an accessible read-only explanation banner instead of silently failing or corrupting Guest state; in-app/Canvas `"Save & Play Full Module"` is disabled with clear explanation in Guest mode.
  - **AI Disabled (`discoveryPolicyStore.aiDisabled`)**: **"Export .v1.json"** remains enabled across all surfaces; inside `CampaignGeneratorModal` (`AdventurePlayAction.svelte`), **"Save & Play Full Module"** and **"Play with Oracle (Quick Start)"** are disabled with an inline Settings notice (while public `/generators/*` and Adventure Canvas can still save into `ApprovedAdventurePackages` and surface `startPrecheck`'s `AI_DISABLED_START` copy if the user tries to trigger Oracle's opening turn on `/adventure`).
- **Cancellation, Concurrency & Idempotency Edge Cases**:
  - **Double-click / re-entrant launch**: `busy` flag locks **"Export .v1.json"** and **"Save & Play Full Module"** while hashing/saving/navigating settles.
  - **Duplicate clicks / re-saves of the exact same scenario**: Because compiled JSON has zero timestamps/UUIDs, `computeAdventureJsonHash` returns the identical 64-char SHA-256 hex digest, so `saveApprovedAdventureJson` returns `{ status: "deduplicated" }` cleanly with zero duplicate files in `.codex/adventures/packages/`.
  - **Active adventure session conflict on `/adventure`**: Redirecting from a generator or Canvas saves the approved package into the Vault first and prompts `"Archive active adventure & start new module"` vs `"Keep in library & stay here"`, protecting in-progress turns (`disabled` if `pendingRoll` lock applies when ending — respecting `AdventureRumourConflict` semantics).

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Compiler Tests First (TDD Red Phase)** — Create unit test suites in `packages/adventure-engine/src/adventure-json/compiler/`:
  - `compile.test.ts`: Phase 2 `full` compilation, `Short Arc` / `Campaign Arc` `horizon` compilation (`epistemicStatus: "inferred"`/`"unresolved"`, `HORIZON_NODE_UNEXPANDED`, zero dangling references), Phase 1 Markdown+`adventureGraph` fallback, Markdown-only without graph fallback, cyclic `connectsTo` loop -> zero `DEAD_END_CYCLE`, disconnected Canvas cluster -> `UNKNOWN_SCENE_PROGRESSION` without invented branches, `"secretly critical"` asset redaction, empty/invalid input negative path, and byte-identical deterministic hashing (`computeAdventureJsonHash`).
  - Verify `validateAdventureJson` + `preflightAdventureJson` (`status: "valid"`) + `retrieveAdventureJsonContext` on every fixture.
- [ ] **Task 2: Implement Deterministic Compiler in `@codex/adventure-engine`** — Implement `types.ts`, `id-allocator.ts`, `extract-from-markdown.ts`, `extract-from-canvas.ts`, `map-world.ts`, `map-narrative.ts`, `compile.ts`, and `index.ts` under `packages/adventure-engine/src/adventure-json/compiler/`, and re-export from `packages/adventure-engine/src/adventure-json/index.ts`. Verify every file is `< 300` lines.
- [ ] **Task 3: Cross-Package Contract & `gm-leak-harness` Secrecy Tests (TDD)** — Add cross-package contract test in `apps/web/src/lib/stores/oracle/tests/adventure-compiler-contract.test.ts`:
  - Runs `generateAdventureLocal` (`One-Shot`, `Short Arc` full, `Campaign Arc` horizon) from `generator-engine` -> `compileAdventureToJsonV1` -> `validateAdventureJson` -> `preflightAdventureJson` -> `saveApprovedAdventureJson` -> `createPlay(pkg)` -> `collectGmOnlyStrings` + `assertNoGmLeak` across opening, scene transitions, roll prompts, `visibleState`, `recap`, `summary` requests, and rejected previews (covering both success playthrough and horizon unexpanded turns).
- [ ] **Task 4: Compiled Package Export, Pending Handoff & Vault Persistence Services (TDD)** — Write failing tests in `compiled-adventure-package.test.ts` and `pending-adventure-package.test.ts` (happy save/deduplication, guest read-only non-destruction, storage quota/write failure retaining pending key, oversized payload rejection, corrupted storage JSON recovery). Implement `compiled-adventure-package.ts`, `pending-adventure-package.ts`, and `adventure-pending-package.svelte.ts`.
- [ ] **Task 5: Public Generator, In-App Modal & Adventure Canvas UX (TDD)** — Write failing component/hook tests for:
  - `AdventureModuleActions.svelte` + `GeneratorPageOutputExtras.test.ts` (`Export .v1.json`, `Save & Play Full Module`, Horizon notice, busy lock, compile failure alert),
  - `AdventureSurface` + `AdventurePackageHandoffConflict.svelte` (auto-prefill `draft.fromPackage` when idle, active-session conflict archive/keep options, Guest banner),
  - `AdventurePlayAction.test.ts` & `CampaignGeneratorModal` (preserving `"Play with Oracle (Quick Start)"` while adding `"Export .v1.json"` and `"Save & Play Full Module"`),
  - `use-adventure-canvas-package.test.ts` & `CanvasHUD.test.ts` (Canvas compile/export/play, Guest restriction).
  - Implement the components & thin surface integrations without bloating existing 500+ line files.
- [ ] **Task 6: User Help Docs, Local Review (`codex-review`) & Verification Gate** — Update `apps/web/src/lib/content/help/adventure-generator.md` in plain British English documenting `.v1.json` export and **Save & Play Full Module**. Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve findings, stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`), and pass all impacted checks.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
