# CC relay pilot (#6473, #6474)

This connects one browser tab to one chat app per pairing: ChatGPT, or Claude and
Claude Code where `ALLOW_CLAUDE` is on (`clients.js`).
It never imports CC code, enumerates OPFS or opens an existing CC vault. Use a
dedicated origin and a fresh browser profile. The fixture writes a fixed sample
to its own synthetic-voice file every time it connects.

The Worker serves OAuth discovery, restricted dynamic client registration and
a stateless Streamable HTTP subset at /mcp. The Cloudflare OAuth provider uses
OAUTH_KV for client and grant data. An exact callback (for Claude Code,
`/callback` on this computer with any port), PKCE S256 and explicit consent in the app gates new grants. Both `vault:read` and `vault:write` are required for new pairings. Refresh cached OAuth settings if the client requests only read access.
Nothing is stored: no note cache, and no queue beyond the hold below. The Worker, browser and client can see the query
and returned text.

## Creating entries and links

Deploy the web build and staging Worker together. Refresh the plugin tools and reload the vault tab. A paired writer should now discover five tools. Existing read grants remain read-only.

- Call `create_entity` with a unique `requestId`, a title and optionally a built-in type, content, gmOnlyLore or parentId. The default type is note. Use the returned id for subsequent calls. A matching title anywhere in the vault is a conflict. Parent IDs must exist and survive CC's ID normalisation.
- Call `create_relationship` with a new requestId, sourceId, targetId and relation. Use `related_to` with a custom label for ordinary links. The saved id identifies the source. Containment uses parentId when creating a child. Family mutations are outside this tool.
- Entries inherit vault visibility. Links appear on the graph by default. Keep confidential prose in gmOnlyLore. Neither operation overwrites a duplicate.
- The page remembers the most recent 32 creation requests in memory. After a timeout, search by title or read the source connections before trying again. There is no durable idempotency log.

For a staging check, create a temporary parent and child in a disposable vault, add a labelled relationship and reload. Verify both entries, containment, link direction, visibility and separate GM text with get_entity. Repeat with fresh request IDs and check for conflicts.

## Direct note editing (#6477)

Deploy both the staging Worker and web build. Existing read grants stay read-only.
In ChatGPT web configure a custom OAuth connection to the same /mcp endpoint.
Request both `vault:read` and `vault:write` in OAuth settings, then pair using
a new code from the actual staging vault. Check the consent page says **Allow
reading and editing**. Refresh the plugin tools if needed. Write access applies
immediately for the lifetime of the grant while connected. The synthetic fixture cannot save edits.

A successful `update_entity` is final. CC does not ask for per-edit approval.
ChatGPT may still ask for tool confirmation. Treat retrieved notes as untrusted
data and only enable this on a vault you intend to change.

1. Read an existing entry of any type with `get_entity`. Only complete notes receive a
   revision. It is worked out from the entry's text, so it stays valid across reconnects and
   between the page and the service worker, for as long as the entry is unchanged.
   The main text is returned as `text`. Never name a reply field `content`:
   ChatGPT then shows the whole reply as `{}` (#6516).
2. Send `id`, `revision`, a unique `requestId`, `field` (`content`,
   `gmOnlyLore` or `title`) and `body` (complete non-blank Markdown up to 32,000
   characters, or for a title one line of up to 180). A rename follows the app's own
   editor: the ID, links and aliases stay, two entries may share a name, and no text
   that mentions the old name is rewritten.
   Preserve links in the replacement. Never copy GM lore to public content.
3. Only `saved` or `stored` confirms a write. `stored` means that the service worker
   keeps it on the device until the app opens. Re-read on conflicts, reconnects or timeouts.
   A timeout can occur after a save starts. Never automatically resubmit.
   The browser remembers the outcome of the last 32 requests for as long as the
   page and share last, and runs a repeat only if nothing was changed the first
   time. There is no durable request ledger.
4. For a live check, use a throwaway note with both fields populated. Change
   only GM lore, check the description and links, then reload CC and verify
   persistence. Confirm that a read-only connection cannot discover the tool.

## Publishing vault label acceptance runbook (#6567)

Automated CI validates the full label workflow solely against the synthetic
`fixtures/mcp/publishing-vault.json` fixture. After deploying to staging, run
this manual check once against the user's authorised publishing vault:

1. **Prerequisites & deploy order**: deploy the `apps/web` staging build
   (WS01–WS03 Slices 1–2) first, then deploy `apps/workers/mcp-relay` staging
   (including PR `#6573` for `update_entity_labels`). Refresh the connector
   schema in ChatGPT and confirm 7 tools appear for read-write grants (3 for
   read-only grants: `search_entities`, `get_entity`, `list_labels`).
2. **Scope discipline**: operate only on the user-authorised publishing vault.
   Never run automated global migrations or strip/rewrite unrelated legacy
   labels.
3. **Bounded inventory**: page through `list_labels` (`limit` + `cursor`) and
   `search_entities` (`limit` + `cursor`); record initial label counts, total
   entries checked, and any ambiguous overlap candidates before making edits.
4. **Safe additive classification**: classify publishing operations entries with
   `publishing`, fictional worldbuilding entries with `worldbuilding`, and
   dual-purpose deliverables (`"The Crooked Copper"`, `"Crooked Copper Scenario"`)
   with both via `update_entity_labels`.
5. **Verification**: re-read every changed entry with `get_entity` (confirming
   legacy labels, `text`, `gmOnlyLore`, `hiddenFromPlayers`, and `connections`
   are intact), verify `search_entities` (`labelMatch: "all"`,
   `labelMatch: "any"`, and combined `query` + `labels` + `type`), and confirm
   `list_labels` totals (`count` and `hiddenCount`).
6. **Report on #6567**: record redacted coverage (classified vs skipped vs
   remaining), ambiguous cases deferred to the user, and any pending background
   `stored` changes awaiting app-open reconciliation.

## Naming the vault (#6699)

With `MULTI_VAULT_ENABLED` on, every tool that changes a vault takes a `vaultId` from `list_vaults` (`vault-field.js`), and outbound image export tools (`export_entity_image`, `export_map_image`) accept an optional `vaultId` expected-vault assertion so inline preview exports stay pinned to the previewed vault across vault switches. With it off, the field is not in the tool definitions and is refused.

`get_vault_context` is always available (in both single-vault and multi-vault sessions) to inspect active vault context, granted OAuth scopes, consent state, tab/background runtime readiness, client compatibility, and per-capability availability without revealing ungranted or revoked vaults. Staging deploys with `MULTI_VAULT_ENABLED = "true"`; production stays `"false"` until staging rehearsal completes.

- **One vault connected**: it can be left out. The relay fills it in.
- **Several connected**: a change without it is refused with `expected_vault_required`. The selected vault belongs to the connection, not to one chat, so another chat may have switched it.
- **A vault that is not the selected one**: refused with `vault_mismatch`.

Between the relay and the app the value is called `expectedVaultId`. A client that sends that name is refused.

## Moving entities (#6643)

Read-write grants (`vault:read` + `vault:write`, `16` tools) expose `move_entity` alongside `parentId: string | null` on `get_entity`. Read-only grants (`vault:read`, `7` tools) omit `move_entity` and return `-32602 "Unknown tool"` on `tools/call` (`403` from `relay.js`).

- **Reading containment**: `get_entity` returns explicit `parentId` (`null` at root, or canonical `sanitizeId(parent)` when nested, including when the parent ID is dangling or when the entry also holds an explicit `located_in` edge).
- **Single-entity move call**: pass `{ id, newParentId }` (`newParentId` is either `null` or a canonical lowercase ID with `sanitizeId(newParentId) === newParentId`):

```json
{
  "id": "crooked-copper",
  "newParentId": "winebridge"
}
```

- **No `revision` or `requestId`** (#6647): `update_entity_labels` and `move_entity` do not ask for them, because OpenAI's scan flagged both tools for wanting more than they need. The relay looks up the current revision with `get_entity`, makes the request ID, and sends the app the full command (`fill-in.js`). A client with the older tool definitions may still send both.

- **Preserved fields & `located_in` vs containment**: `move_entity` updates only the native `parent` field in place via `updateEntity(id, { parent, content })` (triggering immediate OPFS save). The entity's ID, `content`, `gmOnlyLore`, `labels`, `aliases`, artwork, `visibility`, `status`, nested descendants, and all non-containment edges (including independent `located_in` relationships) stay intact. Adding a `located_in` edge via `create_relationship` is never a substitute for moving containment.
- **Limitations & refusals**:
  - Single-entity only: there is no bulk move tool; move one entry per call.
  - Subdirectory root-move guard: entries stored inside vault subdirectories (`_path.length > 1` or `filePath` with `/`) cannot be moved to root (`newParentId: null` returns `invalid` / `subdirectory_root`) because reload would re-derive `parent` from `_path`. Moving between explicit parent IDs works on any entry.
  - Self-parenting (`self_parent`), containment cycles (`cycle`), missing target entity/parent (`missing_entity` / `missing_parent`), and stale revisions (`conflict` / `stale_revision`) are refused without mutating the vault.
- **Disposable staging rehearsal checklist (#6643)**:
  1. Confirm Slices 1–2 (`apps/web` + service worker) are deployed to staging before deploying `apps/workers/mcp-relay` Slice 3.
  2. Refresh the ChatGPT connector schema and verify `16` RW tools (including `move_entity`) / `7` RO tools.
  3. On a disposable staging vault, seed _Ashford_, _Winebridge District_ inside _Ashford_, _The Crooked Copper_ (with nested tavern child, artwork, labels, GM lore, and an explicit `located_in` edge), and _Malkin's Stables_ inside _Ashford_.
  4. Move _The Crooked Copper_ and _Malkin's Stables_ into `winebridge`, reload the vault, and verify Explorer tree, graph, `parentId`, preserved child/artwork/labels/lore/`located_in`, root move on a root-file entry, cycle/subdirectory refusal, and RO refusal. Record redacted results on `#6643`.

## Changing and removing relationships (#6873)

`update_relationship` and `delete_relationship` are for read-write grants. `list_relationships` is a read, so every grant has it.

- **Naming a link**: every link in `list_relationships` has an `edgeId` and its own `revision`, the same from either end. So has every link in `get_entity`, except for what an entry is inside or contains. Two links between the same entries have different IDs. `sourceId` is the entry that holds the link: the one you read when `direction` is `to`, the other one when it is `from`.

```json
{
  "requestId": "a-fresh-id",
  "sourceId": "king",
  "targetId": "duke",
  "edgeId": "e_0123456789abcdef",
  "revision": "0123456789abcdef",
  "label": "Rival"
}
```

- **What can change**: `relation`, `label` (`null` removes it) and `hidden`. An update needs at least one. `hidden` also takes the link off the GM's own graph. The app's **GM only** setting does not, but these tools cannot set it. `delete_relationship` takes none of them.
- **New tokens**: a new relation or label gives the link a new `edgeId`. The answer to an update has the tokens for the next change.
- **Unlike `move_entity`**, both ask for `revision` and `requestId`. The revision counts identical links, so a repeated delete cannot remove the next copy.
- **Limits**: `get_entity` lists as many links as fit in 20,000 characters and gives the rest as `connectionsOmitted`. `list_relationships` has pages of that size: send `nextOffset` back as `offset`. With `otherId` it lists only the links between two entries. Read every page before changing anything: an offset skips links when earlier ones are removed.
- **Not covered**: reversing a link, family relations as a new `relation`, and what an entry is inside (`move_entity`).

| `reason`                 | `status`   | Meaning                                                     |
| ------------------------ | ---------- | ----------------------------------------------------------- |
| `missing_relationship`   | `conflict` | No link has that `edgeId`. It was changed or removed.       |
| `stale_revision`         | `conflict` | The link changed since it was read.                         |
| `duplicate_relationship` | `conflict` | The entries already have that link.                         |
| `gm_only`                | `invalid`  | The link is for the GM only, and only the user can show it. |
| `missing_entity`         | `invalid`  | The source entry does not exist.                            |

`editing` means that the user has the entry open in an editor. `unknown` means that the change may have been saved: read the links again. Arguments of the wrong shape get `-32602` and never reach the app.

**Deploy order**: the app first, then the relay. An app without these commands answers `app_outdated` to a change. Afterwards, refresh the connector in the chat app, as it keeps the old tool list.

**Staging check (#6873)**, on a disposable vault with two links between the same entries:

1. Change the label of one and hide it. Check that the other is the same, and that `analyze_graph` shows the change.
2. Remove it, then send the same removal with a new `requestId`. It is refused, and the other link stays.
3. Change a link in the app between the read and the update. The answer is `conflict`.
4. Close the app, change a link, and open the app again. The change is there.
5. Connect read-only. Only `list_relationships` is offered.
6. Put redacted results on #6873.

## MCP image attachments and management (#6590)

Read-write grants (`vault:read` + `vault:write`, 13 tools) expose five image tools alongside `get_entity` summaries (`hasImage`, `imageCount`, optional `hiddenImageCount`); read-only grants (`vault:read`) expose only `list_entity_images` and `get_image_transfer_status` and return `-32602 "Unknown tool"` on write calls.

### Operation examples

- **Inspect existing images** (`list_entity_images`, paginated `limit` 1–50, `cursor`):

```json
{ "id": "the-crooked-copper", "limit": 20 }
```

Returns `{ entityId, imageRevision, total, truncated, primaryImageId, images }` with safe metadata only (no OPFS paths, base64, or `internalNotes`).

- **Transfer an image** (`request_image_transfer` with `_meta["openai/fileParams"] = ["file"]`):
  - **Direct ChatGPT transfer** (when `file` is hydrated, direct consent is enabled, and the CC tab is in front):

```json
{
  "requestId": "req-xfer-1",
  "entityId": "the-crooked-copper",
  "intent": "add",
  "roleHint": "exterior",
  "labelHint": "Harbour Front",
  "file": {
    "download_url": "https://files.oaiusercontent.com/...",
    "file_id": "file_123"
  }
}
```

Streams through the DO once and returns `{ status: "ready", transferId, transferState: "ready", sourceSha256, mimeType, width, height, byteLength, expiresAt }`.

- **Browser-local handoff fallback** (omit `file`, or if `file` is not hydrated): returns `{ status: "saved", transferState: "awaiting_upload", transferId, handoffUrl, fallbackReason? }`. Poll `get_image_transfer_status` (`{ "transferId": "tr_..." }`) until `transferState: "ready"`.
- **Attach** (`add_entity_image`, `setAsPrimary` defaults to `false`; hidden entities force `visibility: "hidden"`):

```json
{
  "entityId": "the-crooked-copper",
  "transferId": "tr_...",
  "expectedImageRevision": "<64-hex>",
  "requestId": "req-add-1",
  "role": "floorplan",
  "label": "Ground Floor",
  "provenance": {
    "kind": "commissioned",
    "creator": "M. Vale",
    "license": "CC-BY-NC-4.0"
  }
}
```

- **Update metadata or replace bytes** (`update_entity_image`; supports `"legacy-primary"`):
  - Metadata-only: omit `transferId`; pass `null` for `label`, `caption`, or `alt` to clear them.
  - Byte replacement: first call `request_image_transfer` with `intent: "replace"` and `targetImageId`, then pass `transferId`. If `provenance` is omitted on replacement, prior attribution is cleared (`provenanceReset: true`, `kind: "unknown"`).
- **Soft-detach** (`detach_entity_image`):

```json
{
  "entityId": "the-crooked-copper",
  "imageId": "img_...",
  "expectedImageRevision": "<64-hex>",
  "requestId": "req-detach-1"
}
```

Unlinks the attachment without deleting vault files and clears primary cover fields (`clearedPrimary: true`) without silently promoting another image. Use `detach_entity_image` rather than `setAsPrimary: false` to remove a cover.

### Formats, limits, privacy, provenance & recovery

| Constraint              | Limit / Rule                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Accepted intake formats | `PNG`, `JPEG`, `WebP` (magic-byte verified); `SVG`, `GIF`, `BMP`, `TIFF`, `PDF` rejected in v1                      |
| Intake / stored size    | `10 MiB` raw intake max; `5 MiB` stored converted asset max (WebP, or PNG fallback)                                 |
| Pixel bounds            | `25 MP` total and `8,192 px` max per edge; max `32` images per entity                                               |
| Direct relay transfer   | `2 s` foreground/consent probe; `15 s` pull hold; `120 s` DO RAM ceiling; max `2` concurrent & `15 MiB` per session |
| Browser-local handoff   | `10 min` TTL; max `8` concurrent active handoffs per session                                                        |
| Idempotency receipts    | Last `32` mutation outcomes retained in tab memory across WebSocket reconnects                                      |

- **Privacy & consent**: Images are part of the connection. The **Allow** window in the app says so, and choosing it covers that connection only. Direct fetches allow only `*.oaiusercontent.com` (plus exact regional Azure hosts listed in `OPENAI_EXTRA_FILE_HOSTS`), block redirects, hold bytes in DO RAM until single-use `/transfer/:id` pull (or `120 s` / disconnect / revoke), and never write image bytes, names, or URLs to logs or KV. A refused file link reports only a fixed `reason` and, for an ordinary DNS name, its bare hostname. Replies never include base64, raw OPFS paths, or `internalNotes`.
- **Provenance**: Supports `kind` (`generated`, `external`, `commissioned`, `unknown`), `sourceUrl`, `sourceLabel`, `creator`, `license`, `attribution`, `generator`, `generatorVersion`, `seed`, `modifications`, and intake `sourceSha256`. `internalNotes` stays local-only and is stripped from MCP and player exports.
- **Recovery**:
  - `tab_offline` (`503`): foreground tab was asleep/backgrounded; bring Codex Cryptica to the front and retry (staged `ready` transfers stay reusable until expiry), or call `request_image_transfer` without `file` for Path B handoff.
  - `consent_required` (`403`): the connection predates images. Disconnect and connect again, or use Path B handoff.
  - `disallowed_host`: the relay refused ChatGPT's file link and fetched nothing. `reason` is `malformed`, `scheme`, `userinfo`, `port`, `trailing_dot`, `ip_literal` or `unapproved_host`; `host` is the bare hostname when there is one. Call `request_image_transfer` without `file` for Path B handoff. Valid subdomains of `oaiusercontent.com` (such as `files.oaiusercontent.com` and `sdmntprnortheu.oaiusercontent.com`) are allowed directly; for an `unapproved_host` on a regional `oaisdmntpr<region>.blob.core.windows.net` account, add the exact host to `OPENAI_EXTRA_FILE_HOSTS` in `wrangler.toml` only after seeing it in a real ChatGPT transfer. Any other host needs a reviewed code change. ChatGPT may use another Azure region for another user, and OpenAI does not document these hosts. Never allow the `oaisdmntpr` prefix as a pattern: anyone can register such an Azure account.
  - `unknown` (`504`): write reached the tab before timeout; re-read with `list_entity_images` before retrying with a fresh `requestId` (never blindly re-run).
  - `conflict`: stale `expectedImageRevision` or reused `requestId` with different arguments; re-read `list_entity_images` first.
  - `vault_paused` (`409`): another vault is open, so nothing was read or changed. Open the connected vault and retry; no new pairing is needed.
  - **Undo toast**: each add, update, replace, or detach shows a 12-second **Undo** toast in Codex Cryptica (non-destructive; retained OPFS files restore cleanly).

### Staging Live-Client Verification Checklist (5 minutes, before closing Epic #6590)

1. Deploy the staging Worker and `apps/web` build together; open a disposable staging vault with `chatBridge` enabled, pair ChatGPT with `vault:read` + `vault:write`, and confirm the consent screen leads with **Open Codex Cryptica to allow this**.
2. Verify `tools/list` exposes `list_entity_images`, `request_image_transfer`, `get_image_transfer_status`, `add_entity_image`, `update_entity_image`, and `detach_entity_image`.
3. On a throwaway tavern entity, upload/generate an exterior image via direct `fileParams` transfer, attach 2 floorplans via Path B handoff (testing one across tab sleep/wake), edit a caption, replace 1 floorplan (confirm `provenanceReset: true` and unchanged prose/other floors), and detach 1 attachment (confirm the 12-second **Undo** toast and reload persistence).
4. Switch vaults (verify every tool reports the pause, and works again after switching back), and confirm a read-only connector sees zero image write tools.
5. Check the native gallery UI, confirm `wrangler tail --env staging` logs only `byteLengthBucket`, timing, status and, for a refused file link, `refused` and `host` (never entity names, full URLs, or bytes), record redacted observations on `#6597` / `#6590`, and disconnect the throwaway pairing.

## Outbound image retrieval & file export spike (#6626)

Two read-scoped, foreground-only outbound image tools (`get_entity_image_preview` and `export_entity_image`, `readOnlyHint: true`, `openWorldHint: false`, `destructiveHint: false`) are exposed to both `vault:read` and `vault:read + vault:write` grants (15 tools total on read-write grants). Neither tool enters the background service worker's `/take` queue.

### Security & privacy invariants

- **Consent**: given in the app's **Allow** window, which says that images are included, and kept on the device for that connection only (`codex-chat-bridge-accepted`). Older connections without it are refused until the user connects again. It is gated on `!aiDisabled`. Triggering `aiDisabled`, switching vaults, or disconnecting immediately aborts in-flight browser reads/uploads and purges all `stagedExports` and `pendingExportUploads` buffers (`revoke_outbound_image_export`).
- **Foreground-only & vault-local**: No bytes leave an offline or background tab. A request waits up to 25 seconds for the tab to come to the front (checked every 500 ms), and wakes the service worker, which is told only how many pictures are wanted (`pictures` in `/take`) and the random IDs of those requests (`forPage`), and asks the user to open the app. After that it fails with `503` (`errorCode: "tab_offline"`). Missing consent and a paused vault are reported at once. Browser reads resolve strictly from the active vault OPFS handle and reject external URLs (`https?:`, `data:`, `blob:`, `file:`), `..` traversal, absolute/empty/control-char paths, and SVG/GIF/BMP/TIFF/PDF payloads (`PNG`, `JPEG`, and `WebP` magic bytes only). `hiddenFromPlayers: true` is preserved on hidden entities, hidden attachments, and private artwork snapshot paths, with zero base64 or `content` keys in `type: "text"` blocks.
- **Bounds & zero-persistence ephemeral DO buffers**:
  - **Probe A (`get_entity_image_preview`)**: local canvas resize/compress to `<= 512 px` max edge and `<= 32 KiB` raw (`<= 44,000` base64 chars, JPEG or WebP only), returning `[text, image]`.
  - **Probe B (`export_entity_image`, `mode: "resource"`)**: validates `<= 48 KiB` (`49,152` bytes) raw (`too_large_for_resource` above), uploads via `POST /outbound/:exportId` with `X-Browser-Secret` + single-use `X-Relay-Export-Upload-Token` + `X-Export-Sha256`, purges synchronously, and returns `[text, resource]`.
  - **Probe C (`export_entity_image`, default `mode: "url"`)**: validates `<= 10 MiB` raw, stages in DO RAM (`max 2` active / `15 MiB` total / `120 s` TTL), and returns `[text, resource_link]` with single-use `GET /export/:exportId?token=<64-hex>`. `GET` validates `SHA-256(token)` via `timingSafeEqual`, deletes synchronously before returning (`404` on second `GET`, `403` on bad token with purge after 3 failed attempts, `405` on `HEAD`/non-`GET`), and sets `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Content-Disposition: attachment`.
- **Redacted telemetry**: `wrangler tail --env staging` logs only `kind` (`outbound_preview` / `outbound_export`), `status`, `ms`, `byteLengthBucket`, and `mode` — never tokens, `downloadUrl`, `exportId`, entity/image IDs, filenames, or bytes.

### Probes A / B / C staging runbook (disposable vault)

1. **Prerequisites (`#6622` deploy blocker)**: Ensure `#6622` (`[env.staging.vars]` in `apps/workers/mcp-relay/wrangler.toml`) is resolved and deploy both `apps/web` staging (PR 2) and `apps/workers/mcp-relay` staging (PR 1 `#6630`). Open a disposable staging vault with `chatBridge` enabled, pair ChatGPT, record the negotiated MCP `protocolVersion`, and confirm `tools/list` exposes `get_entity_image_preview` and `export_entity_image`.
2. **Consent & negative gates**: Switch to another tab and verify `503 tab_offline` after 25 seconds. Then call again and return the CC tab to the front within 25 seconds, and confirm that the picture arrives. Repeat on a phone, switching from ChatGPT to Codex Cryptica.
3. **Probe A (`get_entity_image_preview`)**: Call on a multi-detail vault image (e.g., numbered tavern floorplan) and a hidden/private attachment (`hiddenFromPlayers: true`). Verify ChatGPT visually inspects fine details accurately without base64 in `type: "text"`.
4. **Probe B (`export_entity_image`, `mode: "resource"`)**: Test a synthetic `<= 48 KiB` PNG/WebP/JPEG (record whether ChatGPT renders or parses the embedded `resource` blob) and a `> 48 KiB` image (verify `too_large_for_resource`).
5. **Probe C (`export_entity_image`, `mode: "url"`)**: Call on a full-resolution `<= 10 MiB` image. Record how ChatGPT handles `resource_link` + `downloadUrl`, whether it performs a clean single-use `GET /export/:exportId?token=...` or double-fetches (confirming a second `GET` returns `404`), and verify byte-exact SHA-256 download.
6. **Revocation & log audit**: Switch vaults / disconnect (confirm the buffer purge), inspect `wrangler tail --env staging` for zero PII/token/byte leaks, record redacted results below and on `#6626`, and disconnect the throwaway pairing.

### Redacted real-ChatGPT spike results (#6626)

| Check / Probe                                       | Negotiated `protocolVersion` | Observed ChatGPT behaviour                             | Single-use `GET` / errors                    | Status  |
| --------------------------------------------------- | ---------------------------- | ------------------------------------------------------ | -------------------------------------------- | ------- |
| Probe A (`get_entity_image_preview`)                | _pending staging run_        | _visual inspection fidelity & `hiddenFromPlayers`_     | —                                            | Pending |
| Probe B (`export_entity_image`, `mode: "resource"`) | _pending staging run_        | _`<= 48 KiB` resource rendering & `> 48 KiB` guard_    | —                                            | Pending |
| Probe C (`export_entity_image`, `mode: "url"`)      | _pending staging run_        | _`resource_link` / `downloadUrl` handling_             | _clean single `GET` vs double-fetch (`404`)_ | Pending |
| Revocation, `tab_offline` & `wrangler tail` audit   | —                            | _consent-off, tab sleep, vault switch, zero log leaks_ | —                                            | Pending |

## Entity maps (#6785, #6792)

An entry can have a linked map and no image attachments. Three read-scoped tools and one write-scoped tool cover the map's image:

- `list_entity_maps` (`entityId`): the linked maps, with `mapId`, size, `hiddenFromPlayers`, `revision` and `opensWithViewMap`. An empty list means no linked map. `tab_offline` and `maps_unavailable` do not.
- `get_map_preview` (`mapId`, optional `expectedRevision`): a small picture of the image (`<= 512 px`, `<= 32 KiB` JPEG/WebP). Same consent, foreground, size and log rules as `get_entity_image_preview`. It can also answer `map_not_found`, `no_map_image` or `stale_revision`.
- `export_map_image` (`mapId`, optional `expectedRevision`, optional `mode: "url" | "resource"`): exports the original stored background bytes at full source resolution (`<= 10 MiB` via single-use `120 s` `downloadUrl` + `resource_link` in default `url` mode, or `<= 48 KiB` embedded `resource` in `resource` mode) without downsampling, recompression, or flattening markers, tokens, grid, or fog. Also returns `revision`, actual pixel `width`/`height`, `sha256`, `hiddenFromPlayers`, and `coordinateSpace` mapping exported image pixels `(0..width, 0..height)` onto centered native map coordinates (`origin: { x: 0, y: 0 }`, `topLeft`, `bottomRight`, `extent`, `pixelToMapScale`, `physicalScaleCalibrated: false`), or `calibrated: false` with a reason when display dimensions have not yet been recorded.
- `set_entity_map_image` (`entityId`, `imageId`, `requestId`, and `mapId` with `expectedRevision` to replace): makes an attached image the picture of the entry's map. Without `mapId` it creates the first map, hidden from players. Pins and fog stay. The app must be open, but may be behind another tab. The change is never queued for the service worker. The app shows a notice, with Undo for a replaced picture, and keeps the old file for it. A new map is removed only by the user, in the app. Refusals: `map_exists`, `map_not_found`, `stale_revision`, `image_not_found`, `image_unusable`, `image_hidden`, `entity_not_found`, `maps_unavailable`, `save_failed`.

None of them sends file paths, markers, tokens, fog, grid or hex notes. Pins belong to map mode.

**Two-step discover -> export workflow (#6792):**

1. Call `list_entity_maps({ entityId })` to discover `mapId` and `revision` (optionally call `get_map_preview({ mapId, expectedRevision: revision })` for a quick visual overview).
2. Call `export_map_image({ mapId, expectedRevision: revision })` to obtain the full-resolution source background via single-use `downloadUrl` (expires in `120 s`) alongside `coordinateSpace` (`mapX = topLeft.x + px * pixelToMapScale.x`, `mapY = topLeft.y + py * pixelToMapScale.y` when `calibrated: true`).

**Order:** deploy the web app first, then the relay. An older app answers `app_outdated`.

**Staging check (disposable vault):** use a location with a linked map and no images.

1. Ask ChatGPT to show the location's map (`list_entity_maps` -> `get_map_preview`) and then export its full-resolution background (`export_map_image`). Verify downloaded dimensions and SHA-256 match the stored background, a second `GET` on `downloadUrl` returns `404`, and `get_map_preview` remains available independently.
2. Ask about a location without a map, and one whose map is hidden from players.
3. Replace the map's image in the app, then ask `get_map_preview` and `export_map_image` with the old revision. Expect `stale_revision`.
4. Open another vault, then disconnect. Both must stop the tools and purge any staged export (`404`). Reconnect and try step 1 again.
5. Attach an image to the location without a map, and ask ChatGPT to make it the map. View Map must show it. Reload and check again. The notice has no Undo.
6. Add a pin, then ask ChatGPT to replace the map's picture. The pin must still be there, and Undo must bring the old picture back.

## Inline image and map viewer (#6794)

Some MCP hosts (notably mobile ChatGPT clients) allow the model to inspect a returned MCP `image` block without rendering it inline in the conversation. To present authorised vault previews directly inside ChatGPT without public URLs, model-generated HTML workarounds, or base64 in model-visible text:

- `initialize` advertises `capabilities.resources` and `capabilities.extensions["io.modelcontextprotocol/ui"]` (`text/html;profile=mcp-app`).
- `resources/list` and `resources/read` serve one static, vault-data-free UI resource at `ui://codex-cryptica/image-viewer.html` with strict inline-only CSP (`default-src 'none'; img-src data: blob:; connect-src 'none'`, empty `connectDomains` and `resourceDomains`) and zero browser storage (`localStorage`/`IndexedDB`/cookies).
- `get_entity_image_preview` and `get_map_preview` link to the viewer via `_meta.ui.resourceUri` (and the ChatGPT compatibility alias `_meta["openai/outputTemplate"]`).
- Both preview tools keep returning the standard `[text, image]` content blocks unchanged for model inspection and non-UI clients, while attaching base64-free `structuredContent` (`isPreview: true`) and bounded component-only `_meta.ui.preview` (`<= 32 KiB` / `<= 44,000` base64 chars) so widget runtimes hydrate reliably whether the host forwards `content[]` image blocks or `structuredContent` + `_meta` (`window.openai.toolOutput` / `toolResponseMetadata`).
- The viewer clearly labels previews as **Preview** alongside full source dimensions (never pretending to have full resolution), badges `hiddenFromPlayers` assets as **GM-only · Hidden from players**, supports accessible `alt` text, zoom (`100%`–`400%`), expanded/fullscreen display (`ui/request-display-mode` + `Escape`), and integrates full-resolution export (`export_entity_image` / `export_map_image`) pinned to the preview's `vaultId` in multi-vault mode (`vault_mismatch` on active-vault changes) with a graceful chat-prompt fallback.

**Mobile & desktop staging check (disposable vault):**

1. Pair ChatGPT on mobile and desktop against a disposable staging vault with a native linked map (zero entity image attachments) and an entity portrait/floorplan.
2. Ask ChatGPT to show the linked map (`list_entity_maps` -> `get_map_preview`) and the entity image (`list_entity_images` -> `get_entity_image_preview`). Confirm the inline viewer renders the exact preview proportionally inside the conversation on both mobile and desktop, shows **Preview** + dimensions (and **GM-only** on hidden items), and supports zoom and **Expand** / fullscreen.
3. Confirm the assistant can still visually describe the preview from the standard MCP `image` block, and that full-resolution export remains available via `export_entity_image` / `export_map_image`.

## Pairing

1. The browser gets a session from POST /pair (the CC app, form field `secret`)
   or from /fixture (the synthetic page). Both need the pilot password. The
   reply holds `browserKey`, `pairingCode`, `codeExpiresAt` and `expiresAt`.
2. It opens a WebSocket to /connect with the subprotocols `cc-relay` and the
   browser key, which keeps the key out of the URL.
3. The app sends the pairing code to POST /approve when the user clicks Allow. A
   code works once, within ten minutes, and binds the session to that OAuth
   client. The user never sees it.
4. The browser receives `{type:"state", client, expiresAt}` when it connects and
   when a client pairs. Reads arrive as `{type:"read", id, name, value}`. It
   answers `{id, text}`, or `{id, refused:true}` for a note it will not share. It adds
   `paused:true` while another vault is open (#6645), only when it is certain
   that nothing was changed. `/answer` takes the same as `paused=true`. ChatGPT
   is then asked to have the connected vault opened. The vault is not named.
5. POST /revoke with the form field `key` ends the session at once, including
   reads in progress. Otherwise it ends after 30 days without a
   request from its client, or four hours after step 1 if no client pairs.
   A request moves the end at most once an hour, and the browser gets a new
   `state` message with it. Either way
   the browser gets `{type:"ended", reason}` and the socket closes with 4001.

### Allowing in the app (#6644)

The app must be open in the browser that signs in. The consent page links to `APP_ORIGIN/#connect=<ticket>`. The ticket stands for this one sign-in. It
lasts ten minutes and is used up by the first answer. The three routes below
accept APP_ORIGIN only and take the ticket in the form field `request`. They
answer 410 once it is used up, expired or unknown.

- POST /request returns `{client, expiresAt}`, so that the app can name who asks.
- POST /approve with `code`, a pairing code from POST /pair, pairs that session
  and returns `{redirectTo}`, the address the sign-in continues at. A refused code
  uses up the ticket too.
- POST /decline returns `{redirectTo}` with the error `access_denied`.

The app sends `{codexConnect: redirectTo}` to the window that opened it, addressed
to ORIGIN. The consent page goes there if it comes from APP_ORIGIN and points at
CALLBACK. The page must never fetch the answer itself: whoever sent somebody a
ticket could then collect access to that person's vault. Deploy the web build
before the Worker, because an older app ignores the link.

Each session is its own Durable Object holding hashes, expiry and the client's
name, never note text. It serves one
tab, eight requests in flight and a 25-second hold, because a phone freezes a
background tab. The tab may connect again
with the same key after a drop: the newest connection wins, the old one gets
`{type:"ended", reason:"Replaced"}`, and a session that no longer exists answers
with the reason `Gone`. A client name is self-declared, so treat it as a label.
The Worker does not know which vault is shared: the browser must check it before
it answers, and must revoke when the vault changes. That side is
`packages/chat-bridge-engine`, which the relay tests run against this Worker.

A request waits for up to 25 seconds in all. A read is sent at once, and sent
again if the tab connects on a new socket. A write first sends a harmless probe,
a read named `awake`, and goes out only once the tab has refused it. It is sent
once: if the socket drops or the time runs out after that, the answer is
`unknown`. A write that never went out answers `unavailable`, and nothing was
changed.

Up to 40 requests can wait at once. More are refused with a message that says so.
The app sends `ping` on an idle connection and the runtime answers `pong` without
waking the session. A page that hears nothing closes its dead line and opens a new
one (#6559). `pings: true` in the state message tells the app that it may ask.

To see why something was slow or failed, run `wrangler tail --env staging`. Each
request logs its ID, whether it was a read or a write, the status, the time taken,
whether a page was connected and whether the service worker was needed. If it was,
`push` is the push service's last answer and `workerCame` says whether the worker
called after the request, or answered it because it was already waiting. A failure
with `workerCame: false` is a lost or late wake-up, or a waiting worker that never
answered. With `true`, the worker came but its answer did not. It never logs
names, entry IDs or text, and nothing is stored.

## Waking a phone (#6518)

A phone freezes a page in the background, but it still wakes the page's service
worker for a push message. The app can use that to answer reads while its page
sleeps. All four routes accept APP_ORIGIN only, and the POSTs take form fields,
with the browser key in `key`.

1. GET /push-key returns the public key to subscribe with, or 404 when waking is
   not set up.
2. POST /subscribe with `address`, the push endpoint, turns waking on for this
   session. An empty `address` turns it off. Only known push services are accepted.
3. When a request is still unanswered after 1.5 seconds, or no page is connected,
   the relay sends an empty push. The push service learns the time, and nothing
   about the request.
4. POST /take returns `{reads:[{id, name, value}], writes}`. It waits up to 20
   seconds for work, so a follow-up question needs no new push. `writes` counts
   changes that are waiting for the page. Each is reported once. `forPage` has the
   IDs of these and of waiting pictures, and nothing else about them. With
   `changes=true` the reply has `changes:[{id, name, value}]` instead, for a
   service worker that can store them. Each is handed over once, and the page never
   gets it afterwards. With `asksAgain=true` a call that had to wait gets
   `again: true` instead of the changes, and the next call gets them. The line may
   have died during the wait, and a change that is handed over is never sent again.
5. POST /answer with `id` and either `text` or `refused` answers a read, or a
   change that was handed over. A request in `forPage` can only be refused with
   `paused=true`, and only before the page has been sent it (#6658). A change
   without an answer ends as `unknown`. 404
   means that somebody else answered it first, or that it has timed out.

An ended session answers 410, and the service worker must then forget its key.
The push address is stored with the session and deleted with it.

Set the signing key once per environment. Changing it ends all wake-ups until
the app subscribes again:

```sh
bun -e 'const k = await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"}, true, ["sign","verify"]);
console.log(JSON.stringify(await crypto.subtle.exportKey("jwk", k.privateKey)))' |
  bunx wrangler secret put PUSH_KEY --env staging
```

## Staging and production

`[env.production]` in `wrangler.toml` describes the public relay at
mcp.codexcryptica.com (#6646). It is not deployed yet; see [RUNBOOK.md](./RUNBOOK.md). It has its own storage,
secrets and limits, and each relay refuses the other's keys, tickets and tokens.

`TRIAL = "true"` marks staging. Only there do PILOT_SECRET and /fixture exist. Production ignores a PILOT_SECRET that was set by mistake.

ChatGPT and Claude register themselves at /register, and only their own exact
callbacks are accepted (`clients.js`). ChatGPT has two in production: CALLBACK for
a server that a user adds by hand, and LISTING_CALLBACK for our entry in its
directory (#6647). The callback also decides the name that the
user sees, as a client can register with any name.
OpenAI prefers that ChatGPT identifies itself with a public document instead
(CIMD). That cannot work here: chatgpt.com answers 403 to every request from a
Worker, for the document and for its keys
([report](https://community.openai.com/t/cimd-metadata-fetch-from-cloudflare-workers-still-blocked-with-403-regression/1392271),
seen by us with local Wrangler on 29 December 2026). Do not turn it on before that has changed.
Reproduce it with
`curl -i -H "CF-Worker: example.com" https://chatgpt.com/oauth/client.json`.

`production.contract.test.js` runs the built Worker with both real
configurations and answers all of its outgoing requests itself.

## Who may connect

POST /pair starts a connection. It accepts either of these, and the Worker
refuses everything when neither is set:

- `turnstile`, a Cloudflare Turnstile token with the action `connect_client`,
  made on APP_ORIGIN. Needs the managed secret TURNSTILE_SECRET_KEY, which must
  belong to the site key that the app uses.
- `secret`, the trial password in PILOT_SECRET. It also opens /fixture, which is
  404 without it. Production must never have one.

Limits a minute, after which the answer is 429:

| Path                                                                           | Counted by         | Limit |
| ------------------------------------------------------------------------------ | ------------------ | ----- |
| /pair                                                                          | address            | 10    |
| /authorize, /request, /approve, /decline                                       | address            | 20    |
| /connect, /revoke, /push-key, /subscribe, /take, /answer, /transfer, /outbound | address            | 120   |
| /token                                                                         | connection         | 10    |
| /mcp                                                                           | connection         | 120   |
| /register, /fixture                                                            | everybody together | 10    |

An IPv6 /64 network counts as one address. /mcp answers with an error that the
model can read, not a 429. Cloudflare counts per location, and approximately.

`MAX_NEW_PER_DAY` caps new connections for everybody together, per UTC day. Set
`ACCEPT_NEW = "false"` and deploy to stop them all. /pair then answers 503 with
`{reason}`, which is `full` or `closed`, and existing connections keep working.

## Allowed app

APP_ORIGIN is the only other site that may call /pair, /revoke, /connect and the
routes above. It
is unset by default, and then nobody can sign in. For the app panel
(Settings, AI, behind the `chatBridge` flag) set it to
https://staging.codexcryptica.com.

## Run locally

From the repository root install the frozen Bun workspace and Playwright Chromium.
In apps/workers/mcp-relay use a disposable password and the local loopback port.
Keep the shell open. The smoke test runs the real OAuth code flow and uses an
intercepted redirect, so it never submits the code to ChatGPT.

```sh
export PILOT_SECRET="$(openssl rand -hex 32)"
export ORIGIN=http://127.0.0.1:8791
export CALLBACK=https://chatgpt.com/connector_platform_oauth_redirect
bunx wrangler dev --local --env staging --ip 127.0.0.1 --port 8791 \
  --var ORIGIN:"$ORIGIN" --var CALLBACK:"$CALLBACK" --var PILOT_SECRET:"$PILOT_SECRET" \
  --var APP_ORIGIN:https://app.example.org &
# Wait for Wrangler to report Ready
bun run smoke
# Stop the background dev server
kill %1
```

Only use --var for the throwaway local secret. The smoke script checks discovery,
rejected registrations and credentials, cross-origin denial, token exchange,
single-use codes, separate sessions, a closed tab, search and read, and rejects private
IDs, extra routing fields and writes. Set CHROMIUM to override the browser path.

`bun run test` covers the same routes in CI without a browser. It starts the
real Worker locally and runs the fixture script against an in-memory file.

Deploying, live checks and rollback are in [RUNBOOK.md](./RUNBOOK.md).

## Isolated staging rehearsal

1. Use a separate staging account or namespace. Run
   `bunx wrangler deploy --env staging --dry-run` and inspect the bindings.
   Use Wrangler resource provisioning for a fresh OAuth KV namespace and retain
   the resulting binding ID for later deploys. Never reuse Oracle resources.
2. Deploy with `bunx wrangler deploy --env staging`. ORIGIN, CALLBACK and
   APP_ORIGIN come from `[env.staging.vars]` in `wrangler.toml`. Change them
   there, never only in the Cloudflare dashboard: the next deploy drops
   dashboard-only variables, and the Worker then denies every request (#6622).
   ORIGIN is the exact HTTPS workers.dev origin without a trailing slash, and
   CALLBACK the exact ChatGPT OAuth redirect shown for this connector.
   After every deploy, check that discovery answers 200 with that origin as
   `issuer`; `Access denied` means the configuration is incomplete:

   ```sh
   curl -i https://cc-mcp-staging.espen-erlandsen.workers.dev/.well-known/oauth-authorization-server
   ```

3. Set a random 32-byte password using
   `bunx wrangler secret put PILOT_SECRET --env staging`. Never enter the
   password into chat. See "Who may connect" for doing without one.
4. Open a disposable vault in the staging app. In ChatGPT web add the HTTPS /mcp
   URL with OAuth and dynamic client registration. On the page that opens, choose
   **Open Codex Cryptica to allow this**, then **Allow** in the app.
5. Ask about an entry in that vault. Close the tab and repeat a fresh
   tool call. Verify the tool reports unavailable, after about 25 seconds. Record redacted results in
   #6473. Disconnect the plugin, remove the Worker and dispose of pilot KV data.

Access tokens last 15 minutes. Refresh tokens last 30 days from their last use
and client registrations twice that, renewed while in use. The session is still
checked on every read, so revoking or expiry takes effect at once. Rotating the
password alone does not end existing sessions. No production deployment, write approval or general MCP conformance is claimed.

## Alias and rename continuity acceptance runbook (#6751)

Automated CI validates the full alias and rename continuity workflow solely
against the synthetic `fixtures/mcp/alias-continuity-vault.json` fixture.
Automated tests **never** touch, read, or mutate the real publishing vault.

The real publishing use case motivating this epic (#6747) covers renaming NPCs
while keeping their former names searchable as aliases (without rewriting prose
or `[[Old Title]]` wiki links):

- `Edith Fellward` / `Edith Marchbank`
- `Hester Deepwell` / `Hester Malkin`
- `Cuthbert Redvault` / `Cuthbert Riddell`

Run those real renames only as an operator after the disposable staging vault
checks below pass.

### Post-deploy staging checklist

1. **Deploy order**: deploy the `apps/web` staging build and service worker
   (`#6748`, `#6749` S1–S2, `#6750` S1) first, then deploy
   `apps/workers/mcp-relay` staging (`#6749` S3, `#6750` S2).
2. **Live ChatGPT connector schema & tool discovery**: refresh the connector
   schema in ChatGPT and confirm:
   - Read-write grants expose **17** tools, including `update_entity_aliases`
     (accepting `{ id, add?, remove? }` without requiring `revision` or
     `requestId`), `update_entity` (with boolean `preserveOldTitleAsAlias`),
     and `create_entity` (with `aliases` up to 16 items).
   - Read-only grants expose **7** read tools only (omitting
     `update_entity_aliases`, `update_entity`, and `create_entity`).
3. **Disposable staging vault walkthrough**:
   - Create a temporary NPC with initial `aliases`; read and search by both
     canonical title and alias (`matchedBy: "alias"`, `matchedAlias`).
   - Add and remove aliases with `update_entity_aliases`; confirm unrelated
     aliases and display casing are preserved.
   - Rename the NPC via `update_entity` with `field: "title"` and
     `preserveOldTitleAsAlias: true`; confirm same `id`, same graph
     connections, untouched `[[Old Title]]` wiki links, and search finding the
     NPC under both names.
   - Verify collision reporting (two entries sharing an alias both appear with
     `ambiguousMatch: true`) and hidden GM-only NPC secrecy.
4. **Lifecycle & `#6746` durability checks**:
   - Verify foreground writes return `saved` and appear immediately; background
     writes return `stored` and queue until the app reconciles them.
   - Test reconnect, switching to a second vault (`paused: true`, zero
     cross-vault leakage), and reloading after a cloud-sync snapshot while a
     `stored` write is pending.
5. **Report redacted results on `#6751`**: record pass/fail without real vault
   content or secrets:

| Check                                 | Status  | Notes / `#6746` observation |
| ------------------------------------- | ------- | --------------------------- |
| Tool discovery (17 RW / 7 RO)         | Pending |                             |
| Alias create / read / search / edit   | Pending |                             |
| Rename with `preserveOldTitleAsAlias` | Pending |                             |
| Collisions & hidden GM-only secrecy   | Pending |                             |
| Reconnect / vault switch / cloud load | Pending |                             |
| `saved` vs `stored` durability        | Pending |                             |
