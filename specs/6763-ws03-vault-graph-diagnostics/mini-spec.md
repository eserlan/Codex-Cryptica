# WS03: Bounded Vault & Graph Diagnostics (#6763) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

WS01 extracted the pure, UI-independent audit and graph-projection core into `packages/schema/src/vault-audit*.ts` (`de9e0c3`), and WS02 extended `search_entities` with composable graph and missing-field predicates across foreground, inactive-vault, and background service-worker paths (`bb1d679`, `d4548a7`). Two gaps remain from Epic #6763:

1. **No single-call Vault Audit summary**: MCP clients still need multiple `search_entities` calls to obtain native `VaultAuditCounts` (`totalEntities`, `missingImages`, `missingDescriptions`, `zeroConnections`, `unlabelled`, `incomplete`) alongside bounded lists of matching entities per category.
2. **No structural graph diagnostics**: Nothing outside Cytoscape's UI-bound orbit layout ([`packages/graph-engine/src/layouts/orbit.ts`](../../packages/graph-engine/src/layouts/orbit.ts)) analyses vault topology. Answering structural questions — disconnected clusters versus isolated nodes, hubs, degree/relationship distributions, underconnected nodes, bridges, articulation points, or directed reachability versus weak connectivity — requires either client-side fan-out or UI-only rendering dependencies that cannot run in the service worker.

WS03 adds two strictly read-only, bounded MCP tools backed by a single pure UI-independent graph-analysis engine in `packages/schema`:

- **`audit_vault`**: Native `VaultAuditCounts` plus optional bounded/paginated compact entity lists per finding category.
- **`analyze_graph`**: Compact structural graph summaries and bounded/paginated diagnostics using iterative algorithms (zero recursion, zero Svelte/Cytoscape dependencies).

### Scope & Boundaries

- **In Scope**:
  - Add pure, UI-independent structural graph analysis in `packages/schema/src/vault-graph-analysis.ts` operating over WS01's `VaultConnectionIndex` and projected `AuditableEntity[]` snapshot (re-exported from `packages/schema/src/index.ts`).
  - Extend `ScopedCursorTool` / `SCOPED_CURSOR_TOOLS` in `packages/schema/src/chat-bridge-scope.ts` with `"audit_vault"` and `"analyze_graph"`.
  - Add read-only `audit_vault` and `analyze_graph` handlers, strict parsers, `v2:` cursor handling, bounded hydration, and double-JSON `MAX_REPLY_CHARS` budget trimming in `packages/chat-bridge-engine`.
  - Register `audit_vault` and `analyze_graph` as read-only tools in `apps/workers/mcp-relay` (`mcp.js`, `diagnostics-tools.js`, `relay.js`, `grants.js`, `smoke.mjs`) with strict JSON-RPC `-32602` validation.
  - Add unit tests in `packages/schema` and `packages/chat-bridge-engine`, plus relay validation/forwarding tests and cross-layer foreground/inactive/background contract tests in `apps/web` reusing `fixtures/mcp/graph-audit-123-vault.json`.
- **Out of Scope**:
  - Staging ChatGPT end-to-end validation and large-vault MCP latency/memory benchmarks (WS04).
  - Changes to `packages/graph-engine` (it depends on Cytoscape; background execution must remain free of Cytoscape and Svelte).
  - Changes to existing `apps/web` note sources (`chat-bridge.svelte.ts`, `chat-bridge-inactive-source.ts`, `chat-bridge-inactive-search.ts`, `chat-bridge-vault-access.ts`, `chat-answers.ts`) or `packages/chat-bridge-engine/src/background.ts` — WS02 already propagates all `AuditableEntity` fields, `contentPreview`, and `textLoaded`.
  - Any UI markup/component changes, graph editing, automated repair, arbitrary graph query languages, or IndexedDB/OPFS/`localStorage` schema changes/migrations.
  - Exposing caller-controlled `vault`, `vaultId`, `visibility`, `includeHiddenConnections`, or `ignoreSelfLoops` arguments (authorisation and visibility projection remain strictly host-enforced).

### Acceptance Criteria

- [ ] `packages/schema` exports `analyzeVaultGraph` with zero Svelte, DOM, IndexedDB, or Cytoscape dependencies, using iterative Tarjan DFS (verified on a 10,000-node deep path without call-stack overflow), integer vertex indices / `Map` / `Set` / `Object.create(null)` dictionaries (immune to `__proto__` / `constructor` IDs), and explicit multigraph bridge multiplicity checks.
- [ ] `audit_vault` returns native `VaultAuditCounts` (`totalEntities`, `missingImages`, `missingDescriptions`, `zeroConnections`, `unlabelled`, `incomplete`) matching `schema`'s `auditVault` and native Table `computeVaultAuditCounts` on identical snapshots and `draftPolicy` / `includeContainment` / `countMode` settings.
- [ ] `audit_vault` evaluates `type` and `labels` scoping **after** building the authorised `VaultConnectionIndex` on the full draft/visibility-projected vault so cross-type and cross-label edges are preserved (matching native "Unconnected characters").
- [ ] `audit_vault` handles warm-start `textLoaded !== true` entries safely via bounded `READ_BATCH_SIZE = 16` hydration (capped at `MAX_AUDIT_HYDRATIONS = 500`), exposing `hydrationTruncated` and `unhydratedDescriptionCount` if capped so `lore`-only entities are never silently misclassified.
- [ ] `analyze_graph` distinguishes weak connectivity from directed reachability (`disconnectedComponents` vs `directedStats` + optional `reachabilityFrom`), distinguishes isolated nodes from clusters of size `>= 2`, distinguishes self-loop-only nodes from true orphans (`isolatedNodeCount === orphanCount + selfLoopOnlyNodeCount`), and never marks parallel or reciprocal edges as bridges.
- [ ] Both tools emit strictly compact entity references (`id`, truncated `title`, `type`, optional `hiddenFromPlayers`, and graph degree counts where applicable) — never `content`, `lore`, `summary`, `contentPreview`, `excerpt`, `gmOnlyExcerpt`, or image paths/URLs.
- [ ] Both tools guarantee double-JSON serialised replies fit within `MAX_REPLY_CHARS - 200` (`63,800` chars), enforce `MAX_GRAPH_ANALYSIS_ENTITIES = 20_000` and `MAX_GRAPH_ANALYSIS_EDGES = 200_000` with structured `vault_too_large` refusal, and expose `truncated`, `snapshotEntityCount`, `draftPolicy`, `includeContainment`, and `countMode`.
- [ ] `ignoreDanglingTargets: true` is always enforced; inaccessible, draft-excluded, deleted, or visibility-filtered entities and edges never leak into counts, components, bridges, articulation points, or `reachabilityFrom` (absent IDs yield `existsInSnapshot: false` and zero counts).
- [ ] Active foreground tab, inactive vault, and background service worker (UI closed) share the exact same engine and produce equivalent outputs on the 123-entity fixture and edge-case vault (including pending local `withChanges` overlays and AI-disabled refusal).
- [ ] `apps/workers/mcp-relay` registers `audit_vault` and `analyze_graph` as read-only tools (accessible on `vault:read`-only grants; never in `WRITE_TOOLS` or `FOREGROUND_READS`), rejects invalid shapes/bounds/pairing/unknown keys with JSON-RPC `-32602`, and preserves all 17 existing tools and tests.

---

## 2. Technical Plan (How & Where)

### Shared Architecture Notes (Verified Against Codebase)

- **No `CommandKind` union exists**: `packages/chat-bridge-engine/src/types.ts` defines `BridgeCommand` with `name: string`. Read-only tool routing is governed by four allowlists/dispatchers that must stay in sync:
  - `packages/chat-bridge-engine/src/connection.ts` (`READS`)
  - `packages/chat-bridge-engine/src/answer.ts` (`answerCommand`)
  - `apps/workers/mcp-relay/relay.js` (`READS`)
  - `apps/workers/mcp-relay/grants.js` (`READ_COMMANDS`)
- **Pure package ownership**: `packages/schema` is already imported by `apps/web`, `packages/chat-bridge-engine`, `apps/web/src/lib/service-worker/chat-answers.ts`, and `apps/workers/mcp-relay`. Placing `vault-graph-analysis.ts` in `packages/schema` (re-exported via `src/index.ts`, leaving `package.json` `exports` untouched so `subpath-exports.test.ts` stays green) requires zero new packages or dependencies.
- **Note-source parity already delivered by WS02**: Active `createVaultNoteSource().listNotes()`, inactive `InactiveVaultAccessProvider.listNotes()`, and background `storedVault().listNotes()` already expose `status`, `tags`, `summary`, `contentPreview`, `image`, `parent`, `connections`, `textLoaded`, and `content`/`lore` (only when `textLoaded === true`). WS03 requires zero edits to those sources.
- **Authorisation & secrecy**: The paired MCP session is the GM's authorised single-vault session. Both tools always build `VaultConnectionIndex` with `ignoreDanglingTargets: true`, `ignoreSelfLoops: false`, and `includeHiddenConnections: true` by default (matching native GM Vault Audit and WS02), while accepting optional internal `visibility` / `includeHiddenConnections` options (never exposed to MCP callers) so restricted projections drop hidden entities and incident edges before any analysis runs. `isGrantCurrent` is verified before/after `listNotes()` and around every hydration batch. In multi-vault v2 mode, responses include `vaultId` via `ensureVaultIdOnJson` and cursors use `v2:` scoped tokens bound to `vaultId`, `tool`, `offset`, and SHA-256 parameter fingerprint `fp`.

### Exact Tool Schema: `audit_vault`

Tool annotations: `{ readOnlyHint: true, openWorldHint: false, destructiveHint: false }`.
`inputSchema`: `type: "object"`, `additionalProperties: false`, no required fields (`{}` is valid and returns counts only).

| Field                | Type & Bounds                                                                                                                          | Default                        | Semantics                                                                                                                           |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `draftPolicy`        | `"exclude" \| "include" \| "only"`                                                                                                     | `"exclude"`                    | Draft inclusion policy applied before building `VaultConnectionIndex` (matches native Vault Audit default).                         |
| `includeContainment` | `boolean`                                                                                                                              | `false`                        | When `true`, includes `entity.parent` links as child → parent edges (`kind: "containment"`, `type: "parent"`).                      |
| `countMode`          | `"edges" \| "neighbors"`                                                                                                               | `"edges"`                      | `"edges"` counts each edge separately (native default); `"neighbors"` counts distinct neighbour IDs.                                |
| `type`               | `string` (`minLength: 1`, `maxLength: 64`, no `[\r\n\0]`)                                                                              | omitted                        | Optional case-insensitive entity type scope applied **after** full-vault connection indexing so cross-type links remain valid.      |
| `labels`             | `string[]` (`1..20` items, `normalizeEntityLabel !== null`)                                                                            | omitted                        | Optional label scope applied **after** full-vault connection indexing (matches `matchesNoteFilters` on normalised `entity.labels`). |
| `labelMatch`         | `"all" \| "any"`                                                                                                                       | `"all"`                        | Label matching mode; rejected unless `labels` is supplied.                                                                          |
| `categories`         | `string[]` (`1..5` unique values from `"missingImages" \| "missingDescriptions" \| "zeroConnections" \| "unlabelled" \| "incomplete"`) | omitted                        | Which finding lists to include in `findings`. When supplied without `limit`, defaults `limit` to `10`.                              |
| `limit`              | `integer` (`0..50`)                                                                                                                    | `0` (`10` if `categories` set) | Maximum compact entity refs returned per finding category. `0` returns counts only (no `findings` lists).                           |
| `cursor`             | `string` (`^(?:0\|[1-9]\d{0,5}\|v2:[A-Za-z0-9_-]+)$`, max 512 chars)                                                                   | omitted                        | Pagination cursor. **Rejected unless `categories` has length `1` and `limit >= 1`.**                                                |

Note on `labels` scope vs `isEntityUnlabelled`: `type` and `labels` scoping reuses `matchesNoteFilters` from `packages/chat-bridge-engine/src/search.ts` for parity with `search_entities`, while `unlabelled` counting uses `schema`'s `isEntityUnlabelled` (which checks `labels` with legacy `tags` fallback per Constitution XII).

#### `audit_vault` Response Envelope

```json
{
  "vaultId": "optional-in-v2-only",
  "draftPolicy": "exclude",
  "includeContainment": false,
  "countMode": "edges",
  "snapshotEntityCount": 123,
  "scopedEntityCount": 123,
  "counts": {
    "totalEntities": 123,
    "missingImages": 0,
    "missingDescriptions": 0,
    "zeroConnections": 0,
    "unlabelled": 0,
    "incomplete": 0
  },
  "truncated": false,
  "hydrationTruncated": false,
  "unhydratedDescriptionCount": 0,
  "findings": {
    "zeroConnections": {
      "total": 2,
      "returned": 2,
      "truncated": false,
      "nextCursor": "optional-when-single-category-paged",
      "items": [
        {
          "id": "hermit",
          "title": "The Hermit",
          "type": "character",
          "hiddenFromPlayers": true
        }
      ]
    }
  }
}
```

- `findings` is omitted when `limit === 0` (counts-only mode).
- `hydrationTruncated` and `unhydratedDescriptionCount` are omitted when `false` / `0`.
- `scopedEntityCount` equals `counts.totalEntities`; `snapshotEntityCount` reports the full draft/visibility-projected vault size used for connection indexing.
- Compact entity items never include `content`, `lore`, `summary`, `contentPreview`, `excerpt`, `gmOnlyExcerpt`, or `image`. `title` is capped at `120` chars.
- Finding items are deterministically ordered by `compareByTitleAndId`.
- Cursor fingerprint payload (canonicalised JSON hashed via `computeCursorFingerprint`): `{ tool: "audit_vault", draftPolicy, includeContainment, countMode, type, labels, labelMatch, category }`. Changing any parameter invalidates the cursor (`invalid_cursor`).
- Warm-start hydration rule: on unbackfilled rows (`entry.textLoaded !== true`) where `!hasEntityDescription(entry)` (and `missingDescriptions` / `incomplete` is needed), hydrate via `readShared` in `READ_BATCH_SIZE = 16` batches up to `MAX_AUDIT_HYDRATIONS = 500`, re-checking `isGrantCurrent` before and after each batch. If more than `500` ambiguous rows exist, stop hydrating, set `hydrationTruncated: true` and `unhydratedDescriptionCount`, and evaluate remaining rows strictly with their existing metadata (never silently returning an unmarked partial count). Note that `missingImages`, `unlabelled`, and `zeroConnections` require zero `readNote` calls.

### Exact Tool Schema: `analyze_graph`

Tool annotations: `{ readOnlyHint: true, openWorldHint: false, destructiveHint: false }`.
`inputSchema`: `type: "object"`, `additionalProperties: false`, no required fields (`{}` returns compact summaries across all 9 sections).

| Field                       | Type & Bounds                                                                                                                                                                                                              | Default     | Semantics                                                                                                                                                                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `draftPolicy`               | `"exclude" \| "include" \| "only"`                                                                                                                                                                                         | `"exclude"` | Draft inclusion policy applied before building `VaultConnectionIndex`.                                                                                                                                                                         |
| `includeContainment`        | `boolean`                                                                                                                                                                                                                  | `false`     | Include `entity.parent` links as child → parent edges (`kind: "containment"`, `type: "parent"`).                                                                                                                                               |
| `countMode`                 | `"edges" \| "neighbors"`                                                                                                                                                                                                   | `"edges"`   | Degree counting mode used for `orphans`, `hubs`, `underconnected`, and `degreeDistribution`.                                                                                                                                                   |
| `sections`                  | `string[]` (`1..9` unique values from `"orphans" \| "disconnectedComponents" \| "hubs" \| "degreeDistribution" \| "relationshipDistribution" \| "underconnected" \| "bridges" \| "articulationPoints" \| "directedStats"`) | all 9       | Restricts computed/returned sections.                                                                                                                                                                                                          |
| `limit`                     | `integer` (`1..50`)                                                                                                                                                                                                        | `10`        | Maximum items returned per bounded section list (and sample `sources`/`sinks` in `directedStats`).                                                                                                                                             |
| `cursor`                    | `string` (`^(?:0\|[1-9]\d{0,5}\|v2:[A-Za-z0-9_-]+)$`, max 512 chars)                                                                                                                                                       | omitted     | Pagination cursor. **Rejected unless `sections` has length `1` and names a paginatable section** (`orphans`, `disconnectedComponents`, `hubs`, `underconnected`, `bridges`, `articulationPoints`, `relationshipDistribution`).                 |
| `underconnectedMaxDegree`   | `integer` (`1..100000`)                                                                                                                                                                                                    | `1`         | Upper inclusive degree threshold for non-orphan `underconnected` entities (`1 <= degree <= underconnectedMaxDegree`). Rejected if `sections` is set and excludes `"underconnected"`.                                                           |
| `componentSort`             | `"largest" \| "smallest"`                                                                                                                                                                                                  | `"largest"` | Sort order for cluster entries (`size >= 2`) in `disconnectedComponents`. Rejected if `sections` is set and excludes `"disconnectedComponents"`.                                                                                               |
| `includeIsolatedComponents` | `boolean`                                                                                                                                                                                                                  | `false`     | When `true`, includes size-1 components in `disconnectedComponents.items` alongside clusters (`size >= 2`). Rejected if `sections` is set and excludes `"disconnectedComponents"`.                                                             |
| `reachabilityFrom`          | `string` (`minLength: 1`, `maxLength: 300`, no `[\r\n\0]`)                                                                                                                                                                 | omitted     | Optional origin entity ID for directed vs undirected BFS reachability inside `directedStats`. Rejected if `sections` is set and excludes `"directedStats"`. Absent IDs return `existsInSnapshot: false` and zero counts (no existence oracle). |

#### `analyze_graph` Response Envelope

Top-level fields (always present): `vaultId?` (v2 only), `draftPolicy`, `includeContainment`, `countMode`, `snapshotEntityCount`, `edgeCount`, `truncated` (true if any returned section is truncated).

Per-section shapes (only requested sections are included):

- **`orphans`**: `{ total, returned, truncated, nextCursor?, items: CompactGraphNode[] }` — entities with `getConnectionTotal(counts[id]) === 0` (matches WS01 `zeroConnections` and WS02 `maxConnections: 0`). Ordered by `compareByTitleAndId`.
- **`disconnectedComponents`**: `{ componentCount, isolatedNodeCount, clusterCount, largestComponentSize, isConnected, componentSort, totalListed, returned, truncated, nextCursor?, items: GraphComponentSummary[] }` — each `GraphComponentSummary` holds `{ componentId, size, edgeCount, sampleMembers: CompactGraphNode[] (max 5), truncatedMembers: boolean }`. Exact invariant documented and tested: `isolatedNodeCount === orphanCount + selfLoopOnlyNodeCount`.
- **`hubs`**: `{ total, returned, truncated, nextCursor?, items: CompactGraphNode[] }` — entities with `degree >= 1`, sorted by `degree` desc then `compareByTitleAndId`. Each item carries `id`, `title`, `type`, `hiddenFromPlayers?`, `degree`, `inbound`, `outbound`.
- **`degreeDistribution`**: `{ min, max, mean, median, p90, zeroCount, totalDegreeSum, buckets: DegreeBucket[] }` — 6 fixed buckets: `0`, `1`, `2-3`, `4-6`, `7-12`, `13+`. (`mean` rounded to 2 decimal places; all metrics `0` on an empty vault.)
- **`relationshipDistribution`**: `{ totalTypes, totalEdges, hiddenEdgeCount, containmentEdgeCount, returned, truncated, nextCursor?, items: Array<{ type, count, hiddenCount?, containmentCount? }> }` — normalised `edge.type.trim().toLowerCase() || "neutral"`, sorted by `count` desc then `type` asc.
- **`underconnected`**: `{ maxDegree, total, returned, truncated, nextCursor?, items: CompactGraphNode[] }` — non-orphan entities with `1 <= degree <= maxDegree`, sorted by `degree` asc then `compareByTitleAndId`.
- **`bridges`**: `{ total, returned, truncated, nextCursor?, items: Array<{ sourceId, sourceTitle, targetId, targetTitle, type, kind, hiddenFromPlayers?: true }> }` — strict multigraph bridges (simple undirected bridge with `low[u] > disc[p]` **and** undirected edge multiplicity `=== 1`). Ordered deterministically by `(sourceId, targetId, type)`. Note: `hiddenFromPlayers` is set if either endpoint is hidden or the edge is hidden.
- **`articulationPoints`**: `{ total, returned, truncated, nextCursor?, items: CompactGraphNode[] }` — cut vertices in the undirected projection (`ignoreSelfLoops` internally, parallel edges irrelevant). Ordered by `degree` desc then `compareByTitleAndId`.
- **`directedStats`**: `{ directedEdgeCount, sourceCount, sinkCount, reciprocalPairCount, selfLoopEdgeCount, selfLoopNodeCount, selfLoopOnlyNodeCount, sources: CompactGraphNode[], sourcesTruncated: boolean, sinks: CompactGraphNode[], sinksTruncated: boolean, reachability?: { originId, existsInSnapshot, directedReachableCount, undirectedReachableCount, directedUnreachableCount, maxDirectedDistance, maxUndirectedDistance } }`. Reachable counts include `originId` when `existsInSnapshot === true`, so `directedReachableCount + directedUnreachableCount === snapshotEntityCount`.

Cursor fingerprint payload: `{ tool: "analyze_graph", draftPolicy, includeContainment, countMode, section, underconnectedMaxDegree, componentSort, includeIsolatedComponents, reachabilityFrom }`.

### Pure Graph Algorithms (`packages/schema/src/vault-graph-analysis.ts`)

1. **Integer-indexed representation (prototype-safe & fast)**:
   - Sort projected entity IDs lexicographically by UTF-16 code unit into `ids: string[]` (`n = ids.length`) and build `idToIdx = new Map<string, number>()`. Never index plain `{}` by entity ID or edge type; use `Map`, `Set`, or `Object.create(null)`.
   - Deduplicate undirected edges `(min(u, v), max(u, v))` (skipping self-loops `u === v` and dangling endpoints) into parallel simple adjacency arrays (`adj: number[][]`) alongside edge multiplicity counts (`edgeMult: Map<number, number>` keyed by `u * n + v`; safe because `MAX_GRAPH_ANALYSIS_ENTITIES = 20_000` implies `n * n <= 4e8`, well below `Number.MAX_SAFE_INTEGER`) and a single-edge reference (`singleEdgeByPair: Map<number, VaultGraphEdge>`).
   - Build separate directed `outAdj: number[][]` (skipping self-loops) only when `directedStats.reachabilityFrom` is requested.
2. **Weakly connected components (iterative BFS)**:
   - `Int32Array` queue and `componentOf = new Int32Array(n).fill(-1)`. Counts internal undirected edges per component (including self-loops for `edgeCount` accuracy) and distinguishes size-1 nodes from clusters (`size >= 2`). Runs in $O(V + E)$.
3. **Articulation points & bridges (iterative Tarjan DFS — zero recursion)**:
   - Parallel typed-array stacks (`stackU`, `stackP`, `stackI` of length `n`), `disc = new Int32Array(n).fill(-1)`, `low = new Int32Array(n)`, `parentOf = new Int32Array(n).fill(-1)`, `rootChildren = new Int32Array(n)`, `isAp = new Uint8Array(n)`.
   - On backtrack (`u` popped with parent `p !== -1`):
     - `low[p] = Math.min(low[p], low[u])`
     - If `parentOf[p] !== -1 && low[u] >= disc[p]`, mark `isAp[p] = 1`.
     - If `low[u] > disc[p]` and `edgeMult.get(pairKey(p, u)) === 1`, emit the single `VaultGraphEdge` stored in `singleEdgeByPair.get(pairKey(p, u))` as a bridge.
   - On root completion (`parentOf[u] === -1`): if `rootChildren[u] > 1`, mark `isAp[u] = 1`.
   - Parallel edges and reciprocal pairs (`u -> v` plus `v -> u`) have `multiplicity >= 2`, so neither is falsely flagged as a bridge; articulation points are unaffected by parallel edges or self-loops.
   - Runs in $O(V + E)$ time and $O(V + E)$ memory with constant JS call-stack depth ($O(1)$).
4. **Degree distribution, hubs, underconnected, relationship distribution, directed stats**:
   - Single $O(V)$ pass over `index.counts` for `orphans`, `hubs`, `underconnected`, `sources`, `sinks`, and degree sorting for `min`, `max`, `mean`, `median`, `p90`, and 6 fixed histogram buckets.
   - Single $O(E)$ pass over `index.edges` using `Map` for `relationshipDistribution`, `reciprocalPairCount` (checking existence of `(v, u)` for each canonical unordered pair `{u, v}` with `u < v`), `selfLoopEdgeCount`, `selfLoopNodeCount`, and `selfLoopOnlyNodeCount`.
   - Optional `reachabilityFrom`: iterative BFS over `outAdj` and `adj` when `idToIdx.has(reachabilityFrom)`, returning exact distances and reachable/unreachable counts.
5. **Resource caps & reply budget trimming**:
   - `MAX_GRAPH_ANALYSIS_ENTITIES = 20_000` and `MAX_GRAPH_ANALYSIS_EDGES = 200_000`: exceeding either throws a typed `VaultGraphAnalysisLimitError` (mapped by `graph-analysis-command.ts` to structured `{ status: "unavailable", errorCode: "vault_too_large", ... }`).
   - Double-JSON reply budget `MAX_REPLY_CHARS - 200`: after building the requested payload, if `JSON.stringify(JSON.stringify(payload)).length > budget`, iteratively shrink the largest non-empty list(s) (setting `truncated: true` on trimmed sections and top-level `truncated: true`, preserving `nextCursor` pointing to the reduced `offset + returned` when in single-section paged mode; guarding against emitting an unchanged cursor if a single item alone exceeds the budget).

### File Plan & Constitution XIV Sizing

- **New modules (all `< 450` lines)**:
  - `packages/schema/src/vault-graph-analysis.ts` (~380–430 lines)
  - `packages/chat-bridge-engine/src/vault-audit-command.ts` (~250–320 lines)
  - `packages/chat-bridge-engine/src/graph-analysis-command.ts` (~280–350 lines)
  - `apps/workers/mcp-relay/diagnostics-tools.js` (~220–260 lines — avoids bloating `mcp.js`, which is already 1,233 lines)
- **Minimal surgical edits to existing large files**:
  - `packages/chat-bridge-engine/src/answer.ts` (1,008 lines): ~12 lines routing `"audit_vault"` and `"analyze_graph"`.
  - `packages/chat-bridge-engine/src/connection.ts` (1,379 lines): 2 lines adding both names to `READS`.
  - `apps/workers/mcp-relay/mcp.js` (1,233 lines): ~20 lines importing `diagnostics-tools.js`, adding both tools to `tools`, and routing in `readArgument`.
  - `apps/workers/mcp-relay/relay.js` (2,435 lines): 2 lines adding both names to `READS`.
  - `apps/workers/mcp-relay/grants.js` (245 lines): 2 lines adding both names to `READ_COMMANDS`.

### Blast-Radius Caller Check

Grepped `packages/` and `apps/` for `list_labels`, `list_entity_images`, `READS`, `READ_COMMANDS`, `answerCommand`, `ScopedCursorTool`, and `VaultAudit`:

- **Impacted (must update in PR 1 / PR 2 / PR 3)**:
  - `packages/schema/src/chat-bridge-scope.ts` (`ScopedCursorTool`, `SCOPED_CURSOR_TOOLS`) — PR 1.
  - `packages/chat-bridge-engine/src/connection.ts` (`READS`) and `src/answer.ts` (`answerCommand`) — PR 2.
  - `apps/workers/mcp-relay/grants.js` (`READ_COMMANDS`) and `relay.js` (`READS`) — PR 3.
  - `apps/workers/mcp-relay/smoke.mjs` (lines 104–123): exact `tools/list` assertion — PR 3.
  - `apps/workers/mcp-relay/publishing-vault.acceptance.test.js` (lines 38–56, 59–67): exact `tools/list` assertions for read-write and read-only contexts — PR 3.
  - `apps/workers/mcp-relay/relay.test.js` (lines 445–476): read-only session `/read` allowlist assertion — PR 3.
  - `apps/workers/mcp-relay/worker.test.js` (lines 300–311 `legacy("tools/list")`, lines 396–416 full `tools/list` — note existing test title says `"sixteen"` for 17 tools; update to 19 tools) — PR 3.
- **Unchanged callers to verify green**:
  - `packages/schema/src/subpath-exports.test.ts` (unchanged `package.json` `exports`).
  - `packages/chat-bridge-engine/tests/answer.test.ts`, `tests/search-graph.test.ts`.
  - `apps/web/src/lib/services/chat-bridge-inactive-source.contract.test.ts`.
  - `apps/web/src/lib/stores/chat-bridge-graph-search.contract.test.ts`.
  - `apps/workers/mcp-relay/multi-vault-scope.contract.test.js`, `outbound-image-export.contract.test.js`.
  - `apps/web/src/lib/components/table/vaultAudit.parity.test.ts` (zero changes to `vault-audit*.ts`).

### Data Contracts & State Flow

- Pure stateless computation over existing `VaultNoteSummary[]` and `VaultConnectionIndex`.
- Zero Svelte 5 Runes changes, zero store/manager changes, zero IndexedDB/OPFS/`localStorage` schema changes, and zero migrations.
- Background service worker executes the same `audit_vault` / `analyze_graph` handlers via `answerCommand` over `storedVault` (including pending `withChanges` local writes consistent with #6746; no claim of cloud persistence).

### Failure, Edge & Cancellation Paths

- **Expected path**: `audit_vault({})` on the 123-entity zero-orphan fixture returns `{ counts: { totalEntities: 123, zeroConnections: 0, ... }, truncated: false }` in one MCP call with zero `readNote` calls. `analyze_graph({})` returns compact summaries across all 9 sections in one call within `MAX_REPLY_CHARS`.
- **Validation & error paths**: Unknown keys, non-integer/negative/float/over-bound `limit` or `underconnectedMaxDegree`, invalid enums, duplicate/empty/oversized `sections` or `categories`, control characters in `type` / `reachabilityFrom`, `labelMatch` without `labels`, `cursor` without single-category `audit_vault` or single paginatable `analyze_graph` section, section-specific options (`underconnectedMaxDegree`, `componentSort`, `includeIsolatedComponents`, `reachabilityFrom`) passed when that section is excluded, and missing `source.listNotes` all fail closed (`null` in engine, JSON-RPC `-32602` in relay).
- **Resource-limit path**: Vaults exceeding `MAX_GRAPH_ANALYSIS_ENTITIES = 20_000` or `MAX_GRAPH_ANALYSIS_EDGES = 200_000` return structured `{ status: "unavailable", errorCode: "vault_too_large", ... }` without throwing or exhausting memory. Warm-start `audit_vault` vaults exceeding `MAX_AUDIT_HYDRATIONS = 500` stop hydrating and emit `hydrationTruncated: true` + `unhydratedDescriptionCount`.
- **Cursor tampering / mismatch**: Reusing a `v2:` cursor across vaults, tools (`audit_vault` ↔ `analyze_graph` ↔ `search_entities`), or modified filter/option parameters returns `invalid_cursor`.
- **Cancellation & AI-disabled**: Vault switch, grant expiry, or revocation before/after `listNotes()` or between `READ_BATCH_SIZE` hydration batches drops the reply immediately (`null`). AI-disabled refuses background replies (matching `search_entities` and `list_labels`).
- **Topology & privacy edge cases**: Empty vault, single node, true orphans, self-loop-only nodes, containment-only nodes, disconnected clusters of size `>= 2`, parallel/reciprocal edges (not bridges), articulation vertices, deep 10,000-node chains (zero recursion), `__proto__` / `constructor` / `toString` entity IDs, dangling targets, drafts, `lore`-only entities on `contentLoaded: false` warm start, silhouettes/placeholders, legacy `tags`, and hidden GM-only entities under restricted visibility projections all behave deterministically with zero leaks.

---

## 3. Tasks & Execution Sequence (When)

Split into **3 sequential, independently mergeable PR slices** (each `<= 10` files, `<= ~800–1,000` added lines, 1 architectural layer per PR):

### PR 1 (`WS03a`): `packages/schema` — Pure Structural Graph Analysis & Cursor Tool Types (5 files)

- [ ] **Task 1.1: Tests first** — Write `packages/schema/src/vault-graph-analysis.test.ts` (empty/single/star/path/triangle/bowtie/barbell graphs, parallel & reciprocal non-bridges, 10,000-node deep path stack safety, isolated vs cluster components, `largest`/`smallest` sort, `isolatedNodeCount === orphanCount + selfLoopOnlyNodeCount`, degree distribution & buckets, relationship distribution with/without containment & hidden edges, underconnected threshold, directed reachability vs weak connectivity, absent `reachabilityFrom`, draft/visibility/dangling isolation, `__proto__`/`constructor` IDs, entity/edge limit guards). Extend `packages/schema/src/chat-bridge-scope.test.ts` for `"audit_vault"` and `"analyze_graph"` scoped cursors.
- [ ] **Task 1.2: Implement pure core** — Create `packages/schema/src/vault-graph-analysis.ts` (< 450 lines; iterative Tarjan DFS, integer vertex indices, `Map`/`Set`/`Object.create(null)`), update `packages/schema/src/chat-bridge-scope.ts` (`ScopedCursorTool`, `SCOPED_CURSOR_TOOLS`), and re-export from `packages/schema/src/index.ts`.
- [ ] **Task 1.3: Local review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, record stamp via `bun scripts/codex-review-stamp.mjs`, and run PR 1 checks in Section 4.

### PR 2 (`WS03b`): `packages/chat-bridge-engine` — Read-Only Diagnostic Commands & Hydration (8 files)

- [ ] **Task 2.1: Tests first** — Add `packages/chat-bridge-engine/tests/vault-audit-command.test.ts` and `packages/chat-bridge-engine/tests/graph-analysis-command.test.ts` covering parser bounds/pairing/unknown keys, counts-only vs bounded `findings`, post-index `type`/`labels` scoping, `draftPolicy` defaults, `includeContainment`, `countMode`, warm-start `textLoaded: false` hydration (`lore`-only + `MAX_AUDIT_HYDRATIONS` cap), vault-switch cancellation mid-hydration, `vault_too_large`, `v2:` cursor invalidation, double-JSON `MAX_REPLY_CHARS` trimming, and zero body/lore leakage. Extend `packages/chat-bridge-engine/tests/background.test.ts` (pending `withChanges`, AI-disabled) and `tests/scope.test.ts`.
- [ ] **Task 2.2: Implement command modules & minimal routing** — Create `src/vault-audit-command.ts` (< 350 lines) and `src/graph-analysis-command.ts` (< 380 lines); wire `"audit_vault"` and `"analyze_graph"` minimally in `src/answer.ts` (~12 lines) and `src/connection.ts` (`READS`, 2 lines).
- [ ] **Task 2.3: Local review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, record stamp via `bun scripts/codex-review-stamp.mjs`, and run PR 2 checks in Section 4.

### PR 3 (`WS03c`): `apps/workers/mcp-relay` + `apps/web` — Relay Registration & Cross-Layer Contract Tests (10 files)

- [ ] **Task 3.1: Failing contract & relay tests first** — Create `apps/web/src/lib/stores/chat-bridge-diagnostics.contract.test.ts` (123-entity fixture + edge-case vault across `schema` `auditVault`/`analyzeVaultGraph`, native Table `computeVaultAuditCounts`, active foreground `createVaultNoteSource` warm start, inactive `InactiveVaultAccessProvider`, and background SW `handleChatPush`). Extend `apps/web/src/lib/service-worker/chat-answers.contract.test.ts` (UI-closed Dexie `audit_vault` & `analyze_graph`, `defaultVisibility`, AI-disabled, vault isolation). Update `apps/workers/mcp-relay/worker.test.js` (`legacy("tools/list")`, full 19-tool `tools/list`, annotations, `-32602` matrix, real relay → `ChatBridgeConnection` forwarding tests asserting zero body/lore leaks), `relay.test.js`, `publishing-vault.acceptance.test.js`, and `smoke.mjs`.
- [ ] **Task 3.2: Register tools in relay** — Create `apps/workers/mcp-relay/diagnostics-tools.js` (< 260 lines; tool definitions + cross-field validators reusing shared `objectArgument`/`validateProperty` helpers passed from `mcp.js`); wire minimally in `mcp.js` (~20 lines), `relay.js` (`READS`, 2 lines), and `grants.js` (`READ_COMMANDS`, 2 lines).
- [ ] **Task 3.3: Local review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, record stamp via `bun scripts/codex-review-stamp.mjs`, and run PR 3 checks in Section 4.

---

## 4. Verification Gate

Never run repo-wide `bun run test`, `bun run lint`, or `bun run lint:types`. Run impacted checks per slice:

### PR 1 (`WS03a`)

```bash
git diff --shortstat origin/staging...HEAD
bun run test:changed
bun --cwd packages/schema test src/vault-graph-analysis.test.ts src/chat-bridge-scope.test.ts src/subpath-exports.test.ts src/vault-audit.test.ts
bun run lint:changed
bun --cwd packages/schema tsc --noEmit
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```

### PR 2 (`WS03b`)

```bash
git diff --shortstat origin/staging...HEAD
bun run test:changed
bun --cwd packages/chat-bridge-engine test tests/vault-audit-command.test.ts tests/graph-analysis-command.test.ts tests/background.test.ts tests/scope.test.ts tests/answer.test.ts tests/search-graph.test.ts
bun run lint:changed
bun --cwd packages/chat-bridge-engine tsc --noEmit
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```

### PR 3 (`WS03c`)

```bash
git diff --shortstat origin/staging...HEAD
bun run test:changed
bun --cwd apps/web vitest run \
  src/lib/stores/chat-bridge-diagnostics.contract.test.ts \
  src/lib/stores/chat-bridge-graph-search.contract.test.ts \
  src/lib/service-worker/chat-answers.contract.test.ts \
  src/lib/services/chat-bridge-inactive-source.contract.test.ts \
  src/lib/components/table/vaultAudit.parity.test.ts
bun --cwd apps/workers/mcp-relay vitest run \
  worker.test.js \
  relay.test.js \
  publishing-vault.acceptance.test.js \
  multi-vault-scope.contract.test.js \
  outbound-image-export.contract.test.js
bun run lint:changed
bun --cwd apps/web svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```
