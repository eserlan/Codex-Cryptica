# MCP Stored Writes Persistence & Recovery Mini-Spec

**Issue**: [#6746](https://github.com/eserlan/Codex-Cryptica/issues/6746) (`[P1] MCP stored writes disappear from active vault after reconnect or cloud load`)
**Related**: [#6559](https://github.com/eserlan/Codex-Cryptica/issues/6559), [#6563](https://github.com/eserlan/Codex-Cryptica/issues/6563), [#6566](https://github.com/eserlan/Codex-Cryptica/issues/6566), [#6622](https://github.com/eserlan/Codex-Cryptica/issues/6622), [#6752](https://github.com/eserlan/Codex-Cryptica/pull/6752), [#6754](https://github.com/eserlan/Codex-Cryptica/pull/6754), [#6764](https://github.com/eserlan/Codex-Cryptica/pull/6764)
**Prior spec**: [`specs/6746-mcp-stored-write-durability/mini-spec.md`](../6746-mcp-stored-write-durability/mini-spec.md) (preserved; this document supersedes its remaining-work plan against current `staging`)
**Audited revision**: `af1d1c0f` (`origin/staging`, 1 January 2027)
**Status**: Ready for implementation (Slices 1, 2 and 3a already shipped; 5 sequential remaining PR slices defined below)

---

## 1. Specification (What & Why)

### Problem Statement

On 30 December 2026, two batches of MCP mutations acknowledged as `stored` (4 updates + 1 note creation, and 20 of 22 character label updates) were absent from the active vault after a cloud load, re-pairing or foreground reopen. Root-cause work and three fixes (`#6752`, `#6754`, `#6764`) have already landed on `staging`, stopping silent deletion on ended connections, preventing false `saved` replies when disk writes fail, and saving unrelated waiting changes past blocked ones.

This mini-spec records **exactly what is already shipped** on `staging`, identifies **what gaps remain** across all eight `#6746` acceptance criteria and both issue comments, and slices the remaining work into small, independent PRs ready to implement against `staging`.

### Audit of Already Shipped Work vs Remaining Gaps on `staging` (`af1d1c0f`)

#### Already Shipped on `staging`

| PR / Commit                                                                                          | What landed (with exact `file:line` evidence)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **#6752** (`ae2c6d33`, merged 30 Dec 2026 21:32 UTC) — Slice 1: Hold instead of deleting             | - [`apps/web/src/lib/stores/chat-bridge-change-check.ts:10-43`](../../apps/web/src/lib/stores/chat-bridge-change-check.ts#L10-L43): `whyHeld()` returns `"other-vault"` on `vaultId` mismatch and `"ended"` on non-write scope, AI off, corrupt registry, or failed `verifyStoredChangeGrant()`; legacy pre-registry shares without `grantId` return `null`.<br>- [`apps/web/src/lib/stores/chat-bridge-changes.svelte.ts:479-511`](../../apps/web/src/lib/stores/chat-bridge-changes.svelte.ts#L479-L511): sets `problem: "ended" \| "other-vault"` instead of deleting (`image-transfer` requests are still dropped at lines `498-499`); `add()` (`351-374`) runs under Web Lock without storing a persistent approval flag; failure notices omit entry titles (`165-171`, `504-534`).<br>- `apps/web/src/lib/stores/chat-bridge-grants.svelte.ts`: preserves `canWrite` during legacy share migration (tested in `chat-bridge-grants.test.ts`).<br>- [`apps/web/src/lib/components/settings/ChatBridgeChanges.svelte:38-45,152-161,190-247`](../../apps/web/src/lib/components/settings/ChatBridgeChanges.svelte#L38-L45): shows held items with **Add to vault**, **Add all** (`ended.length > 1`), **Copy text**, **Discard**; labels GM-only lore (`26`, `123`); `"other-vault"` offers only **Copy text** and **Discard**.<br>- [`apps/web/src/lib/components/settings/ChatBridgeSettings.svelte:258-270`](../../apps/web/src/lib/components/settings/ChatBridgeSettings.svelte#L258-L270): keeps `<ChatBridgeChanges>` mounted when AI or the `chatBridge` flag is off (never for guests).<br>- [`apps/web/src/lib/content/help/connect-chatgpt.md:43`](../../apps/web/src/lib/content/help/connect-chatgpt.md#L43): documents waiting and held changes.<br>- [`apps/web/src/lib/stores/chat-bridge-durability.contract.test.ts:203-231,351-420`](../../apps/web/src/lib/stores/chat-bridge-durability.contract.test.ts#L203-L231): real `handleChatPush`, fake IndexedDB, grant store, `ChatBridgeChanges`, and writers covering 22-op batch, disconnect/re-pair, legacy grant migration, AI off, corrupt registry, expired/read-only grants, and other-vault isolation. |
| **#6754** (`f6683997`, merged 30 Dec 2026 21:59 UTC) — Slice 2: Honest `saved`                       | - [`apps/web/src/lib/stores/vault/entity-persistence.ts:329-338`](../../apps/web/src/lib/stores/vault/entity-persistence.ts#L329-L338): `confirmSaved(id, vaultId)` calls `persistImmediately([{ entity, options: { mustReachDisk: true } }], { vaultId })`; returns `false` if saving suspended, guest, entity absent, or disk write fails.<br>- Forwarded by [`entity-store.svelte.ts:297-299`](../../apps/web/src/lib/stores/vault/entity-store.svelte.ts#L297-L299) and [`vault.svelte.ts:340-342`](../../apps/web/src/lib/stores/vault.svelte.ts#L340-L342).<br>- [`apps/web/src/lib/stores/chat-bridge-write.ts:31-43,143,164-179,205-220,323-337`](../../apps/web/src/lib/stores/chat-bridge-write.ts#L31-L43) and `chat-bridge-create.ts`: confirm disk persistence before returning `"saved"` (else `"unknown"`), including the already-matches shortcut (`isOnDisk` / `doneOnDisk` at [`chat-bridge-changes.svelte.ts:558-563`](../../apps/web/src/lib/stores/chat-bridge-changes.svelte.ts#L558-L563)).<br>- Contract test at [`chat-bridge-durability.contract.test.ts:233-255`](../../apps/web/src/lib/stores/chat-bridge-durability.contract.test.ts#L233-L255).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **#6764** (`5b0ce3ca`, merged 30 Dec 2026 23:48 UTC) — Slice 3a: Reliable saving & `#6752` carryover | - [`packages/chat-bridge-engine/src/skipped-changes.ts:7-60`](../../packages/chat-bridge-engine/src/skipped-changes.ts#L7-L60): `touchedKeys()` and `SkippedChanges` keep dependent changes (same ID, renamed old/new title, link endpoints, parent/move `"moves"`) ordered while skipping unrelated entries.<br>- [`apps/web/src/lib/stores/chat-bridge-changes.svelte.ts:39-41,177-179,219-238,376-429,484-485,679-683`](../../apps/web/src/lib/stores/chat-bridge-changes.svelte.ts#L39-L41): retries after `RETRY_MS = 15_000` when another tab holds `LOCK` or items were skipped; `addWanted()` skips blocked entries via `SkippedChanges` and notifies once for skipped count (`393-394`); `settle()` caps pre-reply draining at `SETTLE_MS = 2_000` and is wired into `beforeReply` at [`chat-bridge.svelte.ts:765`](../../apps/web/src/lib/stores/chat-bridge.svelte.ts#L765).<br>- [`apps/web/src/lib/app/init/app-init.ts:79-109`](../../apps/web/src/lib/app/init/app-init.ts#L79-L109): starts `chatBridgeChanges` whenever `count > 0 \|\| hasShared`.<br>- [`apps/web/src/lib/components/settings/ChatBridgeChanges.svelte:47-52,173-178,194,224,238`](../../apps/web/src/lib/components/settings/ChatBridgeChanges.svelte#L47-L52): displays open-vault `waiting` count; disables **Add all** (`saving.size > 0`), action buttons, and **Discard** while `saving.has(change.requestId)`.<br>- [`apps/web/src/lib/service-worker/chat-answers.ts:431-488`](../../apps/web/src/lib/service-worker/chat-answers.ts#L431-L488): `addChange()` waits for IndexedDB transaction `await done` before returning `"added"`; DB failures return `"ended"`, which [`changes.ts:801`](../../packages/chat-bridge-engine/src/changes.ts#L801) turns into `null` (never `stored`).<br>- Contract tests at [`chat-bridge-durability.contract.test.ts:257-350,486-515`](../../apps/web/src/lib/stores/chat-bridge-durability.contract.test.ts#L257-L350).                                                                                                                                                                                                                         |
| **Related context (not `#6746` slices)**                                                             | - `#6811` (`879383b6` / `71c60b8d`): client capabilities (`pv`, `cv`, `caps`), stale-client arbitration, and safe structured error diagnostics in `packages/chat-bridge-engine/src/capabilities.ts` and `apps/workers/mcp-relay/client-meta.js`.<br>- `#6819` (`f084a6d7`): live background tabs allowed in `mcp-relay`.<br>- `#6801` (`9243c452` / `1ca47518`): `patch_entity_field` is strictly foreground-only (excluded from `WORKER_CAPABILITIES` at [`capabilities.ts:74-76`](../../packages/chat-bridge-engine/src/capabilities.ts#L74-L76) and placed in `FOREGROUND_WRITES` at [`relay-protocol.js:45-51`](../../apps/workers/mcp-relay/relay-protocol.js#L45-L51)), so it never enters the `StoredChange` queue.<br>- `#6825` (`04727c49`): decomposed `chat-bridge-vault-access.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

#### Acceptance Criteria & Carryover Matrix (Remaining Work)

| `#6746` Requirement / Comment                                                                                                                  | Status on `staging`       | Exact gap & evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Planned PR                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 1. `stored` is durable, recoverable and bound to the right vault identity; else explicit failure/unknown                                       | **Mostly shipped**        | `addChange` waits for IDB commit; `confirmSaved` guards `saved`; `whyHeld` binds to `vaultId`. **Gap**: unscoped (`contractVersion !== 2`) `stored()` replies omit `vaultId` ([`changes.ts:607-619,831-834,901`](../../packages/chat-bridge-engine/src/changes.ts#L607-L619)), while `MULTI_VAULT_ENABLED = "false"` in [`wrangler.toml:29,92`](../../apps/workers/mcp-relay/wrangler.toml#L29).                                                                                                                                                                                                                                                                                                                                                     | PR E (relay/contract)                       |
| 2. Pending writes survive reload/reconnect/background, or surface as recoverable conflicts; never silently disappear or apply to another vault | **Mostly shipped**        | Held changes survive disconnect/re-pair/expiry/AI off/other vault. **Gap**: orphaned `chat-bridge-changes:<vaultId>` rows remain after vault deletion ([`chat-bridge-background.ts:251-297`](../../apps/web/src/lib/services/chat-bridge-background.ts#L251-L297) never deletes them, and [`chat-bridge.svelte.ts:1335`](../../apps/web/src/lib/stores/chat-bridge.svelte.ts#L1335) only watches `VAULT_DELETED` when `listen()` ran).                                                                                                                                                                                                                                                                                                               | PR C                                        |
| 3. Cloud load & vault switch detect pending operations and offer safe reconcile/defer/export options                                           | **Not shipped**           | No gate in [`CloudBackupSettings.svelte:248-288`](../../apps/web/src/lib/components/settings/CloudBackupSettings.svelte#L248-L288) (restore), [`CloudBackupAttach.svelte:28-63`](../../apps/web/src/lib/components/settings/CloudBackupAttach.svelte#L28-L63) (attach), [`CloudBackupRestorePointsSettings.svelte:84-105`](../../apps/web/src/lib/components/settings/CloudBackupRestorePointsSettings.svelte#L84-L105) (rollback), or [`VaultSwitcherModal.svelte:128-139,154-176`](../../apps/web/src/lib/components/vaults/VaultSwitcherModal.svelte#L128-L139) (switch/delete). No settle-before-pull in [`cloud-backup-pulls.ts:262-286`](../../apps/web/src/lib/stores/cloud-backup-pulls.ts#L262-L286). No local **Save a copy** file export. | PR C + PR D                                 |
| 4. Status (`pending`/`applied`/`conflicted`/`failed`) by `requestId`; clear local-vs-cloud distinction; pending count & recovery UI            | **Partial**               | Open-vault `waiting` count and recovery actions shipped. **Gaps**: (a) no durable `chat-bridge-receipts:<vaultId>` record (only 32 in-memory entries in [`edits.ts:380-411`](../../packages/chat-bridge-engine/src/edits.ts#L380-L411)); (b) no cross-vault pending count or recent outcomes UI; (c) no side-by-side **Saved on this device** vs **Cloud backup** status; (d) no MCP-facing `get_change_status` tool ([`relay-protocol.js:32-42`](../../apps/workers/mcp-relay/relay-protocol.js#L32-L42)).                                                                                                                                                                                                                                          | PR A (receipts), PR B (UI), PR E (MCP tool) |
| 5. Consistent get/search/UI semantics; pending overlays explicitly identified                                                                  | **Partial**               | `settle()` drains queue (up to 2 s) before foreground replies. **Gaps**: (a) background `withChanges()` ([`changes.ts:250-263`](../../packages/chat-bridge-engine/src/changes.ts#L250-L263), [`background.ts:381`](../../packages/chat-bridge-engine/src/background.ts#L381)) presents queued edits transparently with no `pendingOverlay` flag; (b) `STORED` copy ([`changes.ts:142-143`](../../packages/chat-bridge-engine/src/changes.ts#L142-L143)) does not state that read-back is a pending overlay.                                                                                                                                                                                                                                          | PR E                                        |
| 6. Idempotent replay & revision checks; preserve unrelated labels & GM-only visibility; safe late replay of 20 original `stored` ops           | **Partial**               | Revision checks and single-item hand-repair/conflict tests exist ([`chat-bridge-durability.contract.test.ts:428-454`](../../apps/web/src/lib/stores/chat-bridge-durability.contract.test.ts#L428-L454)). **Gaps**: (a) [`findKnownChange`](../../packages/chat-bridge-engine/src/changes.ts#L719-L735) only scans the live queue, so after save+removal a repeated `requestId` is evaluated as new; (b) [`repeat()`](../../packages/chat-bridge-engine/src/changes.ts#L978) returns `conflict` for held (`problem`) items even with matching payload; (c) no regression test for the full 20-op late replay after manual recovery with fresh revisions.                                                                                              | PR A                                        |
| 7. Connection diagnostics (active vault identity, environment, session status, no secrets); investigate staging URL in prod UI                 | **Not shipped**           | **Investigation complete** (see below). No UI panel shows active vault ID, environment (`production` vs `staging`), relay origin, or session status.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | PR B                                        |
| 8. Regression tests (22-op batch, cloud reload, vault switch, reconnect, late replay, real-client e2e)                                         | **Partial**               | 22-op batch, disconnect/re-pair, and single-entry conflict/hand-repair are covered. **Gaps**: 20-op late replay after manual recovery, same-entry ordering `[A1, A2]` in `Add all`, deferred `updateEntity` + `discard()` race, cloud pull/merge contract, vault switch/restore/attach/rollback/delete UI tests, diagnostics redaction test, and manual staging real-client e2e run.                                                                                                                                                                                                                                                                                                                                                                 | PR A–E + staging walkthrough                |
| **#6752 carryover 1**: **Add all** skips entry being edited, continues with unrelated changes, keeps order for same entry                      | **Shipped (test gap)**    | [`addWanted()`](../../apps/web/src/lib/stores/chat-bridge-changes.svelte.ts#L376-L395) + [`process()`](../../apps/web/src/lib/stores/chat-bridge-changes.svelte.ts#L405-L413) + [`SkippedChanges`](../../packages/chat-bridge-engine/src/skipped-changes.ts#L7-L60) already implement this. **Minor test gap**: [`chat-bridge-durability.contract.test.ts:486-501`](../../apps/web/src/lib/stores/chat-bridge-durability.contract.test.ts#L486-L501) tests `[A, B, C]` (one edit per entry) rather than `[A1, B, A2]` (verifying `A2` stays held behind editing `A1` while `B` saves).                                                                                                                                                               | PR A (test)                                 |
| **#6752 carryover 2**: **Discard** disabled for a change whose write has already begun                                                         | **UI shipped; store gap** | [`ChatBridgeChanges.svelte:238`](../../apps/web/src/lib/components/settings/ChatBridgeChanges.svelte#L238) disables **Discard** while `changes.saving.has(change.requestId)`. **Store-level gap**: [`discard()`](../../apps/web/src/lib/stores/chat-bridge-changes.svelte.ts#L436-L442) does not reject calls once `updateEntity`/`createEntity` starts (unlike pre-mutation `loadEntityContent`, which tests at lines [`548-578`](../../apps/web/src/lib/stores/chat-bridge-durability.contract.test.ts#L548-L578) rely on!). `saving` currently spans both `loadEntityContent` and the mutating write, conflating cancellable loading with non-cancellable committing.                                                                             | PR A (lifecycle) + PR B (copy)              |

#### Investigation: Production UI Advertising Staging Relay Endpoint

- `.github/workflows/deploy.yml:421-430` sets `VITE_PUBLIC_APP_URL="https://codexcryptica.com"` and does **not** set `VITE_CHAT_BRIDGE_URL`, `VITE_APP_ENV`, or `MODE=staging`.
- [`apps/web/src/lib/config/chat-bridge.ts:13-15`](../../apps/web/src/lib/config/chat-bridge.ts#L13-L15) selects `STAGING_RELAY_URL` (`https://cc-mcp-staging.espen-erlandsen.workers.dev`) only when `VITE_CHAT_BRIDGE_URL` is set, `import.meta.env.DEV` is true, or `IS_STAGING` is true.
- [`apps/web/src/lib/config/index.ts:38-52`](../../apps/web/src/lib/config/index.ts#L38-L52) computes `isStagingLocation()` using `location.hostname.includes("staging") || location.pathname.includes("/staging")`.
- **Finding**: No build or config path forces the staging relay on `https://codexcryptica.com` with an ordinary app path. However, `pathname.includes("/staging")` is over-broad (any route or slug containing `/staging` on production flips `IS_STAGING` to `true`, which also flips `CHAT_BRIDGE_RELAY_URL` and `CLAUDE_CAN_CONNECT`!). The observed incident was most likely an open staging tab/PWA, or a URL matching that substring. PR B tightens `isStagingLocation()` to match only a leading `/staging` path segment (or explicit host/env) and exposes environment + relay origin + active vault ID in Settings so any future mismatch is immediately visible and testable.

### Scope & Boundaries

- **In Scope**:
  - Durable per-vault outcome receipts (`chat-bridge-receipts:<vaultId>`) with bounded retention and zero vault text/secrets.
  - Explicit `pending` / `committing` / `finished` lifecycle inside `ChatBridgeChanges` so programmatic `discard()` cannot drop an in-flight mutating write while pre-mutation `loadEntityContent` cancellation keeps working.
  - Cross-vault pending count, recent outcomes, local-vs-cloud persistence distinction, and safe non-secret connection/environment diagnostics UI (`ChatBridgePending.svelte`).
  - Tightening `isStagingLocation()` and adding a relay/environment mismatch alert.
  - Pending-changes gate (`pending-changes-gate.ts`) for cloud restore, attach, rollback, vault switch, and vault deletion; settle-before-pull hook in `CloudBackupPulls`; unconditional `VAULT_DELETED` cleanup of `chat-bridge-changes:<vaultId>` and `chat-bridge-receipts:<vaultId>`.
  - Local **Save a copy** export of waiting/held changes with GM-only warning.
  - Full regression test coverage including 20-op late replay after manual recovery, `[A1, B, A2]` ordering, deferred `updateEntity` + `discard()`, cloud merge contract, and diagnostics redaction.
  - Gated PR E specification for MCP-facing `get_change_status` and explicit `pendingOverlay` reply metadata (held until maintainer confirms plugin-review window).
- **Out of Scope**:
  - Migrating queued changes across vaults (including into a restored copy of the same backup).
  - Syncing `chat-bridge-changes:*` or `chat-bridge-receipts:*` to the cloud or between devices.
  - Recovering changes already deleted before `#6752`.
  - Enabling multi-vault access (`MULTI_VAULT_ENABLED` remains `"false"` in `wrangler.toml`).
  - Refactoring unrelated god-files beyond minimal, surgical wiring.
  - Changing `patch_entity_field` to be background-queued.

### Acceptance Criteria

- [ ] A completed, discarded, conflicted or failed queued write leaves a durable receipt in `chat-bridge-receipts:<vaultId>` (max 200 records, 30-day TTL, SHA-256 `payloadHash`, zero titles/content/lore/keys/connection IDs) written in the same IndexedDB transaction that updates or removes the queue row.
- [ ] Replaying a `requestId` after save and page reload returns the recorded outcome (`saved` for `applied` with matching hash; `conflict` on hash mismatch; explicit status for `conflicted`/`failed`/`discarded`) without re-applying the write.
- [ ] Replaying the original 20 `stored` label operations after manual recovery with fresh revisions ticks off already-present labels and marks further-edited entries as conflicts, never overwriting newer labels, descriptions, images, or GM-only visibility.
- [ ] During **Add all**, when entry `A` is being edited and holds `[A1, A2]` with unrelated idle entry `B` in between (`[A1, B, A2]`), `B` is saved while both `A1` and `A2` remain held in their original order.
- [ ] Once `updateEntity` or `createEntity` begins (`phase === "committing"`), both UI **Discard** and direct `discard()` calls refuse to drop the queue row; aborting during pre-mutation `loadEntityContent` (`phase === "loading"`) continues to cancel safely.
- [ ] **Settings → AI** shows (for non-guests, including when AI is off): open-vault waiting/held counts, total waiting across _other_ vaults (counts only, zero closed-vault titles), recent `requestId` outcomes, **Saved on this device** separately from **Cloud backup** status, and non-secret diagnostics (active vault ID, vault name, environment, relay origin, session status).
- [ ] `isStagingLocation()` does not treat an arbitrary `/staging` substring inside a production path as staging, and Diagnostics displays a `role="alert"` warning if `VITE_CHAT_BRIDGE_URL` overrides the current site's expected environment.
- [ ] Cloud pull invokes `beforePull` to drain waiting changes before 3-way merge; concurrent remote edits produce merge conflicts rather than silently overwriting newer edits.
- [ ] Restore, attach and rollback warn when waiting/held changes exist (offering **Continue and leave them waiting** / **Cancel**); vault switch informs the user that waiting changes stay with the original vault; vault delete shows the waiting count and unconditionally deletes only the deleted vault's `chat-bridge-changes:<vaultId>` and `chat-bridge-receipts:<vaultId>` rows (even when no share was active).
- [ ] **Save a copy** downloads waiting/held changes locally as JSON or plain text and warns visibly beforehand if any item contains GM-only lore or hidden status.
- [ ] (Gated PR E) `get_change_status` returns `pending`/`applied`/`conflicted`/`failed`/`discarded`/`not_found` with `persistence: "local_device"` scoped to `(vaultId, grantId)`; `get_entity`/`search_entities` flag pending overlays explicitly; `stored` replies include `vaultId` when scoped and clarify that background read-back is a pending overlay.
- [ ] No logs, notices, receipts, diagnostics, or tests leak vault contents, keys, pairing tokens, or credentials.

---

## 2. Technical Plan (How & Where)

### Constitution XIV — Current Line-Count Audit of Files in Scope

Production files already at or above the 500-line review trigger MUST NOT be expanded with inline business logic. New logic goes into dedicated `< 250`-line modules; existing oversized files receive only minimal call-site wiring (target `<= 25` net added lines per edit).

| File                                                                           | Current lines | Constitution XIV status & handling                                                                                                                                            |
| ------------------------------------------------------------------------------ | ------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/chat-bridge-engine/src/skipped-changes.ts`                           |            60 | Healthy — no change needed                                                                                                                                                    |
| `apps/web/src/lib/stores/chat-bridge-change-check.ts`                          |            43 | Healthy — reuse                                                                                                                                                               |
| `apps/web/src/lib/config/chat-bridge.ts`                                       |            71 | Healthy — add `CHAT_BRIDGE_RECEIPTS_PREFIX` constant only                                                                                                                     |
| `apps/web/src/lib/config/index.ts`                                             |           125 | Healthy — tighten `isStagingLocation()`                                                                                                                                       |
| `apps/web/src/lib/app/init/app-init.ts`                                        |           133 | Healthy — wire unconditional `VAULT_DELETED` cleanup                                                                                                                          |
| `apps/web/src/lib/components/settings/CloudBackupAttach.svelte`                |            99 | Healthy — wire gate + fix `disabled:opacity-50`                                                                                                                               |
| `apps/web/src/lib/components/settings/CloudBackupRestorePointsSettings.svelte` |           182 | Healthy — wire gate + fix `disabled:opacity-50`                                                                                                                               |
| `apps/web/src/lib/components/settings/ChatBridgeChanges.svelte`                |           247 | Healthy — add `role="alert"`, committing helper text, **Save a copy**                                                                                                         |
| `apps/web/src/lib/components/settings/ChatBridgeSettings.svelte`               |           270 | Healthy — mount `<ChatBridgePending />`                                                                                                                                       |
| `apps/web/src/lib/stores/cloud-backup-types.ts`                                |           351 | Healthy — add optional `beforePull` hook on `CloudBackupDeps`                                                                                                                 |
| `apps/web/src/lib/stores/cloud-backup.svelte.ts`                               |           386 | Healthy — pass `beforePull` into `CloudBackupPulls`                                                                                                                           |
| `apps/web/src/lib/services/chat-bridge-background.ts`                          |           470 | Near 500 — keep change to a 1-line call to `clearVaultChatState()`                                                                                                            |
| `apps/web/src/lib/components/vaults/VaultSwitcherModal.svelte`                 |           624 | **>500 (existing)** — surgical ~12-line wiring to `pendingChangesGate` only                                                                                                   |
| `apps/web/src/lib/components/settings/CloudBackupSettings.svelte`              |           645 | **>500 (existing)** — surgical ~15-line wiring to `pendingChangesGate` + touched button class                                                                                 |
| `apps/web/src/lib/stores/cloud-backup-pulls.ts`                                |           680 | **>500 (existing)** — surgical ~5-line `await this.deps?.beforePull?.(vaultId)` before `merge()`                                                                              |
| `apps/web/src/lib/service-worker/chat-answers.ts`                              |           702 | **>500 (existing)** — surgical ~12-line receipt read inside existing IDB transaction                                                                                          |
| `apps/web/src/lib/stores/chat-bridge-changes.svelte.ts`                        |           730 | **>500 (existing)** — extract lifecycle & receipt logic into new modules (`chat-bridge-receipts.ts`, `chat-bridge-change-lifecycle.ts`); net delta negative or `<= +20` lines |
| `packages/chat-bridge-engine/src/changes.ts`                                   |           985 | **>800 (existing)** — minimal ~20-line call-out to new `change-receipts.ts`; zero inline retention/hashing logic                                                              |
| `apps/web/src/lib/stores/chat-bridge.svelte.ts`                                |         1,455 | **>800 (existing)** — **do not modify** in PRs A–D (already wires `settle()` at line `765`)                                                                                   |
| `apps/workers/mcp-relay/mcp.js`                                                |         1,368 | **>800 (existing)** — untouched in PRs A–D; minimal tool registration in gated PR E only                                                                                      |

### New Modules (all strictly `< 250` lines)

| New module                                                      | Layer              | Responsibility                                                                                                                                                                                                   |
| --------------------------------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/chat-bridge-engine/src/change-receipts.ts`            | Engine             | Pure receipt schema, `MAX_CHANGE_RECEIPTS = 200`, `CHANGE_RECEIPT_TTL_MS = 30 * 86_400_000`, async SHA-256 `hashChangePayload()`, `pruneReceipts()`, `upsertReceipt()`, `classifyRequestReplay()`                |
| `apps/web/src/lib/stores/chat-bridge-receipts.ts`               | Persistence helper | Atomic Dexie transaction helper for `chat-bridge-changes:<vaultId>` + `chat-bridge-receipts:<vaultId>`, `listPendingSummary()` (cross-vault counts only), `listRecentReceipts()`, `clearVaultChatState(vaultId)` |
| `apps/web/src/lib/stores/chat-bridge-change-lifecycle.ts`       | Store helper       | Explicit `RequestLifecycle` tracker (`loading` → `committing` → `finished`) shared by `addWanted`, `applyLoaded`, `process` and `discard`                                                                        |
| `apps/web/src/lib/config/chat-bridge-diagnostics.ts`            | Config helper      | Pure `buildChatBridgeDiagnostics()` snapshot (active vault ID/name, environment, relay origin, session status, endpoint-mismatch warning; zero secrets)                                                          |
| `apps/web/src/lib/components/settings/ChatBridgePending.svelte` | UI                 | Open-vault & other-vaults pending counts, recent outcomes, local-vs-cloud backup summary, safe diagnostics disclosure                                                                                            |
| `apps/web/src/lib/services/pending-changes-gate.ts`             | Service            | DI `PendingChangesGate` (`settleThenCheck`, `confirmForAction`, `describeSwitchNotice`, `describeDeleteWarning`, `exportPendingChanges`)                                                                         |

### Data Contracts & State Flow

- **Existing queue row**: `appSettings` key `chat-bridge-changes:<vaultId>` storing `StoredChange[]` (unchanged shape; `problem?: "ended" | "other-vault" | "conflict" | "missing" | "cycle" | "subdirectory" | "invalid"`).
- **New receipts row (PR A)**: `appSettings` key `chat-bridge-receipts:<vaultId>` storing `ChangeReceipt[]` (max 200 records, 30-day TTL):
  ```ts
  export type ChangeReceiptOutcome =
    | "applied"
    | "discarded"
    | "failed"
    | "conflicted";

  export interface ChangeReceipt {
    requestId: string;
    payloadHash: string; // lowercase hex SHA-256 of canonical payload
    kind: StoredChange["kind"];
    outcome: ChangeReceiptOutcome;
    at: number; // Unix epoch ms
    grantId?: string; // omitted if unscoped; never sessionKey or clientId secrets
  }
  ```
  - **No IndexedDB/Dexie schema migration**: reuses the existing `appSettings` object store (`apps/web/src/lib/utils/entity-db.ts:91-98`). Older tabs ignore the new key. Local-only (excluded from cloud backups and vault exports).
  - **Atomic commit**: updating/removing a change in `chat-bridge-changes:<vaultId>` and upserting its receipt in `chat-bridge-receipts:<vaultId>` execute in the **same** Dexie `rw` transaction.
  - **Pending / conflicted status derivation**: live queue rows supply `pending` (no `problem`) and `conflicted`/`held` (with `problem`), merged with persisted receipts (`applied`/`discarded`/`failed`/`conflicted`) so there is one consistent status lookup by `requestId`.
  - **Privacy invariant (Constitution V)**: receipts store **no** titles, entry text, GM-only lore, pairing codes, session keys, or credentials. `listPendingSummary()` returns only `{ vaultId, waiting, held }` counts for non-active vaults.
- **Lifecycle state machine (PR A)**:
  - `loading`: entered before `notes.loadEntityContent(id)`. `discard()` succeeds: marks cancelled, removes queue row, writes `discarded` receipt, stops before mutation.
  - `committing`: entered synchronously immediately before `notes.updateEntity(...)` / `vault.createEntity(...)`. `discard()` returns `false` (no-op; does **not** remove row or mark discarded). `addWanted` / `applyLoaded` complete the write, remove the row on `saved`/`done`, and record `applied` (or retain row + record `failed` on disk failure).
  - `finished`: cleared in `finally`.
- **Svelte 5 state**: `ChatBridgePending.svelte` uses `$state.raw`, `$derived`, and `$effect` with cancellation flags (never initialising `$state` from props).
- **DI**: `PendingChangesGate`, `ChatBridgeChanges`, and `CloudBackupDeps.beforePull` all use constructor/object dependency injection with sensible defaults and export class + singleton where appropriate (Constitution VIII).

### UI Conventions & Accessibility

- Svelte 5 Runes only (`$state`, `$derived`, `$effect`).
- Tailwind 4 semantic tokens (`bg-chrome-surface`, `text-chrome-text`, `border-chrome-border`, `bg-theme-surface`, `text-theme-text`, `border-theme-border`, `text-theme-danger`).
- **No `disabled:opacity-*` on touched or new controls**: use crisp high-contrast semantic disabled styling (`disabled:cursor-not-allowed disabled:border-chrome-border disabled:bg-chrome-bg disabled:text-chrome-muted` or theme equivalent verified `>= 4.5:1`). Specifically clean up `disabled:opacity-50` in `CloudBackupAttach.svelte:94`, `CloudBackupRestorePointsSettings.svelte:108`, and `CloudBackupSettings.svelte:339` when those buttons are modified (leaving untouched lines alone).
- Minimum font size `>= 12px` (`text-xs` floor; no `text-micro` or sub-12px copy).
- Touch targets `>= 44px` (`min-h-11`).
- Icons strictly via Iconify utility classes (`class="icon-[lucide--shield-alert] h-4 w-4"`), never `lucide-svelte`.
- Live regions: `role="alert"` on actionable errors, held-change failures, corrupt registry warnings, and staging/endpoint mismatch warnings; `role="status"` on non-error confirmations and summary counts.
- User documentation updated in `apps/web/src/lib/content/help/connect-chatgpt.md` (Constitution VII).

### Key Technical Decisions & Tradeoffs

1. **SHA-256 `payloadHash` over raw canonical payload**: storing raw payloads in receipts would retain private vault text and GM-only lore after a change is applied or discarded. Hashing via Web Crypto `crypto.subtle.digest("SHA-256", ...)` preserves exact duplicate-vs-reused-ID detection with zero text retention.
2. **Pre-mutation `loading` vs non-cancellable `committing`**: existing tests ([`chat-bridge-durability.contract.test.ts:548-578`](../../apps/web/src/lib/stores/chat-bridge-durability.contract.test.ts#L548-L578)) verify that discarding during `loadEntityContent` cancels cleanly. Splitting `loading` from `committing` preserves that cancellation window while closing the `#6752` review finding where `discard()` could drop a queue row mid-`updateEntity`.
3. **Unconditional `VAULT_DELETED` cleanup in `app-init.ts`**: `chat-bridge.svelte.ts:1335` only subscribes when a share existed in the current tab. Subscribing via `vaultEventBus` (or a small dynamic import in `app-init.ts`) guarantees orphaned queues containing GM-only lore are deleted even when no share was active.
4. **Inform on vault switch, confirm on restore/attach/rollback/delete**: preserves Decision 5 from the prior spec — switching never deletes or mutates a vault's queue, so a non-blocking notice with the waiting count avoids friction; destructive or cloud-linking flows (restore, attach, rollback, delete) confirm explicitly.
5. **Hold PR E (relay + new tool) behind maintainer approval**: PRs A–D require **zero** changes to `apps/workers/mcp-relay` or tool schemas in `packages/schema`, so they can ship safely to production immediately without triggering plugin re-review or relay deployment.

### Failure, Edge & Cancellation Paths

- **Expected path**: queued changes save in order, receipts record `applied`, cross-vault pending counts drop to zero, cloud backup status remains independent until synced.
- **Negative / error paths**:
  - Disk write failure in `confirmSaved` leaves queue row intact, writes no `applied` receipt (records `failed` only after user discard or terminal refusal, or keeps row retryable with latest attempt timestamp).
  - Replayed `requestId` with mismatched `payloadHash` returns `conflict` and leaves the existing receipt intact.
  - Cross-vault / cross-grant receipt lookup (PR E) returns `scope_mismatch` / `not_found`, never exposing another vault's status.
  - Corrupt `chat-bridge-receipts:<vaultId>` row degrades safely to `[]` without crashing `save()` or deleting `chat-bridge-changes:<vaultId>`.
  - `beforePull` timeout/error logs a non-sensitive warning and lets pull proceed with normal 3-way merge conflict protection (never swallowing newer local edits).
- **Cancellation / edge cases**:
  - Vault switches mid-`Add all`: stops immediately, leaves remaining held items untouched under original vault.
  - Programmatic `discard()` while `phase === "committing"`: returns `false`, preserves row until write resolves, avoids silent desync.
  - Pre-mutation `discard()` while `phase === "loading"`: aborts before `updateEntity`, removes row, writes `discarded` receipt.
  - **Save a copy** with `gmOnlyLore` or hidden entries: displays warning dialog/inline notice before generating download; download never fires automatically.
  - Deleting vault A when vault B also has pending changes: only vault A's queue and receipts are deleted.

### Blast-Radius Caller Check (Outside Edited Package)

Because `packages/chat-bridge-engine` exports `StoredVault`, `storeChange`, and new receipt helpers, the following consumers and test suites must be checked/run in addition to `bun run test:changed`:

- `apps/web/src/lib/service-worker/chat-answers.contract.test.ts` (consumer of `StoredVault` and `storeChange`)
- `apps/web/src/lib/stores/chat-bridge-changes.contract.test.ts`
- `apps/web/src/lib/stores/chat-bridge-alias-continuity.contract.test.ts`
- `apps/web/src/lib/stores/chat-bridge-move.contract.test.ts`
- `apps/web/src/lib/stores/chat-bridge-publishing-labels.contract.test.ts`
- `apps/web/src/lib/stores/chat-bridge-durability.contract.test.ts`
- `apps/web/src/lib/stores/chat-bridge.test.ts`
- `apps/web/src/lib/stores/cloud-backup-pull.test.ts` and `apps/web/src/lib/stores/cloud-backup.svelte.test.ts`
- `apps/web/src/lib/stores/vault/entity-persistence.test.ts` (if `confirmSaved` callers change; untouched here)
- `packages/chat-bridge-engine/tests/background.test.ts` and `packages/chat-bridge-engine/tests/edits.test.ts`
- (PR E only) `apps/workers/mcp-relay/worker.test.js`, `publishing-vault.acceptance.test.js`, `alias-continuity.acceptance.test.js`, `graph-audit.acceptance.test.js`

---

## 3. Tasks & Execution Sequence (When)

Each PR slice targets `staging`, is independently mergeable and coherent, keeps non-mechanical changes `<= 12–15` files and 1 architectural layer, and leaves `staging` green between slices.

### PR A (Slice 3b-1): Durable receipts & store-level commit lifecycle guard

_(~10 files, ~550 lines; layer: pure engine + changes store persistence; **0** relay/schema changes)_

- [ ] **Task A1 (Tests first)**: Create `packages/chat-bridge-engine/tests/change-receipts.test.ts` covering 200-record cap, 30-day TTL pruning, SHA-256 hash match vs mismatch, held/failed replay classification, corrupt input fallback, and zero titles/text/keys in stored receipts.
- [ ] **Task A2 (Engine)**: Add `packages/chat-bridge-engine/src/change-receipts.ts` (`< 200` lines), wire optional `receipts?: ChangeReceipt[]` into `StoredVault` / `attemptStoreOnce` in `packages/chat-bridge-engine/src/changes.ts` (~20 lines), and export from `packages/chat-bridge-engine/src/index.ts`.
- [ ] **Task A3 (Persistence & lifecycle helpers)**: Add `apps/web/src/lib/stores/chat-bridge-receipts.ts` (`< 150` lines, atomic Dexie transaction helper + `listPendingSummary()` + `clearVaultChatState()`), `apps/web/src/lib/stores/chat-bridge-change-lifecycle.ts` (`< 120` lines, `loading` → `committing` → `finished`), and `CHAT_BRIDGE_RECEIPTS_PREFIX` in `apps/web/src/lib/config/chat-bridge.ts`.
- [ ] **Task A4 (Store & SW wiring)**: Wire receipts and `RequestLifecycle` into `apps/web/src/lib/stores/chat-bridge-changes.svelte.ts` (keep net delta minimal; extract helper if needed), and read `chat-bridge-receipts:<targetVaultId>` in the same transaction in `apps/web/src/lib/service-worker/chat-answers.ts` (~12 lines).
- [ ] **Task A5 (Cross-layer & regression tests)**: Extend `apps/web/src/lib/stores/chat-bridge-durability.contract.test.ts` and `apps/web/src/lib/service-worker/chat-answers.contract.test.ts` with:
  - Full **20-op late replay after manual recovery with fresh revisions** (matching labels ticked off, further-edited entries conflicted, zero overwrites of newer labels/descriptions/images/GM-only visibility).
  - **Same-entry ordering inside `Add all`**: `[A1, B, A2]` with `A` editing and `B` idle → `B` saved, both `A1` and `A2` stay held in order.
  - **Deferred `updateEntity` + programmatic `discard()`**: rejected once `committing`; pre-mutation `loadEntityContent` abort still succeeds.
  - Cross-reload receipt idempotency (`handleChatPush` → `ChatBridgeChanges` → reload → replay returns `saved`/`conflict`).
- [ ] **Task A6 (Review & Gate)**: Run `codex-review` on `git diff origin/staging...HEAD`, stamp, and run Section 4 gate (+ engine `tsc` and blast-radius tests).

### PR B (Slice 3b-2): Cross-vault pending count, outcomes, local-vs-cloud status & diagnostics UI

_(~9 files, ~480 lines; layer: web UI + config diagnostics; **0** relay/schema/engine changes)_

- [ ] **Task B1 (Tests first)**: Add `apps/web/src/lib/config/chat-bridge-diagnostics.test.ts` (prod vs staging vs dev, `/staging` substring regression, `VITE_CHAT_BRIDGE_URL` mismatch warning, zero secrets/keys) and `apps/web/src/lib/components/settings/ChatBridgePending.test.ts` (open vault + other vault counts with no closed-vault titles, recent outcomes, local-vs-cloud separation, redaction check, AI-off visibility, guest hidden).
- [ ] **Task B2 (Config fix & helper)**: Tighten `isStagingLocation()` in `apps/web/src/lib/config/index.ts` (match leading `/staging` segment or host/env, not arbitrary `/staging` substrings) and add `apps/web/src/lib/config/chat-bridge-diagnostics.ts` (`< 100` lines).
- [ ] **Task B3 (UI)**: Add `apps/web/src/lib/components/settings/ChatBridgePending.svelte` (`< 220` lines; Svelte 5 Runes, Tailwind 4 semantic tokens, Iconify `icon-[lucide--*]`, `>= 12px` text, `min-h-11`, no `disabled:opacity-*`, `role="alert"` on mismatch/errors, `role="status"` on summary) showing: open-vault and other-vault waiting/held counts, recent `requestId` outcomes, **Saved on this device** vs `cloudBackupStore` status (`status`, `autoState`, `lastPushedAt`), and safe diagnostics disclosure (active vault ID/name, environment, relay origin, session status).
- [ ] **Task B4 (Wiring & polish)**: Mount `<ChatBridgePending />` in `apps/web/src/lib/components/settings/ChatBridgeSettings.svelte` (including AI-off branch for non-guests); update `ChatBridgeChanges.svelte` to expose `role="alert"` for error states and `"Write in progress — cannot cancel"` helper text when `committing`; update `apps/web/src/lib/content/help/connect-chatgpt.md` (Constitution VII). Update `ChatBridgeChanges.test.ts` and `ChatBridgeSettings.test.ts`.
- [ ] **Task B5 (Review & Gate)**: Run `codex-review`, stamp, and run Section 4 gate.

### PR C (Slice 4a): Vault deletion cleanup, settle-before-pull, `pendingChangesGate` & local export

_(~10 files, ~500 lines; layer: services/persistence + cloud pull hook + export; **0** relay/schema changes)_

- [ ] **Task C1 (Tests first)**: Add `apps/web/src/lib/services/pending-changes-gate.test.ts` (0 waiting, 3 waiting, settle drains all, settle leaves held, cancel leaves state untouched, GM-only export warning) and `apps/web/src/lib/stores/chat-bridge-cloud-merge.contract.test.ts` (cross-layer: worker `handleChatPush` queue → `CloudBackupPulls` + real merge planner → `ChatBridgeChanges` save; asserts concurrent remote edit conflicts rather than overwriting).
- [ ] **Task C2 (Gate helper)**: Add `apps/web/src/lib/services/pending-changes-gate.ts` (`< 160` lines) with constructor-injected DI (`settleThenCheck`, `confirmForAction`, `describeSwitchNotice`, `describeDeleteWarning`, `exportPendingChanges`).
- [ ] **Task C3 (Deletion cleanup)**: Call `clearVaultChatState(vaultId)` inside `apps/web/src/lib/services/chat-bridge-background.ts:251` (1-line addition) **and** register an unconditional `VAULT_DELETED` listener in `apps/web/src/lib/app/init/app-init.ts` so vaults deleted without an active share still purge both `chat-bridge-changes:<vaultId>` and `chat-bridge-receipts:<vaultId>` (leaving other vaults untouched). Test in `chat-answers.contract.test.ts` and `app-init.test.ts`.
- [ ] **Task C4 (Settle-before-pull)**: Add optional `beforePull?: (vaultId: string) => Promise<void>` on `CloudBackupDeps` (`apps/web/src/lib/stores/cloud-backup-types.ts`), pass through `cloud-backup.svelte.ts`, invoke before `merge()` in `apps/web/src/lib/stores/cloud-backup-pulls.ts:262-286` (~5 lines, warning-only on error), and wire in `apps/web/src/lib/app/init/cloud-backup-config.ts`. Extend `cloud-backup-pull.test.ts`.
- [ ] **Task C5 (Local export)**: Add **Save a copy** control in `apps/web/src/lib/components/settings/ChatBridgeChanges.svelte` using `exportPendingChanges()`, showing an explicit warning when any item contains `gmOnlyLore` or hidden status (never auto-downloading). Extend `ChatBridgeChanges.test.ts`.
- [ ] **Task C6 (Review & Gate)**: Run `codex-review`, stamp, and run Section 4 gate.

### PR D (Slice 4b): Wire `pendingChangesGate` into Cloud Backup & Vault Switcher confirmations

_(~9 files, ~300 lines; layer: UI confirmations only; **0** relay/schema/engine changes)_

- [ ] **Task D1 (Tests first)**: Add `apps/web/src/lib/components/settings/CloudBackupAttach.test.ts` (new) and extend `CloudBackupSettings.editor.test.ts`, `CloudBackupRestorePointsSettings.test.ts`, and `VaultSwitcherModal.test.ts` covering 0 waiting, 3 waiting, Continue, and Cancel leaving state unchanged.
- [ ] **Task D2 (UI wiring)**: Wire `pendingChangesGate` into:
  - `apps/web/src/lib/components/settings/CloudBackupSettings.svelte` (`runRestore()`, lines `248-288`; replace `disabled:opacity-50` on touched button at `339`).
  - `apps/web/src/lib/components/settings/CloudBackupAttach.svelte` (`runAttach()`, lines `28-63`; replace `disabled:opacity-50` at `94`).
  - `apps/web/src/lib/components/settings/CloudBackupRestorePointsSettings.svelte` (`start()`, lines `84-105`; replace `disabled:opacity-50` at `108`).
  - `apps/web/src/lib/components/vaults/VaultSwitcherModal.svelte` (`handleSwitch()` lines `128-139` — inform with non-blocking notice stating queue stays with original vault; `handleDelete()` lines `154-176` — include waiting-change count and GM-only warning in confirm dialogue).
- [ ] **Task D3 (Review & Gate)**: Run `codex-review`, stamp, and run Section 4 gate.
- [ ] **Task D4 (Manual staging e2e verification)**: After deploying PRs A–D to `staging`, run with real ChatGPT (and Claude where enabled) against a disposable vault: 22-op mixed `stored`/`saved` batch, disconnect/re-pair, reload, vault switch, cloud restore, offline→online, verify local OPFS file state, then restore into a second browser profile and verify cloud round-trip. Record results in `#6746`.

### PR E (Slice 5 — GATED on maintainer approval): MCP `get_change_status` & explicit pending overlay metadata

_(~12 files across engine + SW + relay; **HOLD** until maintainer confirms plugin-review window is clear and relay deploy is authorised)_

- [ ] **Task E1 (Engine)**: Update `packages/chat-bridge-engine/src/changes.ts` (`STORED` copy states read-back is a pending overlay; `withChanges()` exposes explicit overlay metadata flag without masquerading held changes as committed; optional `vaultId` check), add `get_change_status` handler (read-only lookup across `vault.changes` + `vault.receipts`, returning `pending`/`applied`/`conflicted`/`failed`/`discarded`/`not_found` + `persistence: "local_device"`, scoped to `(vaultId, grantId)`), and register in `capabilities.ts` and `outdated-app.ts`.
- [ ] **Task E2 (Service worker)**: Pass loaded `receipts` into `OpenedVault` in `apps/web/src/lib/service-worker/chat-answers.ts`.
- [ ] **Task E3 (Relay)**: Register `get_change_status` in `apps/workers/mcp-relay/relay-protocol.js` (`READS`), `diagnostics-tools.js` / `mcp.js`, `client-meta.js`, and `scope.js` (`vault:read` allowed, `vaultId` required in multi-vault mode); update `smoke.mjs`.
- [ ] **Task E4 (Cross-layer contract tests)**: Add `apps/workers/mcp-relay/change-status.contract.test.js` covering full MCP wire flow (`pending` → `applied`/`conflicted`/`failed`, cross-vault/grant rejection, explicit pending overlay markers on `get_entity` and `search_entities`, zero vault text/keys leaked). Extend `chat-bridge-durability.contract.test.ts` for foreground/background status parity.
- [ ] **Task E5 (Review & Gate)**: Run `codex-review`, stamp, and run Section 4 gate including relay contract tests.

---

## 4. Verification Gate

Run per PR slice (impacted-only; never full-repo `bun run test`, `bun run lint`, or `bun run lint:types`):

```bash
# Pre-PR size check (target: <= 12-15 non-mechanical files, 1 layer per slice)
git diff --shortstat origin/staging...HEAD

# Changed-file lint & tests
bun run lint:changed
bun run test:changed

# Scoped type-check (apps/web)
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error)

# Scoped type-check when packages/chat-bridge-engine is touched (PR A, PR E; no lint:types script in package.json)
bunx tsc --noEmit -p packages/chat-bridge-engine

# Fallow audit (0 introduced findings)
bun run fallow:audit

# Blast-radius consumer tests (run relevant subset per slice; not auto-selected by test:changed)
bun test packages/chat-bridge-engine/tests/change-receipts.test.ts packages/chat-bridge-engine/tests/background.test.ts packages/chat-bridge-engine/tests/edits.test.ts
(cd apps/web && bunx vitest run \
  src/lib/service-worker/chat-answers.contract.test.ts \
  src/lib/stores/chat-bridge-durability.contract.test.ts \
  src/lib/stores/chat-bridge-changes.contract.test.ts \
  src/lib/stores/chat-bridge-alias-continuity.contract.test.ts \
  src/lib/stores/chat-bridge-move.contract.test.ts \
  src/lib/stores/chat-bridge-publishing-labels.contract.test.ts \
  src/lib/stores/chat-bridge.test.ts)
# PR C/D also run:
# (cd apps/web && bunx vitest run src/lib/stores/cloud-backup-pull.test.ts src/lib/stores/cloud-backup.svelte.test.ts src/lib/stores/chat-bridge-cloud-merge.contract.test.ts)

# PRs A-D must leave relay and schema untouched:
git diff --stat origin/staging...HEAD -- apps/workers/mcp-relay packages/schema

# PR E also runs:
# bun test apps/workers/mcp-relay/change-status.contract.test.js apps/workers/mcp-relay/worker.test.js apps/workers/mcp-relay/publishing-vault.acceptance.test.js

# Pre-PR review & stamp
# codex-review (Sweeps 0-8) on `git diff origin/staging...HEAD`, then:
bun scripts/codex-review-stamp.mjs
```

---

## 5. Open Decisions for the Maintainer

1. **PR E timing (relay + `get_change_status` tool)**: Confirm whether the OpenAI / Claude plugin review window is clear to add `get_change_status` and `pendingOverlay` metadata (which requires a relay deploy and plugin refresh), or keep PR E held after PRs A–D ship.
2. **Tightening `isStagingLocation()` in PR B**: Confirm no legitimate route on `codexcryptica.com` relies on a non-leading `/staging` path segment to opt into the staging relay.
3. **Vault switch UX in PR D**: Confirm informing (non-blocking notice, since switching preserves the queue untouched) remains preferred over blocking with a modal confirmation dialogue.
