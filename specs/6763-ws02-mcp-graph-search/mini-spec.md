# WS02: MCP Graph-Aware Search (#6763) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

WS01 extracted the pure, UI-independent vault audit and graph-projection core into `packages/schema/src/vault-audit*.ts` (commit `de9e0c3`), but MCP `search_entities` still only accepts text `query`, `labels`, `labelMatch`, `type`, `limit`, and `cursor`. Answering a simple orphan check (such as auditing a 123-entity vault) forces an MCP client into >130 paginated `search_entities` and per-entity `get_entity` calls. Extending `search_entities` with composable graph predicates, missing-field predicates, an explicit `draftPolicy`, and optional compact connection counts — backed directly by WS01's shared core across foreground, inactive-vault, and background service-worker execution — resolves the N+1 problem in one read-only MCP call with identical semantics whether the UI is open or closed.

### Scope & Boundaries

- **In Scope**:
  - Extend `search_entities` input schema, strict parser, cursor fingerprinting, filtering, and response formatting with composable graph predicates (`minConnections`, `maxConnections`, `connectionTypes`, `connectedTo`, `connectionDirection`, `includeContainment`, `countMode`), optional connection count projection (`includeConnectionCount`), missing-field predicates (`missingDescription`, `missingSummary`, `missingImage`, `missingLabels`, `incomplete`), and `draftPolicy` (`"exclude" | "include" | "only"`).
  - Allow graph, completeness, and `draftPolicy: "only"` queries without dummy `query` text (for example `{"maxConnections":0,"includeContainment":true,"limit":50}`).
  - Execute filtering against the authorised vault projection using `packages/schema`'s `buildVaultConnectionIndex`, `matchesConnectionPredicate`, `hasEntityDescription`, `hasEntitySummary`, `hasEntityImage`, `isEntityUnlabelled`, and `evaluateEntityMissingFields` with `ignoreDanglingTargets: true`.
  - Apply all filters (draft policy, metadata, graph, completeness, and optional text score) **before** pagination, with deterministic ordering, full filter coverage in cursor fingerprints, and `totalMatches` on audit/graph responses.
  - Enrich `VaultNoteSummary`, `VaultEntry`, foreground active `createVaultNoteSource`, inactive-vault sources (`chat-bridge-inactive-source.ts`, `chat-bridge-inactive-search.ts`, `chat-bridge-vault-access.ts`), and background `storedVault` (`background.ts`, consumed by `chat-answers.ts`) so all three execution paths produce equivalent results, including for `lore`-only entities when cached rows lack full text.
  - Update `apps/workers/mcp-relay/mcp.js` to validate booleans, expose the extended `search_entities` schema, and enforce cross-field validation before forwarding to the client.
  - Add unit tests in `packages/chat-bridge-engine` and cross-layer parity/contract tests in `apps/web` and `apps/workers/mcp-relay`, including a 123-entity zero-orphan fixture (80 notes, 22 characters, 12 locations, 9 factions).
- **Out of Scope**:
  - Changes to `packages/schema` (WS01 already exports all required audit and graph primitives).
  - New `audit_vault` or `analyze_graph` MCP tools, connected components, hubs, or articulation/bridge analysis (WS03).
  - Staging ChatGPT end-to-end validation and large-vault MCP benchmarks (WS04).
  - Any UI layout/component changes, mutations, graph repair, or IndexedDB/OPFS/`localStorage` schema migrations.
  - Exposing caller-controlled `visibility`, `includeHiddenConnections`, `ignoreSelfLoops`, or `vault` arguments on `search_entities` (authorisation and visibility projection remain strictly host-enforced).

### Acceptance Criteria

- [ ] `search_entities({"maxConnections":0,"includeContainment":true,"limit":50})` on a 123-entity zero-orphan fixture (80 notes, 22 characters, 12 locations, 9 factions) returns `{ results: [], truncated: false, totalMatches: 0 }` (plus `vaultId` in multi-vault v2 mode) in **one MCP call** with zero `get_entity` calls.
- [ ] All graph predicates (`minConnections`, `maxConnections`, `connectionTypes`, `connectedTo`, `connectionDirection`, `includeContainment`, `countMode`), missing-field predicates (`missingDescription`, `missingSummary`, `missingImage`, `missingLabels`, `incomplete`), `includeConnectionCount`, and `draftPolicy` compose with logical AND alongside existing `query`, `labels`, `labelMatch`, and `type` filters.
- [ ] Legacy bare-string/single-`query` searches remain unchanged (bare array response, drafts included). Existing structured `query`/`labels`/`type`/`limit`/`cursor` searches keep their exact `{ results, truncated, nextCursor?, ambiguousMatch?, ambiguousCount? }` envelope and draft-inclusion default unless graph/audit predicates or `draftPolicy` are supplied.
- [ ] `missingSummary` (excludes `lore`, matching Table's `summaryMode`) and `missingDescription` (includes `lore`, matching native Vault Audit) are both supported and verified on `lore`-only entities — including when warm-start `contentLoaded: false` caches populate `contentPreview` from `lore`.
- [ ] `draftPolicy` defaults to `"exclude"` on audit/graph queries (matching native Vault Audit), `"include"` on legacy and metadata-only structured queries, and honours explicit `"exclude"`, `"include"`, and `"only"` values.
- [ ] Graph and missing-field filters run before pagination; `totalMatches` reflects the full filtered count before slicing; ordering is deterministic (`compareByTitleAndId`, or `score` desc then `compareByTitleAndId` when `query` is non-empty); changing any new filter parameter invalidates pagination cursors.
- [ ] `ignoreDanglingTargets: true` is always set on `buildVaultConnectionIndex` so deleted targets, draft-excluded entries, out-of-scope IDs, and entities excluded by a visibility projection never leak into counts, `connectedTo`, or `connectionTypes` matches.
- [ ] Foreground active vault, inactive vault, and background service worker (UI closed) share the same `chat-bridge-engine` + `schema` implementation and produce equivalent results, including pending local changes via `withChanges` (consistent with #6746; no claim of cloud persistence).
- [ ] `apps/workers/mcp-relay/mcp.js` exposes the exact validated `search_entities` schema (`additionalProperties: false`) and rejects invalid types, bounds, unknown keys, and pairing violations with JSON-RPC `-32602`.

---

## 2. Technical Plan (How & Where)

### Exact `search_entities` Schema & Semantics

All new fields are flat, optional properties on `search_entities.inputSchema` (`additionalProperties: false`). Existing `query`, `labels`, `labelMatch`, `type`, `limit`, and `cursor` constraints are unchanged.

#### Graph Predicate & Count Fields

| Field                    | Type & Bounds                                                             | Default   | Semantics                                                                                                                                                                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `minConnections`         | integer, `0..100000`                                                      | omitted   | Minimum matching connection count (must be `<= maxConnections` when both set).                                                                                                                                                                                                                       |
| `maxConnections`         | integer, `0..100000`                                                      | omitted   | Maximum matching connection count (must be `>= minConnections` when both set).                                                                                                                                                                                                                       |
| `connectionTypes`        | array of `1..20` strings (`minLength: 1`, `maxLength: 64`, no `[\r\n\0]`) | omitted   | Matches edges whose trimmed, lowercased `edge.type` is in the set (containment edges have `type: "parent"`; untyped edges default to `"neutral"`). Normalised via trim + lowercase + deduplicate.                                                                                                    |
| `connectedTo`            | string (`minLength: 1`, `maxLength: 300`, no `[\r\n\0]`)                  | omitted   | Matches entities incident to an edge whose other endpoint is this exact entity ID (trimmed). If the ID is absent from the projected set, `ignoreDanglingTargets: true` yields count `0` (no existence oracle).                                                                                       |
| `connectionDirection`    | `"incoming" \| "outgoing" \| "both"`                                      | `"both"`  | Edge direction evaluated by graph predicates (`minConnections`, `maxConnections`, `connectionTypes`, `connectedTo`). Rejected unless at least one of those four graph predicates is supplied.                                                                                                        |
| `includeContainment`     | boolean                                                                   | `false`   | When `true`, includes `entity.parent` links as child -> parent edges (`kind: "containment"`, `type: "parent"`), matching WS01. Rejected unless a graph filter, `includeConnectionCount: true`, or `incomplete` is supplied.                                                                          |
| `includeConnectionCount` | boolean                                                                   | `false`   | When `true`, attaches `connectionCount: { inbound, outbound, total }` from the exact `VaultConnectionIndex` used for filtering (total counts for that entity under the active `includeContainment` and `countMode`, not filtered by `connectionDirection`/`connectionTypes`/`connectedTo`).          |
| `countMode`              | `"edges" \| "neighbors"`                                                  | `"edges"` | `"edges"` counts each edge separately (native Table/Explorer default); `"neighbors"` counts distinct neighbour IDs (`total` is the distinct union of inbound and outbound neighbours, so reciprocal links count once). Rejected unless a graph filter or `includeConnectionCount: true` is supplied. |

Note on edge semantics (inherited from WS01):

- **Parallel edges**: counted separately in `"edges"` mode; collapsed per neighbour ID in `"neighbors"` mode.
- **Self-loops**: retained (`ignoreSelfLoops: false`, matching native Table/Explorer audit).
- **Dangling targets**: always dropped (`ignoreDanglingTargets: true`), preventing deleted, draft-excluded, or out-of-scope targets from inflating counts or leaking existence.
- **When `connectionTypes` or `connectedTo` is supplied without `minConnections`/`maxConnections`**: matches entities with at least `1` matching edge (`matchesConnectionPredicate` returns `false` when `count === 0`). When `maxConnections: 0` is also supplied (for example `{ connectedTo: "hero", maxConnections: 0 }`), entities with `0` matching edges are returned.

#### Missing-Field Predicate Fields

All five fields accept `boolean`: `true` selects entities missing that property; `false` selects entities that have it. Specified predicates compose with logical AND.

| Field                | Shared Core Backing (`packages/schema`)                                     | Definition                                                                                                                                                                                                                       |
| -------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `missingDescription` | `!hasEntityDescription(entity)`                                             | True when `summary`, `contentPreview`, `content`, and `lore` are all empty/whitespace. Matches native Vault Audit (`computeVaultAuditCounts().missingDescriptions`).                                                             |
| `missingSummary`     | `!hasEntitySummary(entity)`                                                 | True when `summary`, `contentPreview`, and `content` are all empty/whitespace (**excludes `lore`**). Matches Table's `summaryMode` filter.                                                                                       |
| `missingImage`       | `!hasEntityImage(entity)`                                                   | True when `image` is absent, empty/whitespace, `"silhouette:*"`, `"placeholder"`, or a placeholder URL (`isPlaceholderImageUrl`).                                                                                                |
| `missingLabels`      | `isEntityUnlabelled(entity)`                                                | True when `labels` is empty and legacy `tags` fallback is empty (Constitution XII).                                                                                                                                              |
| `incomplete`         | `evaluateEntityMissingFields(entity, index.counts[entity.id]).isIncomplete` | True when `!hasEntityDescription(entity)` **or** `getConnectionTotal(index.counts[entity.id]) === 0`. Respects `includeContainment` and `countMode`. Uses `hasEntityDescription` (includes `lore`), matching native Vault Audit. |

**Key distinction (`missingSummary` vs `missingDescription` on `lore`-only entities)**:
An entity with empty/whitespace `summary`, `contentPreview`, and `content`, but non-empty `lore` (GM-only secret prose), evaluates to `missingSummary: true` and `missingDescription: false` (and `incomplete` depends only on its connection count).

**Warm-start `contentPreview` hazard (verified in `apps/web/src/lib/services/cache-mapping.ts`)**:
`buildContentPreview(content, lore)` falls back to `lore` when `content` is empty, and `toCachedGraphEntity(record)` copies `record.contentPreview` into `entity.content` with `lore: undefined` and `contentLoaded: false`. Calling `hasEntitySummary` directly on a cached `LocalEntity` would therefore misclassify `lore`-only entities as having a summary. To guarantee parity across foreground active vault, inactive vault, and background SW:

1. `VaultNoteSummary` gains optional `textLoaded?: boolean`.
2. `createVaultNoteSource.listNotes()` and `InactiveVaultAccessProvider.listNotes()` set `textLoaded: entry.contentLoaded === true`, and **only** populate `content` and `lore` when `textLoaded` is `true` (never passing `contentPreview` as `content`), keeping `listNotes()` free of OPFS reads.
3. `storedVault.listNotes()` in `background.ts` already filters to `texts.has(entry.id)` and therefore sets `textLoaded: true` alongside `content: text.content` and `lore: text.lore` with zero extra IO.
4. Inside `chat-bridge-engine/src/search-graph.ts`, whenever `missingSummary !== undefined` on an entry with `textLoaded !== true` — or `missingDescription !== undefined` / `incomplete !== undefined` on an entry with `textLoaded !== true` where `!hasEntityDescription(entry)` (to handle unbackfilled `contentPreview` rows) — the engine hydrates the entry via `readShared` in bounded `READ_BATCH_SIZE = 16` batches (re-checking `isGrantCurrent` between batches) and reuses the hydrated `SharedNote` when formatting the page so each entity is read at most once. When only graph predicates, `missingImage`, `missingLabels`, or `draftPolicy` are requested, zero extra `readShared` calls happen for non-matching entities (so a 123-entity zero-orphan audit performs zero `readNote` calls).

#### `draftPolicy` Defaults & Backward Compatibility

| Query Shape                                                                                                                                                                                                               | Default `draftPolicy`                    | Response Envelope                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------- |
| Unstructured legacy string (or `{"query":"..."}` alone)                                                                                                                                                                   | `"include"` (unchanged)                  | Bare array `[...]`                                                                    |
| Structured `query` / `labels` / `type` / `limit` / `cursor` (with optional `includeConnectionCount`) without graph/completeness/containment/countMode fields                                                              | `"include"` (unchanged)                  | `{ results, truncated, nextCursor?, ambiguousMatch?, ambiguousCount? }`               |
| Audit/graph query (any of `minConnections`, `maxConnections`, `connectionTypes`, `connectedTo`, `missingDescription`, `missingSummary`, `missingImage`, `missingLabels`, `incomplete`, `includeContainment`, `countMode`) | `"exclude"` (matches native Vault Audit) | `{ results, truncated, totalMatches, nextCursor?, ambiguousMatch?, ambiguousCount? }` |
| Explicit `draftPolicy: "exclude" \| "include" \| "only"`                                                                                                                                                                  | Explicit value honoured verbatim         | Includes `totalMatches` (structured envelope)                                         |

- Missing/undefined `entity.status` is treated as non-draft (`"active"`), matching `EntitySchema` and WS01's `matchesDraftPolicy`.
- Under `draftPolicy: "only"`, `projectAuditableEntities` keeps only `status === "draft"` entities before building the graph index; with `ignoreDanglingTargets: true`, edges to non-draft entities are excluded so no non-draft entity leaks into counts or predicates.

#### Target Requirement (`hasSearchTarget`)

A structured `search_entities` call is valid when at least one of the following is present:

- non-empty trimmed `query`
- non-empty `labels`
- non-empty trimmed `type`
- any graph predicate (`minConnections`, `maxConnections`, `connectionTypes`, `connectedTo`)
- any missing-field predicate (`missingDescription`, `missingSummary`, `missingImage`, `missingLabels`, `incomplete`)
- `draftPolicy === "only"`

Rejected with `null` (engine) / `-32602` (relay): `{}`, `{"limit":5}`, `{"cursor":"0"}`, `{"query":"   "}`, `{"includeConnectionCount":true}` alone, `{"draftPolicy":"exclude"}` or `{"draftPolicy":"include"}` alone, `minConnections > maxConnections`, pairing violations (`labelMatch` without `labels`, `connectionDirection` without a graph filter, `countMode` without a graph filter or `includeConnectionCount: true`, `includeContainment` without a graph filter / `includeConnectionCount: true` / `incomplete`), invalid bounds/types, and unknown keys. Malformed JSON starting with `{` continues to fall back to literal text search in `parseSearchEntitiesArgs`.

#### Authorisation, Visibility & Secrecy

- The paired MCP client is the GM's authorised single-vault session (consistent with `get_entity` and existing `search_entities`, which return `hiddenFromPlayers: true` and `gmOnlyExcerpt`).
- `buildVaultConnectionIndex` runs over `source.listNotes()` with `ignoreDanglingTargets: true` and `includeHiddenConnections: true` (matching native GM Vault Audit in `vault-audit-types.ts`), and accepts optional internal `visibility` / `includeHiddenConnections` options (not exposed to MCP callers) so any restricted projection automatically drops hidden entities and their incident edges.
- Guest mode and AI-disabled state continue to return `[]` from `listNotes()`, and `isGrantCurrent` is verified before and after `listNotes()` and around every `READ_BATCH_SIZE` batch.
- `vaultId` is never accepted as an argument on `search_entities`; multi-vault v2 requests remain bound to the immutable `RequestEnvelope`.
- Cursor fingerprinting includes all canonicalised extended fields whenever any new field (`minConnections`, `maxConnections`, `connectionTypes` sorted, `connectedTo`, `connectionDirection`, `includeContainment`, `includeConnectionCount`, `countMode`, `missing*`, `incomplete`, or `draftPolicy`) is present (using resolved defaults so equivalent queries share a fingerprint while any parameter change produces `invalid_cursor`). Non-extended legacy structured queries preserve their existing fingerprint string for seamless cursor compatibility.

### Architecture & Touchpoints

- **PR 1 (`WS02a`) — `packages/chat-bridge-engine`** (8 files):
  - `packages/chat-bridge-engine/src/types.ts`: Add optional `AuditableEntity` fields (`status?`, `tags?`, `summary?`, `contentPreview?`, `content?`, `lore?`, `textLoaded?`, `image?`, `parent?`, `connections?`) to `VaultNoteSummary`.
  - `packages/chat-bridge-engine/src/entries.ts`: Add optional `status?: string` and `tags?: string[]` to `VaultEntry`.
  - `packages/chat-bridge-engine/src/search-graph.ts` (**new**, < 300 lines; keeps `search.ts` under 500 lines and avoids growing `answer.ts` past its existing 855 lines per Constitution XIV): Field parsers/validators, pairing rules, `isAuditOrGraphQuery`, `resolveEffectiveDraftPolicy`, `needsConnectionIndex`, `buildSearchConnectionIndex`, `matchesMissingFieldPredicates`, and `filterSearchSummariesWithGraph` (including bounded `READ_BATCH_SIZE` text hydration).
  - `packages/chat-bridge-engine/src/search.ts`: Extend `ALLOWED_SEARCH_KEYS`, `SearchEntitiesRequest`, `parseSearchEntitiesArgs`, `computeSearchCursorFingerprint`, and `SearchPageMeta` (`totalMatches?: number`).
  - `packages/chat-bridge-engine/src/answer.ts`: Minimal surgical wiring (~30 lines) to route extended queries through `searchFiltered`, reuse hydrated `SharedNote` instances, emit `totalMatches` for audit/graph queries, and attach `connectionCount` when `includeConnectionCount: true`. (Note: `answer.ts` is already 855 lines — avoid unrelated decomposition in this PR.)
  - `packages/chat-bridge-engine/src/background.ts`: Enrich `storedVault.listNotes()` with `status`, `tags`, `contentPreview` (if present), `content: text.content`, `lore: text.lore`, `textLoaded: true`, `image`, `parent`, and `connections`. (Note: `background.ts` is already 588 lines — edit is strictly confined to `listNotes()`.)
  - `packages/chat-bridge-engine/tests/search-graph.test.ts` (**new**): Unit tests covering all parser rules, graph/missing-field predicates, `draftPolicy` defaults, `lore`-only warm-start hydration, vault-switch cancellation mid-hydration, dangling/hidden/parallel/self-loop edge handling, ordering, `totalMatches`, and cursor invalidation.
  - `packages/chat-bridge-engine/tests/background.test.ts`: Add background `storedVault` graph/orphan/completeness test covering pending `withChanges` writes.
- **PR 2 (`WS02b`) — `apps/web` + `apps/workers/mcp-relay` + Cross-Layer Contract Tests** (11 files):
  - `apps/web/src/lib/stores/chat-bridge.svelte.ts`: Enrich `createVaultNoteSource().listNotes()` with `status`, `tags`, `contentPreview`, `image`, `parent`, `connections`, `textLoaded: entry.contentLoaded === true`, and `content`/`lore` only when `textLoaded` (no OPFS reads). (`chat-bridge.svelte.ts` is 1306 lines — keep edit strictly within `listNotes()`.)
  - `apps/web/src/lib/services/chat-bridge-inactive-source.ts`: Propagate `status` and `tags` in `toVaultEntry`; enrich `listNotes()` identically to `createVaultNoteSource`. (`chat-bridge-inactive-source.ts` is 795 lines — keep edit surgical.)
  - `apps/web/src/lib/services/chat-bridge-inactive-search.ts`: Propagate `status` and `tags` in `toGraphVaultEntry`.
  - `apps/web/src/lib/services/chat-bridge-vault-access.ts`: Propagate `status` and `tags` in `toVaultEntry` so pending `withChanges` overlays on inactive vaults preserve draft status and legacy tags.
  - `apps/web/src/lib/stores/chat-bridge.test.ts`: Update exact `listNotes()` `.toEqual(...)` assertion (lines 928–953) for the enriched optional fields while keeping `expect(vault.readFullEntity).not.toHaveBeenCalled()`.
  - `fixtures/mcp/graph-audit-123-vault.json` (**new**): Deterministic 123-entity zero-orphan fixture (80 notes, 22 characters, 12 locations, 9 factions).
  - `apps/web/src/lib/stores/chat-bridge-graph-search.contract.test.ts` (**new**): Cross-layer parity and acceptance contract test comparing `schema` `auditVault`/`buildVaultConnectionIndex`, active foreground `createVaultNoteSource` (including `contentLoaded: false` warm start), inactive vault `InactiveVaultAccessProvider`, and background service worker `handleChatPush` (`fake-indexeddb`) across the 123-entity zero-orphan fixture (1 call, 0 `get_entity` calls) plus edge cases (orphans, containment-only nodes, disconnected clusters, directed edges, duplicate/parallel edges, self-loops, dangling targets, drafts, `lore`-only entities, placeholders/silhouettes, legacy `tags`, hidden entities, cross-vault isolation).
  - `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`: Add Dexie-backed UI-closed `handleChatPush` graph/orphan/completeness test (including `defaultVisibility` and vault isolation). Note: `chat-answers.ts` itself (700 lines) already passes `GraphEntityRecord` rows and `EntityContentRecord` maps directly into `storedVault` and needs no structural edit (verify TypeScript types during implementation).
  - `apps/web/src/lib/services/chat-bridge-inactive-source.contract.test.ts`: Extend inactive vault contract test with graph/orphan/`missingSummary` assertions and cross-vault isolation.
  - `apps/workers/mcp-relay/mcp.js`: Add `boolean` support to `validateProperty`; extend `searchEntitiesTool.description` and `inputSchema.properties`; update `searchValidationSchema`, `hasSearchTarget`, and `searchArgument` cross-field validation (`minConnections <= maxConnections`, pairing rules). (`mcp.js` is 1087 lines — keep edit surgical.)
  - `apps/workers/mcp-relay/worker.test.js`: Update `Object.keys(searchTool.inputSchema.properties)` assertion (lines 482–489), add `-32602` validation tests for every new field/bound/pairing violation, and add real cross-layer JSON-RPC `tools/call` forwarding tests through the relay to `chat-bridge-engine`'s `answerCommand` (including `{"maxConnections":0,"includeContainment":true,"limit":50}`, missing-field filters, `includeConnectionCount`, and `draftPolicy`).

### Blast-Radius Caller Check

Grepped `packages/` and `apps/` for `search_entities`, `VaultNoteSummary`, `parseSearchEntitiesArgs`, `formatSearchPage`, `matchesNoteFilters`, `listNotes(`, `toVaultEntry`, `toGraphVaultEntry`, `createVaultNoteSource`, and `storedVault`:

- **Impacted (must update in PR 2)**:
  - `apps/web/src/lib/stores/chat-bridge.test.ts` (lines 928–953): exact `.toEqual(...)` check on `createVaultNoteSource().listNotes()`.
  - `apps/workers/mcp-relay/worker.test.js` (lines 482–489): exact `Object.keys(searchTool.inputSchema.properties)` assertion.
- **Unchanged callers to verify green (backward-compatible due to optional fields & preserved legacy envelopes)**:
  - `packages/chat-bridge-engine/tests/answer.test.ts` (lines 1050–1156: malformed brace fallback, invalid args, missing `listNotes`, vault switch mid-flight).
  - `packages/chat-bridge-engine/src/aliases.ts` (uses `VaultNoteSummary` subset).
  - `packages/chat-bridge-engine/src/changes.ts` (audited: `applyEntry` leaves `status` undefined = active, `applyLink` appends to `connections`, `applyMove` updates `parent`; zero changes required).
  - `packages/chat-bridge-engine/src/connection.ts` (line 47: read-tool allowlist only).
  - `apps/web/src/lib/service-worker/chat-answers.contract.test.ts` (lines 586–650: exact `{ results, truncated: false }` on label/type queries).
  - `apps/web/src/lib/stores/chat-bridge-publishing-labels.contract.test.ts` (lines 58–74, 195–243, 377–395: `"draft-copy"` label queries and `{ results: [], truncated: false }`).
  - `apps/web/src/lib/stores/chat-bridge-alias-continuity.contract.test.ts` (lines 361, 488, 497).
  - `apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts` (line 483).
  - `apps/web/src/lib/services/chat-bridge-vault-access.test.ts` (`toVaultEntry` / `toSharedNote` usage).
  - `apps/workers/mcp-relay/relay.js` (line 59: `READS` allowlist), `relay.test.js`, `wake.test.js`, `multi-vault-scope.contract.test.js`, `publishing-vault.harness.js`, `alias-continuity.acceptance.test.js`.

### Data Contracts & State Flow

- Pure stateless computation over `VaultNoteSummary[]` projected through `packages/schema`'s `VaultConnectionIndex` and missing-field predicates.
- No Svelte 5 Runes changes, no store façade changes, no IndexedDB/OPFS/`localStorage` schema changes, and no migrations required.
- Note: `packages/chat-bridge-engine/src/background.ts` and `chat-bridge-inactive-source.ts` continue to exclude entries lacking text records in `storedVault` (existing contract) and overlay pending local writes via `withChanges` (consistent with #6746).

### Failure, Edge & Cancellation Paths

- **Expected path**: Single-call orphan audit (`{"maxConnections":0,"includeContainment":true,"limit":50}`) on a 123-entity zero-orphan vault returns `{ results: [], truncated: false, totalMatches: 0 }` with zero `readNote`/`get_entity` calls. Combined graph + missing-field + label/type/text queries return deterministically ordered, paginated results with optional `connectionCount`.
- **Validation & error paths**: Unknown keys, non-integers/negatives/floats/over-bound integers, `minConnections > maxConnections`, empty/oversized/control-char `connectionTypes` or `connectedTo`, invalid enums, `labelMatch` without `labels`, `connectionDirection` without a graph filter, `countMode` without a graph filter or `includeConnectionCount: true`, `includeContainment` without a connection consumer, empty targets (`{}`, `{"limit":5}`, `{"includeConnectionCount":true}`, `{"draftPolicy":"include"}`), and missing `source.listNotes` all fail closed (`null` in engine, `-32602` in relay).
- **Cursor tampering / mismatch**: Changing any graph, missing-field, count, containment, or `draftPolicy` field while reusing a scoped v2 cursor returns `invalid_cursor`.
- **Cancellation & vault switch**: Vault switch or grant expiry during `listNotes()` or between `READ_BATCH_SIZE` hydration batches drops the reply immediately (`null`).
- **Boundary & privacy cases**: Deleted/dangling targets, out-of-scope `connectedTo` IDs, draft-excluded entries, hidden entities under restricted projections, self-loops, duplicate parallel edges, containment-only nodes, legacy `tags`-only entities, silhouette/placeholder images, and `lore`-only entities on warm-start caches (`contentLoaded: false`) all behave deterministically without leaking inaccessible entities or edges.

---

## 3. Tasks & Execution Sequence (When)

Split into **2 sequential, independently mergeable PR slices** (each `<= 12` files and `<= ~800` added lines):

### PR 1 (`WS02a`): `packages/chat-bridge-engine` (8 files)

- [ ] **Task 1.1: Tests first** — Add `packages/chat-bridge-engine/tests/search-graph.test.ts` and extend `packages/chat-bridge-engine/tests/background.test.ts` covering parser bounds/pairing rules, `draftPolicy` defaults, graph predicates (`edges` vs `neighbors`, containment, direction, types, `connectedTo`, dangling targets, parallel edges, self-loops), missing-field predicates (`missingSummary` vs `missingDescription` on `lore`-only entities, `contentLoaded: false` hydration, vault switch mid-hydration), `includeConnectionCount`, `totalMatches`, cursor invalidation, and `withChanges` parity.
- [ ] **Task 1.2: Types & entry projection** — Extend `VaultNoteSummary` (`src/types.ts`) and `VaultEntry` (`src/entries.ts`) with optional `AuditableEntity` fields and `textLoaded?`; enrich `storedVault.listNotes()` in `src/background.ts`.
- [ ] **Task 1.3: Graph/completeness search module & wiring** — Implement `src/search-graph.ts` (< 300 lines), update `src/search.ts` (allowed keys, request type, parser, cursor fingerprint, `totalMatches` meta), and wire `src/answer.ts` minimally (~30 lines).
- [ ] **Task 1.4: Local review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, record stamp with `bun scripts/codex-review-stamp.mjs`, and run PR 1 checks in Section 4.

### PR 2 (`WS02b`): `apps/web` + `apps/workers/mcp-relay` + Parity/Contract Tests (11 files)

- [ ] **Task 2.1: Fixture & failing contract tests first** — Add `fixtures/mcp/graph-audit-123-vault.json` (123-entity zero-orphan fixture) and `apps/web/src/lib/stores/chat-bridge-graph-search.contract.test.ts`; extend `chat-answers.contract.test.ts`, `chat-bridge-inactive-source.contract.test.ts`, and `apps/workers/mcp-relay/worker.test.js` (including relay -> `answerCommand` cross-layer tests and `-32602` validation cases); update exact `listNotes()` assertion in `chat-bridge.test.ts` and `inputSchema.properties` key assertion in `worker.test.js`.
- [ ] **Task 2.2: Wire `apps/web` note sources** — Enrich `listNotes()` in `chat-bridge.svelte.ts` and `chat-bridge-inactive-source.ts` (with `textLoaded: entry.contentLoaded === true`, omitting `content`/`lore` when `textLoaded` is false so `contentPreview` never masquerades as `content`); propagate `status` and `tags` in `toVaultEntry` (`chat-bridge-inactive-source.ts`, `chat-bridge-vault-access.ts`) and `toGraphVaultEntry` (`chat-bridge-inactive-search.ts`).
- [ ] **Task 2.3: Wire `apps/workers/mcp-relay/mcp.js`** — Add `boolean` support to `validateProperty`; extend `searchEntitiesTool.description`, `inputSchema.properties`, `searchValidationSchema`, `hasSearchTarget`, and `searchArgument` cross-field validation.
- [ ] **Task 2.4: Local review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, record stamp with `bun scripts/codex-review-stamp.mjs`, and run PR 2 checks in Section 4.

---

## 4. Verification Gate

Never run repo-wide `bun run test`, `bun run lint`, or `bun run lint:types`. Run impacted checks per slice:

### PR 1 (`WS02a`)

```bash
git diff --shortstat origin/staging...HEAD
bun run test:changed
bun --cwd packages/chat-bridge-engine test tests/search-graph.test.ts tests/answer.test.ts tests/background.test.ts
bun run lint:changed
bun --cwd packages/chat-bridge-engine tsc --noEmit
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```

### PR 2 (`WS02b`)

```bash
git diff --shortstat origin/staging...HEAD
bun run test:changed
bun --cwd apps/web vitest run \
  src/lib/stores/chat-bridge.test.ts \
  src/lib/stores/chat-bridge-graph-search.contract.test.ts \
  src/lib/stores/chat-bridge-publishing-labels.contract.test.ts \
  src/lib/stores/chat-bridge-alias-continuity.contract.test.ts \
  src/lib/stores/chat-bridge-changes.contract.test.ts \
  src/lib/service-worker/chat-answers.contract.test.ts \
  src/lib/services/chat-bridge-inactive-source.contract.test.ts \
  src/lib/services/chat-bridge-vault-access.test.ts
bun --cwd apps/workers/mcp-relay vitest run worker.test.js relay.test.js multi-vault-scope.contract.test.js
bun run lint:changed
bun --cwd apps/web svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```
