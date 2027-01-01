# Shared Adventure JSON to Vault Entity Materialiser (#6807) Mini-Spec

> Work Package 1 of Epic **#6806** (_Materialise Adventure JSON as an editable vault knowledge graph_).
> Downstream consumers: **#6808** (in-vault one-shot builder save) and **#6809** (public adventure/one-shot → vault import).

## 1. Specification (What & Why)

### Problem Statement

Both the in-vault One-Shot Adventure Builder and the public generator → vault handoff currently flatten rich structured adventures into a single monolithic `note`, dropping structured relationships, making scenes awkward to edit independently, and losing unknown or extension fields. We need one shared, pure, validated Adventure-to-Vault graph materialisation planner and one transactional, vault-scoped applier so every import path (`AdventureJsonV1`, `OneShotAdventure`, legacy `AdventureSourcePackage`, and `AdventureScenarioDocument`) builds an editable, provenance-tracked knowledge graph without flattening, duplicating, corrupting existing world records, or leaking GM secrets.

### Existing-Codebase Audit Summary

| Area                                   | Audited Files                                                                                                                                                                                                             | Key Findings & Current Gaps                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adventure JSON v1 & compiler           | `packages/adventure-engine/src/adventure-json/{schema,validator,reference-contract,canonical,entry-scene,adapter,storage,creature-proposals}.ts`, `compiler/{compile,types}.ts`, `source-package/schema.ts`               | `AdventureJsonV1Schema` is `.strict()` and already provides `extensions`, `fieldVisibility`, `isRecordFieldGmOnly`, `validateAdventureJson`, `canonicalizeAdventureJson`, `computeAdventureJsonHash`, `entrySceneId`, `escapeEntryText`, `adventureSourcePackageToAdventureJson`, and `compileAdventureJsonV1Sync`. `AdventureSourcePackageSchema` is also `.strict()`. `buildCreatureProposals` only handles `creature` actors.                                                                                                                                                                                                                                                                                       |
| One-Shot & public adventure generators | `packages/generator-engine/src/{one-shot-types,one-shot-save,one-shot-save-index,public-one-shot,public-adventure,public-generator-types}.ts`, `adventure/{adventure-scenario-types,adventure-vault-connections}.ts`      | `OneShotAdventure` holds rich structured data (`briefing`, `opening`, `scenes`, `npcs`, `clues`, `endings`, `antagonistId`, `turn`, `threads`, `decisions`, `resources`, `theories`, `solution`, `clock`, `epilogueHook`, `timeBudget`). `one-shot-save.ts` uses `kind: "one-shot"`, defaults new NPC/location drafts to `ticked: false`, adds no collision-safe adventure label, carries no `adventureSource` provenance, and flattens everything into one note. `adventure-vault-connections.ts` already defines `buildVaultConnectionDedupeKey` and marks `holds_clue` / `requires` as `hidden: true`.                                                                                                              |
| In-app one-shot saver                  | `apps/web/src/lib/services/generators/{one-shot-vault-save,one-shot-save-choices,vault-save-helpers}.ts`                                                                                                                  | `saveOneShotToVault` already enforces `requestVaultId`, `AbortSignal`, and created-entity rollback via `rollbackCreatedEntities`, but never creates scene/briefing/endings nodes, never attaches provenance or adventure labels, never detects retries, and never mutates or rolls back labels on reused entities.                                                                                                                                                                                                                                                                                                                                                                                                     |
| Public generator → vault import        | `apps/web/src/lib/services/seo/{import-handler,import-entities,import-connections,import-draft,import-handoff,import-vault}.ts`, `apps/web/src/lib/components/seo/generator-save.ts`                                      | `__codex_pending_import` stores `ImportDraft[]`. `buildGeneratorSavePayload` drops `oneShot`, puts `adventureScenario` only into `metadata.adventureScenario`, flattens into one `note` (`isAdventure` checks `kind === "adventure" \|\| labels.includes("adventure")`), swallows parent/connection errors in `ImportConnections`, has no rollback, no reuse matching, and no adventure-specific label.                                                                                                                                                                                                                                                                                                                |
| Existing adventure vault services      | `apps/web/src/lib/services/adventure/{adventure-creature-import,adventure-package-storage,adventure-node-hydration-service,compiled-adventure-package}.ts`                                                                | `adventure-creature-import.ts` only creates `creature` records and sets `adventureSource` without entity-level `sourceId` or `adventureLabel`. `adventure-package-storage.ts` persists immutable packages under `.codex/adventures/packages/<hash>.json`. `adventure-node-hydration-service.ts` hydrates Adventure Canvas nodes, not Adventure JSON / One-Shot packages. `compiled-adventure-package.ts` establishes the dynamic `import("@codex/adventure-engine")` pattern to stay off `/` and marketing bundles.                                                                                                                                                                                                    |
| Entity schema, labels & secrecy        | `packages/schema/src/{entity,labels,connection,visibility,sanitize-id}.ts`, `packages/vault-engine/src/services/GuestExporter.ts`, `packages/vault-engine/src/repository.svelte.ts`, `apps/web/src/lib/utils/markdown.ts` | Entity containment field is `parent` (not `parentId`). `MAX_ENTITY_LABEL_CHARS = 64` (`normalizeEntityLabel`). `VaultRepository` runs `EntitySchema.safeParse(cached.entity)` on cache reads (`repository.svelte.ts:190`), and both `EntitySchema.metadata` and `AdventureSourceSchema` are Zod `z.object(...)` schemas that strip undeclared keys on parse. `sanitizePlayerSafeEntity` deletes `lore`, `artDirection`, `adventureArtwork`, and `adventureSource`, and strips non-safe `metadata` keys; `GuestExporter.export` excludes hidden entities (`visibility: "hidden"` or `"hidden"` label) and `conn.hidden === true` edges.                                                                                 |
| Vault mutations & rollback pitfalls    | `apps/web/src/lib/stores/vault/{entities,entity-write-mutations,entity-connection-mutations,entity-label-mutations,entity-persistence,vault-scoped-delete}.ts`, `apps/web/src/lib/stores/vault.svelte.ts`                 | **Three critical findings:** (1) `vault/entities.ts:686` `removeConnection(s, t, type)` deletes **all** connections matching `(targetId, type)`, ignoring `label` and `hidden` — unsafe for connection rollback. (2) `vault/entities.ts:73–75,102–104` runs `sanitizeId(entity.parent)`, so child entities must receive the actual returned `rootEntityId`. (3) `vault.addLabel` / `vault.removeLabel` use debounced `scheduleSave` (`SAVE_DEBOUNCE_MS = 400`) and do not verify `expectedVaultId`; `createVaultScopedDeleter` handles vault-switched deletion of created entities only when given `knownPaths`, and `commitEntityConditionally` exists on `vault.svelte.ts:351` for conditional vault-scoped commits. |
| Bundle entry graph                     | `apps/web/scripts/check-entry-graph.mjs`                                                                                                                                                                                  | Both `ENTRY_GRAPH_DENYLIST` (line 42) and `MARKETING_ROUTE_DENYLIST` (line 79) ban `"packages/adventure-engine/src/"`. Any web consumer must lazy-load `@codex/adventure-engine/materialiser` via dynamic `import(...)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

### Scope & Boundaries

- **In Scope**:
  - Pure, validated materialisation planner under `@codex/adventure-engine/materialiser` accepting `AdventureJsonV1`, `OneShotAdventure`-shaped input, legacy `AdventureSourcePackage`, and `AdventureScenarioDocument`-shaped input (serving #6807, #6808, and #6809 from one contract).
  - Lossless preservation of clues, encounters, mechanics, read-aloud text, branches, endings, GM briefing/cheat sheet, `extensions`, unknown extra fields, and canonical source JSON snapshot (embedded by default, or external hash ref when caller persists to `.codex/adventures/packages/<hash>.json`).
  - Stable source IDs, deterministic scene ordering, source provenance on `adventureSource`, explicit typed edges (reusing `ConnectionTypeSchema` values), and `parent` containment for newly created adventure entities.
  - Reliable provenance-based matching, ambiguous/duplicate-name reporting without silent fuzzy merging, and non-destructive reuse (never overwrite or reparent reused existing world entities).
  - Collision-safe adventure-specific label (`adventure:<slug>`, `<= 64` chars) applied to the root, all created children, and all reused participating entities while preserving existing labels.
  - Strict GM-only secrecy isolation (`lore`, `adventureSource`, `visibility: "hidden"`, `"hidden"` label, `hidden: true` edges) checked per field via `isRecordFieldGmOnly`.
  - Additive optional provenance fields on `AdventureSourceSchema` in `packages/schema/src/entity.ts` so provenance survives `EntitySchema.safeParse` cache round-trips while remaining stripped from guest exports.
  - Transactional, vault-scoped applier in `apps/web` (`AdventureGraphMaterialiser`) with `requestVaultId` + `AbortSignal` guards, idempotent retry handling, and rollback of both created entities and labels added to reused entities.
  - Unit tests (`bun:test` for PR 1, `vitest` for PR 2) plus real cross-layer contract tests covering `schema`, `VaultRepository`/frontmatter round-trips, `isEntityVisible` / `isPlayerSafeEntity`, and `GuestExporter.export`.
- **Out of Scope**:
  - Wiring UI dialogs or replacing the save buttons inside the One-Shot Builder (**#6808**) or public generator → vault handoff (**#6809**).
  - Modifying `apps/web/src/lib/stores/vault/entities.ts#removeConnection` (avoided structurally; no unrelated store refactor).
  - Fuzzy/AI entity matching or automatic merging of existing world entities.
  - IndexedDB, OPFS layout, or database schema migrations (zero migrations required).
  - Public discovery pages, marketing copy, or changelog entries (no user-facing UI ships in #6807).

### Acceptance Criteria

- [ ] A single pure planner (`@codex/adventure-engine/materialiser`) produces a validated, deterministic `AdventureMaterialisationPlan` for `adventure-json-v1`, `one-shot`, `legacy-source-package`, and `adventure-scenario` inputs, returning structured errors without silent coercion on invalid payloads, unresolved references, cycles, invalid visibility, or oversized inputs.
- [ ] Root, ordered scenes, NPCs/creatures, locations, factions, items, conditional `GM Briefing & Cheat Sheet`, and conditional grouped `Endings` are planned as separate editable vault entities with `parent` ownership, explicit typed edges, stable `sourceId`, ordering, and `adventureSource` provenance.
- [ ] Clues, encounters, mechanics, read-aloud text, branches, `extensions`, and unknown extra fields are preserved losslessly (with unknown-field extraction strictly preserving security/visibility validation and rejecting prototype-pollution keys).
- [ ] Matching reuses existing vault entities automatically only on exact `(packageId, sourceId)` provenance match; single or duplicate exact title/alias matches surface explicit ambiguity states requiring `confirmedReuse[sourceId] = entityId`, and duplicate names inside the source payload remain distinct entities keyed by `sourceId`.
- [ ] Reused existing entities never have their `title`, `type`, `parent`, `content`, `lore`, `aliases`, `visibility`, existing `labels`, or `connections` overwritten; only the collision-safe shared adventure label is appended if missing, and edges touching a reused entity are oriented from newly created entities to the reused entity.
- [ ] A collision-safe `adventure:<slug>` label (`<= 64` chars, normalised identically to `normalizeEntityLabel`) is allocated, disambiguated with `-2`, `-3`, ... against unrelated manual or different-adventure labels, and applied to the root, all created children, and all reused participating entities.
- [ ] GM-only records, records with GM-only `name`/`title`, `GM Briefing & Cheat Sheet`, and `Endings` carry `visibility: "hidden"` and `"hidden"` label independently (never relying on parent visibility); GM-only fields and snapshots go strictly into `lore` / `adventureSource`, and spoiler edges carry `hidden: true`.
- [ ] Re-running with the same `(packageId, packageHash)` is idempotent (reuses matching materialised entities, skips existing labels and deduplicated edges, creates only missing records); `forceNewCopy: true` allocates a new disambiguated label and copy.
- [ ] On any write failure, abort, or mid-flight vault switch, `AdventureGraphMaterialiser` rolls back all newly created entities (vault-scoped via `createVaultScopedDeleter` with captured `knownPaths`) and removes only the exact labels it added to reused entities; if vault switching prevents reverting a label or deletion, it fails closed with `IncompleteMaterialisationRollbackError` naming `expectedVaultId`, `remainingCreatedIds`, and `unrevertedLabelEntityIds` without touching the wrong active vault.
- [ ] Real cross-layer contract tests prove `OneShotAdventure`, `AdventureJsonV1`, and `AdventureScenarioDocument` round-trip through `vault/entities.ts`, `stringifyEntity`/`parseMarkdown`, `EntitySchema.safeParse`, `isEntityVisible`, `isPlayerSafeEntity`, and `GuestExporter.export` with zero leaked secrets.

---

## 2. Technical Plan (How & Where)

### Package Ownership & Dependency Graph

Actual workspace dependency edges audited from `packages/*/package.json`:

```text
packages/schema            -> zod
packages/adventure-engine  -> @codex/adventure-artwork-engine, @codex/runtime, chronology-engine, pdfjs-dist, zod
packages/generator-engine  -> @codex/adventure-artwork-engine, @codex/oracle-engine, @codex/runtime, @codex/stat-sheet-engine, schema, zod
apps/web                   -> @codex/adventure-engine, generator-engine, schema, @codex/vault-engine, ...
```

- **Pure materialiser owner: `packages/adventure-engine`** (`src/adventure-json/materialise/`, exported via dedicated subpath **`@codex/adventure-engine/materialiser`**).
  - _Why not `packages/generator-engine`?_ Adding `@codex/adventure-engine` to `generator-engine` would pull `pdfjs-dist` and `chronology-engine` into public SEO generator pages and split Adventure JSON validation/secrecy logic across two packages.
  - _Why not a new package?_ Unnecessary workspace churn (Constitution III); `@codex/adventure-engine` already owns `AdventureJsonV1`, `validateAdventureJson`, `isRecordFieldGmOnly`, `canonicalizeAdventureJson`, `computeAdventureJsonHash`, `escapeEntryText`, `entrySceneId`, `adventureSourcePackageToAdventureJson`, and `compileAdventureJsonV1Sync`.
  - _Zero new workspace dependencies_: follows the existing structural-input pattern in `packages/adventure-engine/src/adventure-json/compiler/types.ts` (`CompilableAdventureScenarioDocument`). Defines `MaterialisableOneShotInput` mirroring `OneShotAdventure` and reuses `CompilableAdventureScenarioDocument`. Mirrors `normalizeEntityLabel` / `MAX_ENTITY_LABEL_CHARS = 64` cleanly in `labels-and-ids.ts`. Compile-time assignability checks and runtime parity assertions live in the PR 2 contract test in `apps/web`.
  - _Entry-graph safety_: `./materialiser` imports no `pdfjs-dist`, DOM, or Node built-ins (`sideEffects: false`). Because `apps/web/scripts/check-entry-graph.mjs` denylists `packages/adventure-engine/src/` on `/` and marketing routes, `#6808` and `#6809` must load it via dynamic `import("@codex/adventure-engine/materialiser")`, matching `compiled-adventure-package.ts`.
- **Schema provenance owner: `packages/schema/src/entity.ts`** (additive optional fields on `AdventureSourceSchema`, PR 2).
- **Transactional applier owner: `apps/web/src/lib/services/adventure/`** (PR 2).

### Affected Packages / Files

**PR 1 (`6807a`) — Pure Materialiser & Adapters (`packages/adventure-engine`, 11 files, all `< 500` lines):**

- `packages/adventure-engine/package.json`: Add `"./materialiser": "./src/adventure-json/materialise/index.ts"` to `exports` (do not eagerly re-export from `src/index.ts` or pull `pdfjs-dist`).
- `packages/adventure-engine/src/adventure-json/materialise/types.ts`: `AdventureMaterialisationInput` union (`adventure-json-v1`, `one-shot`, `legacy-source-package`, `adventure-scenario`), `MaterialisableOneShotInput`, `ExistingEntitySummary`, `MaterialisedAdventureSource`, `PlannedEntityNode`, `PlannedConnectionEdge`, `EntityMatchDecision`, `MaterialisationWarning`, `MaterialisationError`, `AdventureMaterialisationPlan`, `PlanOptions`.
- `packages/adventure-engine/src/adventure-json/materialise/labels-and-ids.ts`: Label normalisation mirroring `packages/schema/src/labels.ts` (`MAX_ENTITY_LABEL_CHARS = 64`), collision-safe `adventure:<slug>` allocator (slug capped at 48 chars so `-2`..`-99999` or short-hash fallback fits within 64 chars), deterministic node key builder (`${role}:${sourceId}`), dynamic-length backtick-fenced JSON serialiser, prototype-pollution key guard (`__proto__`, `constructor`, `prototype`), markdown escaping reusing `escapeEntryText`.
- `packages/adventure-engine/src/adventure-json/materialise/entity-matcher.ts`: Single-pass index of `ExistingEntitySummary[]` by `(packageId, packageHash, sourceId)`, `(packageId, sourceId)`, and type-compatible normalised title/alias (`trim().replace(/\s+/g, " ").toLowerCase()`). Emits `create`, `reuse-provenance`, `ambiguous-title`, or `ambiguous-duplicate` (sorted deterministically by `entity.id`); validates `confirmedReuse`.
- `packages/adventure-engine/src/adventure-json/materialise/unknown-fields.ts`: Safely extracts unrecognised keys at root and record JSON paths before strict Zod validation when `allowUnknownFields: true`, rejects dangerous prototype keys, emits `UNKNOWN_FIELD_PRESERVED` warnings, and keeps strict mode (`allowUnknownFields: false`) rejecting unknown keys identically to `validateAdventureJson`.
- `packages/adventure-engine/src/adventure-json/materialise/one-shot-adapter.ts`: Lossless adapter converting `MaterialisableOneShotInput` into the normalised intermediate `MaterialisationDocument`, preserving `briefing`, `opening`, `scenes`, `npcs`, `clues`, `endings`, `antagonistId`, `turn`, `threads`, `decisions`, `resources`, `theories`, `solution`, `clock`, `epilogueHook`, `timeBudget`, and extra/legacy unknown keys without dropping fields.
- `packages/adventure-engine/src/adventure-json/materialise/plan-nodes.ts`: Maps normalised document to `PlannedEntityNode[]`: Root, conditional `GM Briefing & Cheat Sheet`, conditional grouped `Endings`, ordered scene notes, actors (NPCs/creatures), locations (deduplicated for One-Shot; hierarchy preserved for newly created `AdventureJsonV1` locations), factions, and items, enforcing field-level `isRecordFieldGmOnly` secrecy splitting.
- `packages/adventure-engine/src/adventure-json/materialise/plan-edges.ts`: Builds deduplicated `PlannedConnectionEdge[]` using `ConnectionTypeSchema` values, matching `adventure-vault-connections.ts` (GM-only links are saved as `gmOnly: true`, so the GM still sees them on the graph), and enforcing the reused-entity outgoing-edge avoidance invariant.
- `packages/adventure-engine/src/adventure-json/materialise/build-plan.ts`: `buildAdventureMaterialisationPlan` (sync, requires `packageHash` or computes caller-provided digest) and `createAdventureMaterialisationPlan` (async, computes canonical SHA-256 via Web Crypto `crypto.subtle.digest` with `sortKeysRecursively`). Enforces payload size and entity/edge bounds (`MAX_ADVENTURE_JSON_BYTES = 10 MiB`, `compiler/compile.ts` bounds, and `snapshotMode: "embedded" | "external-ref"` with explicit `PAYLOAD_TOO_LARGE` error instead of silent truncation).
- `packages/adventure-engine/src/adventure-json/materialise/index.ts`: Barrel export for `@codex/adventure-engine/materialiser`.
- `packages/adventure-engine/tests/adventure-json/materialise.test.ts`: Comprehensive `bun:test` suite (success, error, secrecy, collision, ambiguity, retry, legacy, unknown-field, bounds paths).

**PR 2 (`6807b`) — Schema Extension & Transactional Vault Applier (`packages/schema` + `apps/web`, 7 files, all `< 500` lines):**

- `packages/schema/src/entity.ts`: Add optional fields to `AdventureSourceSchema` (backwards compatible; stripped from guest exports automatically by `sanitizePlayerSafeEntity`):
  - `sourceId: z.string().optional()`
  - `sourceFormat: z.enum(["adventure-json/v1", "one-shot/v1", "legacy-source-package", "adventure-scenario/v1"]).optional()`
  - `sourceRole: z.enum(["root", "scene", "actor", "location", "faction", "item", "clue", "ending", "gm-briefing"]).optional()`
  - `adventureLabel: z.string().optional()`
  - `order: z.number().int().min(0).optional()`
- `packages/schema/src/schema.test.ts`: Unit tests for the new optional fields on `AdventureSourceSchema` plus legacy minimal `AdventureSource` compatibility.
- `apps/web/src/lib/services/adventure/adventure-graph-materialiser-types.ts`: `AdventureMaterialiserVaultGateway`, `ApplyMaterialisationOptions`, `ApplyMaterialisationResult`, `AddedLabelRecord`, and `IncompleteMaterialisationRollbackError`.
- `apps/web/src/lib/services/adventure/adventure-graph-materialiser-rollback.ts`: Vault-scoped rollback helper reusing `createVaultScopedDeleter` (`vault-scoped-delete.ts`) with captured `knownPaths` for newly created entities, plus safe removal of only the labels recorded in `addedLabels` (guarded against vault switch; never calls `vault.removeConnection`).
- `apps/web/src/lib/services/adventure/adventure-graph-materialiser.ts`: `AdventureGraphMaterialiser` class (constructor DI with sensible defaults) + default singleton `adventureGraphMaterialiser`; `requestVaultId` + `AbortSignal` checks before and after every awaited call; ordered apply (root → children parent-before-child → deduplicated edges → labels on reused entities); idempotent retry handling.
- `apps/web/src/lib/services/adventure/adventure-graph-materialiser.test.ts`: Unit tests (`vitest`) for happy path, rollback of created entities + added labels, pre/mid-flight abort, vault switch mid-apply & during rollback, incomplete rollback reporting, idempotent retry, and reused-entity immutability.
- `apps/web/src/lib/services/adventure/adventure-graph-materialiser.contract.test.ts`: Real cross-layer contract test (`vitest`) following `adventure-node-hydration-contract.test.ts`, wiring real `generateOneShotLocal`, `generateAdventureLocal`, `AdventureJsonV1`, `@codex/adventure-engine/materialiser`, `vault/entities.ts`, `stringifyEntity`/`parseMarkdown`, `EntitySchema.safeParse`, `normalizeEntityLabel` parity, `isEntityVisible`, `isPlayerSafeEntity`, `GuestExporter.export`, and compile-time assignability assertions for `OneShotAdventure` and `AdventureScenarioDocument`.

### Data Contracts & Graph Model

**Persistence & Migrations:** No new IndexedDB object store, OPFS layout change, or migration is required. All data lives on standard vault Markdown entities (`parent`, `labels`, `connections`, `content`, `lore`, `visibility`, `adventureSource`). `EntitySchema.safeParse` in `VaultRepository` retains the new optional `adventureSource` fields once declared in PR 2.

**Entity Mapping:**

| Source Element                            | Vault `type` / `kind`                                           | `parent` (new only)                                          | `content` (player-safe only)                                                                                                                    | `lore` (GM-only, always stripped for guests)                                                                                                                                                                                                                                                                                                                                       | Default `visibility` & `"hidden"` label                                                                                |
| ----------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Adventure root                            | `note` / `adventure` (adds `one-shot` label for One-Shot input) | User-selected `parentId` or vault root                       | Player-safe premise, hook, background, tone, system, target party, links to player-visible scenes only                                          | Lightweight GM overview, `extensions`, preserved root unknown fields, canonical source JSON snapshot (when `snapshotMode === "embedded"`)                                                                                                                                                                                                                                          | `"hidden"` + `"hidden"` label when `gmOnlyDefault !== false` (default `true`)                                          |
| GM briefing & cheat sheet _(conditional)_ | `note` / `gm-briefing`                                          | `rootEntityId`                                               | `""`                                                                                                                                            | Central truth/secret, trigger, stakes, prep, environment, player Q&A, midpoint turn, threads, decisions, resources, theories, solution, clock/ticks/deadline, time budget & running-late cuts, epilogue hook, `secrets[]`, `rumours[]` (with truth), unattached clues/encounters, `unresolved[]`, sourceRef                                                                        | Always `"hidden"` + `"hidden"` label (even if user reveals root!)                                                      |
| Endings _(conditional, grouped)_          | `note` / `ending`                                               | `rootEntityId`                                               | `""`                                                                                                                                            | All endings ordered with `id`, title, description, conditions, `requires`, consequence, epistemicStatus, `fieldVisibility`, sourceRef, unknown fields                                                                                                                                                                                                                              | Always `"hidden"` + `"hidden"` label                                                                                   |
| Scenes _(ordered)_                        | `note` / `scene`                                                | `rootEntityId`                                               | Player-visible summary, read-aloud, player-visible body, setting ref, player-visible encounter summaries (never GM-only `alternativeSolutions`) | Purpose, GM situation/body, conditions, branches (condition/risk/find/optional), placed clues (with `reveals`, `essential`, `routes`, `supports`/`contradicts`), encounters (opposition, tactics, `failForward`, `alternativeSolutions`), mechanics (`shorten`, `skip`, `whereabouts`, `exit`, resource spends, decisions introduced, turn triggered), `sourceRef`, unknown fields | `"hidden"` + `"hidden"` label if `visibility === "gm-only"`, `fieldVisibility.title === "gm-only"`, or `gmOnlyDefault` |
| NPCs / Creatures                          | `character` (or `creature` when `actor.kind === "creature"`)    | `rootEntityId`                                               | Player-visible summary, description, role, cues                                                                                                 | GM-only motivation, knows, reaction, backstory, tactics, `stopIf`, `limits`, disposition, GM-only aliases/labels, `sourceRef`, unknown fields                                                                                                                                                                                                                                      | `"hidden"` + `"hidden"` label if `visibility === "gm-only"`, `fieldVisibility.name === "gm-only"`, or `gmOnlyDefault`  |
| Locations                                 | `location`                                                      | Newly created mapped `parentLocationId`, else `rootEntityId` | Player-visible summary, description                                                                                                             | GM-only summary/description, connections notes, hazard/leverage/dilemma (scenario), aliases/labels, `sourceRef`, unknown fields                                                                                                                                                                                                                                                    | `"hidden"` + `"hidden"` label if `visibility === "gm-only"`, `fieldVisibility.name === "gm-only"`, or `gmOnlyDefault`  |
| Factions (`AdventureJsonV1`)              | `faction`                                                       | `rootEntityId`                                               | Player-visible summary, description, goals, disposition                                                                                         | GM-only fields, aliases/labels, `sourceRef`, unknown fields                                                                                                                                                                                                                                                                                                                        | `"hidden"` + `"hidden"` label if `visibility === "gm-only"`, `fieldVisibility.name === "gm-only"`, or `gmOnlyDefault`  |
| Items (`AdventureJsonV1`)                 | `item`                                                          | `rootEntityId`                                               | Player-visible summary, description                                                                                                             | GM-only fields, custodian notes, aliases/labels, `sourceRef`, unknown fields                                                                                                                                                                                                                                                                                                       | `"hidden"` + `"hidden"` label if `visibility === "gm-only"`, `fieldVisibility.name === "gm-only"`, or `gmOnlyDefault`  |

**Typed Edges (`Connection`, deduplicated via `${target}::${type.toLowerCase()}::${label.toLowerCase()}`):**

- `root` → entry scene: `related_to`, label `"starts with"`, `hidden` if either endpoint hidden.
- `root` → `gm-briefing`: `related_to`, label `"gm briefing"`, `hidden: true`.
- `root` → `endings`: `related_to`, label `"endings"`, `hidden: true`.
- `root` → participating NPC/location/faction/item (including reused): `related_to`, label `"features"` / `"set in"` / `"involves"` / `"contains"`, `hidden` if root or target is hidden.
- `sceneA` → `sceneB` (`branches[]` / `next[]`): `related_to`, label `"leads to"` or `"leads to: <desc/condition>"`, `hidden` if branch/source/target is GM-only.
- `scene` → `endings`: `related_to`, label `"resolves to"`, `hidden: true`.
- `scene` → `location`: `located_in`, label `"set in"`, `hidden` if `locationId` field or either endpoint is GM-only.
- `scene` → `actor`: `related_to`, label `"features"`, `hidden` if encounter/actor/link is GM-only.
- `locationChild` → reused `parentLocation`: `located_in`, label `"part of"`, `hidden` if `parentLocationId` or either endpoint is GM-only.
- `locationA` → `locationB` (`connections[]`): `related_to`, label `description || "connects to"`, `hidden` if `connections` field or either endpoint is GM-only.
- Newly created `actor` → `faction`: `part_of`, label `"member of"`; newly created `actor` → `location`: `located_in`, label `"located at"`; newly created `item` → `location`/`actor`: `located_in` / `related_to` (reused entities are never edge sources).
- `scene` or `gm-briefing` → clue target/placement/alternative source: `owns`, label `"holds clue: <short>"`, `hidden: true`.

**Collision-Safe Shared Adventure Label:**

- Format: `adventure:<slug>` (lowercase, trimmed, control chars stripped, `<= 64` chars matching `normalizeEntityLabel`). Slug truncated to 48 chars so `-2`, `-3`, ... or an 8-char hash fallback always fits within `MAX_ENTITY_LABEL_CHARS`.
- First save: any label already in the vault, manual ones included, triggers disambiguation (`-2`, `-3`, ...), so the label starts out unique. `forceNewCopy` always follows this rule.
- Saving again: reuse the label recorded on entries with the same `(packageId, packageHash)`, unless another adventure's `adventureSource.adventureLabel` claims it. Entries without `adventureSource` do not block it: they carry the label because this adventure reused them or the user added it after the first save (#6810).
- Applied to root, all created children, and all reused participating entities (deduplicating case-insensitively and preserving every existing label).

**UI Conventions:** N/A — #6807 contains no UI changes. Downstream UIs (**#6808**, **#6809**) must use Svelte 5 Runes, Tailwind 4 semantic tokens, and Iconify utility classes (`class="icon-[lucide--name] h-4 w-4"`).

### Key Technical Decisions & Tradeoffs

1. **Separate `GM Briefing & Cheat Sheet` child note instead of packing all GM prep into root `lore`**: Keeps the root note clean and readable at the table, and guarantees that if a GM later reveals the root overview to players, the briefing/cheat sheet remains independently hidden (`visibility: "hidden"` + `"hidden"` label).
2. **One grouped `Endings` child note; clues & encounters embedded inside owning scenes (or GM briefing)**: Preserves every structured field losslessly as editable Markdown without flooding the vault with noisy 1-line stub notes.
3. **Clean scene titles with `adventureSource.order` rather than mandatory `"01 — "` prefixes**: Avoids double-prefixing titles like `"Room 1: The Threshold"` or `"Act I: ..."`. An opt-in `prefixSceneOrder?: boolean` (default `false`) keeps UI flexibility for #6808/#6809.
4. **Orient edges from newly created entities → reused existing entities; skip reused↔reused edge writes by default**: Eliminates mutations to existing world entities' `connections` arrays, prevents accidental pollution of shared campaign notes, and completely avoids the `vault/entities.ts#removeConnection` bug where deleting `(source, target, type)` wipes unrelated pre-existing connections with different labels. Reused↔reused relationships are preserved in the root/GM briefing note.
5. **Dual snapshot mode (`"embedded"` default, `"external-ref"` option)**: Guarantees standalone losslessness for One-Shot and public imports (where no Vault package file exists yet) while letting approved `AdventureJsonV1` package imports stored in `.codex/adventures/packages/<hash>.json` avoid duplicating large JSON bodies in `lore`. Oversized embedded snapshots fail explicitly with `PAYLOAD_TOO_LARGE` rather than silently truncating.
6. **Strict vs lossless unknown-field extraction**: `allowUnknownFields: false` mirrors `validateAdventureJson` exactly; `allowUnknownFields: true` (for legacy/forward-compatible imports) extracts unrecognised extra keys into path-keyed GM-only `lore` with `UNKNOWN_FIELD_PRESERVED` warnings while still running all security, visibility, reference, and cycle checks and rejecting `__proto__` / `constructor` / `prototype`.
7. **Exact provenance auto-reuse; title/alias matches always require confirmation**: Prevents destructive merges or silent wrong-entity reuse on common names (`"Mara"`, `"Guard"`, `"The Tavern"`).

### Blast-Radius Caller Check

Editing `packages/schema/src/entity.ts` (`AdventureSourceSchema`, PR 2) affects:

- `packages/schema/src/schema.test.ts` (updated directly in PR 2)
- `packages/schema/src/visibility.ts` (`sanitizePlayerSafeEntity` deletes whole `adventureSource` — unchanged, covered by PR 2 contract test)
- `packages/vault-engine/src/services/GuestExporter.test.ts` (consumer test checking `adventureSource` stripping — run explicitly in PR 2 Verification Gate)
- `apps/web/src/lib/services/adventure/adventure-creature-import.ts` & `adventure-creature-import.test.ts` (consumer using original `AdventureSource` fields — run explicitly in PR 2 Verification Gate)
- `packages/vault-engine/src/repository.svelte.ts` (`EntitySchema.safeParse(cached.entity)` — covered by PR 2 contract test)

PR 1 adds only a new internal module and subpath export in `packages/adventure-engine`; zero existing callers change.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Valid `AdventureJsonV1`, `OneShotAdventure`, `AdventureSourcePackage`, or `AdventureScenarioDocument` produces a deterministic plan and applies root → children (parent-before-child) → deduplicated edges → added labels on reused entities, returning created/reused IDs, allocated `adventureLabel`, and summary counts.
- **Negative / Error Paths**:
  - Invalid JSON, unsupported `formatVersion`, missing required fields, bad `visibility` / `fieldVisibility`, duplicate IDs, unresolved references, self-references, location hierarchy cycles, unreachable scenes, or mandatory dead-end cycles → `{ ok: false, errors }`, zero vault writes.
  - Payload > 10 MiB, collection counts exceeding `compiler/compile.ts` limits, or embedded snapshot exceeding `MAX_SNAPSHOT_CHARS` (`500_000`) → `PAYLOAD_TOO_LARGE`, zero silent truncation.
  - Dangerous keys (`__proto__`, `constructor`, `prototype`) in unknown fields → rejected with `UNSAFE_KEY`.
  - Invalid `confirmedReuse` target ID (missing entity) → rejected with `INVALID_REUSE_TARGET`.
  - Write failure during entity creation, edge addition, or label attachment → rollback deletes all created entities (via `createVaultScopedDeleter` with `knownPaths`) and removes only labels added during this run, rethrowing original error with `cause`.
  - Partial rollback failure → throws `IncompleteMaterialisationRollbackError` containing `expectedVaultId`, `remainingCreatedIds`, `unrevertedLabelEntityIds`, and `cause`.
- **Cancellation / Edge Cases**:
  - Pre-aborted `AbortSignal` → throws immediately before any vault write.
  - Mid-flight `AbortSignal` or vault switch (`getActiveVaultId() !== expectedVaultId`) → checked before and after every `await`; triggers vault-scoped rollback of created entities. Label reversion runs only against `expectedVaultId` (via `revertLabelInVault` if provided, else active-vault `removeLabel` strictly when still on `expectedVaultId`); if vault switched and no `revertLabelInVault` is supplied, fails closed with `IncompleteMaterialisationRollbackError` rather than mutating the newly active vault.
  - Ambiguous/duplicate names in vault (e.g. two `"Mara"` entries) → never auto-selected; returned in `plan.ambiguities` sorted by `entity.id`.
  - Duplicate display names inside the adventure payload → keyed by `sourceId`, creating separate entities without collision loss.
  - Retry after prior complete or partial materialisation (`(packageId, packageHash, sourceId)` matches) → reuses already-present entities, skips existing labels and deduplicated edges, creates only missing entries.
  - Empty collections (`actors: []`, `endings: []`, no GM briefing fields) → omits empty conditional notes (`gm-briefing`, `endings`) cleanly.
  - Embedded triple backticks inside unknown fields or source snapshots → fenced dynamically (`max(3, maxRun + 1)`).

### Constitution Verification

- **II (TDD)**: Both slices ship test-first covering happy path and failure/cancellation/ambiguity/secrecy paths.
- **III (Simplicity & YAGNI)**: Reuses `@codex/adventure-engine`, `compiler`, `escapeEntryText`, `vault-scoped-delete.ts`, and `AdventureSourceSchema`; no new package, store, or migration.
- **V (Privacy & Client-Side Processing)**: 100% local/client-side; `lore`, `adventureSource`, hidden flags, and hidden edges isolate GM secrets.
- **VIII (DI)**: `AdventureGraphMaterialiser` accepts constructor dependencies with defaults and exports both class and singleton.
- **XII (Labels Over Tags)**: Uses `labels` and `normalizeEntityLabel` exclusively.
- **XIV (Bounded Responsibility)**: Every file planned under `500` lines; pure planner decomposed into focused modules.

---

## 3. Tasks & Execution Sequence (When)

Two small, independently CI-green PR slices targeting `staging`:

### PR Slice 1 (`6807a`): Pure Materialisation Planner & Adapters (`packages/adventure-engine`, 11 files)

- [ ] **Task 1.1: Tests first** — Author `packages/adventure-engine/tests/adventure-json/materialise.test.ts` (`bun:test`) covering `AdventureJsonV1`, `OneShotAdventure`, legacy `AdventureSourcePackage`, `AdventureScenarioDocument`, unknown-field preservation vs strict mode, prototype-pollution rejection, collision-safe `adventure:<slug>` allocation and 64-char truncation, duplicate names (in-vault and in-payload), ambiguous refs and `confirmedReuse`, idempotent retry planning, `isRecordFieldGmOnly` field-level secrecy splitting, dynamic backtick fencing, and oversized-payload rejection.
- [ ] **Task 1.2: Types & utilities** — Add `types.ts`, `labels-and-ids.ts`, and `unknown-fields.ts` under `packages/adventure-engine/src/adventure-json/materialise/`.
- [ ] **Task 1.3: Matcher & adapters** — Add `entity-matcher.ts` and `one-shot-adapter.ts` (reusing `adventureSourcePackageToAdventureJson` and `compileAdventureJsonV1Sync` for legacy and scenario inputs).
- [ ] **Task 1.4: Plan builder & export** — Add `plan-nodes.ts`, `plan-edges.ts`, `build-plan.ts`, `index.ts`, and register `"./materialiser"` in `packages/adventure-engine/package.json`.
- [ ] **Task 1.5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 1.6: Verification gate** — Run the PR 1 commands in Section 4.

### PR Slice 2 (`6807b`): Schema Extension & Transactional Vault Applier (`packages/schema` + `apps/web`, 7 files)

- [ ] **Task 2.1: Schema extension & tests first** — Add optional provenance fields to `AdventureSourceSchema` in `packages/schema/src/entity.ts` and tests in `packages/schema/src/schema.test.ts`; write failing tests in `adventure-graph-materialiser.test.ts` and `adventure-graph-materialiser.contract.test.ts`.
- [ ] **Task 2.2: Applier types & rollback** — Add `adventure-graph-materialiser-types.ts` and `adventure-graph-materialiser-rollback.ts` (reusing `createVaultScopedDeleter`, guarded label reversion, no `vault.removeConnection`).
- [ ] **Task 2.3: Transactional applier** — Implement `AdventureGraphMaterialiser` and `adventureGraphMaterialiser` singleton in `apps/web/src/lib/services/adventure/adventure-graph-materialiser.ts` with constructor DI, `requestVaultId` + `AbortSignal` checks across every await, parent-before-child creation, deduplicated edges, non-destructive label attachment on reused entities, and idempotent retry.
- [ ] **Task 2.4: Contract verification** — Ensure real cross-layer contract test passes for `OneShotAdventure`, `AdventureJsonV1`, and `AdventureScenarioDocument` through `vault/entities.ts`, `stringifyEntity`/`parseMarkdown`, `EntitySchema.safeParse`, `normalizeEntityLabel` parity, `isEntityVisible`, `isPlayerSafeEntity`, `GuestExporter.export`, and compile-time type assignability checks.
- [ ] **Task 2.5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 2.6: Verification gate** — Run the PR 2 commands in Section 4 (including blast-radius consumer tests).

---

## 4. Verification Gate

```bash
# Pre-PR size check (PR 1: 11 files, PR 2: 7 files; all < 500 lines):
git diff --shortstat origin/staging...HEAD

# PR 1 (6807a — packages/adventure-engine only):
bun test packages/adventure-engine/tests/adventure-json/materialise.test.ts
bun run lint:changed
bun run test:changed
# Scoped type-check (packages/adventure-engine has no standalone tsconfig.json; checks affected workspaces):
bun run typecheck:changed
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs

# PR 2 (6807b — packages/schema + apps/web):
bun run test:changed
# Blast-radius consumer tests not auto-selected by test:changed:
bun test packages/vault-engine/src/services/GuestExporter.test.ts
# Inside apps/web:
bunx vitest run src/lib/services/adventure/adventure-creature-import.test.ts
bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error
# Back at repo root:
bun run lint:changed
bunx tsc --noEmit -p packages/schema/tsconfig.json
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
