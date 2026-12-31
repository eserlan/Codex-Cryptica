# Staging & Live ChatGPT Verification Runbook: MCP Graph Audit (#6763)

Manual staging verification guide for Epic #6763 (`search_entities` graph/completeness filters, `audit_vault`, `analyze_graph`), complementing [the relay runbook](../../apps/workers/mcp-relay/RUNBOOK.md).

- **Staging Relay**: `https://cc-mcp-staging.espen-erlandsen.workers.dev`
- **Staging App**: `https://staging.codexcryptica.com`
- **Safety Rule**: Never paste pairing codes, OAuth tokens, browser keys, or `wrangler tail` output into issues, PRs, or chat.

---

## 1. Prerequisites & Disposable Staging Vaults

1. Run the unauthenticated live relay smoke check from `apps/workers/mcp-relay`:
   ```sh
   bun check-live.mjs https://cc-mcp-staging.espen-erlandsen.workers.dev https://staging.codexcryptica.com
   ```
2. Record the active staging relay deployment version (`env -u CF_API_TOKEN bunx wrangler deployments list --env staging`) and deployed staging app commit.
3. Import two **disposable** vaults into staging (never use personal production campaigns):
   - **Vault A (`graph-audit-123`)**: from `fixtures/mcp/graph-audit-123-vault.json` (123 entities).
   - **Vault B (`graph-audit-edge-cases`)**: from `fixtures/mcp/graph-audit-edge-cases-vault.json` (19 entities: 18 active + 1 draft).
4. Pair ChatGPT in **Settings → AI → Allow** on `https://staging.codexcryptica.com` (test both **Read-only** and **Read & Write** grants).
5. If ChatGPT does not show `audit_vault` or `analyze_graph`, open the connector settings in ChatGPT, click **Refresh**, and start a fresh chat.

---

## 2. Exposed MCP `tools/list` Schema Checklist

- [ ] **Tool counts**: `19` tools for Read/Write (`9` read-only tools for Read-only grant) when `MULTI_VAULT_ENABLED` is off; `+3` vault-context tools (`list_vaults`, `get_active_vault`, `switch_vault`) when multi-vault is enabled.
- [ ] **Read-only annotations**: `search_entities`, `audit_vault`, and `analyze_graph` advertise `readOnlyHint: true`, `destructiveHint: false`, `openWorldHint: false` (`audit_vault` and `analyze_graph` also set `idempotentHint: true`).
- [ ] **New `search_entities` properties**: `minConnections`, `maxConnections`, `connectionTypes`, `connectedTo`, `connectionDirection`, `includeContainment`, `includeConnectionCount`, `countMode`, `missingDescription`, `missingSummary`, `missingImage`, `missingLabels`, `incomplete`, `draftPolicy`, `additionalProperties: false`.
- [ ] **New `audit_vault` & `analyze_graph` properties**: `draftPolicy`, `includeContainment`, `countMode`, `type`/`labels`/`labelMatch`/`categories`/`limit`/`cursor` (`audit_vault`), and `sections`/`limit`/`cursor`/`underconnectedMaxDegree`/`componentSort`/`includeIsolatedComponents`/`reachabilityFrom` (`analyze_graph`), all with `additionalProperties: false`.
- [ ] **Forbidden override fields absent**: `vault`, `expectedVaultId`, `visibility`, `includeHiddenConnections`, and `ignoreSelfLoops` do **not** appear anywhere in exposed schemas (`vaultId` is also absent from all read-only tools).

---

## 3. ChatGPT Prompt Matrix & Expected 1-Call Counts

Start on **Vault A (`graph-audit-123`)**. Confirm ChatGPT makes **1 MCP call** (never `126`+ `get_entity` fan-out calls):

| Prompt to ChatGPT                                                                                                | Expected 1-Call Tool & Args                                                        | Expected Verified Result                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _"Check if there are any true orphan entries in this vault (counting parent-child links). Use a single search."_ | `search_entities({ maxConnections: 0, includeContainment: true, limit: 50 })`      | `results: []`, `totalMatches: 0`, `0` `get_entity` calls.                                                                                                             |
| _"Run a vault hygiene audit without counting parent-child containment."_                                         | `audit_vault({ includeContainment: false })`                                       | `totalEntities: 123`, `zeroConnections: 10` (`note-71..80`), `missingDescriptions: 2` (`note-07`, `note-08`), `missingImages: 10`, `unlabelled: 5`, `incomplete: 12`. |
| _"Compare missing summaries vs missing descriptions in this vault."_                                             | `search_entities({ missingSummary: true, limit: 50 })`                             | `totalMatches: 6` (`character-05`, `location-02`, `note-05..08`), vs `missingDescriptions: 2` (`note-07`, `note-08`).                                                 |
| _"Run vault audit with containment enabled and list incomplete entries."_                                        | `audit_vault({ includeContainment: true, categories: ["incomplete"], limit: 50 })` | `zeroConnections: 0`, `incomplete: 2` (`note-07`, `note-08`); zero GM lore/body/image leaks.                                                                          |
| _"Analyze the graph topology of this vault (default and with containment)."_                                     | `analyze_graph({})` then `analyze_graph({ includeContainment: true })`             | Default: `edgeCount: 140`, `clusterCount: 1`, `bridges: 74`, `articulationPoints: 24`. Containment: `edgeCount: 154`, `bridges: 80`, `articulationPoints: 30`.        |

Switch to **Vault B (`graph-audit-edge-cases`)** and verify edge cases:

- `audit_vault({})`: `totalEntities: 18`, `missingImages: 3`, `missingDescriptions: 2`, `zeroConnections: 2` (`orphan-empty`, `contained-only`), `unlabelled: 1`, `incomplete: 3` (`zeroConnections: 1` and `incomplete: 2` with `includeContainment: true`).
- `analyze_graph({ reachabilityFrom: "dir-mid" })`: `edgeCount: 16`, `orphans: 2`, `selfLoopOnlyNodeCount: 1`, `isolatedNodeCount: 3`, `clusterCount: 2`, `bridges: 12` (parallel `cluster-a-pair-1 <-> cluster-a-pair-2` excluded), `articulationPoints: 3`, `directedReachableCount: 2`, `undirectedReachableCount: 3`.
- Verify `gm-hidden-node` and `label-hidden-node` carry `hiddenFromPlayers: true` and are flagged as GM secrets without leaking `lore` or `images/`.

---

## 4. Auth, Background, Reconnect, Vault-Switch & Disconnect Checks

1. **Read-only vs Read-Write grant**: On a read-only grant, `search_entities`, `audit_vault`, and `analyze_graph` succeed; write tools are absent / refused.
2. **Background execution (tab closed)**: Enable **Allow notifications** in Settings → AI, close the staging tab completely, and ask ChatGPT to run `audit_vault({})` and `analyze_graph({})`. Confirm both return identical counts.
3. **Foreground reconnect**: Reopen staging, toggle network offline briefly (or redeploy staging), issue `analyze_graph({})` while reconnecting, and confirm it resolves cleanly once paired.
4. **Multi-vault switching & stale cursor isolation**: On a multi-vault connection with Vault A and Vault B, paginate `audit_vault({ categories: ["missingImages"], limit: 1 })` on Vault A, call `switch_vault` to Vault B, and verify reusing Vault A's `v2:` cursor is rejected (`invalid_cursor`) with Vault B's `vaultId`.
5. **Disconnect**: Click **Disconnect** in Codex Cryptica Settings → AI. Confirm subsequent `audit_vault`, `analyze_graph`, and `search_entities` calls fail immediately with _"This connection has ended"_ and zero leaked counts.

---

## 5. Sign-Off Evidence Table

| Date       | Tester | Staging Relay Version ID | Staging App Commit | Observed Calls (123 Orphan / Audit / Graph) | Pass / Fail | Notes |
| ---------- | ------ | ------------------------ | ------------------ | ------------------------------------------- | ----------- | ----- |
| YYYY-MM-DD |        |                          |                    | `1` / `1` / `1`                             |             |       |
