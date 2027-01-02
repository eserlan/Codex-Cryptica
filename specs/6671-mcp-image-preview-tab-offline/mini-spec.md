# MCP Image Preview `tab_offline` After Vault Reopening — Mini-Spec (#6671)

- **Issue**: GitHub #6671 — `[P1] MCP image preview retrieval repeatedly reports tab_offline after vault reopening`
- **Baseline analysed**: `staging` at `6d418ce6` (2027-01-01)
- **Status**: Draft mini-spec (no application code changed)

---

## 1. Specification (What & Why)

### Problem Statement

On staging (2026-12-29), a paired ChatGPT read/write connector succeeded on `list_entity_images` and ordinary MCP reads, yet `get_entity_image_preview` repeatedly returned `status: "unavailable"`, `errorCode: "tab_offline"` (even for both `legacy-primary` and modern image attachments) after the user reopened the vault and retried multiple times. Since that report, three PRs have already landed on `staging`:

- **`#6672` (`234aff53`, 2026-12-29)**: Added `waitForFront` (25 s `HOLD_MS`, `500 ms` `FRONT_CHECK_MS`, Web Push `pictures` wake-up) and moved `outboundImageConsented === false` ahead of `visible !== true` in `parseOutboundProbeAck`.
- **`#6818` (`c806196e`, 2026-12-31)**: Removed the `document.visibilityState === "visible"` gate from `createOutboundGuard` and updated `imageReadiness` to report `{ visible: true, tabLive: true, tabVisible: this.isForeground() }`.
- **`#6819` (`f084a6d7`, 2026-12-31)**: Updated `parseOutboundProbeAck` and `parseDirectProbeAck` to accept `tabLive === true || visible === true`, and updated `OUTBOUND_TAB_OFFLINE_MESSAGE` / `TAB_OFFLINE_MESSAGE`.

Note that the original staging error string (`"Codex Cryptica is not open in front..."`) predates `#6672`/`#6818`/`#6819`. However, end-to-end inspection of current `staging` (`6d418ce6`) reveals **concrete remaining root causes** explaining why `list_entity_images` succeeds while `get_entity_image_preview` and `export_entity_image` (and `get_map_preview`) can still fail persistently with `tab_offline` (or misattributed `consent_required` / `vault_paused`) after reopening a vault.

### End-to-End Flow Comparison (Why `list_entity_images` Succeeds)

| Path                                         | Classification                                             | Service Worker (`/take` + `/answer`)                                                                                                                                                                                                                                                              | Foreground/Live-Tab Gate                                                                                                                                  |
| -------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_entity_images`                         | `READS` (`apps/workers/mcp-relay/relay-protocol.js:32-42`) | **Yes.** `handleChatPush` (`apps/web/src/service-worker.ts:78-85`) → `openVault` (`apps/web/src/lib/service-worker/chat-answers.ts:381-419`) → `readEntityImages` (`packages/chat-bridge-engine/src/background.ts:209-215`). Needs no open tab, no live WebSocket, and no outbound image consent. | None.                                                                                                                                                     |
| `get_entity_image_preview`                   | `FOREGROUND_READS` (`relay-protocol.js:54-58`)             | **No.** `partitionTakeItems` (`relay-protocol.js:60-73`) puts it in `pictures` (push notification count only).                                                                                                                                                                                    | `readyOutboundPage` → `waitForFront` → `probeOutbound` (`relay-outbound-page.js:64-158`).                                                                 |
| `export_entity_image` (`url` and `resource`) | `FOREGROUND_READS` (`relay-protocol.js:54-58`)             | **No.** Same `pictures` path.                                                                                                                                                                                                                                                                     | **Shares the exact same gate**: `verifyReadyForExport` (`relay-outbound-export.js:169-174`) calls `readyOutboundPage` → `waitForFront` → `probeOutbound`. |
| `get_map_preview`                            | `FOREGROUND_READS` (`relay-protocol.js:54-58`)             | **No.** Same `pictures` path.                                                                                                                                                                                                                                                                     | **Shares the exact same gate**: `outboundPreview` (`relay-outbound-page.js:160-199`).                                                                     |
| `request_image_transfer` (with `file`)       | Direct transfer (`relay-direct-transfer.js:149-187`)       | **No.**                                                                                                                                                                                                                                                                                           | Single-shot `relay.socket()` + `probeSocket` (`relay-direct-transfer.js:25,178-181`); does not use `waitForFront`.                                        |

Because `list_entity_images` can succeed purely via the service worker from IndexedDB, it can look "paired and healthy" even when zero live tabs hold a healthy WebSocket for the paired vault, or when the reopened tab is blocked, paused, stale, or timing out.

### Root-Cause Findings on Current `staging` (`6d418ce6`)

1. **Late close of a replaced socket wipes the new tab's outbound exports and triggers false `consent_required` / `tab_offline` (confirmed bug — relay)**
   - In `apps/workers/mcp-relay/relay-sockets.js:126-136`, `release(relay, ws)` calls `relay.outbound.purgeAll()` unconditionally (line 130) whenever **any** socket closes or errors—unlike `activeDirectTransfers` (lines 127-129, checks `ownerWs === ws`) and `handleRevocation` (lines 176-184, checks `relay.socket() === ws`).
   - When a reopened tab connects (`adopt`, lines 21-47), it calls `dismiss(old, "Replaced")`. If `old`'s `webSocketClose`/`webSocketError` fires after the new tab starts an export, `purgeAll()` increments `revocationEpoch` (`apps/workers/mcp-relay/outbound-export.js:339`) and wipes all `pendingExportUploads` / `stagedExports` belonging to the new socket. That surfaces as `403 consent_required` (`relay-outbound-export.js:269-281`) or `503 tab_offline` (`relay-outbound-export.js:67-75, 115-123`).

2. **All outbound failures collapse into `503 tab_offline` with the same generic message and no diagnostic reason (confirmed bug — relay)**
   - `probeOutbound` (`relay-outbound-page.js:64-75`) returns `{ ok: false, status: 503, errorCode: "tab_offline" }` with no reason distinguishing missing socket, non-OPEN socket, probe timeout (`PROBE_MS = 2_000`, `relay-foreground.js:30`), socket closed/send error mid-probe (`relay-foreground.js:23,38,49-50`), legacy background tab returning `{ visible: false }` without `tabLive` (`outbound-export.js:114-116`), or unparseable/refused ack (`outbound-export.js:106,122`).
   - `readyOutboundPage` (`relay-outbound-page.js:140-157`) discards everything except `consent_required`, `410`, and `PAUSED`, always returning `OUTBOUND_TAB_OFFLINE_MESSAGE`.
   - `finishOutboundOutcome` (`relay-outbound-page.js:226-236`) collapses `outcome.status === 503 && outcome.text === null`—which includes a **15-second upload/encode timeout** (`EXPORT_UPLOAD_HOLD_MS = 15_000`, `outbound-export.js:13`; `relay-foreground.js:143-146`)—into `tab_offline`.
   - `finalizeResourceExport` / `finalizeUrlExport` (`relay-outbound-export.js:67-75, 115-123`) and `stageValidatedUpload` (`outbound-export.js:441-444`) return `tab_offline` even when `!!relay.socket()` is `true`.
   - `createTransferTelemetry` (`relay-protocol.js:176-207`) emits no `reason` field or safe `diagnostics` object (unlike ordinary reads via `diagnosticHeaders` in `relay-requests.js:179-190`).
   - `waitForFront` (`relay-outbound-page.js:94-107`) can overshoot `HOLD_MS` (25 s) by up to `PROBE_MS` (2 s) because the final probe is not capped to `until - Date.now()`.

3. **Relay socket selection ignores recency and outbound media capability (confirmed gap — relay/engine)**
   - `socket(relay, commandName = null)` (`relay-sockets.js:62-71`) returns `liveSockets[0]` when `commandName` is omitted, and `probeOutbound` (`relay-outbound-page.js:65`), `outboundPreview` (`relay-outbound-page.js:186`), `verifyReadyForExport` (`relay-outbound-export.js:188`), and `directTransfer` (`relay-direct-transfer.js:178`) all call `relay.socket()` without `commandName`.
   - `COMMAND_CAPABILITIES` (`apps/workers/mcp-relay/client-meta.js:25-32`) and `CLIENT_CAPABILITIES` (`packages/chat-bridge-engine/src/capabilities.ts:7-17`) do not advertise `tab_live_media`, so the relay cannot prefer a live-tab-capable socket or identify a pre-`#6818` cached tab returning `{ visible: false }`.

4. **Reopening a tab can be blocked silently by `isHeldElsewhere()` or miss abandoned-share discovery (confirmed bug — web app)**
   - `CHAT_BRIDGE_SHARE_KEY` lives in per-tab `sessionStorage` (`apps/web/src/lib/config/chat-bridge.ts:42`). Reopening in a new tab relies on `findAbandoned()` (`apps/web/src/lib/services/chat-bridge-background.ts:324-366`).
   - `hold()` (`chat-bridge-background.ts:369-375`) replies `"me"` unconditionally over `BroadcastChannel(CHAT_BRIDGE_CHANNEL)` even when the holding tab is **paused on another vault**, **reconnecting with a dead socket**, or **throttled/backgrounded**. That causes `isHeldElsewhere()` (lines 377-392) to return `true`, so the reopened tab on the paired vault never claims the share.
   - `resume()` (`apps/web/src/lib/stores/chat-bridge.svelte.ts:1003-1022`) calls `whenVaultReady()` (lines 628-638), which fires **only once** (`done = true`, line 633). If `findAbandoned()` lost a race or returned `null` during boot, the tab never retries on wake or vault switch.
   - `app-init.ts:81-86` skips loading `chat-bridge.svelte.ts` unless `CHAT_BRIDGE_SHARE_KEY`, `CHAT_BRIDGE_ACCEPTED_KEY`, or `CHAT_BRIDGE_BACKGROUND_CHOICE_KEY` is present in `sessionStorage`/`localStorage`. If `localStorage` was cleared or `saveAccepted` trimmed past `MAX_ACCEPTED = 10` (`chat-bridge.svelte.ts:650,973`) while `CHAT_BRIDGE_BACKGROUND_KEY` still exists in IndexedDB, the app never invokes `resume()`.
   - When notifications are blocked or unsupported (`turnOn` returns `"blocked"` / `"unavailable"`, `chat-bridge-background.ts:122-144`), `CHAT_BRIDGE_BACKGROUND_KEY` is never persisted (or is undone), so closing the sole tab orphans the relay session (though in that case `list_entity_images` would also stop working).

5. **Pause recovery misses `SYNC_COMPLETE`, and wake recovery skips `pageshow` / connecting sockets (confirmed bug — web app & engine)**
   - In `apps/web/src/lib/stores/chat-bridge.svelte.ts:488-496`, `onVaultLoaded` only listens to `VAULT_SWITCHED`, which is emitted solely in `VaultLifecycleManager.switchVault` (`apps/web/src/lib/stores/vault/lifecycle.ts:248`, and skipped on early return at line 188 if `activeVaultId === id`). Cold-boot or `loadFiles()` reopening emits `VAULT_OPENING` (`apps/web/src/lib/stores/vault/sync-loader.ts:197`) and `SYNC_COMPLETE` (line 294)—never `VAULT_SWITCHED`. If `attempt.paused` was set `true` at `connection.ts:402` (e.g., `activeVaultId` transiently null/different or guest mode), reopening via `loadFiles()` never calls `bridge.vaultReady()`, leaving `attempt.paused = true`.
   - `onWake` (`chat-bridge.svelte.ts:605-618`) listens to `visibilitychange`, `online`, and `resume`, but not `pageshow` (`event.persisted === true` bfcache restore on mobile/Safari).
   - `Heartbeat.wake()` (`packages/chat-bridge-engine/src/heartbeat.ts:51-56`) is a no-op when `!this.pings` (before the initial `"state"` greeting arrives) and waits `WAKE_ANSWER_MS = 2_500 ms` (longer than the relay's `PROBE_MS = 2_000 ms`).

6. **Opaque `newer_client_active` rejection and stale copy (confirmed gap — engine & web app)**
   - `adopt()` (`relay-sockets.js:26-35`) correctly refuses an older-capability tab (`dismiss(server, "Replaced", "newer_client_active")`) so stale tabs cannot downgrade a newer tab (`#6811`). However, `END_REASONS` (`packages/chat-bridge-engine/src/connection.ts:94-100`) ignores `message.detail`, so the rejected tab shows `"Another tab took over the ChatGPT connection."` instead of telling the user to reload/update the tab.
   - Stale `"in the foreground"` / `"open in front"` copy remains after `#6818`/`#6819` in:
     - `packages/chat-bridge-engine/src/image-outbound.ts:32-33`
     - `apps/web/src/lib/services/chat-bridge-inactive-source.ts:212-213`
     - `apps/web/src/lib/content/help/chatgpt-image-handoff.md:13,25,47,58,59`

7. **Latent multi-vault mismatch (not active while `MULTI_VAULT_ENABLED = "false"` in `wrangler.toml:29,91`)**
   - `probeOutbound` (`relay-outbound-page.js:64-75`) sends `OUTBOUND_IMAGE_PROBE` without an `envelope` (`relay-foreground.js:48`). In `connection.ts:956-969`, `replyAtOnce` only bypasses `canUseVault` when `envelope?.contractVersion === 2 && this.deps.vaultAccess`. If multi-vault mode is enabled and the tab is open on authorised Vault B while the legacy grant vault is Vault A, `OUTBOUND_IMAGE_PROBE` hits `PAUSED` (`409 vault_paused`) even when Vault B is the selected vault; conversely, `replyToScopedVault` (`connection.ts:1350-1363`) returns `errorCode: "tab_offline", reason: "foreground_required"` instead of a distinct wrong-vault reason (`wrong_vault_active`) when an authorised vault is inactive.

### Scope & Boundaries

- **In Scope**:
  - Fixing `release(relay, ws)` socket-ownership purging and deterministic socket selection in `apps/workers/mcp-relay`.
  - Adding privacy-safe, allowlisted `reason` and `diagnostics` fields (plus tailored actionable messages and bounded final probe timeout) for `get_entity_image_preview`, `get_map_preview`, and `export_entity_image` (`url` and `resource`).
  - Advertising `tab_live_media` capability, surfacing `newer_client_active` detail, fixing `Heartbeat.wake()` pre-greeting/timeout behaviour, and fixing multi-vault `awake/outbound_image` envelope handling / `wrong_vault_active` messaging in `packages/chat-bridge-engine`.
  - Fixing `hold()` / `isHeldElsewhere()` handoff, `SYNC_COMPLETE` pause clearing, `pageshow` wake recovery, `app-init.ts` abandoned-share detection (without regressing entry graph), and stale `"in front"` copy across `apps/web` and Help docs.
  - Keeping all three PR slices backward-compatible during staggered Web/Worker deploys.
- **Out of Scope**:
  - Closed-tab or Service-Worker image decoding/export (documented blockers remain in `docs/security/mcp-background-media-capabilities.md`).
  - Changing consent UX, adding persistent cloud image storage, or weakening `compareClientCapability` downgrade protection (`#6811`).
  - Redesigning `ChatBridgeSettings.svelte` or `ChatBridgeLive.svelte` beyond any minimal copy/end-reason text already rendered by `endMessage`.
  - Changing `request_image_transfer` to wait 25 s via `waitForFront` (it shares `probeSocket` improvements only; adding a wake-wait loop for OpenAI signed URLs is a separate change).
  - Enabling `MULTI_VAULT_ENABLED` in `wrangler.toml`.

### Security & Privacy Invariants (Must Never Regress)

1. **Live-tab policy**: Closed, discarded, frozen, or non-connected tabs fail closed (`503 tab_offline`) with zero upstream fetches and zero leaked buffers.
2. **Consent first**: `outboundImageConsented === false` and `aiDisabled` return `403 consent_required` immediately, before liveness wait, with zero push notifications and zero vault reads.
3. **Scope and visibility**: `vault:read` remains enforced; `hiddenFromPlayers` remains set; GM-only entities/images never leak to player, guest, or P2P paths; `wrong_vault_active` is emitted only for a validly authorised envelope in multi-vault mode (never enumerating unauthorised vaults).
4. **Zero secret/content logging**: Diagnostics and telemetry contain only allowlisted enums (`reason`, `errorCode`, `responder`), booleans (`hadSocket`, `tabVisible`), counts/buckets (`socketCount`, `waitedMs`, `byteLengthBucket`), and sanitised `protocolVersion`/`clientVersion`. Never log image bytes, base64, signed URLs, secrets, entity IDs, titles, or filenames.
5. **Async & storage safety**: Re-check active vault, socket identity (`isLive`), and revocation state after every `await`. Never transmit session keys or secrets on `BroadcastChannel`.

### Acceptance Criteria

- [ ] With the paired vault open (foreground or live background tab), authorised pairing, and outbound consent enabled, `get_entity_image_preview`, `get_map_preview`, and `export_entity_image` (`url` and `resource`) succeed without unnecessary re-pairing.
- [ ] Closing an older replaced socket after a newer tab connects does **not** purge the newer tab's in-flight/staged outbound exports or bump `revocationEpoch`.
- [ ] When outbound availability fails, the response and telemetry include an accurate allowlisted `reason` distinguishing `no_socket`, `probe_timeout`, `probe_socket_closed`, `legacy_background_tab`, `invalid_probe_ack`, `operation_timeout`, `export_purged`, and (when multi-vault is active) `wrong_vault_active`.
- [ ] `waitForFront` caps the final probe timeout so total wait stays bounded within `HOLD_MS` (plus small timer jitter), not `HOLD_MS + PROBE_MS`.
- [ ] Reopening the paired vault in a fresh tab reclaims an abandoned share when the old tab is closed, paused on another vault, or disconnected—without stealing a healthy active session on the paired vault.
- [ ] A connection initialised while paused lifts `paused` when `SYNC_COMPLETE` arrives for the paired vault (not only `VAULT_SWITCHED`), and `pageshow` (`event.persisted`) triggers reconnection.
- [ ] `consent_required`, `vault_paused`, `aiDisabled`, and closed-tab fail-closed behaviour remain intact and are verified by tests.
- [ ] Help copy and error messages reflect live open-tab (background-allowed) behaviour consistently.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints (Grouped by PR Slice)

Line counts below were verified on `staging` (`6d418ce6`). Under Constitution XIV, do **not** append new logic to files already over 500 lines (`outbound-export.js` 603, `connection.ts` 1,420, `image-outbound.ts` 683, `chat-bridge.svelte.ts` 1,457, `chat-answers.ts` 772) or push `chat-bridge-background.ts` (475) past 500 lines.

#### PR 1 — Relay Diagnostics, Socket Ownership, and Probe Accuracy (`apps/workers/mcp-relay`)

- **New** `apps/workers/mcp-relay/outbound-diagnostics.js` (~120 lines): Pure helpers for allowlisted outbound failure reasons (`OUTBOUND_FAILURE_REASONS`), reason-specific actionable messages, `parseOutboundProbeAckWithReason` (backward-compatible wrapper semantics), and `buildOutboundDiagnostics`. Also owns `purgeOutboundForSocket(store, ws, hasOtherSocket)` so `outbound-export.js` is not widened.
- `apps/workers/mcp-relay/outbound-export.js` (603 lines — surgical edits only): Attach `ownerWs: ws` to `pendingExportUploads` and `stagedExports` entries; delegate `purgeForSocket(ws, hasOtherSocket)` to `outbound-diagnostics.js`; re-export/delegate `parseOutboundProbeAck` cleanly.
- `apps/workers/mcp-relay/relay-sockets.js` (185 lines):
  - Track monotonic connection sequence (`connSeq`) via `setSocketMeta` so `socket(relay, commandName)` prefers the newest open socket supporting `commandName` (never an older dying socket).
  - In `release(relay, ws)` (line 130), call `relay.outbound.purgeForSocket(ws, Boolean(relay.socket()))` instead of unconditional `purgeAll()`; when no live socket remains, purge all as before.
- `apps/workers/mcp-relay/relay-foreground.js` (161 lines): Accept optional `{ timeoutMs, envelope }` in `probeSocket`; emit distinct `reason` values (`probe_timeout`, `probe_socket_closed`, `probe_send_failed`) instead of defaulting every failure to bare `"tab_offline"`; pass `reason: "operation_timeout"` when `sendForegroundOperation` hits `timeoutMs`.
- `apps/workers/mcp-relay/relay-outbound-page.js` (303 lines):
  - In `waitForFront`, bound each probe timeout to `Math.min(PROBE_MS, Math.max(250, until - Date.now()))`.
  - Pass `envelope` to `probeOutbound` so multi-vault probes are envelope-aware once PR 2 ships (safe no-op on old app builds, which ignore unknown fields).
  - Thread `reason` and safe `diagnostics` (`hadSocket`, `socketCount`, `tabVisible`, `responderProtocolVersion`, `responderClientVersion`, `waitedMs`) through `readyOutboundPage` and `finishOutboundOutcome` (fixing `operation_timeout` mislabelling).
- `apps/workers/mcp-relay/relay-outbound-export.js` (373 lines): Pass `envelope` into `readyOutboundPage`; emit `reason: "export_purged"` in `finalizeResourceExport` / `finalizeUrlExport` when the staged entry vanished while `!!relay.socket()`.
- `apps/workers/mcp-relay/relay-protocol.js` (207 lines): Extend `createTransferTelemetry` to log allowlisted `reason` (never private data) and accept optional `reason`/`diagnostics` in `failJson`.
- `apps/workers/mcp-relay/client-meta.js` (295 lines): Add `outbound_image: ["tab_live_media"]` recognition for preference ordering in `socket()` (do **not** gate legacy sockets out—keep staggered compatibility by falling back to `liveSockets[liveSockets.length - 1]` when none advertises `tab_live_media`).
- **Tests**: `apps/workers/mcp-relay/relay-api.test.js`, `apps/workers/mcp-relay/relay-modules.test.js`, `apps/workers/mcp-relay/wake.test.js`, `apps/workers/mcp-relay/outbound-image-export.contract.test.js`.

#### PR 2 — Engine Capabilities, Wake Recovery, and Multi-Vault Probe Correctness (`packages/chat-bridge-engine`)

- **New** `packages/chat-bridge-engine/src/outbound-readiness.ts` (~80 lines): Shared helper for building `imageReadiness` acks, resolving multi-vault `awake/outbound_image` responses (`wrong_vault_active` only for validly authorised envelopes when another vault is open; never enumerating unauthorised vaults), and `OUTBOUND_TAB_OFFLINE_MESSAGE` copy aligned with `#6818`/`#6819`.
- `packages/chat-bridge-engine/src/capabilities.ts` (192 lines): Add `"tab_live_media"` to `CLIENT_CAPABILITIES` (keep excluded from `WORKER_CAPABILITIES` because the service worker cannot decode/export images).
- `packages/chat-bridge-engine/src/heartbeat.ts` (76 lines): Handle `wake()` safely when the socket is still awaiting greeting (allow optional `onStaleGreeting` callback or reduce `WAKE_ANSWER_MS` from `2_500` to `1_500` so a responsive woken tab answers inside `PROBE_MS = 2_000 ms`).
- `packages/chat-bridge-engine/src/connection.ts` (1,420 lines — surgical wiring only):
  - Delegate `imageReadiness` and multi-vault `awake` probe check in `replyAtOnce` to `outbound-readiness.ts`.
  - Pass `message.detail` into `stop(...)` / `BridgeState` (optional `endDetail?: "newer_client_active"`) when `message.type === "ended"` and `reason === "Replaced"` so the web app explains why the tab was rejected without bypassing `#6811` downgrade protection.
  - Reuse `OUTBOUND_TAB_OFFLINE_MESSAGE` / `wrong_vault_active` in `replyToScopedVault` (lines 1350-1363).
- `packages/chat-bridge-engine/src/image-outbound.ts` (683 lines — constant update only): Update `OUTBOUND_TAB_OFFLINE_MESSAGE` (lines 32-33) to state that Codex Cryptica must remain open in a browser tab with the paired vault (may be behind another tab).
- `packages/chat-bridge-engine/src/types.ts` (349 lines): Add optional `endDetail?: string` (or narrow union `"newer_client_active"`) on `BridgeState`.
- **Tests**: `packages/chat-bridge-engine/tests/connection.test.ts`, `packages/chat-bridge-engine/tests/heartbeat.test.ts` (or existing heartbeat test file), `packages/chat-bridge-engine/tests/image-outbound.test.ts`, plus new unit tests for `outbound-readiness.ts`.

#### PR 3 — Web App Reopening Recovery, Tab Handoff, Copy, and Help (`apps/web`)

- **New** `apps/web/src/lib/services/chat-bridge-tab-handoff.ts` (~110 lines): Pure/DI helper encapsulating `BroadcastChannel` `"who"` / `"me"` tab-holder state negotiation (backward-compatible with legacy string `"me"`; structured `{ type: "holder", activeOnVault, paused, connected }` reply so a paused or disconnected tab does not block a reopened tab on the paired vault from claiming an abandoned share; never sends `sessionKey` or secrets).
- `apps/web/src/lib/services/chat-bridge-background.ts` (475 lines — stay under 500 by delegating to `chat-bridge-tab-handoff.ts`): Replace inline `hold()` / `isHeldElsewhere()` bodies with thin calls to the extracted helper.
- `apps/web/src/lib/stores/chat-bridge.svelte.ts` (1,457 lines — surgical wiring only):
  - Listen to `SYNC_COMPLETE` (checking `event.vaultId === this.share?.grant.vaultId`) in `onVaultLoaded` alongside `VAULT_SWITCHED` so `loadFiles()` reopening lifts `attempt.paused`.
  - Add `pageshow` (`event.persisted === true`) in `onWake` to call `reconnect()`, refresh address, and re-attempt abandoned-share pickup when inactive.
  - Surface a clear message via `endMessage` when `endDetail === "newer_client_active"` (telling the user to reload/update the tab rather than re-pairing).
  - Pass current `activeVaultId` / `paused` / `connected` state getter into `background.hold()`.
- `apps/web/src/lib/app/init/app-init.ts` (174 lines): Piggyback on the existing async `entityDb.appSettings` lookup (lines 103-118) to also check `CHAT_BRIDGE_BACKGROUND_KEY` presence, so a reopened tab whose `localStorage` lacked `CHAT_BRIDGE_ACCEPTED_KEY` still loads `chat-bridge.svelte.ts` and calls `resume()` without adding anything to the synchronous `/` entry graph.
- `apps/web/src/lib/services/chat-bridge-inactive-source.ts` (lines 212-213 — copy fix only): Replace stale `"open in the foreground"` wording with `"open in a browser tab"`.
- `apps/web/src/lib/content/help/chatgpt-image-handoff.md` (Constitution VII): Update lines 13, 25, 47, 58, 59 to reflect open-tab (background-allowed) policy, vault-reopening recovery, and new actionable troubleshooting reasons (`probe_timeout`, `legacy_background_tab`, `operation_timeout`, `wrong_vault_active`, `newer_client_active`, `consent_required`).
- **Tests**:
  - `apps/web/src/lib/services/chat-bridge-background.test.ts` (handoff unit tests + legacy `"me"` compat)
  - `apps/web/src/lib/stores/chat-bridge-pause.contract.test.ts` (cold-boot `SYNC_COMPLETE` unpause + `pageshow` wake)
  - `apps/web/src/lib/app/init/app-init.test.ts` (`CHAT_BRIDGE_BACKGROUND_KEY`-only reopen case)
  - Cross-layer contract test (e.g., extend `apps/workers/mcp-relay/outbound-image-export.contract.test.js` or add `apps/web/src/lib/stores/chat-bridge-outbound-recovery.contract.test.ts` exercising real `Relay` + `ChatBridgeConnection` + `ChatBridgeStore` + `vaultEventBus` across socket replacement, late close, pause/reopen, wrong vault, consent off, and background tab).

### Data Contracts, State Flow & Persistence

- **Relay response contract (additive, backward-compatible)**: Existing error payloads remain `{ status: "unavailable", errorCode, message, vaultId? }` with added optional `reason` (allowlisted enum) and `diagnostics` (`{ hadSocket, socketCount, tabVisible?, responderProtocolVersion?, responderClientVersion?, waitedMs }`). `mcp.js` (`parseOutboundJsonResult`, lines 993-1024) already passes through any JSON object with `status === "unavailable"` verbatim.
- **Persistence / Migrations**: **None.** No IndexedDB version bump, no OPFS layout change, no new `localStorage` keys, no `wrangler.toml` var changes.
- **UI Conventions**: No new Svelte components required; only `endMessage` copy in `chat-bridge.svelte.ts` (rendered by existing `ChatBridgeSettings.svelte:244` with semantic tokens and `role="status"`).

### Blast-Radius Caller Check

Verified via repository-wide `rg` across `apps/` and `packages/`:

- `parseOutboundProbeAck`: `apps/workers/mcp-relay/relay-outbound-page.js:8,71`, `apps/workers/mcp-relay/relay-api.test.js:8,129-167`. Keep existing `{ ok, status, errorCode }` contract and add optional `reason` / `tabVisible`.
- `probeSocket`: `apps/workers/mcp-relay/relay.js:205-206`, `relay-outbound-page.js:67`, `relay-direct-transfer.js:25`, `relay-modules.test.js:285,295`. Keep positional parameters backward-compatible; accept optional `options` object or trailing arg.
- `purgeAll()`: `relay-sockets.js:130`, `relay-session.js:103`, `relay-outbound-page.js:22`, `outbound-export.js:386,430,547`. Leave `purgeAll()` unchanged; introduce `purgeForSocket(ws, hasOtherSocket)` solely for `relay-sockets.js:130`.
- `OUTBOUND_IMAGE_PROBE`: `outbound-export.js:19`, `relay-outbound-page.js:6,70`. Unchanged command name/value; optional `envelope` attached alongside on the wire.
- `findAbandoned()`: `chat-bridge-background.ts:324`, `chat-bridge-background.test.ts:174-200,367`, `chat-answers.contract.test.ts:1218`, `chat-bridge.svelte.ts:1011`. Keep return type `Promise<SavedShare | null>`.
- `onVaultLoaded`: `chat-bridge.svelte.ts:163,493,1357`, `chat-bridge.test.ts:122,1780,1857`. Keep listener signature `() => void` (filter `SYNC_COMPLETE` by `this.share?.grant.vaultId` internally inside `defaults()` or via a minimal optional parameter? Keeping `() => void` and checking `event.vaultId === vault.activeVaultId` inside `defaults()` preserves every mock signature cleanly).
- `Heartbeat`: only `packages/chat-bridge-engine/src/connection.ts:5,151,436` (the P2P `Heartbeat` hits in `apps/web/src/lib/cloud-bridge/p2p/` are unrelated).
- **Cross-workspace note**: `scripts/test-changed.mjs` does not automatically select `apps/workers/mcp-relay` contract tests when only `packages/chat-bridge-engine` changes; PR 2's verification gate explicitly runs `outbound-image-export.contract.test.js`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Paired vault open in foreground or live background tab, consent on, valid grant → `probeOutbound` gets `{ tabLive: true, outboundImageConsented: true }` inside `PROBE_MS` → `get_entity_image_preview`, `get_map_preview`, and `export_entity_image` succeed; reopening the paired vault in a new tab reconnects, lifts `paused`, and serves previews without re-pairing.
- **Negative / Error Paths**:
  - Consent disabled or `aiDisabled`: immediate `403 consent_required` (0 pushes, 0 vault reads).
  - Wrong vault active in single-vault mode: immediate `409 vault_paused` (0 pushes); in multi-vault mode with authorised envelope: `503 tab_offline` with `reason: "wrong_vault_active"` (never leaks unauthorised vaults).
  - Zero live sockets after 25 s hold: `503 tab_offline`, `reason: "no_socket"`, `diagnostics.hadSocket: false`.
  - Open socket unresponsive to probe after 25 s hold: `503 tab_offline`, `reason: "probe_timeout"`, `diagnostics.hadSocket: true`.
  - Pre-`#6818` cached tab in background replying `{ visible: false }`: `503 tab_offline`, `reason: "legacy_background_tab"` asking the user to reload open tabs.
  - Read/encode/upload exceeds 15 s: `503` (or `504`), `reason: "operation_timeout"`, `diagnostics.hadSocket: true` (does **not** claim Codex Cryptica was closed).
  - Corrupt grant registry in IndexedDB: `findAbandoned()` still returns `null` (fail closed).
- **Cancellation / Race / Edge Cases**:
  - Replaced socket `S1` closes after `S2` starts export `E2`: only `S1`-owned entries purge; `E2` succeeds; `revocationEpoch` unchanged.
  - Disconnect/revoke during `waitForFront` or upload: `410` / `403 consent_required`, immediate buffer wipe (`bytes.fill(0)`).
  - Two tabs race on `findAbandoned()`: healthy active tab on the paired vault replies `activeOnVault: true, connected: true`, so the second tab stands down; paused/disconnected tab yields so the reopened tab on the paired vault takes over.
  - Staggered deploy (old app ↔ new relay, new app ↔ old relay): `tabLive === true || visible === true`, legacy string `"me"` accepted on `BroadcastChannel`, unknown `envelope` / `reason` / `diagnostics` fields ignored cleanly.
  - `apps/web` entry graph: `app-init.ts` still dynamically imports `chat-bridge.svelte.ts` only when a share exists (run `bun scripts/check-entry-graph.mjs` in `apps/web` after build if touching `app-init.ts`).

---

## 3. Tasks & Execution Sequence (When)

### PR Slice 1 — Relay Diagnostics, Socket Ownership, and Probe Accuracy (`apps/workers/mcp-relay`, ~8 production files + tests)

- [ ] **Task 1.1 (Tests first)**: Add failing tests in `relay-api.test.js`, `relay-modules.test.js`, `wake.test.js`, and `outbound-image-export.contract.test.js` covering:
  - Replaced socket `S1` late `release()` not purging `S2`'s pending/staged export or bumping `revocationEpoch` (and still purging everything when `!relay.socket()`).
  - Distinct allowlisted `reason` + `diagnostics` for `no_socket`, `probe_timeout`, `probe_socket_closed`, `legacy_background_tab`, `invalid_probe_ack`, `operation_timeout`, and `export_purged` across preview and export (`url` & `resource`).
  - `waitForFront` bounding the final probe within `HOLD_MS`.
  - `socket()` preferring the newest open `tab_live_media`-capable socket and falling back to newest open socket.
- [ ] **Task 1.2 (Core relay logic)**: Create `outbound-diagnostics.js`, wire `outbound-export.js` (`ownerWs` + `purgeForSocket`), `relay-sockets.js` (`connSeq` + ownership-checked release), `relay-foreground.js`, `relay-outbound-page.js`, `relay-outbound-export.js`, `relay-protocol.js`, and `client-meta.js`.
- [ ] **Task 1.3 (Review & gate)**: Run Section 4 checks for PR 1, run `codex-review` on `git diff origin/staging...HEAD`, fix findings, stamp with `bun scripts/codex-review-stamp.mjs`.

### PR Slice 2 — Engine Capabilities, Wake Recovery, and Multi-Vault Probe Correctness (`packages/chat-bridge-engine`, ~6 production files + tests)

- [ ] **Task 2.1 (Tests first)**: Add failing tests for `outbound-readiness.ts`, `Heartbeat.wake()` timing (`WAKE_ANSWER_MS <= 1_500`), `CLIENT_CAPABILITIES` containing `tab_live_media` (and not `WORKER_CAPABILITIES`), `Replaced` with `detail: "newer_client_active"` populating `endDetail`, and multi-vault `awake/outbound_image` returning `wrong_vault_active` for valid authorised inactive envelopes vs `vault_paused` without enumerating unauthorised vaults.
- [ ] **Task 2.2 (Engine implementation)**: Create `outbound-readiness.ts`; make surgical updates to `capabilities.ts`, `heartbeat.ts`, `types.ts`, `connection.ts`, and `image-outbound.ts`.
- [ ] **Task 2.3 (Cross-workspace check, review & gate)**: Run Section 4 checks including `apps/workers/mcp-relay/outbound-image-export.contract.test.js`, run `codex-review`, stamp.

### PR Slice 3 — Web App Reopening Recovery, Tab Handoff, Copy, and Help (`apps/web`, ~6 production files + tests)

- [ ] **Task 3.1 (Tests first)**: Add failing tests covering:
  - `chat-bridge-tab-handoff` / `findAbandoned()`: legacy `"me"` still blocks; paused/other-vault or disconnected holder allows reclaim; healthy paired holder still blocks; corrupt registry still fails closed; zero secrets on `BroadcastChannel`.
  - Cold-boot / `loadFiles()` emitting `SYNC_COMPLETE` (without `VAULT_SWITCHED`) clears `attempt.paused` for the paired vault and not for another vault.
  - `pageshow` (`event.persisted === true`) triggers reconnect / abandoned-share retry.
  - `app-init.ts` loads `chat-bridge.svelte.ts` when only `CHAT_BRIDGE_BACKGROUND_KEY` is present in IndexedDB.
  - Cross-layer contract test: real `Relay` + `ChatBridgeConnection` + `ChatBridgeStore` + `vaultEventBus` across reopen, background tab, late old-socket close, consent revocation, and wrong vault.
- [ ] **Task 3.2 (Web implementation & Help copy)**: Create `chat-bridge-tab-handoff.ts`; update `chat-bridge-background.ts`, `chat-bridge.svelte.ts`, `app-init.ts`, `chat-bridge-inactive-source.ts`, and `apps/web/src/lib/content/help/chatgpt-image-handoff.md`.
- [ ] **Task 3.3 (Review & gate)**: Verify `bun scripts/check-entry-graph.mjs` (in `apps/web`), run Section 4 checks, run `codex-review`, stamp.

---

## 4. Verification Gate

Run per PR slice (impacted-only — never repository-wide suites):

```bash
# Pre-PR size check (target: <= 15-20 non-mechanical files, <= ~1,200 added lines, 1 layer):
git diff --shortstat origin/staging...HEAD

# Impacted tests & lint:
bun run test:changed
bun run lint:changed

# Scoped type-checks (run for the workspace(s) touched in that PR):
# PR 1 (apps/workers/mcp-relay): run relevant node/bun worker tests via bun test
#   bun test apps/workers/mcp-relay/relay-api.test.js apps/workers/mcp-relay/relay-modules.test.js apps/workers/mcp-relay/wake.test.js apps/workers/mcp-relay/outbound-image-export.contract.test.js
# PR 2 (packages/chat-bridge-engine + cross-workspace contract test):
#   bun run --cwd packages/chat-bridge-engine lint:types
#   bun test apps/workers/mcp-relay/outbound-image-export.contract.test.js
# PR 3 (apps/web):
#   bunx --cwd apps/web svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error
#   bun run --cwd apps/web build && bun apps/web/scripts/check-entry-graph.mjs

# Static audit:
bun run fallow:audit

# Local review gate (Sweeps 0-8 on git diff origin/staging...HEAD), then stamp:
bun scripts/codex-review-stamp.mjs
```

### Manual Staging Verification (After Deploy of PR 1–3)

1. Verify both `apps/web` staging **and** `cc-mcp-staging` Worker are deployed from matching commits (note: if the 2026-12-29 staging report occurred before `#6818`/`#6819` were deployed to staging, confirm live `OUTBOUND_TAB_OFFLINE_MESSAGE` wording first).
2. With ChatGPT paired to a disposable staging vault and outbound consent on, switch Codex Cryptica to a background tab and call `get_entity_image_preview` (legacy-primary and modern attachment), `export_entity_image` (`url` and `resource`), and `get_map_preview`.
3. Close the tab, reopen the paired vault in a fresh tab, wait for load, and retry `get_entity_image_preview` without re-pairing.
4. Open a second vault in another tab and confirm `vault_paused` (single-vault) / `wrong_vault_active` (multi-vault) rather than generic `"not open in front"`.
5. Confirm `wrangler tail` logs show only allowlisted `reason`/`status`/`ms`/`hadPage`/`byteLengthBucket` fields (zero URLs, bytes, secrets, or entity names).
