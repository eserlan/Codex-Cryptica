# MCP Inactive Vault Access: Platform Capabilities & Limitations (#6703)

## Overview

`#6703` implements `InactiveVaultAccessProvider` (`VaultAccessProvider`) so Codex Cryptica can answer reads and perform permitted writes against an **authorised inactive vault B** while **vault A** remains open in the UI — without switching the UI vault, mutating `vault` singleton state, touching `cacheService`'s active preload snapshot, or polluting `searchService`.

## Primary Storage Architecture

- **Primary path (OPFS + `CodexEntityDb`)**: Entity Markdown files are read/written directly under `vaults/<vaultId>` in Origin Private File System (OPFS) resolved strictly with `{ create: false }`, paired with vault-scoped Dexie rows (`CodexEntityDb.graphEntities`, `entityContent`, `appSettings`) and `CodexCryptica.vaults.lastInternalChange`.
- **Per-vault write serialization**: Both active-UI persistence (`EntityPersistenceService` when `chatBridgeMultiVault` is enabled) and inactive-vault writes (`chat-bridge-vault-access.ts`) serialize on Web Lock `codex-vault-write:<vaultId>` (default `5000ms` timeout via `AbortController`, with a per-vault queue fallback in non-Web-Lock test environments). Distinct vaults write concurrently without blocking each other.
- **Direct-reopen freshness**: Inactive writes update OPFS, `opfs_file_state`, `CodexEntityDb.graphEntities` (with exact post-write `file.lastModified`), `CodexEntityDb.entityContent`, and `CodexCryptica.vaults.lastInternalChange` inside the same `codex-vault-write:<vaultId>` lock. Opening vault B later in the UI sees the persisted edits immediately with zero stale cache.

## Platform Capability Matrix

| Platform / Browser        | Foreground Tab (Active or Inactive Vault)                               | Background Tab (Unfrozen)                                            | Frozen / Suspended Tab                                                    | Browser Closed (Service Worker via Web Push)                                            |
| ------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **Desktop Chrome / Edge** | Full OPFS + `CodexEntityDb` read/write; `navigator.locks` cross-context | OPFS + `CodexEntityDb` read/write works while WebSocket stays alive  | WS pauses; Web Push wakes SW (`chat-answers.ts`) to read & queue changes  | SW reads `CodexEntityDb` by `envelope.vaultId` and queues `StoredChange` (no OPFS sync) |
| **Desktop Firefox**       | Full OPFS + `CodexEntityDb` read/write; `navigator.locks` cross-context | OPFS + `CodexEntityDb` read/write works while WebSocket stays alive  | WS pauses; Web Push wakes SW to read & queue changes                      | SW reads `CodexEntityDb` and queues `StoredChange` while push subscription is active    |
| **Desktop Safari**        | Full OPFS + `CodexEntityDb` read/write; `navigator.locks` cross-context | Throttled timers/network; active WS or SW push wake-up handles calls | Safari suspends background tabs aggressively; SW push wakes SW on arrival | Requires installed web app / granted Web Push notification permission                   |
| **Android Chrome / PWA**  | Full OPFS + `CodexEntityDb` read/write                                  | Backgrounded app throttled/frozen quickly by OS                      | OS freezes background tab; FCM Web Push wakes SW while device is awake    | SW reads `CodexEntityDb` & queues `StoredChange`; OS Doze may delay push delivery       |
| **iOS Safari / Home PWA** | Full OPFS + `CodexEntityDb` read/write (Home Screen PWA or Safari tab)  | iOS suspends background web views almost immediately                 | Tab suspended; only Home Screen PWA with granted Push wakes SW            | Home Screen PWA only; non-PWA Safari tabs cannot receive background Web Push            |

## Linked Local Folder Handles (`folderHandle_<vaultId>`)

- File System Access API directory handles (`folderHandle_<vaultId>` in `CodexCryptica.settings`) require user-activated `requestPermission({ mode: "readwrite" })` when permission is `"prompt"` or `"denied"`.
- In an inactive-vault or Service Worker context, only read-only `queryPermission({ mode: "readwrite" })` is permitted (never prompting in the background).
- **When OPFS backing exists**: Inactive writes persist cleanly to OPFS + `opfs_file_state`, and when `autoMirrorToFolder_<vaultId>` is enabled, also enqueue `CodexCryptica.mirror_pending` (`status: "pending"`, `op: "put"`). When the user next opens vault B in the UI and unlocks the folder, `FolderMirrorStore` drains pending changes to disk.
- **When OPFS backing is absent**: If `vaults/<vaultId>` does not exist (`NotFoundError`) or OPFS raises `NotAllowedError`/`SecurityError` while `folderHandle_<vaultId>` requires permission, `getAvailability(vaultId)` reports `permission_required` instead of recreating an empty OPFS directory.

## Image Operations Policy

| Operation                                                                                                                         | Inactive / Backgrounded Behavior                                                                                                                       | Reason                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `list_entity_images`                                                                                                              | **Allowed** (reads metadata & counts from OPFS / `CodexEntityDb` for `vaultId`)                                                                        | Read-only metadata inspection; respects vault visibility & `hiddenFromPlayers`.                     |
| `request_image_transfer` (with `file`), `ingest_image_transfer`, `add_entity_image`, `update_entity_image`, `detach_entity_image` | **Refused** (`errorCode: "tab_offline"`, `reason: "foreground_required"`)                                                                              | Requires foreground tab, active-UI image decode/WebP conversion, and explicit direct-image consent. |
| `get_entity_image_preview`, `export_entity_image`, `stage_entity_image_export`                                                    | **Refused** (`errorCode: "tab_offline"`, `reason: "foreground_required"`)                                                                              | Requires foreground tab, canvas preview encoding, and explicit outbound-image consent.              |
| `list_entity_maps`                                                                                                                | **Allowed** while backgrounded with that vault active; **refused** for an inactive vault (`errorCode: "tab_offline"`, `reason: "foreground_required"`) | Metadata only, but maps are read from the open vault.                                               |
| `get_map_preview`                                                                                                                 | **Refused** (`errorCode: "tab_offline"`, `reason: "foreground_required"`)                                                                              | Requires foreground tab, canvas preview encoding, and explicit outbound-image consent.              |
| `set_entity_map_image`                                                                                                            | **Allowed** while backgrounded with that vault active; **refused** for an inactive vault (`errorCode: "tab_offline"`, `reason: "foreground_required"`) | The open page copies the image within its own vault. No image leaves the device.                    |
| Cross-vault / traversal paths (`../vault-a/...`, `/abs`, `https:`, `.codex`)                                                      | **Rejected** by `resolveVaultLocalImageSegments`                                                                                                       | Enforces strict single-vault OPFS path containment.                                                 |

## Security & Fail-Closed Guarantees

1. **No `{ create: true }` on inactive vault directories**: Missing or deleted vaults return `vault_deleted` / `vault_handle_unavailable` and are never recreated.
2. **Fail-closed visibility**: If vault B's own `defaultVisibility` metadata (`.codex/config.json` or `defaultVisibility_<vaultId>`) is missing or unreadable, inactive reads default strictly to `"hidden"` and never inherit active vault A's visibility setting.
3. **Mid-flight revocation & deletion checks**: Before every write inside `withVaultWriteLock(vaultId)`, the provider re-verifies `aiDisabled === false`, `GrantRegistryState` validity, `CodexCryptica.vaults` record existence, `{ create: false }` OPFS handle resolution, `entityEditingRegistry.isEditing(id)` (when `vaultId === activeVaultId`), and live `v2:` scoped revision matching.
4. **Bounded actionable errors**: Storage suspension, permission denial, lock timeout, missing handle, and deleted vault return explicit codes (`storage_suspended`, `permission_required`, `lock_timeout`, `vault_handle_unavailable`, `vault_deleted`, `ai_disabled`, `grant_revoked`, `stale_revision`, `editing`).

## Explicit Non-Goals

- **No always-on background worker**: Codex Cryptica does not run a persistent background daemon or wake locked/closed browsers outside standard Web Push delivery.
- **No cloud vault copies**: Inactive-vault access never uploads or caches vault contents on the relay or any external server; all vault data remains local to the device's OPFS and IndexedDB.
- **No silent permission bypass**: Background contexts never prompt for File System Access permissions or silently skip `mirror_pending` tracking when auto-mirror is active.
