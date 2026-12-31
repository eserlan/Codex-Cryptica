# WS04: Parity, Benchmarks, Acceptance & Regression Coverage (#6763) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Workstreams WS01 (`de9e0c3`), WS02 (`bb1d679`, `d4548a7`), and WS03 (`0513c35`, `9de82f0`, `fcf17db`) delivered the shared pure audit/graph core (`packages/schema`), graph-aware `search_entities`, read-only `audit_vault` and `analyze_graph` MCP commands (`packages/chat-bridge-engine`), and relay registration (`apps/workers/mcp-relay`). While each workstream included targeted unit and contract tests, four Epic #6763 acceptance areas remain incomplete or scattered across ad-hoc inline test data:

1. **Reusable edge-case fixture**: `fixtures/mcp/graph-audit-123-vault.json` covers a 123-entity zero-orphan vault, but contains zero `summary`-only entities, zero drafts, zero hidden entities/edges, zero parallel edges, zero self-loops, zero dangling targets, zero true orphans (with containment on), and only one cluster. Existing contract tests duplicate separate inline `edgeSeeds` arrays.
2. **Unified four-way parity suite**: Native Table/Explorer (`computeVaultAuditCounts`, `computeConnectionCounts`, `filterEntities`), active foreground MCP, inactive-vault MCP, and background service-worker MCP are tested piecemeal rather than against a single complete query matrix across `search_entities`, `audit_vault`, and `analyze_graph`.
3. **Repeatable benchmark & regression assertion**: No script or automated test measures MCP call count, JSON payload bytes, execution latency, and heap memory delta comparing 1-call `search_entities` / `audit_vault` / `analyze_graph` against the baseline N+1 enumeration + `get_entity` fan-out approach on both the 123-entity fixture and a larger synthetic vault (1,000 entities).
4. **Relay acceptance regression & live staging runbook**: `publishing-vault.acceptance.test.js` only smoke-checks basic `audit_vault` / `analyze_graph` calls; it lacks end-to-end Worker + Relay tests for graph-filtered `search_entities`, full JSON Schema validation on `tools/list`, expired/revoked grants, foreground `readThrough` / socket-reconnect recovery, and cross-vault switching + cursor isolation for all three tools. Likewise, no dedicated manual checklist exists for validating live ChatGPT against a disposable staging vault.

WS04 closes these gaps in **one test/benchmark/documentation-only PR (6 new files, zero production code changes)** unless running the new suites uncovers a genuine parity defect.

### Scope & Boundaries

- **In Scope**:
  - Add one reusable multi-vault edge-case fixture at `fixtures/mcp/graph-audit-edge-cases-vault.json` (paired with the existing `fixtures/mcp/graph-audit-123-vault.json`).
  - Add a unified four-way parity contract test suite in `apps/web/src/lib/stores/chat-bridge-four-way-parity.contract.test.ts` covering Native Table/Explorer, Active Foreground MCP (warm-start cache), Inactive-Vault MCP (OPFS + v2 envelope), and Background Service-Worker MCP (Dexie, UI closed).
  - Add a repeatable benchmark CLI script (`scripts/benchmark-mcp-vault-audit.ts`) and deterministic `bun:test` regression test (`scripts/benchmark-mcp-vault-audit.test.ts`) comparing 1-call tools against baseline N+1 pagination + `get_entity` fan-out on the 123-entity fixture and a synthetic 1,000-entity vault.
  - Add an end-to-end Worker + Relay acceptance regression test (`apps/workers/mcp-relay/graph-audit.acceptance.test.js`) covering exposed MCP `tools/list` JSON Schema validation, read-only vs read-write grants, expired/revoked grants, unauthorised vault targeting, foreground reconnect (`readThrough` and mid-request socket drop/reconnect), and multi-vault switching + cursor isolation across `search_entities`, `audit_vault`, and `analyze_graph`.
  - Add a concise staging & live ChatGPT verification runbook (`docs/devops/mcp-graph-audit-staging-verification.md`).
- **Out of Scope**:
  - Production code changes in `packages/schema`, `packages/chat-bridge-engine`, `apps/web/src`, or `apps/workers/mcp-relay/*.js` (strictly forbidden in WS04 unless a real parity bug is discovered, in which case stop, add a minimal failing test first, and apply only the smallest fix).
  - Refactoring existing WS01/WS02/WS03 test files (`vaultAudit.parity.test.ts`, `chat-bridge-graph-search.contract.test.ts`, `chat-bridge-diagnostics.contract.test.ts`, `chat-answers.contract.test.ts`, `publishing-vault.acceptance.test.js`, `smoke.mjs`) — leave them intact and green.
  - Live ChatGPT automation inside CI (covered by the manual staging runbook).
  - Promising a fixed wall-clock latency improvement in CI (latency and heap delta are logged; only call count, zero `readNote` fan-out, payload bounds, and a generous memory safety ceiling are hard-asserted).
  - Any UI changes, persistence/schema changes, migrations, or public discovery pages.

### Epic #6763 Acceptance Criteria Mapping

| #   | Epic #6763 Acceptance Criterion                                                                                                                                                                                                                   | Already Covered (WS01–WS03)                                                                                                                                                                                                                                                                    | Remaining Gap → WS04 Deliverable                                                                                                                                                                                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Orphan audit of a 123-entity fixture returns zero orphans in one MCP call, with no client-side `get_entity` fan-out.                                                                                                                              | `apps/web/src/lib/stores/chat-bridge-graph-search.contract.test.ts` (direct `answerCommand` across foreground/inactive/background); `fixtures/mcp/graph-audit-123-vault.json`.                                                                                                                 | Verify end-to-end over real Worker + Relay wire path (`graph-audit.acceptance.test.js`) and quantify vs N+1 baseline (`benchmark-mcp-vault-audit.ts` + `.test.ts`).                                                                                                                                                                                          |
| 2   | Native Table/Explorer audit and MCP produce equivalent results on the same authorised snapshot and draft/containment settings (zero/positive connections, missing descriptions/images/labels/incomplete, missing summary vs missing description). | `packages/schema/src/vault-audit.test.ts`; `apps/web/src/lib/components/table/vaultAudit.parity.test.ts`; partial checks in `chat-bridge-graph-search.contract.test.ts` and `chat-bridge-diagnostics.contract.test.ts`.                                                                        | Full four-way matrix on **identical** snapshot/settings including positive connection filters, `incomplete`, `draftPolicy` (`exclude`/`include`/`only`), and `lore`-only vs `content`-only vs `summary`-only vs empty (`chat-bridge-four-way-parity.contract.test.ts` + `graph-audit-edge-cases-vault.json`).                                                |
| 3   | Native audit counts and bounded lists of matching entities are available without retrieving full entity records; missing-field filters compose with graph/type/label/text predicates.                                                             | `packages/chat-bridge-engine/tests/vault-audit-command.test.ts`; `packages/chat-bridge-engine/tests/search-graph.test.ts`; `chat-bridge-diagnostics.contract.test.ts` (checks `readFullEntity` counts).                                                                                        | Four-way parity checks composed missing-field + graph + `type` + `labels` + `query` queries and verifies `readFullEntity` / `readNote` stay zero when metadata suffices (`chat-bridge-four-way-parity.contract.test.ts`).                                                                                                                                    |
| 4   | Foreground and background MCP execution share the same implementation and results, including when the UI is closed.                                                                                                                               | `apps/web/src/lib/service-worker/chat-answers.contract.test.ts`; `chat-bridge-graph-search.contract.test.ts`; `chat-bridge-diagnostics.contract.test.ts`; `publishing-vault.acceptance.test.js`.                                                                                               | Complete parity on edge-case fixture (`summary`-only, hidden endpoints, clusters, drafts, positive filters, `reachabilityFrom`) across Foreground, Inactive, and Background SW (`chat-bridge-four-way-parity.contract.test.ts`).                                                                                                                             |
| 5   | Fixtures with actual orphans, containment-only nodes, disconnected clusters, directed edges, duplicate edges, and hidden endpoints produce documented results.                                                                                    | `packages/schema/src/vault-audit.test.ts`, `vault-graph-analysis.test.ts`, `vault-graph-analysis-safety.test.ts`; ad-hoc inline `edgeSeeds` in WS02/WS03 contract tests.                                                                                                                       | Single reusable checked-in fixture `fixtures/mcp/graph-audit-edge-cases-vault.json` consumed by both four-way parity and relay acceptance suites (plus `__proto__` / `constructor` kept in TS/JS tests rather than JSON keys).                                                                                                                               |
| 6   | Filters compose with existing type/label/text search; pagination is stable and complete.                                                                                                                                                          | `packages/chat-bridge-engine/tests/search-graph.test.ts`; `chat-bridge-graph-search.contract.test.ts` (single cursor check); `chat-bridge-diagnostics.contract.test.ts` (2-page `hubs` check).                                                                                                 | Full multi-page sweep (no duplicates/gaps, matching `totalMatches`) for composed queries across all MCP paths (`chat-bridge-four-way-parity.contract.test.ts`) and cross-vault cursor rejection for all 3 tools (`graph-audit.acceptance.test.js`).                                                                                                          |
| 7   | Analysis returns bounded compact metadata, never unrelated full lore.                                                                                                                                                                             | `packages/schema/src/vault-graph-analysis-safety.test.ts`; `chat-bridge-diagnostics.contract.test.ts` (`assertNoDiagnosticsLeak`); `apps/workers/mcp-relay/worker.test.js` (lines 1442–1461, 2740–2762).                                                                                       | Verify leak assertions on the edge-case fixture (including hidden endpoints, `lore`-only, `summary`-only, and image paths) over both four-way parity and Worker + Relay wire paths, plus bounded reply size on the 1,000-entity synthetic vault.                                                                                                             |
| 8   | Benchmark call count, payload bytes, execution latency, and memory against existing enumeration on representative small and large vaults (>99% fewer MCP calls for orphan audit; no promised latency gain).                                       | None.                                                                                                                                                                                                                                                                                          | **WS04 Deliverable**: `scripts/benchmark-mcp-vault-audit.ts` + `scripts/benchmark-mcp-vault-audit.test.ts` (123-entity fixture: 1 vs ≥126 calls; 1,000-entity synthetic vault: 1 vs ≥1,020 calls).                                                                                                                                                           |
| 9   | Validate actual exposed MCP schema and real ChatGPT workflow against a disposable staging vault; verify authorisation, reconnect, and vault-switching behaviour.                                                                                  | `apps/workers/mcp-relay/worker.test.js` (property keys, `-32602`, reconnect for writes/reads, revoke); `relay.test.js` (`readThrough` retries); `multi-vault-scope.contract.test.js` & `multi-vault-switching.contract.test.js` (general scoping/switching); `smoke.mjs` (`tools/list` names). | **WS04 Deliverables**: `apps/workers/mcp-relay/graph-audit.acceptance.test.js` (deep JSON Schema validation, RO/RW/expired/revoked/unauthorised vault, `readThrough` + socket-drop reconnect, and multi-vault switching + cursor isolation for all 3 tools) + `docs/devops/mcp-graph-audit-staging-verification.md` (live staging & ChatGPT manual runbook). |

### Acceptance Criteria (WS04 PR)

- [ ] `fixtures/mcp/graph-audit-edge-cases-vault.json` is valid, deterministic, and covers actual orphans, containment-only nodes, self-loop-only nodes, disconnected clusters (size ≥ 2), directed sources/sinks/reciprocal pairs, duplicate/parallel edges, dangling targets, hidden endpoints (`visibility: "hidden"`, `labels: ["hidden"]`, `connection.hidden: true`), drafts, legacy `tags`-only vs unlabelled, placeholder/silhouette/missing images, and all description variants (`lore`-only, `content`-only, `summary`-only, neither, whitespace-only), plus distinct `otherVaultEntities`.
- [ ] `chat-bridge-four-way-parity.contract.test.ts` verifies identical results on identical authorised snapshot/settings across Native Table/Explorer, Active Foreground MCP (warm cache), Inactive-Vault MCP (OPFS + v2 envelope), and Background SW MCP (Dexie, UI closed) on both `graph-audit-123-vault.json` and `graph-audit-edge-cases-vault.json`, covering `search_entities`, `audit_vault`, `analyze_graph`, summary-vs-description divergence, zero/positive connections, composed filters, full pagination stability, and restricted hidden-endpoint projection.
- [ ] `scripts/benchmark-mcp-vault-audit.ts` outputs structured JSON or Markdown comparing 1-call `search_entities`, `audit_vault`, and `analyze_graph` against baseline N+1 pagination + `get_entity` fan-out (`mcpCalls`, `reductionPct`, `requestBytes`, `responseBytes`, `totalPayloadBytes`, `payloadReductionPct`, `readNoteCalls`, `latencyMs`, `heapDeltaBytes`), and `scripts/benchmark-mcp-vault-audit.test.ts` passes deterministically under `bun test`:
  - 123-entity fixture: `1` call vs `>= 126` baseline calls (`> 99%` reduction), `0` `readNote` calls on `maxConnections: 0` orphan audit and `analyze_graph`, orphan-audit response bytes `< 10%` of baseline.
  - 1,000-entity synthetic vault: `1` call vs `>= 1,020` baseline calls (`> 99.9%` reduction), double-JSON reply `<= MAX_REPLY_CHARS - 200` (`63,800` chars), heap delta `< 64 MiB`.
- [ ] `apps/workers/mcp-relay/graph-audit.acceptance.test.js` passes under Vitest and covers full exposed `tools/list` JSON Schema validation, RO/RW/expired/revoked grants, unauthorised vault targeting (`-32602`, `vault_mismatch`, `vault_not_authorised`, `no_active_vault`), foreground `readThrough` retry + mid-request socket drop/reconnect, single-call 123-entity orphan audit over Worker + Relay, and multi-vault switching + cross-vault/cross-tool `v2:` cursor rejection (`invalid_cursor`) for all three tools.
- [ ] `docs/devops/mcp-graph-audit-staging-verification.md` provides an actionable checklist for disposable staging vaults (123-entity + edge-case), exact ChatGPT prompts, expected 1-call tool invocations, expected verified counts, background/reconnect/vault-switch/disconnect checks, and an evidence table.
- [ ] Zero production code edits (unless a real parity defect is uncovered), total PR diff is 6 new files (`<= 8` files), and all impacted checks pass.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints (6 New Files, Zero Production Edits)

1. **`fixtures/mcp/graph-audit-edge-cases-vault.json`** (~220–260 lines, JSON data)
   - Shape matches `fixtures/mcp/graph-audit-123-vault.json` (`vaultId`, `otherVaultId`, `defaultVisibility: "visible"`, `entities[]`, `otherVaultEntities[]`).
   - Deterministic entity roster (~16–18 entities in `graph-audit-edge-cases`, plus 3 overlapping-ID/distinct-label entities in `graph-audit-edge-cases-other`):
     - `orphan-empty`: no connections, no `parent`, empty prose, no image, no labels (true orphan, missing everything, incomplete).
     - `contained-only`: `parent: "cluster-a-hub"`, `connections: []`, `content`-only (orphan when `includeContainment: false`, connected when `true`).
     - `self-loop-only`: single self-loop edge `{ target: "self-loop-only", type: "self" }`, `summary`-only (distinguishes `isolatedNodeCount === orphanCount + selfLoopOnlyNodeCount`).
     - Cluster A (barbell + hub + bridge + articulation points): `cluster-a-hub` (image URL, `content`-only, `parent` of `contained-only`), `cluster-a-leaf` (connected via single bridge edge `crosses`), `cluster-a-pair-1` ↔ `cluster-a-pair-2` (parallel edges `ally` + `rival` plus reciprocal `knows` edge so neither is a bridge; tests `countMode: "edges"` vs `"neighbors"` and dangling target `{ target: "deleted-missing", type: "broken" }`).
     - Cluster B (directed chain for weak-vs-directed reachability): `dir-source` → `dir-mid` → `dir-sink` (strict source `in=0, out>0`, strict sink `in>0, out=0`; reachability from `dir-mid` reaches `2` directed / `3` undirected).
     - Description divergence nodes (connected so completeness checks are isolated cleanly): `desc-lore-only` (`content: ""`, `summary: ""`, `lore: "GM secret..."` → `missingSummary: true`, `missingDescription: false`), `desc-content-only` (`content: "Public..."`), `desc-summary-only` (`summary: "Brief..."`), `desc-whitespace` (`content: "  "`, `summary: "\t"`, `lore: "\n"` → missing both).
     - Hygiene & legacy nodes: `legacy-tagged` (`labels: []`, `tags: ["legacy-group"]`, `image: "silhouette:npc"` → labelled per Constitution XII, missing image), `placeholder-img` (`image: "placeholder"`).
     - Visibility & draft nodes: `gm-hidden-node` (`visibility: "hidden"`, connected to `cluster-a-hub` via `hidden: true` edge), `label-hidden-node` (`labels: ["hidden"]`, `parent: "cluster-a-hub"`), `draft-linked` (`status: "draft"`, linked to `cluster-a-hub`; tests `draftPolicy: "exclude" | "include" | "only"`).
     - Note: prototype-key IDs (`"__proto__"`, `"constructor"`) remain covered in TypeScript/JavaScript tests (`vault-audit.test.ts`, `vault-graph-analysis-safety.test.ts`, `chat-bridge-diagnostics.contract.test.ts`) rather than raw JSON fixture keys so JSON parsers/tools never mangle object prototypes.

2. **`apps/web/src/lib/stores/chat-bridge-four-way-parity.contract.test.ts`** (< 500 lines, Vitest)
   - Runs alongside `chat-bridge-graph-search.contract.test.ts` (763 lines) and `chat-bridge-diagnostics.contract.test.ts` (782 lines), leaving both untouched per Constitution XIV.
   - Imports both `fixtures/mcp/graph-audit-123-vault.json` and `fixtures/mcp/graph-audit-edge-cases-vault.json`.
   - Builds the four execution paths on the exact same authorised snapshot:
     1. **Native Table/Explorer**: `rebuildInboundMap`, `computeConnectionCounts`, `computeVaultAuditCounts`, `countIncompleteEntities`, `filterEntities`.
     2. **Active Foreground MCP**: `createVaultNoteSource` with warm-start `contentLoaded: false` cache (including simulated `contentPreview` copied from `lore` on `desc-lore-only` and omitted on `desc-summary-only` to catch preview hazards).
     3. **Inactive-Vault MCP**: `InactiveVaultAccessProvider` with mock OPFS + `cacheService` + `RequestEnvelope` v2 (`stripVaultId` before equality comparison).
     4. **Background SW MCP**: `handleChatPush` backed by `fake-indexeddb` (UI closed).
   - Reference oracle for graph-structural sections and visibility projection: `auditVault` and `analyzeVaultGraph` from `schema`.
   - Explicitly asserts documented native-vs-MCP default boundaries:
     - Native Table defaults: `includeContainment: false`, `ignoreDanglingTargets: false`, `draftPolicy: "exclude"` in `computeVaultAuditCounts`, `hasEntitySummary` (excludes `lore`) for `summaryMode`, `hasEntityDescription` (includes `lore`) for `missingDescriptions` and `incomplete`.
     - MCP defaults: `ignoreDanglingTargets: true`, explicit `includeContainment` (`false` default), explicit `missingSummary` vs `missingDescription`, `draftPolicy: "exclude"` on audit/graph queries.
     - Therefore, direct four-way equality against native Table compares clean non-dangling snapshots (or explicitly notes the dangling edge on `cluster-a-pair-1` where native Table counts the dangling outbound edge and MCP drops it), while all three MCP paths are asserted strictly equal on every query including dangling edges.
   - Query matrix verified:
     - `search_entities`: `maxConnections: 0` (with/without containment), `minConnections: 1` (matching `connectionsMode: "has_connections"`), `connectionTypes`, `connectedTo`, `connectionDirection` (`incoming`/`outgoing`/`both`), `countMode` (`edges`/`neighbors`), `missingDescription`, `missingSummary` (specifically verifying `desc-lore-only` vs `desc-content-only` vs `desc-summary-only` vs `desc-whitespace` vs `orphan-empty`), `missingImage` (`placeholder`, `silhouette:*`, absent), `missingLabels` (respects legacy `tags`), `incomplete`, `draftPolicy` (`exclude`/`include`/`only`), composed `type` + `labels` + `query` + graph + completeness filters, and full multi-page pagination stability (`limit: 3` sweeping until `truncated: false`, verifying zero duplicates/gaps and exact `totalMatches`).
     - `audit_vault`: counts-only and all 5 categories, `includeContainment`, `countMode`, `draftPolicy` (`exclude`/`include`/`only`), post-index `type` and `labels` scoping, zero body/lore/summary/image leaks.
     - `analyze_graph`: all 9 sections (`orphans`, `disconnectedComponents` with `includeIsolatedComponents` + `componentSort: "largest" | "smallest"`, `hubs`, `degreeDistribution`, `relationshipDistribution`, `underconnected`, `bridges` proving parallel/reciprocal non-bridges, `articulationPoints`, `directedStats` + `reachabilityFrom`), `isolatedNodeCount === orphanCount + selfLoopOnlyNodeCount`, zero body/lore/summary/image leaks.
     - Hidden endpoints / restricted visibility projection: verifies GM view exposes `hiddenFromPlayers: true`, while `visibility: { sharedMode: true, defaultVisibility: "visible" }` with `includeHiddenConnections: false` drops `gm-hidden-node`, `label-hidden-node`, and the `hidden: true` edge from `auditVault`, `analyzeVaultGraph`, and `filterSearchSummariesWithGraph` identically (plus `defaultVisibility: "hidden"` marks all MCP results `hiddenFromPlayers: true`).
     - Negative path: warm-start `readFullEntity` stays `0` on `maxConnections: 0` orphan audit and `analyze_graph`; missing `contentLoaded: true` on `desc-lore-only` triggers bounded hydration rather than misclassifying `missingSummary`.

3. **`scripts/benchmark-mcp-vault-audit.ts`** (< 350 lines, Bun TypeScript CLI + exported runner)
   - Entry-point compliant with `.fallowrc.json` (`scripts/**/*.{js,mjs,ts}` is listed in `entry`).
   - Exports `runVaultAuditBenchmark(options?: BenchmarkOptions): Promise<BenchmarkReport>` and `buildSyntheticVault(entityCount: number, seed?: number)`; CLI execution guarded by `import.meta.main` supporting `--json` and `--large-count=<n>`.
   - Uses `answerCommand` from `packages/chat-bridge-engine/src/answer.ts` with a lightweight in-memory `NoteSource` (counting `readNote` calls accurately and mirroring warm-start `listNotes()` without full text).
   - Datasets:
     1. **Small (real shape)**: `fixtures/mcp/graph-audit-123-vault.json` (123 entities).
     2. **Large (synthetic, deterministic PRNG)**: default `1,000` entities (proportional mix: ~65% notes, ~18% characters, ~10% locations, ~7% factions; deterministic `content` ~400–800 chars, `lore` ~200 chars on ~20%, `parent` links, disconnected clusters, ~2% orphans, missing images/labels/descriptions).
   - Scenarios compared per dataset:
     - **Baseline N+1 (`limit: 50` pagination + `get_entity` per entity)**: `ceil(N / 50)` paginated `search_entities` calls + `N` `get_entity` calls (`126` calls for 123 entities; `1,020` calls for 1,000 entities). Also notes the per-type `limit: 50` variant (`128` calls on 123 entities) for context.
     - **1-call `search_entities` orphan audit**: `{"maxConnections":0,"includeContainment":true,"limit":50}`.
     - **1-call `audit_vault` full summary + bounded findings**: `{"includeContainment":true,"categories":["zeroConnections","missingDescriptions","missingImages","unlabelled","incomplete"],"limit":50}`.
     - **1-call `analyze_graph` compact summary**: `{"includeContainment":true}`.
   - Metrics captured per scenario: `mcpCalls`, `callReductionPct`, `requestBytes`, `responseBytes`, `totalPayloadBytes`, `payloadReductionPct`, `readNoteCalls`, `maxReplyCharsObserved` (double-JSON length), `latencyMs` (median of 5 iterations after 1 warmup run, informational), and `heapDeltaBytes` (measured after `Bun.gc(true)` when available; informational + generous ceiling check).

4. **`scripts/benchmark-mcp-vault-audit.test.ts`** (< 200 lines, `bun:test`)
   - Note: `scripts/test-changed.mjs` runs `root` workspace tests via `bun test <file>`, so this file **must** import from `"bun:test"` (not `"vitest"`).
   - Tests:
     - 123-entity fixture: `search_entities` orphan audit uses `1` call vs `>= 126` baseline calls (`> 99%` reduction), `readNoteCalls === 0`, returns `totalMatches: 0`, and `responseBytes < 0.1 * baseline.responseBytes`. `audit_vault` and `analyze_graph` each use `1` call with double-JSON length `<= MAX_REPLY_CHARS - 200` and dramatic payload reduction vs baseline.
     - 1,000-entity synthetic vault: `1` call vs `>= 1,020` baseline calls (`> 99.9%` reduction), `readNoteCalls === 0` for orphan audit and `analyze_graph`, double-JSON reply `<= MAX_REPLY_CHARS - 200`, and `heapDeltaBytes < 64 * 1024 * 1024`.
     - Deterministic repeatability: running twice produces identical `mcpCalls`, `requestBytes`, `responseBytes`, and `readNoteCalls`.
     - Negative path: rejects invalid `largeEntityCount` (`<= 0`, non-integer, or `> MAX_GRAPH_ANALYSIS_ENTITIES`).

5. **`apps/workers/mcp-relay/graph-audit.acceptance.test.js`** (< 480 lines, Vitest)
   - Local harness following `publishing-vault.harness.js` and `multi-vault-scope.contract.test.js` (`// fallow-ignore-next-line boundary-violation` for test-only `chat-bridge-engine` import).
   - Loads `fixtures/mcp/graph-audit-123-vault.json` and `fixtures/mcp/graph-audit-edge-cases-vault.json`.
   - Test groups:
     1. **Exposed MCP `tools/list` JSON Schema validation**: asserts exact tool sets (19 RW / 9 RO when `MULTI_VAULT_ENABLED` is off), `annotations`, `additionalProperties: false`, property `type`, `enum`, `minimum`, `maximum`, `minLength`, `maxLength`, `minItems`, `maxItems`, `uniqueItems`, and `pattern` for `search_entities` (graph/completeness fields), `audit_vault`, and `analyze_graph`. Confirms `vault`, `vaultId`, `expectedVaultId`, `visibility`, `includeHiddenConnections`, and `ignoreSelfLoops` are **absent** from the exposed schemas.
     2. **Single-call 123-entity wire acceptance**: `tools/call` for `search_entities({"maxConnections":0,"includeContainment":true,"limit":50})` returns `{ results: [], truncated: false, totalMatches: 0 }` in 1 RPC call and 0 `get_entity` calls; `audit_vault({})` returns exact counts (`totalEntities: 123, missingImages: 10, missingDescriptions: 2, zeroConnections: 10, unlabelled: 5, incomplete: 12`); `analyze_graph({})` returns compact summaries (`edgeCount: 140`, `orphans.total: 10`, `clusterCount: 1`, `bridges.total: 74`, `articulationPoints.total: 24`) with zero lore/content/image leaks.
     3. **Authorisation matrix**:
        - Read-only grant (`vault:read`, `canWrite: false`) permits graph `search_entities`, `audit_vault`, and `analyze_graph`, while write tools return `-32602` / `403`.
        - Expired grant refuses all three tools with zero leaked counts or entities.
        - Revoked grant (`revokeSession` both before call and mid-flight while a read is pending) terminates all three tools immediately with `/has ended/` error and zero leaked payload.
        - Unauthorised vault targeting: passing `vault` or `vaultId` when `MULTI_VAULT_ENABLED` is off yields `-32602`; in multi-vault mode (`MULTI_VAULT_ENABLED: "true"`), `select_vault` for an ungranted/expired/revoked vault returns `vault_not_authorised`, and calling the three tools without an active grant returns `no_active_vault` (or `vault_mismatch` on mismatched `expectedVaultId` envelope).
     4. **Foreground reconnect**:
        - `readThrough` retries a transient reset (`200`, 2 calls) and returns `503` on persistent failure (never `504`) for graph `search_entities`, `audit_vault`, and `analyze_graph`.
        - Closing the foreground WebSocket (`live.close()`) while `bridge.state.status === "reconnecting"` queues and cleanly resolves `search_entities` (graph), `audit_vault`, and `analyze_graph` once reconnected, with exact fixture results and zero leaks.
     5. **Multi-vault switching & cursor isolation**:
        - With `MULTI_VAULT_ENABLED: "true"`, switches between Vault A (`graph-audit-edge-cases`) and Vault B (`graph-audit-123` / `graph-audit-edge-cases-other`) via `select_vault` and verifies returned `vaultId` and counts belong solely to the selected vault.
        - Captures `v2:` pagination cursors on Vault A for `search_entities` (`minConnections: 1, limit: 1`), `audit_vault` (`categories: ["missingImages"], limit: 1`), and `analyze_graph` (`sections: ["hubs"], limit: 1`), switches to Vault B, and verifies **every** cursor is rejected with `errorCode: "invalid_cursor"` and Vault B's `vaultId`.
        - Verifies cross-tool cursor reuse (e.g. `audit_vault` cursor passed to `analyze_graph` / `search_entities`) is rejected with `invalid_cursor`.

6. **`docs/devops/mcp-graph-audit-staging-verification.md`** (< 200 lines, Markdown runbook)
   - Concise manual verification guide complementing `apps/workers/mcp-relay/RUNBOOK.md` (`https://cc-mcp-staging.espen-erlandsen.workers.dev` and `https://staging.codexcryptica.com`; never send test credentials to staging).
   - Sections:
     1. Prerequisites & disposable staging vaults (import `graph-audit-123-vault.json` and `graph-audit-edge-cases-vault.json`; run `bun check-live.mjs`; refresh ChatGPT connector tools if `audit_vault` / `analyze_graph` are missing).
     2. Exposed MCP `tools/list` schema checklist (19 RW / 9 RO tools, exact new `search_entities` / `audit_vault` / `analyze_graph` properties, read-only annotations, no caller-controlled visibility/vault overrides).
     3. Exact ChatGPT prompt matrix & expected 1-call invocations (citing verified expected counts for `graph-audit-123-vault.json`: `totalEntities: 123`, `zeroConnections: 0` with containment / `10` without containment [`note-71..80`], `missingDescriptions: 2` [`note-07`, `note-08`], `missingSummary: 6` [`character-05`, `location-02`, `note-05..08`], `missingImages: 10`, `unlabelled: 5`, `incomplete: 2` with containment / `12` without containment, `edgeCount: 140` / `154`, `clusterCount: 1`, `bridges: 74` / `80`, `articulationPoints: 24` / `30`).
     4. Authorisation, background (tab closed), foreground reconnect, multi-vault switching / stale-cursor rejection, and Disconnect checks.
     5. Sign-off evidence table (date, tester, relay version ID, app commit, observed MCP call counts, pass/fail, notes).

### Blast-Radius Caller Check

WS04 adds **6 new files** and modifies **0 existing source or test files**. No shared helpers, exported contracts, feature flags, or production code paths change. Existing test files remain untouched and serve as regression guards if any genuine parity defect is uncovered during implementation.

### Data Contracts & State Flow

- **State / Persistence**: Zero Svelte 5 Runes changes, zero store/manager changes, zero IndexedDB/OPFS/`localStorage` schema changes, and zero migrations.
- **UI Conventions**: No UI markup or styling changes.
- **Verified `fixtures/mcp/graph-audit-123-vault.json` baseline (checked via `schema` `auditVault` / `analyzeVaultGraph`)**:
  - `123` active visible entities (`note: 80`, `character: 22`, `location: 12`, `faction: 9`), `otherVaultEntities: 1` (`other-vault-orphan`).
  - `withParent: 14`, `loreOnly: 4` (`location-02`, `character-05`, `note-05`, `note-06`), `contentOnly: 114`, `summaryOnly: 0`, `neitherDesc: 2` (`note-07`, `note-08`), `missingSummary: 6`.
  - `missingImg: 8` + `placeholderImg: 2` (`faction-09: "placeholder"`, `character-04: "silhouette:warrior"`) = `missingImages: 10`; `unlabelled: 5`.
  - Without containment: `zeroConnections: 10` (`note-71..80`), `incomplete: 12`, `edgeCount: 140`, `clusterCount: 1`, `isolatedNodeCount: 10`, `bridges: 74`, `articulationPoints: 24`.
  - With containment: `zeroConnections: 0`, `incomplete: 2`, `edgeCount: 154`, `clusterCount: 1`, `isolatedNodeCount: 0`, `bridges: 80`, `articulationPoints: 30`.

### Key Technical Decisions & Tradeoffs

- **New test files instead of expanding WS02/WS03 test files**: `chat-bridge-graph-search.contract.test.ts` (763 lines), `chat-bridge-diagnostics.contract.test.ts` (782 lines), and `publishing-vault.acceptance.test.js` (606 lines) are already above the 500-line review trigger (Constitution XIV). Adding dedicated WS04 suites keeps every new file `< 500` lines and avoids risky churn in passing WS02/WS03 tests.
- **Separate `graph-audit-edge-cases-vault.json` instead of mutating `graph-audit-123-vault.json`**: `graph-audit-123-vault.json` intentionally represents the exact 123-entity zero-orphan scenario from Epic #6763; mutating it would invalidate existing WS02/WS03 assertions.
- **Soft latency reporting + generous memory ceiling in CI benchmarks**: Wall-clock latency varies wildly across developer laptops and CI runners, and Epic #6763 explicitly targets _>99% fewer MCP calls, not a promised latency improvement_. Call count (`> 99%` / `> 99.9%` reduction), `readNoteCalls === 0`, double-JSON reply budget (`<= 63,800` chars), and response-byte reduction are strict deterministic assertions; `heapDeltaBytes` uses a generous `64 MiB` ceiling after optional `Bun.gc(true)`; `latencyMs` is recorded for trend visibility only.
- **`bun:test` for `scripts/benchmark-mcp-vault-audit.test.ts`**: Verified in `scripts/test-changed.mjs` (lines 121–122, 147–154) that `root` workspace tests run via `bun test`.
- **Keep `apps/workers/mcp-relay/smoke.mjs` untouched**: WS03 already added `audit_vault` and `analyze_graph` to `smoke.mjs` (`tools/list`), and its fixture contains only 2 notes; deep schema and topology checks belong in `graph-audit.acceptance.test.js` and the staging runbook.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: All four execution surfaces agree on `graph-audit-123-vault.json` and `graph-audit-edge-cases-vault.json`; 1-call orphan audits cut MCP calls by `> 99%` (123 entities) and `> 99.9%` (1,000 entities) with zero `readNote` calls; Worker + Relay acceptance suite succeeds cleanly including reconnect and vault switching.
- **Negative / Error / Security Paths**: Expired and revoked grants (pre-call and mid-flight), unauthorised/ungranted vault targeting, caller-supplied `vault`/`vaultId`/`visibility`/`includeHiddenConnections`/`ignoreSelfLoops`, cross-vault and cross-tool cursor reuse (`invalid_cursor`), invalid benchmark options, and dangling/draft/hidden endpoint leakage.
- **Parity Defect Contingency**: If any new WS04 test exposes a genuine mismatch between Native Table/Explorer, Foreground MCP, Inactive MCP, Background SW, or Relay, pause, isolate the exact root cause, confirm the minimal failing test, and apply only the smallest targeted fix (documenting it explicitly in the PR description).
- **Cancellation / Edge Cases**: Mid-request WebSocket disconnect + reconnect, empty/whitespace prose fields (`desc-whitespace`), `lore`-only warm-start preview hazard, self-loop-only vs true orphan, parallel/reciprocal non-bridges, and `otherVaultEntities` isolation.

---

## 3. Tasks & Execution Sequence (When)

Single clean PR slice (**6 new files, zero production code changes**, well within `<= 8` files and `<= ~1,200` added lines excluding fixture JSON):

- [ ] **Task 1: Create shared edge-case fixture** — Add `fixtures/mcp/graph-audit-edge-cases-vault.json` and cross-check its exact expected counts via a quick `bun -e` run against `packages/schema` (`auditVault` and `analyzeVaultGraph`).
- [ ] **Task 2: Add four-way parity contract suite** — Write `apps/web/src/lib/stores/chat-bridge-four-way-parity.contract.test.ts` (< 500 lines) verifying Native Table/Explorer, Active Foreground MCP (warm cache + `contentPreview` hazard), Inactive-Vault MCP (OPFS + v2 envelope), and Background SW MCP (Dexie, UI closed) across both fixtures, including composed filters, multi-page pagination stability, summary-vs-description divergence, hidden-endpoint isolation, and zero unnecessary `readFullEntity` calls.
- [ ] **Task 3: Add repeatable benchmark & regression test** — Write `scripts/benchmark-mcp-vault-audit.ts` (< 350 lines) and `scripts/benchmark-mcp-vault-audit.test.ts` (< 200 lines, `bun:test`) measuring `mcpCalls`, `callReductionPct`, payload bytes, `readNoteCalls`, `latencyMs`, and `heapDeltaBytes` on the 123-entity fixture and a deterministic 1,000-entity synthetic vault (including invalid-option negative tests).
- [ ] **Task 4: Add Worker + Relay acceptance regression test** — Write `apps/workers/mcp-relay/graph-audit.acceptance.test.js` (< 480 lines, Vitest) covering full `tools/list` JSON Schema validation, single-call 123-entity wire acceptance, RO/RW/expired/revoked grants, unauthorised vault targeting, foreground `readThrough` + socket-drop reconnect, and multi-vault switching + cross-vault/cross-tool cursor rejection.
- [ ] **Task 5: Write staging & live ChatGPT verification runbook** — Add `docs/devops/mcp-graph-audit-staging-verification.md` (< 200 lines) with prerequisites, disposable staging vault setup, schema checklist, exact ChatGPT prompts and expected counts, auth/background/reconnect/vault-switch/disconnect checks, and an evidence table.
- [ ] **Task 6: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 7: Verification gate** — Run the impacted-only commands in Section 4 (including executing the benchmark script once to record actual baseline vs 1-call numbers in the PR description).

---

## 4. Verification Gate

Never run repo-wide `bun run test`, `bun run lint`, or `bun run lint:types`. Run impacted checks only:

```bash
# Pre-PR size check (target: 6 new files, 0 production code edits):
git diff --shortstat origin/staging...HEAD

# Impacted tests via changed-file runner plus explicit new suites:
bun run test:changed
bun --cwd apps/web vitest run src/lib/stores/chat-bridge-four-way-parity.contract.test.ts
bun test scripts/benchmark-mcp-vault-audit.test.ts
bun --cwd apps/workers/mcp-relay vitest run graph-audit.acceptance.test.js

# Repeatable benchmark smoke run (capture JSON/table summary for PR description):
bun scripts/benchmark-mcp-vault-audit.ts --large-count=1000

# Lint, scoped type-check, and fallow audit:
bun run lint:changed
bun --cwd apps/web svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error
bun run fallow:audit

# Local review stamp:
bun scripts/codex-review-stamp.mjs
```
