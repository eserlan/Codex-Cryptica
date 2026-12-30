# MCP Multi-Vault Security Threat Model (#6700)

## Scope & Architecture

Issue `#6700` establishes explicit per-vault grants, connection management UI, minimal relay routing metadata, and lossless single-vault migration for Codex Cryptica's MCP Chat Bridge (`#6699` Step 1 of 4).

- **Local Authority (Device-Trusted)**: `CodexEntityDb.appSettings["chat-bridge-grants"]` stores `GrantRegistryState` (`ClientConnectionRecord` + `VaultGrantRecord` entries).
- **Relay Routing Metadata (Untrusted / Minimal)**: The Cloudflare `Relay` Durable Object (`apps/workers/mcp-relay/grants.js`) stores ONLY `{ version, grants: [{ grantId, vaultId, scope, expiresAt }] }` under key `"grants"`. It NEVER stores vault display names, entity content, GM lore, images, or ungranted vault IDs.
- **No MCP Grant Tool**: Zero MCP tools exist to create, widen, list, or revoke grants. All grant mutations require explicit user interaction in Codex Cryptica (`ChatConnectModal` / `ChatBridgeAddVaultDialog` / `ChatBridgeGrantRow`).

## Permissions Matrix

| Actor / Surface                               | View active grants                              | Grant new vault                                                                  | Change `read` <-> `read_write`                                                       | Revoke grant / Disconnect               | Read/Write Vault Data                                                                                                            |
| --------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Codex Cryptica UI (top-level tab, AI enabled) | Yes                                             | Yes (explicit modal, defaults `read`, capped by `oauthScopeCeiling`)             | Yes (cannot exceed `oauthScopeCeiling`)                                              | Yes (immediate IDB + relay sync/revoke) | Local vault owner                                                                                                                |
| Codex Cryptica UI (iframe / framed)           | No grant actions                                | Blocked (`window.self !== window.top`)                                           | N/A                                                                                  | N/A                                     | Blocked                                                                                                                          |
| Service Worker (`chat-answers.ts`)            | Read-only verification                          | Never                                                                            | Never                                                                                | Auto-clears on `aiDisabled` / expiry    | Only when `CHAT_BRIDGE_GRANTS_KEY` parses cleanly, `aiDisabled === false`, grant active, and `scope === "read_write"` for writes |
| MCP Relay DO (`Relay`)                        | Stores opaque `vaultId` + `scope` + `expiresAt` | Only from `/approve` (initial) or `/grants/sync` (browser secret + `APP_ORIGIN`) | Never initiates; enforces `version` monotonicity & `session.client.canWrite` ceiling | Clears on `/revoke` or session expiry   | Routes commands; refuses ungranted `vaultId` or writes on `read` grants                                                          |
| MCP Client (ChatGPT / OAuth token)            | None (cannot call `/grants/sync`)               | Never                                                                            | Never                                                                                | Never                                   | Bound to server-derived `OAuth` props + relay grant ceiling                                                                      |

## Trust Boundaries

1. **Browser Tab <-> Cloudflare Relay**:
   - Browser proves possession of the session via `browserKey` (`<sessionUuid>.<64-hex-secret>`) and `Origin === APP_ORIGIN`.
   - `sessionKey` never leaves the device as metadata inside sync payloads.
   - Relay never trusts client-supplied `vaultName` or extra fields (`parseRelayGrantSyncPayload` rejects unknown keys).
2. **OAuth Client <-> Cloudflare Relay**:
   - Client identity (`client` ID and `canWrite` ceiling) is bound in OAuth `props` at authorization time, never from tool arguments.
   - Client requests cannot invoke `/grants/sync`, `/revoke`, `/take`, or `/answer` (those require `APP_ORIGIN` + `browser` secret).
3. **Browser Tab <-> Service Worker (via IndexedDB `CodexEntityDb`)**:
   - All writes to `chat-bridge-ai-disabled`, `chat-bridge-background`, and `chat-bridge-grants` run inside atomic `readwrite` IndexedDB transactions.
   - Service worker fails closed if `CodexEntityDb` cannot be opened, `chat-bridge-ai-disabled !== false`, or `chat-bridge-grants` is corrupt/revoked/expired.

## Threat Analysis & Mitigations

| Threat                                                | Mitigation                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Privilege Escalation (Client / Grant / Migration)** | `effectiveGrantScope(grant, connection)` computes the intersection (`"read"` if either is `"read"`). Migration defaults missing `canWrite` strictly to `"read"`. Relay `/grants/sync` rejects `read_write` with `403` if `session.client.canWrite !== true`. Service worker `addChange` requires `effectiveGrantScope === "read_write"`.    |
| **Replay / Stale Sync Overwriting Revocation**        | `GrantRegistryState.syncVersion` and `RelayGrantSyncPayload.version` are strictly monotonic per DO session. Relay rejects `payload.version <= storedVersion` with `409 Conflict` (`{ currentVersion }`), preventing replay of older sync payloads from restoring a revoked grant.                                                           |
| **Clickjacking / Accidental Consent**                 | `ChatConnectModal` and `ChatBridgeAddVaultDialog` enforce `window.self === window.top`. Dialog focus lands on the `<h2>` heading (never the Allow/Authorise submit button). `ChatBridgeAddVaultDialog` defaults scope radio to `"read"` (least privilege) and warns explicitly about GM lore, drafts, hidden entries, and immediate writes. |
| **Corrupt or Tampered Local State**                   | `parseGrantRegistryState` rejects unknown keys, control characters, oversized `vaultId` (`> 128`), non-finite timestamps, duplicate active `(connectionId, vaultId)` pairs, and `> 64` grants. Both `ChatBridgeGrantsStore` and `chat-answers.ts` fail closed when parsing fails.                                                           |
| **Vault Deletion Leaving Orphaned Access**            | `VAULT_DELETED` triggers `handleVaultDeleted(vaultId)` in both `ChatBridgeGrantsStore` and `ChatBridgeBackground`, marking matching grants `revokedReason: "vault_deleted"`, syncing `/grants/sync` if sibling vaults remain, or revoking the relay session if none remain.                                                                 |
| **AI Disabled Race / Persistence Failure**            | `writeAiDisabledSetting` deletes `CHAT_BRIDGE_BACKGROUND_KEY` and revokes all grants in `CHAT_BRIDGE_GRANTS_KEY` (`revokedReason: "ai_disabled"`) inside the same IndexedDB `readwrite` transaction. If IndexedDB persistence fails, `revokeActiveChatBridgeShare` calls `/revoke` best-effort.                                             |
| **Offline Mutation Desync**                           | Local revocation/scope edits persist immediately to IndexedDB (blocking local service-worker and tab answers at once) and enqueue `connectionId` for retry via `flushPendingSyncs()` on wake/online.                                                                                                                                        |
| **Ungranted Vault Enumeration**                       | Migration creates at most 1 connection and 1 grant for the single legacy share; it never reads or enumerates `vaultRegistry.availableVaults`. Relay never receives ungranted vault IDs or any vault names.                                                                                                                                  |

## Rollout Gating Checklist

Multi-vault remains **disabled by default** across all three surfaces until `#6700`–`#6703` pass security review and staging verification:

1. **Web App** (`apps/web/src/lib/stores/feature-flags.svelte.ts`): `chatBridgeMultiVault: false`, env override `VITE_CHAT_BRIDGE_MULTI_VAULT`.
2. **Oracle Proxy KV Flags** (`apps/workers/oracle-proxy/src/feature-flags.ts` & `admin-runtime-config.ts`): `chatBridgeMultiVault: false` with operator description.
3. **MCP Relay** (`apps/workers/mcp-relay/wrangler.toml`): `MULTI_VAULT_ENABLED = "false"` in both `[env.staging.vars]` and `[env.production.vars]`; `/grants/sync` returns `404` when disabled.
4. **Handoff to #6701**: `#6701` binds every MCP request, revision, cursor, transfer token, and queued write to `{ connectionId, clientId, grantId, vaultId, scope }` using `effectiveGrantScope()`, `isGrantActive()`, and `GrantRegistryState` without flipping flags to `true`.
