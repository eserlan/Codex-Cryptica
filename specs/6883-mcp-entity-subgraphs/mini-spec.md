# MCP: Bounded Entity Subgraphs & Containment Trees (#6883) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

MCP clients currently lack a single read-only call to retrieve an entity neighbourhood—for example a tavern, everything contained inside it, and its connected NPCs or factions—without issuing N+1 `search_entities` and `get_entity` calls. While #6763 delivered graph-aware `search_entities`, `audit_vault`, and structural `analyze_graph` summaries, none of those tools return a bounded, deduplicated subgraph with typed edges, containment trees, compact metadata + optional body/lore opt-in, revisions, boundary refs, and resumable pagination. Adding `get_subgraph` on top of the existing `packages/schema` graph index (`buildBoundedVaultConnectionIndex`) solves this in one bounded MCP call with identical semantics across foreground, inactive-vault, and background service-worker paths.

### Scope & Boundaries

- **In Scope**:
  - Add a single read-only, bounded MCP tool: **`get_subgraph`**, supporting both relationship neighbourhoods and containment-tree walks (`includeContainment: true, includeRelationships: false, direction: "incoming"`).
  - Extend `ScopedCursorTool` / `SCOPED_CURSOR_TOOLS` in `packages/schema/src/chat-bridge-scope.ts` with `"get_subgraph"`.
  - Implement strict argument parsing, deterministic BFS traversal, bounded hydration, `:t=<mask>` revision safety, `v2:` scoped cursors, `snapshotFingerprint`, `boundary` refs, and double-JSON `MAX_REPLY_CHARS` budget trimming inside `packages/chat-bridge-engine`.
  - Register `get_subgraph` as a read-only tool in `apps/workers/mcp-relay` (`subgraph-tools.js`, `mcp.js`, `relay-protocol.js`, `grants.js`, `client-meta.js`, `smoke.mjs`) with JSON-RPC `-32602` validation and `VAULT_WIDE_READS` outdated-app reload prompt handling.
  - Advertise `"get_subgraph"` in `CLIENT_CAPABILITIES` and register `"get_subgraph"` in `outdated-app.ts` `KNOWN_COMMANDS` and `connection.ts` `READS`.
  - Add unit tests and a 500-node / 2,000-edge benchmark test in `packages/chat-bridge-engine`, plus relay contract tests and a 3-way foreground / inactive-vault / background SW parity contract test in `apps/web` reusing `fixtures/mcp/graph-audit-123-vault.json` and `fixtures/mcp/graph-audit-edge-cases-vault.json`.
- **Out of Scope**:
  - Adding a separate `get_entity_children` tool (see Section 2 tradeoff analysis).
  - Changes to `packages/schema/src/vault-audit-graph.ts`, `vault-audit.ts`, or `vault-graph-analysis*.ts` (all required indexing, projection, ordering, and error primitives already exist).
  - Changes to `apps/web` note sources (`chat-bridge-note-source.ts`, `chat-bridge-inactive-source.ts`) or `packages/chat-bridge-engine/src/background.ts` (WS02/WS03 already propagate `status`, `tags`, `summary`, `contentPreview`, `image`, `parent`, `connections`, `textLoaded`, and `hasDescription`).
  - Any UI components/stores, graph mutations, arbitrary query languages (Cypher/GraphQL), shortest-path queries, or IndexedDB/OPFS/`localStorage` schema migrations.
  - Exposing caller-controlled `vault`, `vaultId`, `visibility`, `includeHiddenConnections`, or `ignoreSelfLoops` arguments (authorisation and visibility projection remain strictly host-enforced).

### Acceptance Criteria

- [ ] `get_subgraph` retrieves a multi-hop location neighbourhood or containment tree in one read-only MCP call with deduplicated `nodes` and `edges` (distinguishing `kind: "containment"` vs `kind: "relationship"`), deterministic code-unit ordering, `snapshotFingerprint`, `boundary` refs, `truncated` reason/flags, and resumable `nextCursor`.
- [ ] Single-call containment-tree retrieval (`{ roots: ["tavern"], includeContainment: true, includeRelationships: false, direction: "incoming", maxDepth: 3 }`) walks descendants cleanly and explicitly documents `VaultConnectionIndex`'s canonical `child -> parent` containment edge orientation.
- [ ] Default field mode returns compact metadata (`id`, `title`, `type`, `depth`, `aliases`, `labels`, `parentId`, `hiddenFromPlayers?`, `isDraft?`, `connectionCount`), `summary`/`excerpt` (never leaking `lore` into `excerpt`), and bounded `revision` with **opt-in** `includeText` (`text`) and `includeLore` (`gmOnlyLore`).
- [ ] Every returned `revision` uses `makeEntityRevision` with `:t=<c|l|cl>` domain-separated truncation masks whenever `text` or `gmOnlyLore` is omitted or truncated, so a compact subgraph read can never authorise blindly overwriting an unread body or secret lore field via `update_entity`.
- [ ] Warm-start `textLoaded !== true` vaults call `source.listNotes({ maxExamined, includeBodies: false })` first and hydrate **only returned page nodes** (never the full vault or unexpanded frontier) in `READ_BATCH_SIZE = 16` batches under note and total byte caps, re-checking `isCurrent()` before and after every `await`.
- [ ] Strict privacy & non-existence-oracle guarantees: `buildBoundedVaultConnectionIndex` always enforces `ignoreDanglingTargets: true`. Under restricted visibility projections (`visibility` set), hidden entities and edges never appear in `nodes`, `edges`, `boundary`, or `unresolvedRoots` (absent, draft-excluded, and hidden roots collapse indistinguishably into `unresolvedRoots`), and `includeLore` is silently suppressed. On authorised GM sessions (`visibility` unset), hidden entities/edges are returned with `hiddenFromPlayers: true`.
- [ ] Early bounds enforce `maxNodes`, `maxEdges`, `maxBytes`, `MAX_GRAPH_ANALYSIS_ENTITIES`, and `MAX_GRAPH_ANALYSIS_EDGES` _during_ indexing and BFS traversal—never after materialising an unbounded subgraph.
- [ ] Foreground active vault (`createVaultNoteSource`), inactive vault (`InactiveVaultAccessProvider` with v2 `RequestEnvelope`), and background service worker (`storedVault` + `withChanges`) produce equivalent results on identical snapshots.
- [ ] Older browser tabs missing `get_subgraph` trigger `app_outdated` / `NOT_CARRIED_OUT` reload prompts (never `"No entry with that ID"`), and `apps/workers/mcp-relay` rejects invalid shapes, bounds, pairing violations, and unknown keys with JSON-RPC `-32602`.

---

## 2. Technical Plan (How & Where)

### Key Architectural Decision: Single `get_subgraph` Tool vs `get_subgraph` + `get_entity_children`

**Decision: Ship a single `get_subgraph` tool.** Do not add `get_entity_children`.

- **Tool-budget & directory review hygiene**: The relay currently exposes 24 RW / 12 RO tools. Every additional tool permanently consumes schema tokens on every LLM turn, requires OpenAI/Claude directory metadata (title, hints, per-property descriptions), and multiplies blast-radius maintenance across `worker.test.js`, `smoke.mjs`, `publishing-vault.acceptance.test.js`, `grants.js`, `relay-protocol.js`, `connection.ts`, `outdated-app.ts`, and `client-meta.js`.
- **Clean containment-tree ergonomics**: A containment tree is expressed cleanly as:
  `get_subgraph({ roots: ["tavern"], includeContainment: true, includeRelationships: false, direction: "incoming", maxDepth: 3 })`
  (or `maxDepth: 1` for direct children).
- **Canonical edge direction parity**: In `packages/schema/src/vault-audit-graph.ts`, containment edges are oriented **`child -> parent`** (`type: "parent"`, `kind: "containment"`). Keeping `direction` uniform across both `relationship` and `containment` edges preserves 100% parity with `VaultConnectionIndex`, `search_entities`, and `analyze_graph`:
  - `direction: "incoming"` walks **down** from a parent to its contained children/descendants.
  - `direction: "outgoing"` walks **up** from a child to its parent/ancestors.
  - The tool description and parameter docs state this explicitly with an example to prevent LLM misorientation.

### Edge `kind` Mapping (`packages/schema` -> MCP Output)

`packages/schema` emits `VaultGraphEdge.kind` as `"connection" | "containment"`. On the MCP boundary, `get_subgraph` maps `"connection"` → **`"relationship"`** and keeps **`"containment"`** verbatim to match the existing MCP vocabulary (`create_relationship`). No breaking change is made to `packages/schema`.

### Exact Tool Schema: `get_subgraph`

Tool annotations: `{ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }`.
`inputSchema`: `type: "object"`, `additionalProperties: false`, `required: ["roots"]`.

| Field                  | Type & Bounds                                                              | Default     | Semantics                                                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `roots`                | `string[]` (`1..20` unique trimmed strings, `1..300` chars, no `[\r\n\0]`) | required    | Starting entity IDs for bounded BFS. Deduplicated while preserving deterministic sorted traversal order.                                                                   |
| `direction`            | `"outgoing" \| "incoming" \| "both"`                                       | `"both"`    | Edge direction relative to canonical `sourceId -> targetId` edges. For containment (`child -> parent`), `"incoming"` walks descendants and `"outgoing"` walks ancestors.   |
| `connectionTypes`      | `string[]` (`1..20` strings, `1..64` chars, no `[\r\n\0]`)                 | omitted     | Normalised (`trim().toLowerCase()`, deduplicated) filter matching `edge.type` (`"parent"` for containment; `"neutral"` for untyped links).                                 |
| `includeContainment`   | `boolean`                                                                  | `true`      | Include `entity.parent` containment edges (`kind: "containment"`, `type: "parent"`). Rejected if both `includeContainment` and `includeRelationships` are `false`.         |
| `includeRelationships` | `boolean`                                                                  | `true`      | Include entity connection edges (`kind: "relationship"`). Rejected if both `includeContainment` and `includeRelationships` are `false`.                                    |
| `maxDepth`             | `integer` (`0..5`)                                                         | `1`         | Maximum hop distance from any resolved root (`0` returns only resolved roots and optional intra-root edges).                                                               |
| `draftPolicy`          | `"exclude" \| "include" \| "only"`                                         | `"exclude"` | Applied before indexing (matching Vault Audit / `analyze_graph`).                                                                                                          |
| `maxNodes`             | `integer` (`1..100`)                                                       | `25`        | Maximum distinct nodes in the traversed subgraph (or page cap when paginating). Enforced _during_ BFS.                                                                     |
| `maxEdges`             | `integer` (`0..500`)                                                       | `100`       | Maximum distinct edges included in the subgraph. Only edges whose both endpoints are in the returned/selected node set are emitted. Enforced _during_ BFS/edge collection. |
| `maxBytes`             | `integer` (`1024..62000`)                                                  | `32000`     | Soft double-JSON reply budget clamped strictly below `MAX_REPLY_CHARS - 200` (`63,800` chars).                                                                             |
| `includeText`          | `boolean`                                                                  | `false`     | Opt-in full Markdown body under field name `text` (never `"content"`, avoiding ChatGPT `{}` rendering). Subject to `maxBytes` truncation.                                  |
| `includeLore`          | `boolean`                                                                  | `false`     | Opt-in authorised GM lore under field name `gmOnlyLore`. Silently suppressed on restricted visibility projections.                                                         |
| `includeRevision`      | `boolean`                                                                  | `true`      | Include revision token (`makeEntityRevision` with `:t=<c\|l\|cl>` mask when `text`/`gmOnlyLore` omitted or truncated). Triggers bounded hydration only for returned nodes. |
| `cursor`               | `string` (`^(?:0\|[1-9]\d{0,5}\|v2:[A-Za-z0-9_-]+)$`, max 512 chars)       | omitted     | Resumable pagination cursor bound to `vaultId`, `tool: "get_subgraph"`, `offset`, and SHA-256 parameter fingerprint `fp`.                                                  |

#### Response Envelope

```json
{
  "vaultId": "optional-in-v2-only",
  "snapshotFingerprint": "a1b2c3d4e5f60718",
  "draftPolicy": "exclude",
  "direction": "both",
  "includeContainment": true,
  "includeRelationships": true,
  "maxDepth": 1,
  "roots": ["tavern"],
  "unresolvedRoots": [],
  "totalMatchedNodes": 8,
  "totalMatchedEdges": 11,
  "nodes": [
    {
      "id": "tavern",
      "title": "The Rusty Anchor",
      "type": "location",
      "depth": 0,
      "aliases": [],
      "labels": ["hub"],
      "parentId": "harbour",
      "hiddenFromPlayers": true,
      "connectionCount": { "inbound": 5, "outbound": 2, "total": 7 },
      "excerpt": "A salt-stained waterfront tavern...",
      "revision": "v2:0123456789abcdef:<sha256>:t=cl"
    }
  ],
  "edges": [
    {
      "sourceId": "bartender",
      "targetId": "tavern",
      "type": "parent",
      "kind": "containment"
    },
    {
      "sourceId": "bartender",
      "targetId": "guild",
      "type": "ally",
      "kind": "relationship",
      "hiddenFromPlayers": true
    }
  ],
  "boundary": [
    {
      "id": "harbour",
      "depth": 2,
      "reason": "maxDepth",
      "edgeKind": "containment",
      "direction": "outgoing"
    }
  ],
  "truncated": true,
  "truncationReasons": ["maxDepth"],
  "revisionsTruncated": false,
  "nextCursor": "v2:..."
}
```

- **Field naming & compact safety**:
  - `text` (never `"content"`), `gmOnlyLore` (only when `includeLore: true` and authorised), `excerpt` (capped at `240` chars, **never** falling back to `lore`).
  - `hiddenFromPlayers: true` on hidden nodes and hidden edges (or edges referencing hidden entities on GM sessions).
  - `isDraft: true` when `status === "draft"` (only possible under `draftPolicy: "include" | "only"`).
  - `connectionCount: { inbound, outbound, total }` comes from the full projected `VaultConnectionIndex` (reflecting active `includeContainment`, always ignoring dangling targets), so callers know immediately when a node has unexpanded edges beyond the returned subgraph.
  - `revisionsTruncated` and `unhydratedRevisionCount` are omitted unless hydration hits a cap or fails for one or more returned nodes.
  - `nextCursor` is omitted when `offset + returned >= totalMatchedNodes`.
- **Pagination semantics**:
  - BFS expands deterministically from code-unit sorted `roots` up to `maxDepth` (hard-capped internally at `MAX_SUBGRAPH_TRAVERSAL_NODES = 1_000` and `MAX_SUBGRAPH_TRAVERSAL_EDGES = 5_000` so huge hubs cannot OOM the worker), sorting discovered nodes by `(depth asc, compareByTitleAndId)`.
  - Each page slices `nodes[offset : offset + maxNodes]` (further shrunk if `maxBytes` / `MAX_REPLY_CHARS - 200` is exceeded), and emits `edges` strictly where **both endpoints** belong to the returned page (or total bounded subgraph — specifically both endpoints in the current page so clients never receive dangling edge endpoints on partial pages; `totalMatchedEdges` reports the full bounded traversal count).
  - Cursor fingerprint (`computeCursorFingerprint`): `{ tool: "get_subgraph", roots: sorted, direction, connectionTypes: sorted|null, includeContainment, includeRelationships, maxDepth, draftPolicy, maxNodes, maxEdges, maxBytes, includeText, includeLore, includeRevision }`. Changing any parameter invalidates the cursor (`invalid_cursor`).
  - `snapshotFingerprint` is a 16-hex SHA-256 prefix over sorted projected `(id, type, hidden, status, parent)` and sorted edges `(sourceId, targetId, type, kind, hidden)` — zero extra IO, identical across pages while the graph is unchanged, enabling client-side drift detection without causing spurious `invalid_cursor` failures on unrelated prose edits.

### Warm-Start Hydration & `:t=` Revision Safety

1. Call `source.listNotes({ maxExamined: MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES, includeBodies: false })` — zero body reads for the full vault.
2. Re-check `isCurrent()`. Build `VaultConnectionIndex` with `buildBoundedVaultConnectionIndex` (`ignoreDanglingTargets: true`, `ignoreSelfLoops: false`, `includeContainment`, `includeHiddenConnections: options.includeHiddenConnections ?? true`, `draftPolicy`, `visibility`, `GRAPH_ANALYSIS_BOUNDS`).
3. Run bounded BFS traversal (`subgraph-traversal.ts`). Select the ordered page `pageNodes`.
4. Determine which `pageNodes` require `readNote(id, { maxBytes: MAX_SUBGRAPH_HYDRATION_NOTE_BYTES })`:
   - `includeText === true` or `includeLore === true`: hydrate every page node whose `textLoaded !== true` (or all page nodes because `listNotes({ includeBodies: false })` omits bodies—always hydrate page nodes when `includeText`, `includeLore`, or `includeRevision` is true and body text is absent from the summary!).
   - `includeText === false && includeLore === false && includeRevision === false`: **zero** `readNote` calls (use `entry.summary` directly for `excerpt` when present).
   - Cap total hydrations per call at `MAX_SUBGRAPH_HYDRATIONS = 100` (matching `maxNodes` ceiling) and `MAX_SUBGRAPH_HYDRATION_TOTAL_BYTES = 4 * 1024 * 1024`, reading in `READ_BATCH_SIZE = 16` batches and re-checking `isCurrent()` before and after each batch.
5. **Revision truncation mask (`entity-revision.ts`)**:
   - Let `contentComplete = includeText && !textTruncated`.
   - Let `loreComplete = includeLore && isGmAuthorized && !loreTruncated`.
   - Compute `truncatedMask` for `makeEntityRevision(fullNote, scopedVaultId, truncatedMask)`:
     - `!contentComplete && !loreComplete` → `"cl"` (if `fullNote.content.length > 0` / `fullNote.lore.length > 0`, using `truncatedFieldMaskForReply(fullNote, { text, gmOnlyLore })`!).
     - Calling `truncatedFieldMaskForReply` automatically produces `null` when both fields are empty or fully returned, `"c"` when only `content` was omitted/truncated, `"l"` when only `lore` was omitted/truncated, and `"cl"` when both were omitted/truncated.
   - Re-use the exact `makeEntityRevision` helper so `update_entity` enforces field-truncation rejection identically across `get_entity` and `get_subgraph`.

### Outdated-App & Capability Negotiation

- `packages/chat-bridge-engine/src/outdated-app.ts`: add `"get_subgraph"` to `KNOWN_COMMANDS`.
- `packages/chat-bridge-engine/src/capabilities.ts`: add `"get_subgraph"` to `CLIENT_CAPABILITIES` (inherited by both foreground `/connect` and background `WORKER_CAPABILITIES`).
- `apps/workers/mcp-relay/client-meta.js`: add `get_subgraph: Object.freeze(["get_subgraph"])` to `COMMAND_CAPABILITIES`.
- `apps/workers/mcp-relay/mcp.js`: `VAULT_WIDE_READS` includes `...diagnosticsReadTools` + `subgraphReadTools` (so an older app returning `404` gets `NOT_CARRIED_OUT` asking the user to reload every open Codex Cryptica tab, never `"No entry with that ID"`).

### Architecture & Touchpoints

- **New modules (all `< 320` lines, Constitution XIV)**:
  - `packages/chat-bridge-engine/src/subgraph-parser.ts` (~200 lines): strict parser, bounds, pairing (`includeContainment || includeRelationships`), cursor regex, `buildSubgraphFingerprintPayload`.
  - `packages/chat-bridge-engine/src/subgraph-traversal.ts` (~280 lines): pure prototype-safe BFS (`Map`, `Set`, `Object.create(null)`), deduplicated `nodes` & `edges` (`kind: "containment" | "relationship"`), `boundary`, `unresolvedRoots`, `truncationReasons`, `snapshotFingerprint`.
  - `packages/chat-bridge-engine/src/subgraph-command.ts` (~290 lines): `executeGetSubgraph`, bounded `READ_BATCH_SIZE = 16` hydration with byte limits, `truncatedFieldMaskForReply` + `makeEntityRevision`, `v2:` cursor encoding/decoding, double-JSON `maxBytes` / `MAX_REPLY_CHARS - 200` shrinking.
  - `apps/workers/mcp-relay/subgraph-tools.js` (~190 lines): `get_subgraph` MCP tool schema + `encodeSubgraphArgument` cross-field validator (keeps `mcp.js` and `diagnostics-tools.js` bounded).
- **Minimal surgical edits to existing files**:
  - `packages/schema/src/chat-bridge-scope.ts`: add `"get_subgraph"` to `ScopedCursorTool` and `SCOPED_CURSOR_TOOLS` (2 lines).
  - `packages/chat-bridge-engine/src/answer.ts`: route `"get_subgraph"` alongside `audit_vault` / `analyze_graph` (~6 lines).
  - `packages/chat-bridge-engine/src/connection.ts`: add `"get_subgraph"` to `READS` (1 line).
  - `packages/chat-bridge-engine/src/outdated-app.ts`: add `"get_subgraph"` to `KNOWN_COMMANDS` (1 line).
  - `packages/chat-bridge-engine/src/capabilities.ts`: add `"get_subgraph"` to `CLIENT_CAPABILITIES` (1 line).
  - `apps/workers/mcp-relay/mcp.js`: import `subgraph-tools.js`, include in `tools`, `VAULT_WIDE_READS`, and `readArgument` (~12 lines).
  - `apps/workers/mcp-relay/relay-protocol.js`: add `"get_subgraph"` to `READS` (1 line).
  - `apps/workers/mcp-relay/grants.js`: add `"get_subgraph"` to `READ_COMMANDS` (1 line).
  - `apps/workers/mcp-relay/client-meta.js`: add `get_subgraph` entry to `COMMAND_CAPABILITIES` (1 line).

### Blast-Radius Caller Check

Verified via `rg` across `packages/` and `apps/`:

- **Impacted in PR 1 (capability string assertion)**:
  - `packages/schema/src/chat-bridge-scope.test.ts` (add `"get_subgraph"` scoped cursor round-trip & cross-tool rejection).
  - `apps/web/src/lib/service-worker/chat-answers.contract.test.ts` (line 852: exact `capabilities` string assertion includes every `WORKER_CAPABILITIES` entry).
- **Impacted in PR 2 (exact `tools/list`, count, & allowlist assertions)**:
  - `apps/workers/mcp-relay/worker.test.js` (lines 300–325 `legacy("tools/list")`, lines 405–455 full `tools/list` + description check, line 3428 `toHaveLength(24)` → `25`).
  - `apps/workers/mcp-relay/smoke.mjs` (lines 104–126 exact `tools/list`).
  - `apps/workers/mcp-relay/relay.test.js` (lines 475–490 read-only `/read` allowlist).
  - `apps/workers/mcp-relay/publishing-vault.acceptance.test.js` (lines 38–80 RW/RO `tools/list`).
  - `apps/workers/mcp-relay/graph-audit.acceptance.test.js` (lines 288–289: `24 -> 25`, `12 -> 13`).
  - `apps/workers/mcp-relay/direct-image-transfer.contract.test.js` (line 284: `24 -> 25`).
  - `apps/workers/mcp-relay/alias-continuity.acceptance.test.js` (lines 312–313: `24 -> 25`, `12 -> 13`).
  - `apps/workers/mcp-relay/outbound-image-export.contract.test.js` (lines 315, 700: `24 -> 25`, `12 -> 13`).
  - `apps/workers/mcp-relay/outdated-app.contract.test.js` (add `get_subgraph` 404 reload prompt + `COMMAND_CAPABILITIES` check).
- **Unchanged callers to verify green**:
  - `packages/chat-bridge-engine/tests/capabilities.test.ts`, `tests/answer.test.ts`, `tests/entity-field-reads.test.ts`.
  - `packages/schema/src/subpath-exports.test.ts`.
  - `apps/web/src/lib/stores/chat-bridge-diagnostics.contract.test.ts`, `chat-bridge-graph-search.contract.test.ts`, `chat-bridge-four-way-parity.contract.test.ts`.
  - `apps/web/src/lib/services/chat-bridge-inactive-source.contract.test.ts`.
  - `apps/workers/mcp-relay/multi-vault-scope.contract.test.js`.

### Data Contracts & State Flow

- Pure stateless computation over `VaultNoteSummary[]` and `VaultConnectionIndex`.
- Zero Svelte 5 Runes changes, zero store manager changes, zero IndexedDB/OPFS/`localStorage` schema changes, and zero migrations.
- Background service worker executes the exact same `executeGetSubgraph` handler via `answerCommand` over `storedVault` (including pending `withChanges` overlays consistent with #6746; no claim of cloud persistence).

### Failure, Edge & Cancellation Paths

- **Expected path**: Single-call `get_subgraph` returns deduplicated, deterministically ordered `nodes` and `edges` (`kind: "containment" | "relationship"`), `connectionCount`, `excerpt`, `revision`, `snapshotFingerprint`, `boundary`, and `truncated`. Containment-tree mode (`includeRelationships: false, includeContainment: true, direction: "incoming"`) retrieves nested children without N+1 calls.
- **Validation & error paths**: Missing/empty/duplicate/over-bound `roots`, unknown keys, `includeContainment: false` + `includeRelationships: false`, `maxDepth` outside `0..5`, `maxNodes` outside `1..100`, `maxEdges` outside `0..500`, `maxBytes` outside `1024..62000`, invalid enums, control characters in `roots` or `connectionTypes`, and missing `source.listNotes` fail closed (`null` / `invalid_arguments` / `app_outdated` in engine; JSON-RPC `-32602` in relay).
- **Resource & byte limits**: Vaults exceeding `MAX_GRAPH_ANALYSIS_ENTITIES` or `MAX_GRAPH_ANALYSIS_EDGES` return structured `vault_too_large`. Oversized subgraphs stop expanding during BFS and populate `truncated: true`, `truncationReasons`, and `boundary`. Oversized replies shrink page items (and truncate opted-in `text`/`gmOnlyLore` with `:t=` masks) to stay strictly below `min(maxBytes, MAX_REPLY_CHARS - 200)`. Guard against emitting an unchanged `nextCursor` if a single node alone exceeds `maxBytes`.
- **Cursor mismatch / tampering**: Reusing a `v2:` cursor across vaults, tools (`get_subgraph` ↔ `search_entities` ↔ `audit_vault` ↔ `analyze_graph`), or modified parameters returns `invalid_cursor`.
- **Cancellation & vault switch**: Grant revocation, expiry, AI-disabled, or vault switch before/after `listNotes()` or between `READ_BATCH_SIZE = 16` hydration batches aborts immediately and returns `null`.
- **Privacy, cycle & prototype edge cases**: Cycles, self-loops, parallel/reciprocal edges, dangling targets, absent/hidden/draft-excluded roots (collapsed identically into `unresolvedRoots`), restricted visibility projections (`includeLore` suppressed, hidden nodes/edges omitted from `nodes`/`edges`/`boundary`), `lore`-only entities (`excerpt` never copies `lore`), and `__proto__`/`constructor`/`toString` entity IDs all behave deterministically without leaks.

---

## 3. Tasks & Execution Sequence (When)

Split into **2 sequential, independently mergeable PR slices** within the `<= 15–20` non-mechanical files / `<= ~1,200` added lines / 1-layer budget:

### PR 1 (`6883a`): Schema Cursor Type & `chat-bridge-engine` Subgraph Command (11 files)

- [ ] **Task 1.1: Tests first** — Extend `packages/schema/src/chat-bridge-scope.test.ts` for `"get_subgraph"` scoped cursors. Create `packages/chat-bridge-engine/tests/subgraph-command.test.ts` covering parser bounds/pairing/unknown keys, multi-hop BFS, containment-tree mode (`incoming` descendants vs `outgoing` ancestors), `connectionTypes`, `direction`, `draftPolicy`, deduplication, cycles, self-loops, parallel/reciprocal edges, dangling targets, `unresolvedRoots` non-oracle collapse, restricted visibility secrecy (`boundary` + `includeLore` suppression), GM `hiddenFromPlayers: true`, `lore`-only `excerpt` safety, `includeText`/`includeLore`/`includeRevision`, `:t=<c|l|cl>` mask enforcement, `textLoaded: false` warm-start bounded hydration, vault-switch cancellation mid-hydration, `vault_too_large`, `maxBytes` trimming, `v2:` cursor invalidation, `snapshotFingerprint` stability across pages, prototype-safe IDs, and a 500-node / 2,000-edge latency benchmark (< 250 ms). Update `apps/web/src/lib/service-worker/chat-answers.contract.test.ts` line 852 exact `capabilities` string assertion.
- [ ] **Task 1.2: Schema cursor type & engine modules** — Add `"get_subgraph"` to `ScopedCursorTool` / `SCOPED_CURSOR_TOOLS` (`packages/schema/src/chat-bridge-scope.ts`). Implement `src/subgraph-parser.ts` (< 220 lines), `src/subgraph-traversal.ts` (< 300 lines), and `src/subgraph-command.ts` (< 310 lines). Wire minimally in `src/answer.ts`, `src/connection.ts`, `src/outdated-app.ts`, and `src/capabilities.ts`.
- [ ] **Task 1.3: Local review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve findings, record stamp with `bun scripts/codex-review-stamp.mjs`, and run PR 1 checks in Section 4.

### PR 2 (`6883b`): `mcp-relay` Tool Wiring & Cross-Layer Parity Contract Tests (10 non-mechanical + 6 mechanical 1-line count bumps)

- [ ] **Task 2.1: Failing contract & relay tests first** — Create `apps/workers/mcp-relay/subgraph.contract.test.js` (real relay → `ChatBridgeConnection` / `answerCommand` wire test, RO grant access, zero body/lore leaks in default mode, `-32602` validation matrix) and `apps/web/src/lib/stores/chat-bridge-subgraph.contract.test.ts` (3-way parity across foreground `createVaultNoteSource` warm start, inactive vault `InactiveVaultAccessProvider` v2 `RequestEnvelope`, and background SW `storedVault` + `withChanges` on `graph-audit-123-vault.json` and `graph-audit-edge-cases-vault.json`). Update exact tool-list / count / allowlist assertions in `worker.test.js`, `smoke.mjs`, `relay.test.js`, `publishing-vault.acceptance.test.js`, `graph-audit.acceptance.test.js`, `direct-image-transfer.contract.test.js`, `alias-continuity.acceptance.test.js`, `outbound-image-export.contract.test.js`, and `outdated-app.contract.test.js`.
- [ ] **Task 2.2: Wire `get_subgraph` in `apps/workers/mcp-relay`** — Create `apps/workers/mcp-relay/subgraph-tools.js` (< 200 lines) and wire minimally in `mcp.js` (`tools`, `VAULT_WIDE_READS`, `readArgument`), `relay-protocol.js` (`READS`), `grants.js` (`READ_COMMANDS`), and `client-meta.js` (`COMMAND_CAPABILITIES`).
- [ ] **Task 2.3: Local review & verification gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve findings, record stamp with `bun scripts/codex-review-stamp.mjs`, and run PR 2 checks in Section 4.

---

## 4. Verification Gate

Never run repo-wide `bun run test`, `bun run lint`, or `bun run lint:types`. Run impacted checks per slice:

### PR 1 (`6883a`)

```bash
git diff --shortstat origin/staging...HEAD
bun run test:changed
bun --cwd packages/schema test src/chat-bridge-scope.test.ts src/subpath-exports.test.ts
bun --cwd packages/chat-bridge-engine test \
  tests/subgraph-command.test.ts \
  tests/capabilities.test.ts \
  tests/answer.test.ts \
  tests/entity-field-reads.test.ts
bun --cwd apps/web vitest run src/lib/service-worker/chat-answers.contract.test.ts
bun run lint:changed
bun --cwd packages/schema tsc --noEmit
bun --cwd packages/chat-bridge-engine tsc --noEmit
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```

### PR 2 (`6883b`)

```bash
git diff --shortstat origin/staging...HEAD
bun run test:changed
bun --cwd apps/web vitest run \
  src/lib/stores/chat-bridge-subgraph.contract.test.ts \
  src/lib/stores/chat-bridge-diagnostics.contract.test.ts \
  src/lib/stores/chat-bridge-graph-search.contract.test.ts \
  src/lib/stores/chat-bridge-four-way-parity.contract.test.ts \
  src/lib/services/chat-bridge-inactive-source.contract.test.ts
bun --cwd apps/workers/mcp-relay vitest run \
  subgraph.contract.test.js \
  worker.test.js \
  relay.test.js \
  outdated-app.contract.test.js \
  publishing-vault.acceptance.test.js \
  graph-audit.acceptance.test.js \
  direct-image-transfer.contract.test.js \
  alias-continuity.acceptance.test.js \
  outbound-image-export.contract.test.js \
  multi-vault-scope.contract.test.js
bun run lint:changed
bun --cwd apps/web svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
