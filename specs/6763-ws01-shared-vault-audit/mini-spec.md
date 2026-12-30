# WS01: Shared Vault Audit & Query Core (#6763) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Vault auditing, connection counting, and missing-field predicates currently live inside `apps/web` UI modules (`vaultAudit.ts`, `table-data.ts`, `entityListFiltering.ts`), making them unavailable to MCP foreground/background execution (`chat-bridge-engine`, service worker) without duplicating logic or coupling background reads to Svelte. Extracting a single UI-independent audit and graph-projection core into `packages/schema` eliminates duplication and establishes common graph, visibility, draft, and containment semantics for WS02 and WS03 while preserving existing Table and Explorer behaviour.

### Scope & Boundaries

- **In Scope**:
  - Consolidate existing connection counting, missing-field predicates (`hasEntityImage`, `hasEntityDescription`, `hasEntitySummary`, `getEffectiveEntityLabels`, `isEntityUnlabelled`, `evaluateEntityMissingFields`), and `computeVaultAuditCounts` into `packages/schema/src/vault-audit.ts`.
  - Provide a self-contained pure graph/connection index (`buildVaultConnectionIndex`, `computeVaultConnectionCounts`) and composable connection predicate (`matchesConnectionPredicate`) supporting explicit `draftPolicy`, `visibility`, `includeContainment`, `includeHiddenConnections`, `ignoreDanglingTargets`, `ignoreSelfLoops`, and `countMode` (`"edges"` vs `"neighbors"`).
  - Keep `apps/web` Table and Explorer modules as thin consumers of the shared core with zero behavioural regression.
  - Document and test native semantics, including where a missing summary differs from a missing description (entities with `lore` only).
  - Add unit tests in `packages/schema` and a cross-layer parity/contract test in `apps/web` verifying equivalence between `rebuildInboundMap` + Table/Explorer consumers and the shared core.
- **Out of Scope**:
  - Extending MCP `search_entities` tool schema or handlers (WS02).
  - Adding MCP audit or `analyze_graph` tools and structural graph algorithms such as connected components or articulation points (WS03).
  - Staging ChatGPT end-to-end validation and large-vault MCP benchmarks (WS04).
  - Any UI layout, styling, or persistence/storage schema changes.

### Acceptance Criteria

- [ ] `packages/schema` exports the pure, UI-independent vault audit and connection-index core with zero Svelte, DOM, IndexedDB, or Cytoscape dependencies.
- [ ] `apps/web` Table (`vaultAudit.ts`, `table-data.ts`, `entityTableSort.ts`) and Explorer (`entityListFiltering.ts`) consume the shared core while preserving existing behaviour and all existing tests.
- [ ] Native `computeConnectionCounts` + `computeVaultAuditCounts` and the self-contained shared core produce identical counts on the same vault snapshot under default settings, including draft exclusion in audits.
- [ ] `hasEntityDescription` (includes `lore`) and `hasEntitySummary` (excludes `lore`, matching Table's `summaryMode`) are both exported and tested, covering entities that have `lore` without `summary`/`content`/`contentPreview`.
- [ ] Explicit options for `draftPolicy`, `visibility` (Fog of War / hidden entities), `includeContainment` (`parent` links), `includeHiddenConnections`, `ignoreDanglingTargets`, `ignoreSelfLoops`, and `countMode` (`"edges"` vs `"neighbors"`) are tested across positive, negative, and boundary cases so inaccessible entities and edges never leak into counts.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Package Ownership Decision**: `packages/schema` is already the shared, pure-TypeScript domain package imported by `apps/web`, `packages/chat-bridge-engine`, `packages/vault-engine`, `packages/graph-engine`, `apps/web/src/lib/service-worker/chat-answers.ts`, and `apps/workers/mcp-relay`. Placing `vault-audit.ts` in `packages/schema` requires zero new packages and zero new workspace dependencies.
- **Affected Packages / Files**:
  - `packages/schema/src/vault-audit-types.ts`: Shared structural types (`AuditableEntity`, `ConnectionSummary`, `ConnectionSummaryLike`, `EntityMissingFields`, `VaultAuditCounts`, `VaultProjectionOptions`, `VaultConnectionIndex`, `VaultConnectionPredicate`, `VaultAuditResult`).
  - `packages/schema/src/vault-audit-graph.ts`: Pure projection, graph/connection index (`projectAuditableEntities`, `buildVaultConnectionIndex`, `computeVaultConnectionCounts`, `computeConnectionCountsFromInbound`), and composable predicate (`matchesConnectionPredicate`).
  - `packages/schema/src/vault-audit.ts`: Shared predicates (`hasEntityImage`, `hasEntityDescription`, `hasEntitySummary`, `getEffectiveEntityLabels`, `isEntityUnlabelled`, `getConnectionTotal`, `evaluateEntityMissingFields`), `computeVaultAuditCounts`, `auditVault`, and `countIncompleteEntities`, plus re-exports.
  - `packages/schema/src/vault-audit.test.ts`: Comprehensive `bun:test` unit suite covering all predicates, graph options, security/visibility isolation, and negative/edge cases.
  - `packages/schema/src/index.ts`: Re-export `./vault-audit` from package root.
  - `apps/web/src/lib/components/explorer/entityListFiltering.ts`: Delegate `hasEntityImage`, `evaluateEntityMissingFields`, `getEffectiveEntityLabels`, `hasEntitySummary`, and `getConnectionTotal` to `schema`; re-export `EntityMissingFields` and `ConnectionSummaryLike`.
  - `apps/web/src/lib/components/table/vaultAudit.ts`: Re-export `computeVaultAuditCounts` and `VaultAuditCounts` from `schema`; retain UI-specific `VAULT_AUDIT_PRESETS` and `VaultAuditPreset`.
  - `apps/web/src/lib/components/table/entityTableSort.ts`: Re-export `ConnectionSummary` from `schema`.
  - `apps/web/src/routes/(app)/table/table-data.ts`: Delegate `computeConnectionCounts` to `computeConnectionCountsFromInbound` and `countIncompleteEntities` to `countIncompleteEntities` from `schema`.
  - `apps/web/src/lib/components/table/vaultAudit.parity.test.ts`: Cross-layer contract/parity test verifying `apps/web` (`rebuildInboundMap`, `computeConnectionCounts`, `computeVaultAuditCounts`, `filterEntities`) matches `schema` (`buildVaultConnectionIndex`, `computeVaultAuditCounts`) on shared fixtures.
- **Blast-Radius Caller Check (existing callers & tests in `apps/web`)**:
  - `apps/web/src/lib/components/explorer/entityListFiltering.test.ts`
  - `apps/web/src/lib/components/table/vaultAudit.test.ts`
  - `apps/web/src/routes/(app)/table/table-data.test.ts`
  - `apps/web/src/routes/(app)/table/TableControls.test.ts`
  - `apps/web/src/routes/(app)/table/+page.svelte` (type-checked via `svelte-check`)
  - `apps/web/src/routes/(app)/table/table-filters.svelte.ts` (type-checked via `svelte-check`)
  - `apps/web/src/lib/components/table/VaultAuditPanel.svelte` (type-checked via `svelte-check`)
- **Data Contracts & State Flow**:
  - Pure stateless functions over `readonly AuditableEntity[]`. No Svelte runes, store changes, IndexedDB, OPFS, `localStorage`, or schema migrations.
- **UI Conventions**:
  - No UI markup or styles changed; existing `VAULT_AUDIT_PRESETS` retain their Iconify classes (`icon-[lucide--*]`).

### Key Technical Decisions & Tradeoffs

- **Preserve native defaults; opt into strict graph modes explicitly**:
  - Native Table/Explorer counts edges (`countMode: "edges"`), excludes containment (`includeContainment: false`), includes `conn.hidden` (`includeHiddenConnections: true`), includes dangling outbound targets (`ignoreDanglingTargets: false`), includes self-loops (`ignoreSelfLoops: false`), and excludes drafts in `computeVaultAuditCounts` (`draftPolicy: "exclude"`).
  - MCP callers (WS02/WS03) will pass `{ ignoreDanglingTargets: true, visibility, includeHiddenConnections: false }` (or GM-authorised settings) and `includeContainment` as requested, using the exact same engine.
- **Fast-path inbound reuse for Table UI**:
  - `computeConnectionCountsFromInbound` lets `/table` keep reusing Svelte's reactive `vault.inboundConnections` map without rebuilding adjacency on every reactive tick, while parity tests prove it equals `computeVaultConnectionCounts` when `vault.inboundConnections` comes from `rebuildInboundMap`.
- **Distinct `hasEntityDescription` vs `hasEntitySummary`**:
  - `hasEntityDescription` checks `summary || contentPreview || content || lore` (matching `vaultAudit.ts` and `evaluateEntityMissingFields`).
  - `hasEntitySummary` checks `summary || contentPreview || content` (matching Table's `summaryMode` column filter).
  - Keeping both explicit avoids silently changing either native UI behaviour or MCP audit expectations.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Standard vault with active entities, inbound/outbound links, portraits, and prose produces deterministic counts and audit metrics in a single linear pass.
- **Negative / Error Path**: Entities with missing/empty `connections`, empty `target: ""`, whitespace-only `summary`/`content`/`lore`, placeholder/silhouette image URLs, invalid/empty `parent`, or missing `connectionCounts` entries never throw and resolve deterministically.
- **Visibility & Boundary Edge Cases**:
  - Hidden/GM-only entities under `visibility: { sharedMode: true, defaultVisibility }` are excluded before building edges so neither they nor edges pointing to/from them inflate visible entities' counts when `ignoreDanglingTargets: true`.
  - Draft entities excluded under `draftPolicy: "exclude"` do not leak into audit totals or (when `ignoreDanglingTargets: true`) into active entities' connection counts.
  - Self-loops, parallel edges, containment-only nodes (`parent` set, `connections: []`), and empty entity arrays all produce documented results.

---

## 3. Tasks & Execution Sequence (When)

Single focused PR slice (~10 files, well within the `<= 15–20` file budget):

- [ ] **Task 1: Tests first (`packages/schema`)** — Write `packages/schema/src/vault-audit.test.ts` covering native predicates, `summary` vs `description` (`lore`-only), `buildVaultConnectionIndex` (edges vs neighbors, containment, hidden connections, dangling targets, self-loops, visibility, draft policies), `computeVaultAuditCounts`, and `matchesConnectionPredicate` (including negative/malformed inputs).
- [ ] **Task 2: Shared core implementation (`packages/schema`)** — Implement `packages/schema/src/vault-audit.ts` and export it from `packages/schema/src/index.ts` and `packages/schema/package.json`.
- [ ] **Task 3: Wire `apps/web` consumers** — Update `entityListFiltering.ts`, `vaultAudit.ts`, `entityTableSort.ts`, and `table-data.ts` to delegate to `schema`.
- [ ] **Task 4: Cross-layer parity test (`apps/web`)** — Add `apps/web/src/lib/components/table/vaultAudit.parity.test.ts` verifying parity between `rebuildInboundMap` + Table/Explorer consumers and `schema`'s self-contained core.
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run all impacted checks in Section 4.

---

## 4. Verification Gate

```bash
# Pre-PR size check:
git diff --shortstat origin/staging...HEAD

# Impacted tests (plus explicit cross-workspace consumer tests):
bun run test:changed
bun --cwd apps/web vitest run src/lib/components/explorer/entityListFiltering.test.ts src/lib/components/table/vaultAudit.test.ts src/lib/components/table/vaultAudit.parity.test.ts src/routes/'(app)'/table/table-data.test.ts src/routes/'(app)'/table/TableControls.test.ts

# Lint, scoped type-checks, and fallow audit:
bun run lint:changed
bun --cwd packages/schema tsc --noEmit
bun --cwd apps/web svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error
bun run fallow:audit

# Local review stamp:
bun scripts/codex-review-stamp.mjs
```
