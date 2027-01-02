# MCP Vault Context, Scoped Switching & Capability Discovery (#6874) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Multi-vault foundations (#6699–#6703) already exist in `packages/schema`, `packages/chat-bridge-engine`, `apps/web`, and `apps/workers/mcp-relay`, yet staging and production relays still deploy with `MULTI_VAULT_ENABLED = "false"` in `apps/workers/mcp-relay/wrangler.toml`. As a result, real MCP clients in staging cannot discover `list_vaults`, `get_active_vault`, or `switch_vault`, and neither single-vault nor multi-vault sessions have a single read-only tool to inspect active vault context, granted OAuth scopes, image consent state, tab/background runtime readiness, or protocol/`app_outdated` compatibility.

### Audit of What Already Exists

| Layer                                                                                                | Existing implementation                                                                                                                                               | Status / Gap for #6874                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/workers/mcp-relay/wrangler.toml`                                                               | `[env.staging.vars]` & `[env.production.vars]`                                                                                                                        | Both set `MULTI_VAULT_ENABLED = "false"`; staging lacks parity with closed #6699–#6703 work.                                                                                                                                                                                                                                                                                              |
| `apps/workers/oracle-proxy/src/feature-flags.ts` & `apps/web/src/lib/stores/feature-flags.svelte.ts` | `chatBridgeMultiVault` defaults to `false`                                                                                                                            | Browser app only sends `initialGrant` on `/approve` and enables `InactiveVaultAccessProvider` when `chatBridgeMultiVault` is `true` (via KV `flags:staging` or `VITE_CHAT_BRIDGE_MULTI_VAULT`).                                                                                                                                                                                           |
| `packages/schema/src/chat-bridge-vaults.ts`                                                          | `listVaultsTool`, `getActiveVaultTool`, `switchVaultTool`, `vault_availability` probe schemas                                                                         | No `get_vault_context` tool schema, no capability-group / runtime status contract.                                                                                                                                                                                                                                                                                                        |
| `apps/workers/mcp-relay/vaults.js` & `relay-vault-selection.js`                                      | DO selection state, `resolveEffectiveSelection`, `reconcileSelectionRecord`, `/vault-context`, `/select-vault`, `/vault-availability`, serialized switching           | Gated behind `MULTI_VAULT_ENABLED === "true"`. Does not return OAuth scopes, consent states, relay/protocol version, client/worker capability metadata, or push-wake state. When `MULTI_VAULT_ENABLED = "true"` and `grants.version === 0` (legacy/unregistered single-vault pairing), `list_vaults`/`get_active_vault` misleadingly return `"No authorised vaults on this connection."`. |
| `apps/workers/mcp-relay/scope.js` & `vault-field.js`                                                 | Immutable `RequestEnvelope` v2, optional `vaultId` on write tools (`expectedVaultId` internally), fail-closed `expected_vault_required` / `vault_mismatch`            | Already enforces scoped mutations and rejects client-supplied `expectedVaultId`.                                                                                                                                                                                                                                                                                                          |
| `apps/workers/mcp-relay/client-meta.js` & `outbound-diagnostics.js`                                  | `parseClientMeta`, `hasRequiredCapability`, `readDiagnosticHeaders`, `parseOutboundProbeAckWithReason`, `countLiveSockets`                                            | Safe metadata and probe classification exist, but are only surfaced on errors (`404`/`503`), not proactively discoverable.                                                                                                                                                                                                                                                                |
| `packages/chat-bridge-engine/src/outbound-readiness.ts` & `connection.ts`                            | `awake` probes (`direct_image`, `outbound_image`) with consent-first ordering and `wrongVaultActive`; `PAUSED` reply in single-vault mode; `vault_availability` probe | Already deployed and working without needing any `apps/web` or `chat-bridge-engine` code changes.                                                                                                                                                                                                                                                                                         |
| `apps/workers/mcp-relay/wake.js`                                                                     | Stores push address under DO key `"push"`, tracks `arrivedAt` and `lastPush`                                                                                          | Does not expose a boolean `hasSubscription` helper without exposing the push URL.                                                                                                                                                                                                                                                                                                         |

### Scope & Boundaries

- **In Scope**:
  - Add a pure, additive `get_vault_context` read-only tool contract in `packages/schema/src/chat-bridge-vaults.ts` (available in **both** single-vault and multi-vault sessions).
  - Implement relay-side `get_vault_context` via a dedicated module (`apps/workers/mcp-relay/vault-context-discovery.js`) and a safe DO `/runtime-context` route returning:
    - Opaque session/vault context (`mode`, `multiVaultEnabled`, `grantsRegistered`, `selectedVaultId`, `selectionState`, `selectionVersion`, `grantVersion`, `authorisedVaultCount`, `activeVault`, `expiresAt`).
    - Granted OAuth scopes (`vault:read`, `vault:write`), pairing `canWrite` ceiling, and active `effectiveScope`.
    - Per-capability-group availability and consent/runtime requirements (`reads`, `diagnostics`, `writes`, `foregroundWrites`, `directImageTransfer`, `outboundImages`, `vaultSwitching`).
    - Relay/protocol versions and live runtime diagnostics (`tabOnline`, `socketCount`, `tabLive`, `tabVisible`, `paused`, `wrongVaultActive`, foreground/background `protocolVersion` / `clientVersion` / `capabilities`, `compatibility`, `missingCapabilities`, `backgroundWorker.pushSubscribed` / `seenRecently`).
  - Re-use existing `awake` (`direct_image`, `outbound_image`) and `vault_availability` probes — zero changes to `apps/web` or `packages/chat-bridge-engine`.
  - Fix misleading `grants.version === 0` reason text in `list_vaults` / `get_active_vault` when `MULTI_VAULT_ENABLED = "true"` (`legacy_single_vault_unregistered` instead of `"No authorised vaults on this connection."`), without fabricating a `vaultId`.
  - Enable `MULTI_VAULT_ENABLED = "true"` in `[env.staging.vars]` of `apps/workers/mcp-relay/wrangler.toml` while keeping `[env.production.vars]` at `"false"` until staging rehearsal completes.
  - Update impacted tests and add a cross-layer contract test covering single-vault, multi-vault, hybrid unregistered-grants, UI/MCP vault divergence, consent-first probing, revoked/expired grants, queued writes, and stale sessions.
  - Document coordinated staging rollout and ChatGPT/Claude connector refresh steps in `apps/workers/mcp-relay/RUNBOOK.md` and `README.md`.
- **Out of Scope**:
  - Flipping `MULTI_VAULT_ENABLED = "true"` in `[env.production.vars]` (deferred until staging rehearsal passes).
  - Changing the default `chatBridgeMultiVault: false` in `apps/web/src/lib/stores/feature-flags.svelte.ts` or `apps/workers/oracle-proxy/src/feature-flags.ts` (staging uses KV `flags:staging` per operator rollout).
  - Any `apps/web` UI changes or new `packages/chat-bridge-engine` wire commands (reusing existing `awake` and `vault_availability` probes avoids deploying coupled app/SW changes for #6874).
  - Changing `RequestEnvelope` v2, `expectedVaultId` semantics, or OAuth scope definitions.
  - Live deployment to Cloudflare Workers or ChatGPT/Claude account actions (operator steps documented in `RUNBOOK.md`).

### Acceptance Criteria

- [ ] `tools/list` exposes read-only `get_vault_context` (empty strict `inputSchema`, `readOnlyHint: true`, `destructiveHint: false`, `openWorldHint: false`) for both `vault:read` and `vault:read vault:write` connections, regardless of `MULTI_VAULT_ENABLED`.
- [ ] `tools/list` in staging (`MULTI_VAULT_ENABLED = "true"`) exposes `list_vaults`, `get_active_vault`, `switch_vault`, and optional `vaultId` on write tools; production (`MULTI_VAULT_ENABLED = "false"`) continues hiding them and rejecting direct calls with `-32602`.
- [ ] `get_vault_context` accurately reports opaque active `vaultId` (when registered/selected), `mode`, `multiVaultEnabled`, `grantsRegistered`, `authorisedVaultCount` (strictly active unexpired grants on _this_ connection), `oauthScopes`, `canWrite`, `effectiveScope`, `relay` version/protocol info, `clientRuntime` status, and per-group `capabilities` (`status`, `available`, `requires`, `reason?`).
- [ ] `get_vault_context` NEVER identifies, names, or counts ungranted, revoked, or unrelated vaults, and never returns secrets, push endpoints, tokens, entity text, or image bytes.
- [ ] Consent-first ordering is preserved: when `directTransferConsented` or `outboundImageConsented` is `false`, `get_vault_context` does not leak `wrongVaultActive` for that probe kind.
- [ ] In single-vault mode (`MULTI_VAULT_ENABLED = "false"`), when the browser tab is displaying another vault, `get_vault_context` reports `paused: true` and `reason: "open_vault_required"` without revealing the other vault's ID or title.
- [ ] In multi-vault mode (`MULTI_VAULT_ENABLED = "true"`), a single-grant session works seamlessly without requiring `vaultId` on writes; a hybrid unregistered-grant session (`grants.version === 0`) keeps legacy reads/writes working and reports `selectionState: "legacy_single_vault"` / `reason: "legacy_single_vault_unregistered"`; multi-grant sessions continue enforcing `expected_vault_required` and `vault_mismatch`.
- [ ] Switching authorised vaults while the browser UI displays another vault, permission revocation, queued background writes, and stale sessions remain isolated and cannot cross vaults.
- [ ] `bun run test:changed`, `bun run lint:changed`, scoped workspace type-check, `bun run fallow:audit`, and all listed cross-workspace consumer tests pass.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **PR 1 — Pure Schema / Contract (`packages/schema`)**:
  - `packages/schema/src/chat-bridge-vaults.ts`: Add additive exports `getVaultContextTool`, `GET_VAULT_CONTEXT_TOOL_NAME`, `parseGetVaultContextArgs`, `CAPABILITY_GROUP_NAMES`, `CapabilityGroupStatus`, `VaultContextCapabilityMap`, and `GetVaultContextResponse`. Leave `vaultContextTools` and `VAULT_CONTEXT_TOOL_NAMES` unchanged so existing multi-vault-only semantics remain intact.
  - `packages/schema/src/chat-bridge-vaults.test.ts`: Unit tests for `getVaultContextTool` schema/annotations, `parseGetVaultContextArgs` (accepts `undefined` / `{}`; rejects extras, arrays, null, primitives), and exported constants.
  - `packages/schema/src/subpath-exports.test.ts`: Verify `schema/chat-bridge-vaults` and `schema/src/chat-bridge-vaults` export `getVaultContextTool` and `parseGetVaultContextArgs`.

- **PR 2 — Relay Tool, DO Runtime Context, Staging Parity & Docs (`apps/workers/mcp-relay`)**:
  - `apps/workers/mcp-relay/vault-context-discovery.js` (new, ~250 lines): Implements `handleGetVaultContextTool`, capability-group derivation (`buildCapabilityMap`), compatibility classification (`current` / `outdated` / `offline` / `unknown` against `COMMAND_CAPABILITIES` in `client-meta.js`), consent-first probe merging, and strict sanitisation (never leaks ungranted vaults or internal DO fields).
  - `apps/workers/mcp-relay/relay-vault-selection.js`: Add `runtimeContextRoute(relay, { client })` returning safe DO runtime state (`hasSocket`, `socketCount`, `clientMeta`, `workerMeta`, `workerSeenAt`, `hasPushSubscription`, plus `multiVaultEnabled`, `grantVersion`, `activeGrants`, `effectiveVaultId`, `selection` when applicable) and `runtimeProbeRoute(relay, { client, vaultId })` reusing `awake` `"direct_image"` and `"outbound_image"` probes with `PROBE_MS` (2,000 ms) timeout and optional `contractVersion: 2` envelope.
  - `apps/workers/mcp-relay/relay-sockets.js`: Route `item.isRuntimeProbe` replies to `item.onRuntimeProbeAck(message)` in `handlePendingReply` and include `item.isRuntimeProbe` in `mustFailOnDisconnect`.
  - `apps/workers/mcp-relay/relay-router.js` & `apps/workers/mcp-relay/relay.js`: Register `/runtime-context` and `/runtime-probe` JSON routes on the DO facade.
  - `apps/workers/mcp-relay/wake.js`: Add `async hasSubscription()` returning `Boolean(await this.storage.get("push"))` (never exposes endpoint URL or VAPID material).
  - `apps/workers/mcp-relay/vaults.js`: When `ctx.grantVersion === 0 && activeGrants.length === 0`, return `reason: "legacy_single_vault_unregistered"` in `handleListVaultsTool` and `handleGetActiveVaultTool` (still no fabricated `vaultId` or fake grant).
  - `apps/workers/mcp-relay/mcp.js`: Minimal surgical edits only (file is already 1,368 lines; do not grow logic here): export `RELAY_SERVER_VERSION = "0.1.0"` and reuse in `initialize()`; always include `getVaultContextTool` in `tools/list`; dispatch `GET_VAULT_CONTEXT_TOOL_NAME` to `handleGetVaultContextTool` with allowlisted `oauthScopes` (`ctx.auth.scope` filtered to `["vault:read", "vault:write"]`).
  - `apps/workers/mcp-relay/wrangler.toml`: Set `MULTI_VAULT_ENABLED = "true"` under `[env.staging.vars]`. Keep `[env.production.vars]` `MULTI_VAULT_ENABLED = "false"`.
  - `apps/workers/mcp-relay/RUNBOOK.md` & `apps/workers/mcp-relay/README.md`: Document coordinated staging rollout (`flags:staging` `chatBridgeMultiVault: true` + relay `MULTI_VAULT_ENABLED = "true"`), connector **Refresh** instruction, hybrid `grantsRegistered: false` behaviour, and rollback note.
  - `apps/workers/mcp-relay/vault-context-capabilities.contract.test.js` (new): Real cross-layer contract tests with Miniflare/DO + real `ChatBridgeConnection` covering every invariant listed below.

- **Blast-Radius Caller & Impacted Test Check** (all callers of `MULTI_VAULT_ENABLED`, `vaultContextTools`, `RELAY_ONLY`, `apiHandler`, `wrangler.toml`):
  - `apps/workers/mcp-relay/grants.contract.test.js` (line 85): **Impacted — MUST UPDATE.** Currently asserts `expect(staging.vars.MULTI_VAULT_ENABLED).toBe("false")`. Update to assert staging is `"true"` and production is `"false"`.
  - `apps/workers/mcp-relay/deploy-config.test.js`: **Impacted — EXTEND.** Add explicit assertions that `staging.vars.MULTI_VAULT_ENABLED === "true"` and `production.vars.MULTI_VAULT_ENABLED === "false"`.
  - `apps/workers/mcp-relay/production.contract.test.js`: **Impacted — VERIFY & EXTEND.** Builds production bundle and boots both `production` and `staging` Miniflare instances; assert staging `tools/list` exposes `get_vault_context`, `list_vaults`, `get_active_vault`, `switch_vault`, and production `tools/list` exposes `get_vault_context` while hiding `list_vaults`, `get_active_vault`, and `switch_vault`.
  - `apps/workers/mcp-relay/outdated-app.contract.test.js` (line 33): **Impacted — MUST UPDATE.** Add `"get_vault_context"` to `RELAY_ONLY` so the parity test against `answerIfOutdated` stays green.
  - `apps/workers/mcp-relay/multi-vault-scope.contract.test.js` (line 860): **Unaffected (verify).** Checks `tools.filter((t) => t.inputSchema.properties?.vaultId)`; `get_vault_context` has `properties: {}`.
  - `apps/workers/mcp-relay/multi-vault-switching.contract.test.js`: **Unaffected (verify).** Exercises explicit `MULTI_VAULT_ENABLED: true/false` harness instances; verify hybrid/revocation scenarios remain green.
  - `apps/workers/mcp-relay/outbound-image-export.contract.test.js`: **Unaffected (verify).** Uses `isOutboundProbe` / `awake` `"outbound_image"`; verify no regression from `isRuntimeProbe`.
  - `apps/workers/mcp-relay/graph-audit.acceptance.test.js`: **Unaffected (verify).** Uses explicit `multiVault` flag.
  - `packages/schema/src/chat-bridge-vaults.test.ts` & `packages/schema/src/subpath-exports.test.ts`: **Impacted — PR 1.**
  - `apps/workers/mcp-relay/worker.test.js`, `smoke.mjs`, `publishing-vault.acceptance.test.js`, `direct-image-transfer.contract.test.js`, `alias-continuity.acceptance.test.js`, `outbound-image-export.contract.test.js`, & `graph-audit.acceptance.test.js`: **Impacted — PR 2** (will also update exact `tools/list` / count assertions).
  - `apps/web/src/lib/stores/feature-flags.test.ts` & `apps/workers/oracle-proxy/src/feature-flags.test.ts`: **Unaffected.** `chatBridgeMultiVault` default remains `false` in code.

### Exact Tool Contract: `get_vault_context`

- **Annotations**: `{ readOnlyHint: true, openWorldHint: false, destructiveHint: false }`
- **Input schema**: `{ type: "object", properties: {}, additionalProperties: false }`
- **Response shape (`GetVaultContextResponse`, JSON text)**:

```json
{
  "mode": "multi_vault",
  "multiVaultEnabled": true,
  "grantsRegistered": true,
  "authorisedVaultCount": 2,
  "selectionState": "ready",
  "selectionVersion": 3,
  "grantVersion": 2,
  "selectedVaultId": "vault-a",
  "activeVault": {
    "vaultId": "vault-a",
    "displayName": "Demo Campaign",
    "scope": "read_write",
    "availability": "ready",
    "expiresAt": 1798761600000
  },
  "oauth": {
    "scopes": ["vault:read", "vault:write"],
    "canWrite": true,
    "effectiveScope": "read_write"
  },
  "relay": {
    "name": "codex-cryptica-vault",
    "version": "0.1.0",
    "supportedMcpProtocolVersions": ["2025-03-26", "2025-06-18", "2025-11-25"],
    "expectedBridgeProtocolVersion": 2
  },
  "clientRuntime": {
    "tabOnline": true,
    "socketCount": 1,
    "tabLive": true,
    "tabVisible": false,
    "paused": false,
    "wrongVaultActive": false,
    "foregroundMeta": {
      "protocolVersion": 2,
      "clientVersion": "0.41.0+abc",
      "capabilities": [
        "structured_errors",
        "search_entities",
        "audit_vault",
        "tab_live_media"
      ]
    },
    "backgroundMeta": {
      "protocolVersion": 2,
      "clientVersion": "0.41.0+abc",
      "capabilities": ["structured_errors", "search_entities", "audit_vault"]
    },
    "backgroundWorker": {
      "pushSubscribed": true,
      "seenRecently": false
    },
    "compatibility": "current",
    "missingCapabilities": []
  },
  "capabilities": {
    "reads": {
      "available": true,
      "status": "ready",
      "requires": ["vault:read"]
    },
    "diagnostics": {
      "available": true,
      "status": "ready",
      "requires": [
        "vault:read",
        "client_capabilities:audit_vault,analyze_graph,search_graph"
      ]
    },
    "writes": {
      "available": true,
      "status": "ready",
      "requires": ["vault:write", "vault_id_argument"]
    },
    "foregroundWrites": {
      "available": true,
      "status": "ready",
      "requires": ["vault:write", "live_tab", "vault_id_argument"]
    },
    "directImageTransfer": {
      "available": true,
      "status": "ready",
      "consented": true,
      "requires": [
        "vault:write",
        "live_tab",
        "direct_image_consent",
        "vault_id_argument"
      ]
    },
    "outboundImages": {
      "available": true,
      "status": "ready",
      "consented": true,
      "requires": ["vault:read", "live_tab", "outbound_image_consent"]
    },
    "vaultSwitching": {
      "available": true,
      "status": "ready",
      "requires": ["multi_vault_enabled", "registered_grants"]
    }
  }
}
```

### Data Contracts & State Flow

- **Persistence**: Zero new IndexedDB stores, zero new OPFS layouts, zero new Durable Object classes or storage keys, zero migrations. Reuses existing DO keys (`session`, `grants`, `selection`, `push`) and transient socket/worker metadata (`client-meta.js`).
- **State flow**:
  1. `mcp.js` `callTool` dispatches `get_vault_context` to `handleGetVaultContextTool(env, props, args)`.
  2. `handleGetVaultContextTool` validates empty args (`parseGetVaultContextArgs`), reads `/runtime-context` from the session DO (which reconciles expired/revoked selection under `runSelectionSerialized` and returns sanitised metadata only).
  3. If `hasSocket` is true and the session has either single-vault mode or an active grant, the relay runs:
     - `vault_availability` probe (when `multiVaultEnabled && grantsRegistered && activeGrants.length > 0`) for the effective vault ID only (never ungranted IDs);
     - bounded parallel `awake` `"direct_image"` and `"outbound_image"` probes via `/runtime-probe` (passing a `contractVersion: 2` read-scoped envelope when `multiVaultEnabled && effectiveGrant`, so `connection.ts` evaluates `resolveScopedImageProbeReply` even for single-grant connections!).
  4. `buildCapabilityMap` derives deterministic, fail-closed `available` / `status` / `reason` entries from OAuth scopes, grant scope, live socket/tab status, consent acks, pause state, `expectedVaultId` rule (`authorisedVaultCount > 1`), and `COMMAND_CAPABILITIES` parity.
- **UI Conventions**: N/A — no UI changes in #6874.

### Key Technical Decisions & Tradeoffs

- **Dedicated `get_vault_context` tool over overloading `list_vaults` alone**: `list_vaults` is multi-vault-only (`MULTI_VAULT_ENABLED = "true"`). A separate read-only `get_vault_context` works identically in single-vault production (`MULTI_VAULT_ENABLED = "false"`) and multi-vault staging (`MULTI_VAULT_ENABLED = "true"`), keeping `list_vaults` compact and preserving backwards compatibility for existing `multi-vault-switching.contract.test.js` assertions.
- **Reuse existing `awake` probes rather than adding a new `chat-bridge-engine` command**: Both `direct_image` and `outbound_image` acks already exist on deployed `apps/web` builds, preserve consent-first ordering, and avoid coupled app + SW deployments. Tradeoff: two tiny in-memory `awake` round-trips when a socket is live (bounded by `PROBE_MS = 2,000 ms`, run in parallel, skipped when offline).
- **Construct `contractVersion: 2` envelope for `runtime-probe` when `effectiveGrant` exists**: In `scope.js`, single-grant sessions normally emit `contractVersion: 1`. On `connection.ts`, `contractVersion: 2` routes through `resolveScopedImageProbeReply`, giving exact consent-first + `wrongVaultActive` status instead of falling through to single-vault `PAUSED`. Wait: if an old app refuses the envelope, the relay degrades gracefully to `status: "unknown"`, `reason: "probe_refused"`.
- **Stage `MULTI_VAULT_ENABLED = "true"` before production**: Matches `RUNBOOK.md` and #6874's staging inventory goal while keeping production isolated until real ChatGPT/Claude connector testing passes. Note that `grants.contract.test.js` explicitly tests `wrangler.toml` values and must be updated deliberately.
- **Keep `mcp.js` bounded (Constitution XIV)**: `mcp.js` is already 1,368 lines; placing all new logic in `vault-context-discovery.js` keeps `mcp.js` changes to ~15 lines.
- **Honest `grants.version === 0` reporting in `list_vaults` / `get_active_vault`**: Avoids confusing operators/clients during the hybrid window where staging relay has `MULTI_VAULT_ENABLED = "true"` while an existing pairing or browser tab still has `chatBridgeMultiVault = false`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - Single-vault (`MULTI_VAULT_ENABLED = "false"`), live tab, full consent: returns `mode: "single_vault"`, `oauth.scopes`, `tabLive: true`, both image consents `true`, `vaultSwitching.status: "disabled"`.
  - Multi-vault (`MULTI_VAULT_ENABLED = "true"`), 2 grants (`demo` `read_write`, `publishing` `read`), UI displaying `demo`, MCP switched to `publishing`: `get_vault_context` returns `activeVault.vaultId: "publishing"`, `effectiveScope: "read"`, `writes.available: false`, `directImageTransfer.available: false` (read-only grant), and `vaultSwitching.available: true`.
- **Negative / Error Path**:
  - Revoked/ended session (`410` / `403`): returns `isError: true` with `errorCode: "grant_revoked"`, matching `vaults.js`.
  - Invalid arguments (`{ vaultId: "x" }`, `{ extra: true }`, `null`): returns JSON-RPC `-32602 "Invalid arguments"`.
  - Old/outdated browser tab (`protocolVersion: 0` or missing `audit_vault` / `analyze_graph` / `search_graph` / `tab_live_media` capability tokens): `clientRuntime.compatibility: "outdated"`, lists exact `missingCapabilities`, sets `diagnostics.status: "outdated"` / `outboundImages.status: "outdated"` with actionable reload guidance.
  - Probe returns `directTransferConsented: false` or `outboundImageConsented: false`: marks that capability `status: "consent_required"`, `available: false`, and omits `wrongVaultActive` for that probe (consent-first privacy rule).
  - Unregistered grants under `MULTI_VAULT_ENABLED = "true"` (`grants.version === 0`): `get_vault_context` returns `grantsRegistered: false`, `selectionState: "legacy_single_vault"`, `vaultSwitching.available: false`, while legacy reads/writes still succeed.
- **Cancellation / Edge Case**:
  - Browser tab offline (`hasSocket: false`) with background SW subscribed: `tabOnline: false`, `backgroundWorker.pushSubscribed: true`, `reads.status: "background_only"`, `writes.status: "background_only"` (if `canWrite`), `foregroundWrites`/`directImageTransfer`/`outboundImages` return `available: false`, `status: "tab_offline"`.
  - Socket closes or probe times out (`PROBE_MS`): `handlePendingReply` / `mustFailOnDisconnect` cleans up `relay.pending` immediately and returns honest `tabLive: false` / `reason: "probe_timeout"` or `"probe_socket_closed"` without throwing or hanging.
  - Single-vault mode paused while another vault is open in UI: `paused: true`, `reason: "open_vault_required"`, never reveals the open vault's ID or title.
  - Revoked grant or queued write race during `switch_vault`: `reconcileSelection` clears `selectedVaultId` to `null` (`no_selection`) without falling back to another vault; `revalidateEnvelope` rejects revoked queued writes and stale sessions.
  - Post-`await` re-checks: `runtimeContextRoute` and `runtimeProbeRoute` check `relay.live()` and `clientRefusal` after every `await`, and `vault-context-discovery.js` never mutates DO selection state.

---

## 3. Tasks & Execution Sequence (When)

> **PR Slice Plan** (2 sequential, independently mergeable PRs; 1 architectural layer per PR, each well under `<= 15–20` files / `<= ~1,200` added lines):
>
> - **PR 1 (`packages/schema` — Pure Contract)**: ~3 files, ~180 added lines.
> - **PR 2 (`apps/workers/mcp-relay` — Worker Tool, Staging Parity, Contract Tests & Docs)**: ~11 files, ~750 added lines.

### PR 1: Schema Contract (`packages/schema`)

- [ ] **Task 1.1: Tests first** — Add failing tests in `packages/schema/src/chat-bridge-vaults.test.ts` and `packages/schema/src/subpath-exports.test.ts` for `getVaultContextTool`, `GET_VAULT_CONTEXT_TOOL_NAME`, `parseGetVaultContextArgs`, and `CAPABILITY_GROUP_NAMES`.
- [ ] **Task 1.2: Schema exports** — Add `getVaultContextTool`, `GET_VAULT_CONTEXT_TOOL_NAME`, `parseGetVaultContextArgs`, `CAPABILITY_GROUP_NAMES`, `CapabilityGroupStatus`, `VaultContextCapabilityMap`, and `GetVaultContextResponse` to `packages/schema/src/chat-bridge-vaults.ts` without altering `vaultContextTools` or `VAULT_CONTEXT_TOOL_NAMES`.
- [ ] **Task 1.3: PR 1 review & verification gate** — Run `bun run test:changed`, `bun run lint:changed`, `packages/schema` type-check, `bun run fallow:audit`, `codex-review` on `git diff origin/staging...HEAD`, and `bun scripts/codex-review-stamp.mjs`.

### PR 2: MCP Relay Capability Discovery & Staging Parity (`apps/workers/mcp-relay`)

- [ ] **Task 2.1: Tests first** — Create `apps/workers/mcp-relay/vault-context-capabilities.contract.test.js` covering:
  - Single-vault (`MULTI_VAULT_ENABLED = "false"`): `get_vault_context` exposed, `list_vaults`/`get_active_vault`/`switch_vault` hidden, live tab/consent/paused/offline/outdated-app states, zero leak of other vault metadata.
  - Multi-vault (`MULTI_VAULT_ENABLED = "true"`): `read` vs `read_write`, single-grant seamless compat, hybrid `grantsRegistered: false` compat, multi-grant UI-vs-MCP vault divergence, consent-first probe ordering, `expectedVaultId` requirement when `authorisedVaultCount > 1`, revoked/expired grant + queued write refusal + stale session isolation, zero leakage of ungranted vault IDs/names/counts.
  - Probe cancellation/timeout and socket close cleanup (no leaked `pending` entries).
- [ ] **Task 2.2: DO runtime context & probe routes** — Add `hasSubscription()` in `wake.js`, `runtimeContextRoute` and `runtimeProbeRoute` in `relay-vault-selection.js`, `isRuntimeProbe` handling in `relay-sockets.js`, and wire routes in `relay-router.js` and `relay.js`.
- [ ] **Task 2.3: Discovery module & `mcp.js` wiring** — Implement `apps/workers/mcp-relay/vault-context-discovery.js`; update `vaults.js` for honest `legacy_single_vault_unregistered` reason; wire `RELAY_SERVER_VERSION`, `getVaultContextTool`, and allowlisted `oauthScopes` in `mcp.js` (~15 lines changed).
- [ ] **Task 2.4: Staging parity & impacted tests** — Flip `[env.staging.vars]` `MULTI_VAULT_ENABLED = "true"` in `wrangler.toml` (production stays `"false"`); update `grants.contract.test.js`, `deploy-config.test.js`, `outdated-app.contract.test.js`, and `production.contract.test.js`.
- [ ] **Task 2.5: Runbook & README docs** — Update `apps/workers/mcp-relay/RUNBOOK.md` and `README.md` with coordinated staging rollout checklist (`flags:staging` `chatBridgeMultiVault: true` + relay `MULTI_VAULT_ENABLED = "true"`), connector **Refresh**, and rollback instructions.
- [ ] **Task 2.6: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, resolve findings (escalate after 2 rounds if needed), and record `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 2.7: Verification gate** — Run Section 4 commands across all impacted workspaces and cross-workspace tests.

---

## 4. Verification Gate

```bash
# Pre-PR size check (per slice: <= 15–20 non-mechanical files, <= ~1,200 added lines, 1 layer):
git diff --shortstat origin/staging...HEAD

# Impacted-only checks:
bun run test:changed
bun run lint:changed
bun run fallow:audit

# Scoped workspace checks (PR 1: packages/schema):
cd packages/schema && bun test src/chat-bridge-vaults.test.ts src/subpath-exports.test.ts && bun run lint:types

# Cross-workspace consumer & contract tests (PR 2: apps/workers/mcp-relay — run explicitly):
cd apps/workers/mcp-relay && bunx vitest run \
  vault-context-capabilities.contract.test.js \
  deploy-config.test.js \
  grants.contract.test.js \
  outdated-app.contract.test.js \
  production.contract.test.js \
  multi-vault-scope.contract.test.js \
  multi-vault-switching.contract.test.js \
  outbound-image-export.contract.test.js \
  graph-audit.acceptance.test.js \
  client-meta.test.js

# Local review gate:
# Run codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```

> **Note (Parked Follow-up)**: After PR 2 merges and the staging relay deploys, an operator must also enable `chatBridgeMultiVault: true` in Cloudflare KV `flags:staging` (or verify with `?flag=chatBridgeMultiVault:1`), refresh the staging ChatGPT/Claude connector tool list, and run a real multi-vault + single-vault smoke check before planning production `MULTI_VAULT_ENABLED = "true"`.
