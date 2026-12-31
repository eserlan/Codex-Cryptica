# MCP Background Media Capabilities (#6817)

This document records what Codex Cryptica's MCP image and map tools can reliably do in each browser lifecycle state after removing the artificial `document.visibilityState === "visible"` gate for live open tabs, along with the exact technical blockers for closed-tab execution and the staging verification checklist.

> **Status discipline**: Cells marked **verified-in-test** are proven by automated unit/contract/E2E tests in this repo. Cells marked **to-measure-on-staging** depend on real OS/browser scheduling and have not been measured with latency numbers here.

## Summary

- **Live, open, backgrounded desktop tabs** (behind another tab or window, paired vault active, live WebSocket, consent enabled) now support direct image transfers, image attachment/replacement/detachment, map reads/writes, previews, and exports without bringing the tab to the foreground and without triggering Web Push wake-ups.
- **Closed, discarded, frozen, or paused tabs** still fail closed (`503 tab_offline`, `409 vault_paused`, or `403 consent_required`) with zero upstream fetches and no leaked buffers.
- **Closed-tab binary image/map execution** is **not** shipped and is documented below as a separate architectural decision.

## Per-Tool × Per-Browser-State Capability Matrix

| Tool                                                               | Foreground Tab                   | Background Tab (live WS)         | Minimised Browser                                           | Mobile Background App (Android Chrome)   | Suspended / Discarded Tab                                                                          | Device Locked                                              | Closed Tab / Browser                                  |
| ------------------------------------------------------------------ | -------------------------------- | -------------------------------- | ----------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------- |
| `request_image_transfer` (with `file`, direct)                     | **Supported** (verified-in-test) | **Supported** (verified-in-test) | to-measure-on-staging (expected supported if WS stays live) | to-measure-on-staging (OS may freeze WS) | **Fails closed** `503 tab_offline` (verified-in-test)                                              | **Fails closed** `503 tab_offline` (to-measure-on-staging) | **Fails closed** `503 tab_offline` (verified-in-test) |
| `request_image_transfer` (without `file`, manual handoff)          | **Supported** (verified-in-test) | **Supported** (verified-in-test) | to-measure-on-staging                                       | to-measure-on-staging                    | **Fails closed** `503 tab_offline`                                                                 | to-measure-on-staging                                      | **Fails closed** `503 tab_offline`                    |
| `add_entity_image` / `update_entity_image` / `detach_entity_image` | **Supported** (verified-in-test) | **Supported** (verified-in-test) | to-measure-on-staging                                       | to-measure-on-staging                    | **Fails closed** `503 tab_offline` (never queued to SW)                                            | to-measure-on-staging                                      | **Fails closed** `503 tab_offline`                    |
| `list_entity_maps`                                                 | **Supported** (verified-in-test) | **Supported** (verified-in-test) | to-measure-on-staging                                       | to-measure-on-staging                    | `tab_offline` when responder lacks `listMaps`; `maps_unavailable` when unloaded (verified-in-test) | to-measure-on-staging                                      | **Fails closed** `503 tab_offline`                    |
| `set_entity_map_image`                                             | **Supported** (verified-in-test) | **Supported** (verified-in-test) | to-measure-on-staging                                       | to-measure-on-staging                    | **Fails closed** `503 tab_offline` (never queued to SW)                                            | to-measure-on-staging                                      | **Fails closed** `503 tab_offline`                    |
| `get_entity_image_preview`                                         | **Supported** (verified-in-test) | **Supported** (verified-in-test) | to-measure-on-staging                                       | to-measure-on-staging                    | **Fails closed** `503 tab_offline` after 25 s wake hold                                            | to-measure-on-staging                                      | **Fails closed** `503 tab_offline`                    |
| `get_map_preview`                                                  | **Supported** (verified-in-test) | **Supported** (verified-in-test) | to-measure-on-staging                                       | to-measure-on-staging                    | **Fails closed** `503 tab_offline` after 25 s wake hold                                            | to-measure-on-staging                                      | **Fails closed** `503 tab_offline`                    |
| `export_entity_image` (`url` / `resource`)                         | **Supported** (verified-in-test) | **Supported** (verified-in-test) | to-measure-on-staging                                       | to-measure-on-staging                    | **Fails closed** `503 tab_offline` after 25 s wake hold                                            | to-measure-on-staging                                      | **Fails closed** `503 tab_offline`                    |

## Browser Notes

- **Desktop Chrome / Edge**: Live open background tabs retain WebSocket connectivity, `fetch`, OPFS, IndexedDB, `createImageBitmap`, and `OffscreenCanvas`. Aggressive Energy Saver / Memory Saver tab discarding will still suspend the tab and cause `503 tab_offline`.
- **Android Chrome**: Background tabs and minimised apps are routinely frozen by the OS within seconds to minutes. The relay holds outbound requests for up to 25 s and fires a Web Push wake-up so the user can briefly switch back to Codex Cryptica.
- **Firefox / Safari / iOS**: Background throttling and Web Push / OPFS policies are stricter than Chromium; treat background execution as best-effort and rely on the same open-tab probe.

## Staggered-Deploy Compatibility Contract

| App \ Relay                          | Old Relay (`visible === true`)                                     | New Relay (`tabLive === true \|\| visible === true`) |
| ------------------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------- |
| New App, live background tab         | `{ visible: true, tabLive: true, tabVisible: false }` → **200 OK** | **200 OK**                                           |
| Old App, background tab              | `{ visible: false }` → **503 `tab_offline`**                       | **503 `tab_offline`** (fails fast)                   |
| Old App, foreground tab              | `{ visible: true }` → **200 OK**                                   | **200 OK**                                           |
| Any App, consent revoked             | `403 consent_required` (checked before liveness)                   | `403 consent_required` (checked before liveness)     |
| Any App, paused (other vault active) | `409 vault_paused`                                                 | `409 vault_paused`                                   |

## Exact Technical Blockers for Closed-Tab / Service-Worker Execution

1. **No DOM image decoding in Service Workers**: `HTMLImageElement` (`new Image()`) does not exist in service workers; while `createImageBitmap` and `OffscreenCanvas` exist in modern Chromium SWs, fallback decode and verification parity are not guaranteed across browsers.
2. **Tab-scoped transfer state**: `InMemoryTransferSessionStore` lives in the open page tab's memory and is intentionally not persisted to IndexedDB or cloud storage.
3. **Service worker lifetime limits**: Mobile OSes and Chromium terminate idle service workers quickly, making 10 MiB binary fetch/verify/OPFS-write transfers unreliable without a persistent background runtime.
4. **Local-first privacy contract**: Relay memory holds image bytes ephemerally for at most 120 s. Executing closed-tab media transfers reliably would require either durable cloud asset storage or a new background-sync architecture with explicit user consent.

## Least-Disruptive Fallback

1. Keep Codex Cryptica open in a browser tab with the paired vault (it may remain behind another tab on desktop).
2. When the tab is closed, discarded, or frozen on mobile, the relay fails closed with `503 tab_offline` (or waits up to 25 s with a Web Push wake-up for outbound reads).
3. Use `request_image_transfer` **without** `file` for a 10-minute browser-local manual handoff when direct transfer is unavailable.
4. Do not silently upload vault media to persistent cloud storage.

## Staging Verification Checklist

All items below are **to-measure-on-staging** (no fabricated latency numbers):

- [ ] Desktop Chrome: tab behind another tab, paired vault open — verify direct transfer, `add_entity_image`, `list_entity_maps`, `set_entity_map_image`, `get_entity_image_preview`, `get_map_preview`, and `export_entity_image` (`url` and `resource`) succeed with 0 Web Push wake-ups.
- [ ] Desktop Chrome: minimised browser window — verify whether WS stays live and record actual outcome/latency.
- [ ] Desktop Chrome: discarded/frozen tab (Memory Saver or DevTools freeze) — verify `503 tab_offline` with 0 upstream fetches and clean buffer purge.
- [ ] Android Chrome: app backgrounded and screen locked — verify wake-up timing within the 25 s hold window and clean `503 tab_offline` when not reopened.
- [ ] Consent revocation mid-operation — verify `403 consent_required` and immediate buffer purge.
- [ ] Second vault open (paused) — verify `409 vault_paused` immediately with 0 pushes.
